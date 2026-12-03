const express = require("express");
const router = express.Router();
const { randomUUID } = require("node:crypto");
const {
    CARDS,
    GAME_STATES,
    MAX_PLAYERS,
    MAX_NAME_LENGTH,
    MAX_ROOM_NAME_LENGTH,
    MAX_PASSWORD_LENGTH,
} = require("./constants");
const { generateRoomName, normalizeName, rateLimit } = require("./utils");
const roomManager = require("./models/RoomManager");

const ROOM_ID_RE = /^[a-f0-9]{32}$/;

const createRoomLimiter = rateLimit({ windowMs: 60_000, max: 20 });
const joinRoomLimiter = rateLimit({ windowMs: 60_000, max: 30 });
const updateNameLimiter = rateLimit({ windowMs: 60_000, max: 120 });

const newSessionId = () => randomUUID().replace(/-/g, "");

// The client only talks JSON. Requiring it blocks simple cross-site form posts
// and keeps the routes from having to parse form bodies.
const requireJson = (req, res, next) => {
    if (!req.is("application/json")) {
        res.status(415).json({
            error: "unsupported_media_type",
            message: "Expected a JSON request body.",
        });
        return;
    }
    next();
};

module.exports = (io) => {
    // Home Page
    router.get("/", (req, res) => {
        if (!req.session.userId) {
            req.session.userId = newSessionId();
            req.session.name = "Guest";
        } else if (!req.session.name) {
            req.session.name = "Guest";
        }
        res.render("index", { session: req.session });
    });

    // Get Rooms List (AJAX)
    router.post("/get_rooms", requireJson, (req, res) => {
        roomManager.cleanup();
        const search =
            typeof req.body?.search === "string"
                ? req.body.search.toLowerCase().slice(0, MAX_ROOM_NAME_LENGTH)
                : "";
        const roomList = roomManager
            .getAllRooms()
            .filter((r) => r.state === GAME_STATES.LOBBY && r.name.toLowerCase().includes(search))
            .map((r) => ({
                name: r.name,
                length: r.players.length,
                id: r.id,
            }))
            .slice(0, 4);
        res.render("partials/rooms_list", { layout: false, rooms: roomList });
    });

    // Update Name
    router.post("/update_name", updateNameLimiter, requireJson, (req, res) => {
        req.session.name = normalizeName(req.body?.name, "Guest", MAX_NAME_LENGTH);
        res.send("");
    });

    // Create Room
    router.post("/create_room", createRoomLimiter, requireJson, (req, res) => {
        if (!req.session.userId) {
            req.session.userId = newSessionId();
            req.session.name = "Guest";
        }

        let name = normalizeName(req.body?.name, "", MAX_ROOM_NAME_LENGTH);
        if (name === "") name = generateRoomName();
        const password =
            typeof req.body?.password === "string" ? req.body.password.slice(0, MAX_PASSWORD_LENGTH) : "";

        roomManager.cleanup();
        const id = newSessionId();
        const room = roomManager.createRoom(id, name, password);
        if (!room) {
            return res.status(503).json({
                error: "at_capacity",
                message: "The server is at capacity. Try again later.",
            });
        }

        req.session.roomId = id;
        res.json({ redirect: "/room/" + id });
        io.to("lobby").emit("rooms_changed");
    });

    // Join Room
    router.post("/join_room", joinRoomLimiter, requireJson, (req, res) => {
        if (!req.session.userId) {
            req.session.userId = newSessionId();
            req.session.name = "Guest";
        }

        const id = typeof req.body?.roomId === "string" ? req.body.roomId : "";
        const password =
            typeof req.body?.password === "string" ? req.body.password.slice(0, MAX_PASSWORD_LENGTH) : "";

        if (!ROOM_ID_RE.test(id)) {
            return res.status(404).json({
                error: "not_found",
                message: "That room no longer exists.",
            });
        }

        const room = roomManager.getRoom(id);
        if (!room) {
            return res.status(404).json({
                error: "not_found",
                message: "That room no longer exists.",
            });
        }

        if (!room.checkPassword(password)) {
            return res.status(403).json({
                error: "wrong_password",
                message: "Incorrect password.",
            });
        }

        const isPlayer = room.players.some((p) => p.id === req.session.userId);
        if (!isPlayer) {
            if (room.state !== GAME_STATES.LOBBY) {
                return res.status(409).json({
                    error: "game_started",
                    message: "That game has already started.",
                });
            }
            if (room.players.length >= MAX_PLAYERS) {
                return res.status(409).json({
                    error: "room_full",
                    message: "That room is full.",
                });
            }
        }

        req.session.roomId = id;
        res.json({ redirect: "/room/" + id });
    });

    // Room Page
    router.get("/room/:id", (req, res) => {
        if (!req.session.userId) {
            req.session.userId = newSessionId();
            req.session.name = "Guest";
        }

        const id = req.params.id;
        if (!ROOM_ID_RE.test(id)) return res.redirect("/");

        const room = roomManager.getRoom(id);
        if (!room) return res.redirect("/");

        if (req.session.roomId !== id) {
            return res.redirect("/?join=" + encodeURIComponent(id));
        }

        res.render("room", { session: req.session, cards: CARDS });
    });

    return router;
};
