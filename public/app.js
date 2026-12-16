// ==========================================
// UNO ARENA - FRONTEND
// ==========================================

const $ = id => document.getElementById(id);

let token = null;
let account = null;
let currentGame = null;
let currentRoom = null;
let currentScreen = "login-screen";

let pollTimer = null;
let pollVersion = 0;
let busy = false;
let selectedWild = null;
let connectionLost = false;

const BACK_NAMES = {
    classic: "Classic Red",
    ocean: "Ocean Blue",
    forest: "Forest Green",
    purple: "Royal Purple",
    midnight: "Midnight Edition",
    gold: "Golden Elite"
};


// ==========================================
// SERVER COMMUNICATION
// ==========================================

async function api(url, method = "GET", data = null) {

    const headers = {
        "Content-Type": "application/json"
    };

    if (token) {
        headers.Authorization = "Bearer " + token;
    }

    const options = {
        method,
        headers,
        cache: "no-store"
    };

    if (data !== null) {
        options.body = JSON.stringify(data);
    }

    const controller = new AbortController();

    options.signal = controller.signal;

    const timeout = setTimeout(
        () => controller.abort(),
        8000
    );

    try {
        const response = await fetch(url, options);
        const result = await response.json();

        if (!response.ok) {
            const error = new Error(
                result.error || "Something went wrong."
            );

            error.status = response.status;
            throw error;
        }

        return result;

    } finally {
        clearTimeout(timeout);
    }
}

async function runAction(operation) {

    if (busy) {
        return;
    }

    busy = true;

    try {
        await operation();

    } catch (error) {
        alert(
            error.name === "AbortError"
                ? "The server did not respond. Please try again."
                : error.message
        );

    } finally {
        busy = false;
    }
}


// ==========================================
// PAGE NAVIGATION
// ==========================================

function showScreen(screenId) {

    document.querySelectorAll(".screen")
        .forEach(screen => {
            screen.classList.add("hidden");
        });

    const isAuth =
        screenId === "login-screen" ||
        screenId === "register-screen";

    $("game-app").classList.toggle(
        "hidden",
        isAuth
    );

    $(screenId).classList.remove("hidden");

    $("color-picker").classList.add("hidden");

    selectedWild = null;
    currentScreen = screenId;

    window.scrollTo(0, 0);
}

function updateAccount(newAccount) {

    account = newAccount;

    $("header-coins").textContent =
        account.currency + " Coins";

    $("welcome-message").textContent =
        "Welcome, " + account.username;
}

function stopPolling() {

    pollVersion++;

    if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
}

function startPolling(operation, delay = 700) {

    stopPolling();

    const version = pollVersion;

    async function tick() {

        if (version !== pollVersion) {
            return;
        }

        if (!busy) {

            try {
                await operation(version);

            } catch (error) {
                if (version === pollVersion) {
                    handleConnectionError(error);
                }
            }
        }

        if (version === pollVersion) {
            pollTimer = setTimeout(tick, delay);
        }
    }

    pollTimer = setTimeout(tick, delay);
}


// ==========================================
// REMEMBER USERNAME
// ==========================================

function loadRememberedUsername() {

    const remember =
        localStorage.getItem("unoRemember") === "true";

    $("remember-username").checked = remember;

    $("login-username").value = remember
        ? localStorage.getItem("unoUsername") || ""
        : "";

    $("login-password").value = "";
}

function saveRememberedUsername() {

    const remember = $("remember-username").checked;

    localStorage.setItem(
        "unoRemember",
        String(remember)
    );

    if (remember) {

        localStorage.setItem(
            "unoUsername",
            $("login-username").value.trim()
        );

    } else {

        localStorage.removeItem("unoUsername");
    }
}

$("remember-username").addEventListener(
    "change",
    saveRememberedUsername
);

$("login-username").addEventListener(
    "input",
    saveRememberedUsername
);


// ==========================================
// LOGIN
// ==========================================

$("login-btn").addEventListener("click", () => {

    runAction(async () => {

        const username =
            $("login-username").value.trim();

        const password =
            $("login-password").value;

        if (!username || !password) {
            throw new Error(
                "Enter your username and password."
            );
        }

        saveRememberedUsername();

        const result = await api(
            "/api/login",
            "POST",
            { username, password }
        );

        token = result.token;

        updateAccount(result.account);

        $("login-password").value = "";

        // Close any abandoned match from
        // an earlier browser session.

        const saved = await api(
            "/api/game/leave",
            "POST"
        );

        updateAccount(saved.account);

        showScreen("menu-screen");
    });
});

