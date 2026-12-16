// ==========================================
// UNO ARENA - GAME ENGINE
// ==========================================

const COLORS = ["red", "yellow", "green", "blue"];

// ==========================================
// CREATE DECK
// ==========================================

function createDeck() {
    const deck = [];
    let id = 0;

    function addCard(color, value) {
        deck.push({
            id: id++,
            color: color,
            value: value
        });
    }

    for (const color of COLORS) {
        addCard(color, "0");

        for (let number = 1; number <= 9; number++) {
            addCard(color, String(number));
            addCard(color, String(number));
        }

        for (const action of ["Skip", "Reverse", "+2"]) {
            addCard(color, action);
            addCard(color, action);
        }
    }

    for (let i = 0; i < 4; i++) {
        addCard("wild", "Wild");
        addCard("wild", "+4");
    }

    return shuffle(deck);
}


// ==========================================
// SHUFFLE DECK
// ==========================================

function shuffle(cards) {
    for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));

        [cards[i], cards[j]] = [cards[j], cards[i]];
    }

    return cards;
}


// ==========================================
// START NEW GAME
// ==========================================

function createGame(playerOne, playerTwo, mode) {
    const deck = createDeck();

    const game = {
        mode: mode,
        players: [playerOne, playerTwo],
        hands: [[], []],
        deck: deck,
        discard: [],
        currentColor: null,
        turn: 0,
        direction: 1,
        status: "playing",
        winner: null,
        loser: null,
        drawnCard: null,
        unoDeclared: [false, false],
        unoPending: null,
        message: "The game has started!",
        revision: 0,
        lastAction: {
            type: "deal"
        }
    };

    // Deal seven cards to each player.

    for (let i = 0; i < 7; i++) {
        game.hands[0].push(game.deck.pop());
        game.hands[1].push(game.deck.pop());
    }

    // Begin with a number card.

    let firstCardIndex = game.deck.findIndex(
        card => card.color !== "wild" &&
                !isNaN(Number(card.value))
    );

    const firstCard = game.deck.splice(firstCardIndex, 1)[0];

    game.discard.push(firstCard);
    game.currentColor = firstCard.color;

    return game;
}


// ==========================================
// BASIC GAME HELPERS
// ==========================================

function topCard(game) {
    return game.discard[game.discard.length - 1];
}

function otherPlayer(playerIndex) {
    return 1 - playerIndex;
}

function findPlayer(game, username) {
    return game.players.indexOf(username);
}

function setAction(game, type, playerIndex, card) {
    game.revision++;

    game.lastAction = {
        type: type,
        player: playerIndex,
        card: card || null
    };
}


// ==========================================
// CHECK LEGAL CARD
// ==========================================

function canPlay(game, card, playerIndex) {
    if (!card || game.status !== "playing") {
        return false;
    }

    if (game.turn !== playerIndex) {
        return false;
    }

    // After drawing, only the newly drawn card
    // can be played during that turn.

    if (
        game.drawnCard !== null &&
        game.drawnCard !== card.id
    ) {
        return false;
    }

    const current = topCard(game);

    if (card.color === "wild") {
        return true;
    }

    return (
        card.color === game.currentColor ||
        card.value === current.value
    );
}

function getPlayableCards(game, playerIndex) {
    return game.hands[playerIndex].filter(
        card => canPlay(game, card, playerIndex)
    );
}


// ==========================================
// RECYCLE DISCARD PILE
// ==========================================

function recycleDeck(game) {
    if (game.deck.length > 0) {
        return;
    }

    if (game.discard.length <= 1) {
        return;
    }

    // Preserve the current top card.

    const current = game.discard.pop();

    game.deck = shuffle(game.discard);

    game.discard = [current];
}


// ==========================================
// DRAW CARDS
// ==========================================

function takeCards(game, playerIndex, amount) {
    const drawn = [];

    for (let i = 0; i < amount; i++) {
        recycleDeck(game);

        if (game.deck.length === 0) {
            break;
        }

        const card = game.deck.pop();

        game.hands[playerIndex].push(card);
        drawn.push(card);
    }

    if (game.hands[playerIndex].length !== 1) {
        game.unoDeclared[playerIndex] = false;

        if (game.unoPending === playerIndex) {
            game.unoPending = null;
        }
    }

    return drawn;
}


// ==========================================
// END GAME
// ==========================================

function finishGame(game, winnerIndex, reason) {
    game.status = "finished";

    game.winner = game.players[winnerIndex];

    game.loser = game.players[otherPlayer(winnerIndex)];

    game.drawnCard = null;
    game.unoPending = null;

    game.message = reason ||
        game.winner + " wins the game!";

    setAction(game, "finish", winnerIndex);

    return game;
}


// ==========================================
// PLAY A CARD
// ==========================================

