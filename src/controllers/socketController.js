const { GAME_STATES } = require("../constants");
const { normalizeName } = require("../utils");
const roomManager = require("../models/RoomManager");

// Emit a per-viewer room snapshot. This is the boundary that keeps hidden
// information on the server: every socket gets its own serialized state.
function emitState(io, room, event, extra = {}, excludeSocketId = null) {
    const socketIds = io.sockets.adapter.rooms.get(room.id);
    if (!socketIds) return;

    for (const socketId of socketIds) {
        if (socketId === excludeSocketId) continue;

        const socket = io.sockets.sockets.get(socketId);
        if (!socket) continue;

        const playerId = socket.request.session?.userId;
        socket.emit(event, { room: room.stateFor(playerId), ...extra });
    }
}

function hasOtherSocket(io, roomId, playerId, excludeSocketId) {
    const socketIds = io.sockets.adapter.rooms.get(roomId);
    if (!socketIds) return false;

    for (const socketId of socketIds) {
        if (socketId === excludeSocketId) continue;

        const socket = io.sockets.sockets.get(socketId);
        if (socket?.request.session?.userId === playerId) return true;
    }

    return false;
}

function resyncPlayer(socket, room, playerId) {
    socket.emit("room_update", { room: room.stateFor(playerId), delay: 0 });
}

function updateRoom(io, roomId, delay = 0, nextBotDelay = null) {
    const room = roomManager.getRoom(roomId);
    if (!room) return;

    emitState(io, room, "room_update", { delay });
    playBots(io, roomId, nextBotDelay);
}

function handleWin(io, room, winner) {
    emitState(io, room, "room_update", { delay: 0, winnerId: winner.id });

    setTimeout(() => {
        const freshRoom = roomManager.getRoom(room.id);
        if (!freshRoom) return;

        freshRoom.resetToLobby();
        emitState(io, freshRoom, "room_update", { delay: 0 });
        io.to("lobby").emit("rooms_changed");
    }, 1000);
}

function playBots(io, roomId, customDelay = null) {
    const room = roomManager.getRoom(roomId);
    if (!room) return;

    // Cancel any previous bot turn for this room before deciding on the next one.
    if (room.botTimer) {
        clearTimeout(room.botTimer);
        room.botTimer = null;
    }

    if (room.state === GAME_STATES.LOBBY) return;
    if (room.current_player >= room.players.length) return;

    const current = room.players[room.current_player];
    if (!current || !current.bot) return;

    let timerDuration;
    if (customDelay !== null) {
        // Use the "Fast Pass" override (e.g. 400ms after drawing)
        timerDuration = customDelay;
    } else {
        const handSize = Math.max(1, current.hand.length);
        const baseDelay = 500;
        const scalingDelay = Math.log(handSize) * 360;
        const randomVariation = Math.random() * 240;

        timerDuration = Math.floor(baseDelay + scalingDelay + randomVariation);
    }

    const botMove = room.getBotMove();
    if (!botMove) return;

    const currentMatchId = botMove.matchId;

    room.botTimer = setTimeout(() => {
        const freshRoom = roomManager.getRoom(roomId);
        if (!freshRoom) return;

        freshRoom.botTimer = null;
        if (freshRoom.state === GAME_STATES.LOBBY) return;
        if (freshRoom.matchId !== currentMatchId) return;

        // Execute logic
        const result = freshRoom.executeBotLogic();

        if (result && result.winner) {
            handleWin(io, freshRoom, result.winner);
            return;
        }

        // Fast Pass Check
        let nextDelay = null;
        if (result && result.keepTurn) {
            nextDelay = 400;
        }

        // Pass the calculated delay to the next update
        updateRoom(io, roomId, 0, nextDelay);
    }, timerDuration);
}