$("login-password").addEventListener(
    "keydown",
    event => {

        if (event.key === "Enter") {
            $("login-btn").click();
        }
    }
);


// ==========================================
// ACCOUNT CREATION
// ==========================================

$("show-register").addEventListener(
    "click",
    () => showScreen("register-screen")
);

$("back-login").addEventListener(
    "click",
    () => showScreen("login-screen")
);

$("register-btn").addEventListener("click", () => {

    runAction(async () => {

        const username =
            $("register-username").value.trim();

        const password =
            $("register-password").value;

        const cardBack = $("card-back").value;

        if (!username || !password || !cardBack) {

            throw new Error(
                "Complete every field and select a card back."
            );
        }

        const result = await api(
            "/api/register",
            "POST",
            {
                username,
                password,
                cardBack
            }
        );

        token = result.token;

        updateAccount(result.account);

        $("register-password").value = "";

        showScreen("menu-screen");
    });
});


// ==========================================
// RETURN TO MAIN MENU
// ==========================================

$("menu-btn").addEventListener("click", () => {

    runAction(async () => {

        if (
            currentGame &&
            currentGame.status === "playing" &&
            !connectionLost
        ) {

            if (!confirm(
                "Leaving this battle counts as a forfeit. Continue?"
            )) {
                return;
            }
        }

        if (connectionLost) {

            stopPolling();

            currentGame = null;
            currentRoom = null;

            showScreen("menu-screen");

            return;
        }

        const result = await api(
            "/api/game/leave",
            "POST"
        );

        stopPolling();

        currentGame = null;
        currentRoom = null;

        updateAccount(result.account);

        showScreen("menu-screen");
    });
});


// ==========================================
// LOGOUT
// ==========================================

$("logout-btn").addEventListener("click", () => {

    runAction(async () => {

        if (
            currentGame &&
            currentGame.status === "playing"
        ) {

            if (!confirm(
                "Logging out will forfeit your battle. Continue?"
            )) {
                return;
            }
        }

        try {

            await api("/api/logout", "POST");

        } catch (error) {

            throw new Error(
                "Your account could not be saved. " +
                "You have not been logged out. " +
                "Check your internet connection."
            );
        }

        stopPolling();

        token = null;
        account = null;
        currentGame = null;
        currentRoom = null;

        loadRememberedUsername();

        showScreen("login-screen");
    });
});


// ==========================================
// CREATE COMPUTER BATTLE
// ==========================================

$("computer-btn").addEventListener("click", () => {

    runAction(async () => {

        const game = await api(
            "/api/game/computer",
            "POST"
        );

        beginBattle(game);
    });
});


// ==========================================
// MULTIPLAYER LOBBY
// ==========================================

$("pvp-btn").addEventListener("click", () => {

    $("room-status").textContent =
        "Create a room or join a friend.";

    $("room-code").value = "";

    showScreen("pvp-screen");
});

$("create-room").addEventListener("click", () => {

    runAction(async () => {

        const result = await api(
            "/api/pvp/create",
            "POST"
        );

        currentRoom = result.code;

        $("room-code").value = currentRoom;

        $("room-status").textContent =
            "Room Code: " + currentRoom +
            " — Waiting for an opponent...";

        startPolling(async version => {

            const room = currentRoom;

            const result = await api(
                "/api/pvp/room/" + room
            );

            if (
                version !== pollVersion ||
                room !== currentRoom
            ) {
                return;
            }

            if (result.status === "started") {
                beginBattle(result.game);
            }

        }, 800);
    });
});

$("join-room").addEventListener("click", () => {

    runAction(async () => {

        const code = $("room-code")
            .value.trim().toUpperCase();

        if (!code) {
            throw new Error("Enter a room code.");
        }

        const game = await api(
            "/api/pvp/join",
            "POST",
            { code }
        );

        beginBattle(game);
    });
});


// ==========================================
// START BATTLE
// ==========================================

function beginBattle(game) {

    stopPolling();

    currentGame = null;
    currentRoom = null;
    connectionLost = false;

    showScreen("battle-screen");

    renderGame(game, true);

    startPolling(async version => {

        if (!currentGame) {
            return;
        }

        const gameId = currentGame.gameId;

        const game = await api(
            "/api/game/" + gameId
        );

        if (
            version !== pollVersion ||
            !currentGame ||
            currentGame.gameId !== gameId
        ) {
            return;
        }

        connectionLost = false;

        renderGame(game);

    }, 650);
}


