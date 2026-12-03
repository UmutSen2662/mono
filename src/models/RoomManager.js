const { generateRoomName } = require("../utils");
const { MAX_ROOMS } = require("../constants");
const MonoGame = require("./MonoGame");

class RoomManager {
    constructor() {
        // Null prototype so ids like "__proto__" can never resolve to Object.prototype.
        this.rooms = Object.create(null);
    }

    createRoom(id, name, password) {
        if (!name) name = generateRoomName();
        if (Object.keys(this.rooms).length >= MAX_ROOMS) return null;

        const newRoom = new MonoGame(id, name, password);
        this.rooms[id] = newRoom;
        return newRoom;
    }

    getRoom(id) {
        return this.rooms[id];
    }

    removeRoom(id) {
        const room = this.rooms[id];
        if (room && room.botTimer) clearTimeout(room.botTimer);
        delete this.rooms[id];
    }

    getAllRooms() {
        return Object.values(this.rooms);
    }

    cleanup() {
        const now = Date.now();
        for (const [id, room] of Object.entries(this.rooms)) {
            // Keep just-created rooms alive while the creator's socket connects.
            if (room.players.length === 0 && now - room.createdAt > 60_000) this.removeRoom(id);
        }
    }
}

module.exports = new RoomManager();
