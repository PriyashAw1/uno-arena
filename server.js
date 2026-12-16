// ==========================================
// UNO ARENA - SERVER
// ==========================================

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const UNO = require("./game");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));


// ==========================================
// SERVER CONFIGURATION
// ==========================================

const DATA_DIR = path.join(__dirname, "data");
const ACCOUNT_FILE = path.join(DATA_DIR, "accounts.json");

const WIN_REWARD = 100;
const DISCONNECT_TIMEOUT = 15000;

const STARTER_BACKS = [
    "classic",
    "ocean",
    "forest"
];

const STORE_ITEMS = [
    {
        id: "purple",
        name: "Royal Purple",
        price: 100,
        description: "A royal violet card design."
    },
    {
        id: "midnight",
        name: "Midnight Edition",
        price: 200,
        description: "A mysterious midnight blue design."
    },
    {
        id: "gold",
        name: "Golden Elite",
        price: 300,
        description: "The premium gold card design."
    }
];


// ==========================================
// ACCOUNT STORAGE
// ==========================================

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

if (!fs.existsSync(ACCOUNT_FILE)) {
    fs.writeFileSync(ACCOUNT_FILE, "{}");
}

const accounts = Object.assign(
    Object.create(null),
    JSON.parse(fs.readFileSync(ACCOUNT_FILE, "utf8"))
);

function saveAccounts() {
    const temporaryFile = ACCOUNT_FILE + ".tmp";

    fs.writeFileSync(
        temporaryFile,
        JSON.stringify(accounts, null, 4)
    );

    fs.renameSync(temporaryFile, ACCOUNT_FILE);
}

function updateAccounts(operation) {
    const backup = JSON.stringify(accounts);

    try {
        operation();
        saveAccounts();
    } catch (error) {
        for (const key of Object.keys(accounts)) {
            delete accounts[key];
        }

        Object.assign(accounts, JSON.parse(backup));

        throw error;
    }
}


// ==========================================
// PASSWORD SECURITY
// ==========================================

function hashPassword(password, salt) {
    return crypto.scryptSync(
        password,
        salt,
        64
    ).toString("hex");
}

function verifyPassword(password, account) {
    const calculated = Buffer.from(
        hashPassword(password, account.salt),
        "hex"
    );

    const stored = Buffer.from(
        account.passwordHash,
        "hex"
    );

    return (
        calculated.length === stored.length &&
        crypto.timingSafeEqual(calculated, stored)
    );
}


// ==========================================
// LOGIN SESSIONS
// ==========================================

const sessions = new Map();

function createSession(username) {
    const token = crypto.randomBytes(32).toString("hex");

    sessions.set(token, {
        username: username
    });

    return token;
}

function authenticate(req, res, next) {
    const authorization = req.headers.authorization || "";

    const token = authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";

    const session = sessions.get(token);

    if (!session || !accounts[session.username]) {
        return res.status(401).json({
            error: "Please log in first."
        });
    }

    req.username = session.username;
    req.token = token;

    next();
}


// ==========================================
// LEADERBOARD HELPERS
// ==========================================

function getLeaderboard() {
    return Object.values(accounts)
        .sort((a, b) => {
            return (
                b.wins - a.wins ||
                a.username.localeCompare(b.username)
            );
        })
        .map((account, index) => ({
            rank: index + 1,
            username: account.username,
            wins: account.wins
        }));
}

function getAccountView(username) {
    const account = accounts[username];

    const ranking = getLeaderboard().find(
        entry => entry.username === username
    );

    return {
        username: account.username,
        wins: account.wins,
        losses: account.losses,
        currency: account.currency,
        rank: ranking ? ranking.rank : null,
        starterBack: account.starterBack,
        equippedBack: account.equippedBack,
        inventory: account.inventory
    };
}


// ==========================================
// ACCOUNT REGISTRATION
// ==========================================