// ==========================================
// CREATE CARD ELEMENTS
// ==========================================

function cardSymbol(value) {

    const symbols = {
        Skip: "⊘",
        Reverse: "↔",
        Wild: "W"
    };

    return symbols[value] || value;
}

function createFaceCard(card, interactive = false) {

    const element = document.createElement(
        interactive ? "button" : "div"
    );

    element.className = "card " + card.color;

    element.dataset.cardId = card.id;

    const symbol = cardSymbol(card.value);

    const top = document.createElement("span");

    top.className = "card-corner top";
    top.textContent = symbol;

    const center = document.createElement("span");

    center.className = "card-value";
    center.textContent = symbol;

    const bottom = document.createElement("span");

    bottom.className = "card-corner bottom";
    bottom.textContent = symbol;

    element.append(top, center, bottom);

    element.title = card.color + " " + card.value;

    if (interactive) {

        element.setAttribute(
            "aria-label",
            card.color + " " + card.value
        );

        element.addEventListener("click", () => {

            if (
                !currentGame ||
                !currentGame.playableCards.includes(card.id)
            ) {
                return;
            }

            selectCard(card);
        });
    }

    return element;
}

function createBackCard(design) {

    const element = document.createElement("div");

    element.className =
        "card card-back " + design;

    element.textContent = "UNO";

    return element;
}


// ==========================================
// RENDER GAME STATE
// ==========================================

function renderGame(game, firstRender = false) {

    const previous = currentGame;

    // Ignore older server responses.

    if (
        previous &&
        previous.gameId === game.gameId &&
        previous.revision > game.revision
    ) {
        return;
    }

    currentGame = game;

    updateAccount(game.account);

    if (
        !firstRender &&
        previous &&
        previous.revision === game.revision &&
        previous.status === game.status
    ) {

        updateBattleControls();

        $("game-message").textContent =
            game.message;

        return;
    }

    const design =
        account.equippedBack || "classic";

    $("player-name").textContent =
        account.username + " • " +
        game.hand.length + " cards";

    $("opponent-name").textContent =
        game.opponent;

    $("opponent-count").textContent =
        game.opponentCount + " cards";

    $("draw-pile").className =
        "card card-back " + design;

    $("draw-pile").title =
        game.deckCount + " cards remaining";

    // Opponent hand

    const opponentHand = $("opponent-hand");

    opponentHand.replaceChildren();

    for (let i = 0; i < game.opponentCount; i++) {

        const card = createBackCard(design);

        if (firstRender) {
            card.classList.add("deal-animation");
        }

        opponentHand.appendChild(card);
    }

    // Player hand

    const playerHand = $("player-hand");

    playerHand.replaceChildren();

    const oldIds = previous
        ? previous.hand.map(card => card.id)
        : [];

    for (const card of game.hand) {

        const element = createFaceCard(card, true);

        const playable =
            game.playableCards.includes(card.id);

        element.disabled = !playable;

        if (playable) {
            element.classList.add("playable");
        }

        if (firstRender) {

            element.classList.add("deal-animation");

        } else if (!oldIds.includes(card.id)) {

            element.classList.add("draw-animation");
        }

        playerHand.appendChild(element);
    }

    // Discard pile

    const discard = $("discard-pile");

    discard.replaceChildren();

    if (game.discard) {

        const top = createFaceCard(game.discard);

        if (
            previous &&
            previous.discard &&
            previous.discard.id !== game.discard.id
        ) {

            top.classList.add("play-animation");
        }

        discard.appendChild(top);
    }

    // Game information

    $("turn-status").textContent = game.yourTurn
        ? "Your Turn"
        : game.opponent + "'s Turn";

    $("current-color").textContent =
        "Current Color: " + game.currentColor;

    const colorValues = {
        red: "#ff7777",
        blue: "#80b9ff",
        green: "#86efac",
        yellow: "#ffe066"
    };

    $("current-color").style.color =
        colorValues[game.currentColor] || "white";

    $("game-message").textContent = game.message;

    updateBattleControls();

    if (
        game.lastAction &&
        game.lastAction.type === "uno"
    ) {

        $("game-message").classList.remove(
            "uno-animation"
        );

        void $("game-message").offsetWidth;

        $("game-message").classList.add(
            "uno-animation"
        );
    }

    if (game.status !== "playing") {
        showGameResult(game);
    }
}


// ==========================================
// BATTLE CONTROLS
// ==========================================

