const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { io: ioClient } = require("socket.io-client");

const ROOT = path.join(__dirname, "..");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getFreePort() {
    return new Promise((resolve, reject) => {
        const probe = net.createServer();
        probe.once("error", reject);
        probe.listen(0, "127.0.0.1", () => {
            const { port } = probe.address();
            probe.close(() => resolve(port));
        });
    });
}

function cookieFrom(response) {
    const values =
        typeof response.headers.getSetCookie === "function"
            ? response.headers.getSetCookie()
            : [response.headers.get("set-cookie")];

    return values
        .filter(Boolean)
        .map((value) => value.split(";")[0])
        .join("; ");
}

async function postJson(url, body, cookie) {
    const response = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(cookie ? { Cookie: cookie } : {}),
        },
        body: JSON.stringify(body),
    });

    const data = await response.json();
    return { response, data, cookie: cookieFrom(response) || cookie };
}

async function waitForServer(baseUrl, timeoutMs = 8000) {
    const started = Date.now();

    while (Date.now() - started < timeoutMs) {
        try {
            const response = await fetch(baseUrl);
            if (response.ok) return;
        } catch {
            // not listening yet
        }
        await delay(100);
    }

    throw new Error("server did not start in time");
}

function nextEvent(socket, event, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.off(event, onEvent);
            reject(new Error("timed out waiting for " + event));
        }, timeoutMs);

        function onEvent(...args) {
            clearTimeout(timer);
            resolve(args);
        }

        socket.once(event, onEvent);
    });
}

function nextUpdate(socket, predicate, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("timed out waiting for room_update"));
        }, timeoutMs);

        function cleanup() {
            clearTimeout(timer);
            socket.off("room_update", onUpdate);
            socket.off("connect_error", onError);
        }

        function onUpdate(data) {
            if (!predicate(data)) return;
            cleanup();
            resolve(data);
        }

        function onError(error) {
            cleanup();
            reject(error);
        }

        socket.on("room_update", onUpdate);
        socket.once("connect_error", onError);
    });
}

function assertPrivateView(update) {
    const { room } = update;

    assert.equal(Object.hasOwn(room, "deck"), false);
    assert.equal(Object.hasOwn(room, "matchId"), false);
    assert.ok(Array.isArray(room.discard));
    assert.ok(Array.isArray(room.deckTopTokens));
    for (const token of room.deckTopTokens) assert.match(token, /^[a-zA-Z][a-zA-Z0-9_-]*$/);

    const withHand = room.players.filter((player) => Array.isArray(player.hand));
    assert.equal(withHand.length, 1);
    assert.equal(withHand[0].hand.length, 7);
    assert.equal(withHand[0].handTokens.length, 7);

    for (const player of room.players) {
        assert.equal(player.handTokens.length, player.handCount);
        if (player !== withHand[0]) assert.equal(player.hand, undefined);
    }
}

test("each player receives only their own hand and no draw pile", { timeout: 25000 }, async (t) => {
    const port = await getFreePort();
    const baseUrl = "http://127.0.0.1:" + port;
    const sockets = [];
    let serverOutput = "";

    const child = spawn(process.execPath, ["server.js"], {
        cwd: ROOT,
        env: {
            ...process.env,
            PORT: String(port),
            SESSION_SECRET: "test-secret",
            NODE_ENV: "test",
            COOKIE_SECURE: "false",
        },
        stdio: ["ignore", "pipe", "pipe"],
    });

    child.stdout.on("data", (chunk) => {
        serverOutput += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
        serverOutput += chunk.toString();
    });

    t.after(async () => {
        sockets.forEach((socket) => socket.close());
        if (child.exitCode === null) {
            child.kill("SIGTERM");
            await new Promise((resolve) => {
                const timer = setTimeout(resolve, 2000);
                child.once("exit", () => {
                    clearTimeout(timer);
                    resolve();
                });
            });
        }
    });

    try {
        await waitForServer(baseUrl);

        const created = await postJson(baseUrl + "/create_room", { name: "Privacy test", password: "" });
        assert.equal(created.response.status, 200, serverOutput);
        const roomId = created.data.redirect.split("/").pop();

        const joined = await postJson(baseUrl + "/join_room", { roomId, password: "" });
        assert.equal(joined.response.status, 200, serverOutput);

        const socketA = ioClient(baseUrl, {
            auth: { page: "room" },
            extraHeaders: { Cookie: created.cookie },
            transports: ["websocket"],
        });
        const socketB = ioClient(baseUrl, {
            auth: { page: "room" },
            extraHeaders: { Cookie: joined.cookie },
            transports: ["websocket"],
        });
        sockets.push(socketA, socketB);

        await Promise.all([
            nextUpdate(socketA, (data) => data.room.players.length === 2),
            nextUpdate(socketB, (data) => data.room.players.length === 2),
        ]);

        const startA = nextUpdate(socketA, (data) => data.room.state === "s");
        const startB = nextUpdate(socketB, (data) => data.room.state === "s");
        socketA.emit("player_ready");
        socketB.emit("player_ready");

        const [stateA, stateB] = await Promise.all([startA, startB]);
        assertPrivateView(stateA);
        assertPrivateView(stateB);

        // A malicious remove_bot call must not be able to reset a running game.
        const playerAId = stateA.room.players.find((player) => Array.isArray(player.hand)).id;
        let resetSeen = false;
        const onUpdate = (data) => {
            if (data.room.state === "l") resetSeen = true;
        };
        socketA.on("room_update", onUpdate);
        socketB.emit("remove_bot", playerAId);
        socketB.emit("remove_bot", "not-a-real-player");
        await delay(400);
        socketA.off("room_update", onUpdate);
        assert.equal(resetSeen, false, "remove_bot must not reset a running game");

        // A home-page socket for the same session must not rejoin the room.
        const lobbySocket = ioClient(baseUrl, {
            auth: { page: "lobby" },
            extraHeaders: { Cookie: created.cookie },
            transports: ["websocket"],
        });
        sockets.push(lobbySocket);

        let lobbyRoomUpdates = 0;
        lobbySocket.on("room_update", () => {
            lobbyRoomUpdates++;
        });

        if (!lobbySocket.connected) await nextEvent(lobbySocket, "connect");
        await delay(600);
        assert.equal(lobbyRoomUpdates, 0);

        // The lobby subscription still receives room-list invalidation events.
        const roomsChanged = nextEvent(lobbySocket, "rooms_changed");
        await postJson(baseUrl + "/create_room", { name: "Lobby event", password: "" });
        await roomsChanged;
    } catch (error) {
        if (serverOutput) error.message += "\n\nServer output:\n" + serverOutput;
        throw error;
    }
});