function playCard(game, playerIndex, cardId, chosenColor) {
    if (game.status !== "playing") {
        throw new Error("This game has ended.");
    }

    if (game.turn !== playerIndex) {
        throw new Error("It is not your turn.");
    }

    const hand = game.hands[playerIndex];

    const cardIndex = hand.findIndex(
        card => card.id === Number(cardId)
    );

    if (cardIndex === -1) {
        throw new Error("Card not found.");
    }

    const card = hand[cardIndex];

    if (!canPlay(game, card, playerIndex)) {
        throw new Error(
            "This card does not match the current color or value."
        );
    }

    if (
        card.color === "wild" &&
        !COLORS.includes(chosenColor)
    ) {
        throw new Error("Choose a valid color.");
    }

    // The previous opportunity to catch UNO
    // expires when another card is played.

    game.unoPending = null;

    hand.splice(cardIndex, 1);

    game.discard.push(card);

    game.currentColor = card.color === "wild"
        ? chosenColor
        : card.color;

    game.drawnCard = null;

    const opponent = otherPlayer(playerIndex);

    let nextTurn = opponent;

    let message =
        game.players[playerIndex] +
        " played " +
        card.value + ".";

    // Apply action card effects.

    switch (card.value) {

        case "Skip":
            nextTurn = playerIndex;
            message += " Opponent skipped!";
            break;

        case "Reverse":
            game.direction *= -1;

            // Reverse acts as Skip in a two-player game.
            nextTurn = playerIndex;
            message += " Direction reversed!";
            break;

        case "+2":
            takeCards(game, opponent, 2);
            nextTurn = playerIndex;
            message += " Opponent draws two cards!";
            break;

        case "+4":
            takeCards(game, opponent, 4);
            nextTurn = playerIndex;
            message += " Opponent draws four cards!";
            break;

        case "Wild":
            message += " Color changed to " +
                chosenColor + ".";
            break;
    }

    // Check if the player has won.

    if (hand.length === 0) {
        finishGame(
            game,
            playerIndex,
            game.players[playerIndex] + " wins!"
        );

        game.lastAction = {
            type: "play",
            player: playerIndex,
            card: card
        };

        return game;
    }

    // Track the UNO declaration requirement.

    if (hand.length === 1) {
        game.unoDeclared[playerIndex] = false;
        game.unoPending = playerIndex;

        message += " One card remaining!";
    } else {
        game.unoDeclared[playerIndex] = false;
    }

    game.turn = nextTurn;
    game.message = message;

    setAction(game, "play", playerIndex, card);

    return game;
}


// ==========================================
// PLAYER DRAWS ONE CARD
// ==========================================

function drawCard(game, playerIndex) {
    if (game.status !== "playing") {
        throw new Error("This game has ended.");
    }

    if (game.turn !== playerIndex) {
        throw new Error("It is not your turn.");
    }

    if (game.drawnCard !== null) {
        throw new Error("You already drew a card.");
    }

    if (getPlayableCards(game, playerIndex).length > 0) {
        throw new Error("You have a playable card.");
    }

    game.unoPending = null;

    const drawn = takeCards(game, playerIndex, 1);

    if (drawn.length === 0) {
        game.turn = otherPlayer(playerIndex);
        game.drawnCard = null;

        game.message = "No cards available to draw.";

        setAction(game, "pass", playerIndex);

        return game;
    }

    const card = drawn[0];

    game.drawnCard = card.id;

    game.message =
        game.players[playerIndex] + " drew a card.";

    setAction(game, "draw", playerIndex, card);

    // Automatically end the turn when the
    // newly drawn card cannot be played.

    if (!canPlay(game, card, playerIndex)) {
        game.turn = otherPlayer(playerIndex);
        game.drawnCard = null;
    }

    return game;
}


// ==========================================
// PASS AFTER DRAWING
// ==========================================

function passTurn(game, playerIndex) {
    if (game.status !== "playing") {
        throw new Error("This game has ended.");
    }

    if (game.turn !== playerIndex) {
        throw new Error("It is not your turn.");
    }

    if (game.drawnCard === null) {
        throw new Error("Draw a card before passing.");
    }

    game.drawnCard = null;
    game.unoPending = null;
    game.turn = otherPlayer(playerIndex);

    game.message =
        game.players[playerIndex] + " passed.";

    setAction(game, "pass", playerIndex);

    return game;
}


// ==========================================
// DECLARE UNO
// ==========================================

function declareUno(game, playerIndex) {
    if (game.status !== "playing") {
        throw new Error("This game has ended.");
    }

    if (game.hands[playerIndex].length !== 1) {
        throw new Error(
            "You must have exactly one card to declare UNO."
        );
    }

    game.unoDeclared[playerIndex] = true;

    if (game.unoPending === playerIndex) {
        game.unoPending = null;
    }

    game.message =
        game.players[playerIndex] + " declared UNO!";

    setAction(game, "uno", playerIndex);

    return game;
}


// ==========================================
// CATCH OPPONENT WITHOUT UNO
// ==========================================