function updateBattleControls() {

    if (!currentGame) {
        return;
    }

    const game = currentGame;

    const ended =
        game.status !== "playing" ||
        connectionLost;

    $("draw-btn").disabled =
        ended || !game.canDraw;

    $("draw-pile").disabled =
        ended || !game.canDraw;

    $("uno-btn").disabled =
        ended || !game.canUno;

    $("catch-btn").disabled =
        ended || !game.canCatch;

    $("pass-btn").disabled =
        ended || !game.canPass;

    $("forfeit-btn").disabled = ended;

    $("player-hand")
        .querySelectorAll("button")
        .forEach(button => {

            button.disabled =
                ended ||
                !game.playableCards.includes(
                    Number(button.dataset.cardId)
                );
        });
}


// ==========================================
// PLAY CARD
// ==========================================

function selectCard(card) {

    if (busy || connectionLost) {
        return;
    }

    if (card.color === "wild") {

        selectedWild = card.id;

        $("color-picker").classList.remove("hidden");

    } else {

        sendGameAction("play", {
            cardId: card.id
        });
    }
}

document.querySelectorAll(".color-choice")
    .forEach(button => {

        button.addEventListener("click", () => {

            if (selectedWild === null) {
                return;
            }

            const cardId = selectedWild;

            selectedWild = null;

            $("color-picker").classList.add("hidden");

            sendGameAction("play", {
                cardId,
                color: button.dataset.color
            });
        });
    });


// ==========================================
// SEND GAME ACTION
// ==========================================

function sendGameAction(action, extra = {}) {

    runAction(async () => {

        if (
            !currentGame ||
            currentGame.status !== "playing"
        ) {
            return;
        }

        const game = await api(
            "/api/game/" +
            currentGame.gameId +
            "/action",
            "POST",
            {
                action,
                ...extra
            }
        );

        renderGame(game);
    });
}

$("draw-btn").addEventListener(
    "click",
    () => sendGameAction("draw")
);

$("draw-pile").addEventListener(
    "click",
    () => sendGameAction("draw")
);

$("uno-btn").addEventListener(
    "click",
    () => sendGameAction("uno")
);

$("catch-btn").addEventListener(
    "click",
    () => sendGameAction("catch")
);

$("pass-btn").addEventListener(
    "click",
    () => sendGameAction("pass")
);

$("forfeit-btn").addEventListener("click", () => {

    if (confirm("Are you sure you want to forfeit?")) {
        sendGameAction("forfeit");
    }
});


// ==========================================
// WIN AND LOSS RESULTS
// ==========================================

function showGameResult(game) {

    stopPolling();

    $("color-picker").classList.add("hidden");

    selectedWild = null;

    if (game.status === "disrupted") {

        $("turn-status").textContent =
            "Match Disconnected";

        $("game-message").textContent =
            "This match does not count toward your wins or losses.";

        alert(
            "Connection lost. The match was canceled. " +
            "No wins or losses were recorded."
        );

    } else if (game.winner === account.username) {

        $("turn-status").textContent = "YOU WIN!";

        $("game-message").textContent =
            "Victory! You earned " +
            game.reward + " coins.";

        alert(
            "You won! +" +
            game.reward + " coins."
        );

    } else {

        $("turn-status").textContent = "YOU LOSE";

        $("game-message").textContent =
            game.winner + " won the battle.";

        alert("You lost this round.");
    }

    updateBattleControls();
}


// ==========================================
// CONNECTION FAILURE
// ==========================================

function handleConnectionError(error) {

    connectionLost = true;

    if (currentScreen === "battle-screen") {

        $("turn-status").textContent =
            "Connection Interrupted";

        $("game-message").textContent =
            "Reconnecting to the server. " +
            "You may return to the main menu.";

        updateBattleControls();
    }

    if (currentScreen === "pvp-screen") {

        $("room-status").textContent =
            "Unable to reach the server. Reconnecting...";

        if (
            error.status === 404 ||
            error.status === 403
        ) {

            stopPolling();

            currentRoom = null;

            $("room-status").textContent =
                "Room unavailable. Create a new room.";
        }
    }
}

window.addEventListener("offline", () => {

    handleConnectionError(
        new Error("Internet connection lost.")
    );
});

window.addEventListener("online", () => {

    connectionLost = false;

    if (currentScreen === "battle-screen") {

        $("game-message").textContent =
            "Internet restored. Checking match status...";
    }
});


// ==========================================
// LEADERBOARDS
// ==========================================