app.post("/api/register", (req, res) => {
    const username = String(
        req.body.username || ""
    ).trim();

    const password = String(
        req.body.password || ""
    );

    const cardBack = req.body.cardBack;

    if (!username || !password || !cardBack) {
        return res.status(400).json({
            error: "Please complete every required field."
        });
    }

    if (!/^[a-zA-Z0-9_]{1,24}$/.test(username)) {
        return res.status(400).json({
            error: "Use 1-24 letters, numbers, or underscores for your username."
        });
    }

    if (username.toLowerCase() === "computer") {
        return res.status(400).json({
            error: "That username is reserved."
        });
    }

    if (password.length > 128) {
        return res.status(400).json({
            error: "Your password is too long."
        });
    }

    if (accounts[username]) {
        return res.status(400).json({
            error: "That username already exists."
        });
    }

    if (!STARTER_BACKS.includes(cardBack)) {
        return res.status(400).json({
            error: "Please select a valid card design."
        });
    }

    try {
        const salt = crypto.randomBytes(16).toString("hex");

        updateAccounts(() => {
            accounts[username] = {
                username: username,
                salt: salt,
                passwordHash: hashPassword(password, salt),
                wins: 0,
                losses: 0,
                currency: 0,
                starterBack: cardBack,
                equippedBack: cardBack,
                inventory: [cardBack]
            };
        });

        const token = createSession(username);

        res.json({
            token: token,
            account: getAccountView(username)
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            error: "Unable to save your new account."
        });
    }
});


// ==========================================
// LOGIN
// ==========================================

app.post("/api/login", (req, res) => {
    const username = String(
        req.body.username || ""
    ).trim();

    const password = String(
        req.body.password || ""
    );

    const account = accounts[username];

    if (
        !account ||
        !password ||
        password.length > 128 ||
        !verifyPassword(password, account)
    ) {
        return res.status(401).json({
            error: "Incorrect username or password."
        });
    }

    const token = createSession(username);

    res.json({
        token: token,
        account: getAccountView(username)
    });
});


// ==========================================
// ACTIVE GAMES AND MULTIPLAYER ROOMS
// ==========================================

const games = new Map();
const activeGames = new Map();
const rooms = new Map();

function createId() {
    return crypto.randomBytes(12).toString("hex");
}

function createRoomCode() {
    let code;

    do {
        code = crypto.randomBytes(3)
            .toString("hex")
            .toUpperCase();
    } while (rooms.has(code));

    return code;
}

function hasActiveGame(username) {
    const gameId = activeGames.get(username);

    if (!gameId) {
        return false;
    }

    const game = games.get(gameId);

    return Boolean(
        game && game.status === "playing"
    );
}

function removeWaitingRooms(username) {
    for (const [code, room] of rooms) {
        if (
            room.host === username &&
            !room.gameId
        ) {
            rooms.delete(code);
        }
    }
}

function startGame(playerOne, playerTwo, mode) {
    const game = UNO.createGame(
        playerOne,
        playerTwo,
        mode
    );

    game.id = createId();
    game.rewarded = false;
    game.computerScheduled = false;

    game.heartbeat = {
        [playerOne]: Date.now(),
        [playerTwo]: Date.now()
    };

    games.set(game.id, game);

    activeGames.set(playerOne, game.id);

    if (mode === "pvp") {
        activeGames.set(playerTwo, game.id);
    }

    return game;
}

function getPlayerGame(username) {
    const gameId = activeGames.get(username);

    return gameId
        ? games.get(gameId)
        : null;
}

function releaseGame(game) {
    for (const username of game.players) {
        if (activeGames.get(username) === game.id) {
            activeGames.delete(username);
        }
    }
}


// ==========================================
// SAVE GAME RESULTS
// ==========================================

function saveGameResult(game) {
    if (
        game.status !== "finished" ||
        game.rewarded
    ) {
        return;
    }

    updateAccounts(() => {
        const winner = accounts[game.winner];
        const loser = accounts[game.loser];

        if (winner) {
            winner.wins++;
            winner.currency += WIN_REWARD;
        }

        if (loser) {
            loser.losses++;
        }
    });

    game.rewarded = true;
    game.completedAt = Date.now();

    releaseGame(game);
}

function finishDisruptedGame(game) {
    UNO.disruptGame(game);

    game.completedAt = Date.now();

    releaseGame(game);
}

