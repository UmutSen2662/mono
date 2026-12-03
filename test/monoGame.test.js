const test = require("node:test");
const assert = require("node:assert/strict");
const MonoGame = require("../src/models/MonoGame");
const roomManager = require("../src/models/RoomManager");
const { normalizeName } = require("../src/utils");
const { GAME_STATES } = require("../src/constants");

function makeGame(playerCount = 2) {
    const game = new MonoGame("room", "Test", "");

    for (let i = 0; i < playerCount; i++) {
        game.addPlayer("p" + i, "Player " + i, false);
    }
    game.players.forEach((p) => {
        p.ready = true;
    });

    return game;
}

function playingGame() {
    const game = makeGame(3);
    game.state = GAME_STATES.PLAYING;
    game.current_player = 0;
    game.discard = ["r90"];
    game.deck = ["b10", "g20", "y30", "r10", "g40", "b50", "r60", "y70"];
    game.players[0].hand = ["r10", "b20", "sc0"];
    game.players[1].hand = ["g30", "yp0"];
    game.players[2].hand = ["y40", "bs0"];
    return game;
}

test("stateFor hides opponents' hands and the draw pile", () => {
    const game = playingGame();

    const state = game.stateFor("p0");
    assert.equal(state.players[0].hand.length, 3);
    assert.equal(state.players[0].handTokens.length, 3);
    assert.equal(state.players[1].hand, undefined);
    assert.equal(state.players[1].handCount, 2);
    assert.equal(state.players[1].handTokens.length, 2);
    assert.equal(Object.hasOwn(state, "deck"), false);
    assert.equal(Object.hasOwn(state, "matchId"), false);
    assert.deepEqual(state.discard, ["r90"]);

    // The same physical card must keep the same opaque token for every viewer.
    const other = game.stateFor("p1");
    assert.equal(state.players[0].handTokens[0], other.players[0].handTokens[0]);
    assert.equal(other.players[0].hand, undefined);
    assert.equal(other.players[1].hand.length, 2);
});

test("card tokens are valid CSS identifiers and stable", () => {
    const game = playingGame();
    const state = game.stateFor("p0");
    const validIdent = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

    assert.match(state.discardToken, validIdent);
    assert.ok(state.deckTopTokens.length > 0);
    for (const token of state.deckTopTokens) assert.match(token, validIdent);
    for (const player of state.players) {
        for (const token of player.handTokens) assert.match(token, validIdent);
    }

    const other = game.stateFor("p1");
    assert.deepEqual(state.deckTopTokens, other.deckTopTokens);
});

test("wild draw four color pick does not make every +2 playable", () => {
    const game = playingGame();

    assert.equal(game._isPlayable("sp0r", "bp0"), false);
    assert.equal(game._isPlayable("sp0r", "r50"), true);
    assert.equal(game._isPlayable("sp0r", "b50"), false);
    assert.equal(game._isPlayable("sc0b", "b50"), true);
    assert.equal(game._isPlayable("sc0b", "r50"), false);
});

test("stacking states only accept matching draw cards", () => {
    const game = playingGame();

    game.state = "p2";
    assert.equal(game._isPlayable("r90", "gp0"), true);
    assert.equal(game._isPlayable("r90", "gs0"), false);
    assert.equal(game._isPlayable("r90", "sp0"), false);

    game.state = "p4";
    assert.equal(game._isPlayable("r90", "sp0"), true);
    assert.equal(game._isPlayable("r90", "gp0"), false);
});

test("wild cards require a color pick before the same player can act again", () => {
    const game = playingGame();
    game.players[0].hand = ["sc0", "r10"];

    const result = game.playCard("p0", "sc0");
    assert.equal(result.played, true);
    assert.equal(game.awaiting_color, true);
    assert.equal(game.playCard("p0", "r10"), false);

    game.drawCard("p0");
    assert.equal(game.players[0].hand.length, 1);

    assert.equal(game.pickColor("p0", "z"), false);
    assert.equal(game.awaiting_color, true);

    assert.equal(game.pickColor("p0", "g"), true);
    assert.equal(game.awaiting_color, false);
    assert.equal(game.discard.at(-1), "sc0g");
    assert.equal(game.current_player, 1);
});

test("wild draw four applies the penalty and the next player can stack", () => {
    const game = playingGame();
    game.players[0].hand = ["sp0", "r10"];

    game.playCard("p0", "sp0");
    assert.equal(game.state, "p4");
    assert.equal(game.plus, 4);
    assert.equal(game.awaiting_color, true);
    assert.equal(game.pickColor("p0", "b"), true);
    assert.equal(game.current_player, 1);

    const before = game.players[1].hand.length;
    game.drawCard("p1");
    assert.equal(game.players[1].hand.length, before + 4);
    assert.equal(game.plus, 1);
    assert.equal(game.state, GAME_STATES.PLAYING);
});