$("leaderboard-btn").addEventListener("click", () => {

    runAction(async () => {

        const leaderboard = await api(
            "/api/leaderboard"
        );

        const body = $("leaderboard-body");

        body.replaceChildren();

        for (const entry of leaderboard) {

            const row = document.createElement("tr");

            for (const value of [
                entry.rank,
                entry.username,
                entry.wins
            ]) {

                const cell = document.createElement("td");

                cell.textContent = value;

                row.appendChild(cell);
            }

            if (entry.username === account.username) {

                row.style.background =
                    "#e9bd6925";
            }

            body.appendChild(row);
        }

        showScreen("leaderboard-screen");
    });
});


// ==========================================
// ACCOUNT DETAILS
// ==========================================

$("account-btn").addEventListener("click", () => {

    runAction(async () => {

        const result = await api("/api/account");

        updateAccount(result);

        const details = $("account-details");

        details.replaceChildren();

        const fields = [
            ["Username", account.username],
            ["Total Wins", account.wins],
            ["Total Losses", account.losses],
            ["Leaderboard Rank", "#" + account.rank],
            ["Currency", account.currency + " coins"],
            [
                "Starter Card Back",
                BACK_NAMES[account.starterBack]
            ],
            [
                "Equipped Card Back",
                BACK_NAMES[account.equippedBack]
            ],
            [
                "Owned Designs",
                account.inventory.length
            ]
        ];

        for (const [label, value] of fields) {

            const paragraph =
                document.createElement("p");

            const title =
                document.createElement("strong");

            title.textContent = label + ": ";

            paragraph.append(
                title,
                document.createTextNode(String(value))
            );

            details.appendChild(paragraph);
        }

        showScreen("account-screen");
    });
});


// ==========================================
// STORE
// ==========================================

async function renderStore() {

    const store = await api("/api/store");

    $("store-balance").textContent =
        "Available Coins: " + store.currency;

    const container = $("store-items");

    container.replaceChildren();

    for (const item of store.items) {

        const panel = document.createElement("div");

        panel.className = "item-card";

        const preview = createBackCard(item.id);

        const title = document.createElement("h3");

        title.textContent = item.name;

        const description =
            document.createElement("p");

        description.textContent = item.description;

        const price = document.createElement("p");

        price.textContent = item.price + " coins";

        const button = document.createElement("button");

        button.textContent =
            item.owned ? "Owned" : "Buy";

        button.disabled = item.owned;

        button.addEventListener("click", () => {

            runAction(async () => {

                if (store.currency < item.price) {

                    throw new Error(
                        "You do not have enough coins."
                    );
                }

                const result = await api(
                    "/api/store/buy",
                    "POST",
                    { itemId: item.id }
                );

                updateAccount(result.account);

                await renderStore();

                alert("Purchase successful!");
            });
        });

        panel.append(
            preview,
            title,
            description,
            price,
            button
        );

        container.appendChild(panel);
    }
}

$("store-btn").addEventListener("click", () => {

    runAction(async () => {

        await renderStore();

        showScreen("store-screen");
    });
});


// ==========================================
// INVENTORY
// ==========================================

async function renderInventory() {

    const data = await api("/api/inventory");

    const container = $("inventory-items");

    container.replaceChildren();

    for (const itemId of data.inventory) {

        const panel = document.createElement("div");

        panel.className = "item-card";

        const equipped =
            data.equippedBack === itemId;

        const isStarter =
            data.starterBack === itemId;

        if (equipped) {
            panel.classList.add("equipped");
        }

        const preview = createBackCard(itemId);

        const title = document.createElement("h3");

        title.textContent =
            BACK_NAMES[itemId] || itemId;

        const status = document.createElement("p");

        status.textContent =
            equipped ? "Currently Equipped" : "Owned";

        const button = document.createElement("button");

        if (equipped && isStarter) {

            button.textContent = "Default Design";
            button.disabled = true;

        } else {

            button.textContent =
                equipped ? "Unequip" : "Equip";
        }

        button.addEventListener("click", () => {

            runAction(async () => {

                const result = await api(
                    "/api/inventory/equip",
                    "POST",
                    { itemId }
                );

                updateAccount(result.account);

                await renderInventory();
            });
        });

        panel.append(
            preview,
            title,
            status,
            button
        );

        container.appendChild(panel);
    }
}

$("inventory-btn").addEventListener("click", () => {

    runAction(async () => {

        await renderInventory();

        showScreen("inventory-screen");
    });
});


// ==========================================
// INITIAL WEBSITE STARTUP
// ==========================================

loadRememberedUsername();

showScreen("login-screen");

console.log("UNO Arena is ready.");