function checkConnection(game) {
    if (
        game.mode !== "pvp" ||
        game.status !== "playing"
    ) {
        return;
    }

    const now = Date.now();

    const disconnected = game.players.some(
        username => {
            return now - game.heartbeat[username]
                > DISCONNECT_TIMEOUT;
        }
    );

    if (disconnected) {
        finishDisruptedGame(game);
    }
}

function gameView(game, username) {
    return {
        ...UNO.getGameView(game, username),
        gameId: game.id,
        account: getAccountView(username),
        reward:
            game.rewarded && game.winner === username
                ? WIN_REWARD
                : 0
    };
}


// ==========================================
// COMPUTER OPPONENT SCHEDULING
// ==========================================

function scheduleComputer(game) {
    if (
        game.mode !== "computer" ||
        game.status !== "playing" ||
        game.turn !== 1 ||
        game.computerScheduled
    ) {
        return;
    }

    game.computerScheduled = true;

    setTimeout(() => {
        game.computerScheduled = false;

        if (
            game.status !== "playing" ||
            game.turn !== 1
        ) {
            return;
        }

        try {
            UNO.computerTurn(game);

            saveGameResult(game);

            scheduleComputer(game);

        } catch (error) {
            console.error(
                "Computer turn error:",
                error
            );

            if (game.status === "playing") {
                finishDisruptedGame(game);
            }
        }

    }, 1000);
}


// ==========================================
// START COMPUTER BATTLE
// ==========================================

app.post(
    "/api/game/computer",
    authenticate,
    (req, res) => {

        if (hasActiveGame(req.username)) {
            return res.status(400).json({
                error: "You already have an active game."
            });
        }

        removeWaitingRooms(req.username);

        const game = startGame(
            req.username,
            "Computer",
            "computer"
        );

        res.json(gameView(game, req.username));
    }
);


// ==========================================
// CREATE MULTIPLAYER ROOM
// ==========================================

app.post(
    "/api/pvp/create",
    authenticate,
    (req, res) => {

        if (hasActiveGame(req.username)) {
            return res.status(400).json({
                error: "You already have an active game."
            });
        }

        removeWaitingRooms(req.username);

        const code = createRoomCode();

        rooms.set(code, {
            code: code,
            host: req.username,
            guest: null,
            gameId: null,
            lastSeen: Date.now()
        });

        res.json({
            code: code,
            status: "waiting"
        });
    }
);


// ==========================================
// JOIN MULTIPLAYER ROOM
// ==========================================

app.post(
    "/api/pvp/join",
    authenticate,
    (req, res) => {

        const code = String(
            req.body.code || ""
        ).trim().toUpperCase();

        const room = rooms.get(code);

        if (!room) {
            return res.status(404).json({
                error: "Room not found."
            });
        }

        if (
            !room.gameId &&
            Date.now() - room.lastSeen > DISCONNECT_TIMEOUT
        ) {
            rooms.delete(code);

            return res.status(400).json({
                error: "The host is no longer connected."
            });
        }

        if (room.host === req.username) {
            return res.status(400).json({
                error: "You cannot join your own room."
            });
        }

        if (room.guest || room.gameId) {
            return res.status(400).json({
                error: "This room is already full."
            });
        }

        if (
            hasActiveGame(req.username) ||
            hasActiveGame(room.host)
        ) {
            return res.status(400).json({
                error: "One player already has an active game."
            });
        }

        removeWaitingRooms(req.username);

        room.guest = req.username;

        const game = startGame(
            room.host,
            room.guest,
            "pvp"
        );

        room.gameId = game.id;

        res.json(gameView(game, req.username));
    }
);


// ==========================================
// CHECK MULTIPLAYER ROOM STATUS
// ==========================================