test("playCard rejects out-of-turn, missing, and illegal cards", () => {
    const game = playingGame();

    assert.equal(game.playCard("p1", "g30"), false); // not their turn
    assert.equal(game.playCard("p0", "g30"), false); // not in their hand

    game.players[0].hand = ["b20"];
    assert.equal(game.playCard("p0", "b20"), false); // blue 2 on red 9
});

test("a player cannot draw twice in the same turn", () => {
    const game = playingGame();
    game.players[0].hand = [];
    game.discard = ["r90"];
    game.deck = ["b20", "r10"];

    assert.equal(game.drawCard("p0"), true);
    assert.equal(game.current_player, 0); // the drawn red 1 is playable
    assert.equal(game.drawCard("p0"), false);
    assert.equal(game.players[0].hand.length, 1);
});

test("a reverse acts like a skip in a two-player game", () => {
    const game = makeGame(2);
    game.state = GAME_STATES.PLAYING;
    game.current_player = 0;
    game.discard = ["r90"];
    game.players[0].hand = ["rr0", "b20"];

    assert.equal(game.playCard("p0", "rr0").played, true);
    assert.equal(game.current_player, 0);
    assert.equal(game.reversed, true);
});

test("winning increments the score once", () => {
    const game = playingGame();
    game.players[0].hand = ["r10"];

    const result = game.playCard("p0", "r10");
    assert.equal(result.winner.id, "p0");
    assert.equal(game.players[0].score, 1);
});

test("bots cannot exceed four seats or join a running game", () => {
    const game = makeGame(1);

    for (let i = 0; i < 10; i++) game.addBot();
    assert.equal(game.players.length, 4);
    assert.equal(game.addBot(), false);

    game.state = GAME_STATES.PLAYING;
    assert.equal(game.addBot(), false);
});

test("removing an unknown player does not reset a running game", () => {
    const game = playingGame();
    game.state = "p2";
    game.plus = 2;

    assert.equal(game.removePlayer("missing"), false);
    assert.equal(game.state, "p2");
    assert.equal(game.plus, 2);
});

test("removing a real player aborts the round", () => {
    const game = playingGame();
    game.state = "p2";

    assert.equal(game.removePlayer("p1"), true);
    assert.equal(game.state, GAME_STATES.LOBBY);
    assert.equal(game.players.length, 2);
});

test("starting a game deals seven cards and opens on a number card", () => {
    const game = makeGame(3);

    assert.equal(game.tryStartGame(), true);
    assert.equal(game.state, "s");
    assert.equal(
        game.players.every((p) => p.hand.length === 7),
        true,
    );
    assert.match(game.discard.at(-1)[1], /[0-9]/);
    assert.equal(game.awaiting_color, false);
    assert.ok(game.deck.length > 80);
});

test("room passwords are hashed and checked", () => {
    const game = new MonoGame("room", "Test", "secret");
    assert.equal(game.checkPassword("nope"), false);
    assert.equal(game.checkPassword("secret"), true);

    const open = new MonoGame("room2", "Test", "");
    assert.equal(open.checkPassword(""), true);
    assert.equal(open.checkPassword("x"), false);
});

test("display names are trimmed, control-character free, and length-limited", () => {
    assert.equal(normalizeName("  Alice  "), "Alice");
    assert.equal(normalizeName("<b>Alice</b>"), "<b>Alice</b>");
    assert.equal(normalizeName("a".repeat(50)).length, 20);
    assert.equal(normalizeName("   ", "Guest"), "Guest");
    assert.equal(normalizeName("a\u0000b"), "ab");
});

test("cleanup keeps fresh empty rooms and removes stale ones", () => {
    const freshId = "a".repeat(32);
    const staleId = "b".repeat(32);

    assert.ok(roomManager.createRoom(freshId, "Fresh", ""));
    const stale = roomManager.createRoom(staleId, "Stale", "");
    stale.createdAt = Date.now() - 61_000;

    roomManager.cleanup();

    assert.ok(roomManager.getRoom(freshId));
    assert.equal(roomManager.getRoom(staleId), undefined);

    roomManager.removeRoom(freshId);
});

test("a bot takes over a pending wild color pick", () => {
    const game = playingGame();
    game.players[0] = { ...game.players[0], bot: true, hand: ["r10"] };
    game.discard = ["sc0"];
    game.awaiting_color = true;

    const result = game.executeBotLogic();
    assert.equal(result.played, true);
    assert.equal(game.awaiting_color, false);
    assert.equal(game.discard.at(-1).length, 4);
    assert.equal(game.current_player, 1);
});