module.exports = (io) => {
    io.on("connection", (socket) => {
        socket.join("lobby");
        socket.on("join_lobby", () => socket.join("lobby"));

        const session = socket.request.session || {};
        const playerId = session.userId;
        const roomId = session.roomId;
        const page = socket.handshake.auth?.page;

        // Only room tabs may join or reclaim a seat. Home-page sockets stay in
        // the lobby, so leaving a room actually hands the seat to a bot.
        if (page !== "room" || !roomId) return;

        const room = roomManager.getRoom(roomId);
        if (!room) return;

        socket.join(roomId);

        const currentRoom = () => roomManager.getRoom(roomId);
        const playerInRoom = (targetRoom) => targetRoom.players.some((p) => p.id === playerId);
        const playerName = normalizeName(session.name, "Guest");

        const existingPlayer = room.players.find((p) => p.id === playerId);
        if (!existingPlayer) {
            if (room.addPlayer(playerId, playerName, false)) {
                updateRoom(io, roomId);
                io.to("lobby").emit("rooms_changed");
            }
        } else {
            existingPlayer.name = playerName;
            existingPlayer.bot = false; // Reclaimed by human
            socket.emit("reconnect", { room: room.stateFor(playerId), delay: 0 });
            emitState(io, room, "room_update", { delay: 0 });
            playBots(io, roomId);
        }

        // --- Disconnect ---
        socket.on("disconnect", () => {
            const freshRoom = currentRoom();
            if (!freshRoom) return;

            const player = freshRoom.players.find((p) => p.id === playerId);

            // Another tab is still connected as this player; keep the seat human.
            if (player && hasOtherSocket(io, roomId, playerId, socket.id)) return;

            if (player) {
                // Mark as bot temporarily
                player.bot = true;
                player.name = "AI Replaced";
            }

            // If everyone is gone/bot, delete room
            const humans = freshRoom.players.filter((p) => !p.bot).length;
            if (humans === 0) {
                roomManager.removeRoom(roomId);
            } else if (freshRoom.state === GAME_STATES.LOBBY) {
                freshRoom.removePlayer(playerId);
                updateRoom(io, roomId);
            } else {
                updateRoom(io, roomId);
            }

            io.to("lobby").emit("rooms_changed");
        });

        // --- Game Events ---
        socket.on("player_ready", () => {
            const freshRoom = currentRoom();
            if (!freshRoom || !playerInRoom(freshRoom) || freshRoom.state !== GAME_STATES.LOBBY) return;

            freshRoom.setReady(playerId, true);
            freshRoom.tryStartGame();
            updateRoom(io, roomId);
            io.to("lobby").emit("rooms_changed");
        });

        socket.on("draw_card", () => {
            const freshRoom = currentRoom();
            if (!freshRoom || !playerInRoom(freshRoom)) return;

            if (freshRoom.drawCard(playerId)) {
                updateRoom(io, roomId);
            } else {
                resyncPlayer(socket, freshRoom, playerId);
            }
        });

        socket.on("play_card", (card) => {
            const freshRoom = currentRoom();
            if (!freshRoom || !playerInRoom(freshRoom)) return;

            const result = freshRoom.playCard(playerId, card);
            if (result && result.winner) {
                handleWin(io, freshRoom, result.winner);
            } else if (result) {
                updateRoom(io, roomId);
            } else {
                resyncPlayer(socket, freshRoom, playerId);
            }
        });

        socket.on("color_picker", (color) => {
            const freshRoom = currentRoom();
            if (!freshRoom || !playerInRoom(freshRoom)) return;

            if (freshRoom.pickColor(playerId, color)) {
                updateRoom(io, roomId);
            } else {
                resyncPlayer(socket, freshRoom, playerId);
            }
        });

        socket.on("add_bot", () => {
            const freshRoom = currentRoom();
            if (!freshRoom || freshRoom.state !== GAME_STATES.LOBBY) return;

            const me = freshRoom.players.find((p) => p.id === playerId);
            if (!me || me.bot) return;

            if (freshRoom.addBot()) {
                updateRoom(io, roomId);
                io.to("lobby").emit("rooms_changed");
            }
        });

        socket.on("remove_bot", (botId) => {
            const freshRoom = currentRoom();
            if (!freshRoom || freshRoom.state !== GAME_STATES.LOBBY) return;

            const me = freshRoom.players.find((p) => p.id === playerId);
            if (!me || me.bot) return;
            if (typeof botId !== "string") return;

            const target = freshRoom.players.find((p) => p.id === botId);
            if (!target || !target.bot) return;

            freshRoom.removePlayer(botId);
            updateRoom(io, roomId);
            io.to("lobby").emit("rooms_changed");
        });
    });
};