app.get(
    "/api/pvp/room/:code",
    authenticate,
    (req, res) => {

        const code = req.params.code.toUpperCase();

        const room = rooms.get(code);

        if (!room) {
            return res.status(404).json({
                error: "Room no longer exists."
            });
        }

        if (
            room.host !== req.username &&
            room.guest !== req.username
        ) {
            return res.status(403).json({
                error: "You are not in this room."
            });
        }

        room.lastSeen = Date.now();

        if (!room.gameId) {
            return res.json({
                code: code,
                status: "waiting"
            });
        }

        const game = games.get(room.gameId);

        if (!game) {
            return res.status(404).json({
                error: "Game no longer exists."
            });
        }

        checkConnection(game);

        if (game.status === "playing") {
            game.heartbeat[req.username] = Date.now();
        }

        res.json({
            status: "started",
            game: gameView(game, req.username)
        });
    }
);


// ==========================================
// GET GAME STATE
// ==========================================

app.get(
    "/api/game/:id",
    authenticate,
    (req, res) => {

        const game = games.get(req.params.id);

        if (!game) {
            return res.status(404).json({
                error: "Game not found."
            });
        }

        if (!game.players.includes(req.username)) {
            return res.status(403).json({
                error: "You are not in this game."
            });
        }

        checkConnection(game);

        if (game.status === "playing") {
            game.heartbeat[req.username] = Date.now();
        }

        try {
            saveGameResult(game);

            res.json(
                gameView(game, req.username)
            );

        } catch (error) {
            res.status(500).json({
                error: "Unable to save the game result."
            });
        }
    }
);


// ==========================================
// PROCESS GAME ACTIONS
// ==========================================

app.post(
    "/api/game/:id/action",
    authenticate,
    (req, res) => {

        const game = games.get(req.params.id);

        if (!game) {
            return res.status(404).json({
                error: "Game not found."
            });
        }

        const playerIndex = UNO.findPlayer(
            game,
            req.username
        );

        if (playerIndex === -1) {
            return res.status(403).json({
                error: "You are not in this game."
            });
        }

        checkConnection(game);

        if (game.status !== "playing") {
            return res.status(400).json({
                error: "This game has ended."
            });
        }

        game.heartbeat[req.username] = Date.now();

        try {
            switch (req.body.action) {

                case "play":
                    UNO.playCard(
                        game,
                        playerIndex,
                        req.body.cardId,
                        req.body.color
                    );
                    break;

                case "draw":
                    UNO.drawCard(
                        game,
                        playerIndex
                    );
                    break;

                case "pass":
                    UNO.passTurn(
                        game,
                        playerIndex
                    );
                    break;

                case "uno":
                    UNO.declareUno(
                        game,
                        playerIndex
                    );
                    break;

                case "catch":
                    UNO.catchUno(
                        game,
                        playerIndex
                    );
                    break;

                case "forfeit":
                    UNO.forfeitGame(
                        game,
                        playerIndex
                    );
                    break;

                default:
                    throw new Error("Invalid game action.");
            }

        } catch (error) {
            return res.status(400).json({
                error: error.message
            });
        }

        try {
            saveGameResult(game);

            scheduleComputer(game);

            res.json(
                gameView(game, req.username)
            );

        } catch (error) {
            res.status(500).json({
                error: "Unable to save the game result."
            });
        }
    }
);


// ==========================================
// LEAVE GAME OR RETURN TO MAIN MENU
// ==========================================

function leaveCurrentGame(username) {
    const game = getPlayerGame(username);

    if (game) {
        checkConnection(game);

        if (game.status === "playing") {
            const playerIndex = UNO.findPlayer(
                game,
                username
            );

            UNO.forfeitGame(game, playerIndex);
        }

        saveGameResult(game);

        if (game.status !== "playing") {
            releaseGame(game);
        }
    }

    removeWaitingRooms(username);
}

app.post(
    "/api/game/leave",
    authenticate,
    (req, res) => {

        try {
            leaveCurrentGame(req.username);

            res.json({
                success: true,
                account: getAccountView(req.username)
            });

        } catch (error) {
            res.status(500).json({
                error: "Unable to save the game before leaving."
            });
        }
    }
);


// ==========================================
// LOGOUT
// ==========================================