function catchUno(game, playerIndex) {
    if (game.status !== "playing") {
        throw new Error("This game has ended.");
    }

    const opponent = otherPlayer(playerIndex);

    if (
        game.hands[opponent].length !== 1 ||
        game.unoDeclared[opponent] ||
        game.unoPending !== opponent
    ) {
        throw new Error(
            "Your opponent cannot be caught right now."
        );
    }

    takeCards(game, opponent, 2);

    game.unoPending = null;

    game.message =
        game.players[playerIndex] +
        " caught their opponent! Two-card penalty.";

    setAction(game, "catch", playerIndex);

    return game;
}


// ==========================================
// COMPUTER OPPONENT
// ==========================================

function chooseComputerColor(hand) {
    const counts = {
        red: 0,
        yellow: 0,
        green: 0,
        blue: 0
    };

    for (const card of hand) {
        if (COLORS.includes(card.color)) {
            counts[card.color]++;
        }
    }

    return COLORS.reduce((best, color) => {
        return counts[color] > counts[best]
            ? color
            : best;
    });
}

function computerTurn(game) {
    const computer = 1;

    if (
        game.status !== "playing" ||
        game.turn !== computer
    ) {
        return game;
    }

    // Occasionally catch a player who forgot UNO.

    if (
        game.unoPending === 0 &&
        game.hands[0].length === 1 &&
        !game.unoDeclared[0]
    ) {
        catchUno(game, computer);
    }

    const playable = getPlayableCards(game, computer);

    if (playable.length > 0) {
        const card = playable[
            Math.floor(Math.random() * playable.length)
        ];

        const chosenColor = card.color === "wild"
            ? chooseComputerColor(game.hands[computer])
            : null;

        playCard(game, computer, card.id, chosenColor);

    } else if (game.drawnCard !== null) {

        passTurn(game, computer);

    } else {

        drawCard(game, computer);
    }

    // Computer usually remembers to declare UNO.

    if (
        game.status === "playing" &&
        game.hands[computer].length === 1 &&
        !game.unoDeclared[computer]
    ) {
        if (Math.random() < 0.85) {
            declareUno(game, computer);
        }
    }

    return game;
}


// ==========================================
// FORFEIT
// ==========================================

function forfeitGame(game, playerIndex) {
    if (game.status !== "playing") {
        throw new Error("This game has already ended.");
    }

    return finishGame(
        game,
        otherPlayer(playerIndex),
        game.players[playerIndex] + " forfeited."
    );
}


// ==========================================
// INTERNET DISCONNECTION
// ==========================================

function disruptGame(game) {
    if (game.status !== "playing") {
        return game;
    }

    game.status = "disrupted";
    game.winner = null;
    game.loser = null;
    game.drawnCard = null;
    game.unoPending = null;

    game.message =
        "Connection lost. This match will not count.";

    setAction(game, "disconnect", null);

    return game;
}


// ==========================================
// SAFE GAME STATE FOR FRONTEND
// ==========================================

// Never reveal the opponent's cards or the
// contents of the draw pile to the browser.

function getGameView(game, username) {
    const playerIndex = findPlayer(game, username);

    if (playerIndex === -1) {
        throw new Error("You are not in this game.");
    }

    const opponent = otherPlayer(playerIndex);

    const lastAction = {
        ...game.lastAction
    };

    // Hide cards drawn by the opponent.

    if (
        lastAction.type === "draw" &&
        lastAction.player !== playerIndex
    ) {
        lastAction.card = null;
    }

    return {
        mode: game.mode,

        username: username,

        opponent: game.players[opponent],

        playerIndex: playerIndex,

        hand: game.hands[playerIndex],

        opponentCount: game.hands[opponent].length,

        discard: topCard(game),

        deckCount: game.deck.length,

        currentColor: game.currentColor,

        direction: game.direction,

        yourTurn:
            game.turn === playerIndex &&
            game.status === "playing",

        playableCards: getPlayableCards(
            game,
            playerIndex
        ).map(card => card.id),

        canDraw:
            game.status === "playing" &&
            game.turn === playerIndex &&
            game.drawnCard === null &&
            getPlayableCards(game, playerIndex).length === 0,

        canPass:
            game.status === "playing" &&
            game.turn === playerIndex &&
            game.drawnCard !== null,

        canUno:
            game.status === "playing" &&
            game.hands[playerIndex].length === 1 &&
            !game.unoDeclared[playerIndex],

        canCatch:
            game.status === "playing" &&
            game.unoPending === opponent &&
            !game.unoDeclared[opponent] &&
            game.hands[opponent].length === 1,

        status: game.status,

        winner: game.winner,

        loser: game.loser,

        message: game.message,

        revision: game.revision,

        lastAction: lastAction
    };
}


// ==========================================
// EXPORT FUNCTIONS FOR SERVER.JS
// ==========================================

module.exports = {
    COLORS,
    createDeck,
    shuffle,
    createGame,
    canPlay,
    getPlayableCards,
    playCard,
    drawCard,
    passTurn,
    declareUno,
    catchUno,
    computerTurn,
    forfeitGame,
    disruptGame,
    getGameView,
    findPlayer
};