app.post(
    "/api/logout",
    authenticate,
    (req, res) => {

        try {
            saveAccounts();

            leaveCurrentGame(req.username);

            saveAccounts();

            sessions.delete(req.token);

            res.json({
                success: true
            });

        } catch (error) {
            res.status(500).json({
                error: "Account data could not be saved. You have not been logged out."
            });
        }
    }
);


// ==========================================
// ACCOUNT DETAILS
// ==========================================

app.get(
    "/api/account",
    authenticate,
    (req, res) => {

        res.json(
            getAccountView(req.username)
        );
    }
);


// ==========================================
// LEADERBOARD
// ==========================================

app.get(
    "/api/leaderboard",
    authenticate,
    (req, res) => {

        res.json(getLeaderboard());
    }
);


// ==========================================
// STORE
// ==========================================

app.get(
    "/api/store",
    authenticate,
    (req, res) => {

        const account = accounts[req.username];

        res.json({
            currency: account.currency,

            items: STORE_ITEMS.map(item => ({
                ...item,

                owned: account.inventory.includes(
                    item.id
                )
            }))
        });
    }
);


// ==========================================
// PURCHASE ITEM
// ==========================================

app.post(
    "/api/store/buy",
    authenticate,
    (req, res) => {

        const item = STORE_ITEMS.find(
            product => product.id === req.body.itemId
        );

        const account = accounts[req.username];

        if (!item) {
            return res.status(404).json({
                error: "Item not found."
            });
        }

        if (account.inventory.includes(item.id)) {
            return res.status(400).json({
                error: "You already own this item."
            });
        }

        if (account.currency < item.price) {
            return res.status(400).json({
                error: "You do not have enough coins."
            });
        }

        try {
            updateAccounts(() => {
                account.currency -= item.price;
                account.inventory.push(item.id);
            });

            res.json({
                success: true,
                message: "Purchase successful!",
                account: getAccountView(req.username)
            });

        } catch (error) {
            res.status(500).json({
                error: "Your purchase could not be saved."
            });
        }
    }
);


// ==========================================
// INVENTORY
// ==========================================

app.get(
    "/api/inventory",
    authenticate,
    (req, res) => {

        const account = accounts[req.username];

        res.json({
            inventory: account.inventory,
            equippedBack: account.equippedBack,
            starterBack: account.starterBack
        });
    }
);


// ==========================================
// EQUIP OR UNEQUIP CARD DESIGN
// ==========================================

app.post(
    "/api/inventory/equip",
    authenticate,
    (req, res) => {

        const account = accounts[req.username];

        const itemId = req.body.itemId;

        if (!account.inventory.includes(itemId)) {
            return res.status(403).json({
                error: "You do not own this design."
            });
        }

        try {
            updateAccounts(() => {

                if (account.equippedBack === itemId) {
                    account.equippedBack =
                        account.starterBack;

                } else {
                    account.equippedBack = itemId;
                }
            });

            res.json({
                success: true,
                account: getAccountView(req.username)
            });

        } catch (error) {
            res.status(500).json({
                error: "Unable to save your selection."
            });
        }
    }
);


// ==========================================
// DISCONNECTION MONITOR
// ==========================================

setInterval(() => {

    const now = Date.now();

    for (const [id, game] of games) {

        if (game.status === "playing") {
            checkConnection(game);

        } else if (
            game.completedAt &&
            now - game.completedAt > 600000
        ) {
            games.delete(id);
        }
    }

    for (const [code, room] of rooms) {

        if (
            !room.gameId &&
            now - room.lastSeen > 60000
        ) {
            rooms.delete(code);
        }

        if (
            room.gameId &&
            !games.has(room.gameId)
        ) {
            rooms.delete(code);
        }
    }

}, 2000);


// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
    res.json({
        status: "online",
        game: "UNO Arena"
    });
});


// ==========================================
// ERROR HANDLING
// ==========================================

app.use((error, req, res, next) => {
    console.error(error);

    res.status(500).json({
        error: "An unexpected server error occurred."
    });
});


// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {

    console.log("=================================");
    console.log("UNO ARENA SERVER IS RUNNING");
    console.log("Port: " + PORT);
    console.log("=================================");

});
