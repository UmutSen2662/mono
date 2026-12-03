const express = require("express");
const router = express.Router();
const { v4: uuidv4 } = require("uuid");
const { CARDS } = require("./constants");
const { generateRoomName } = require("./utils");
const roomManager = require("./models/RoomManager");

module.exports = (io) => {
    // Home Page
    router.get("/", (req, res) => {
        if (!req.session.userId) {
            req.session.userId = uuidv4().replace(/-/g, "");
            req.session.name = "Guest";
        }
        res.render("index", { session: req.session });
    });

    // Get Rooms List (AJAX)
    router.post("/get_rooms", (req, res) => {
        roomManager.cleanup();
        const search = (req.body.search || "").toLowerCase();
        const roomList = roomManager
            .getAllRooms()
            .filter((r) => r.name.toLowerCase().includes(search))
            .map((r) => ({
                name: r.name,
                length: r.players.length,
                id: r.id,
            }))
            .slice(0, 4);
        res.render("partials/rooms_list", { layout: false, rooms: roomList });
    });

    // Update Name
    router.post("/update_name", (req, res) => {
        const name = req.body.name;
        req.session.name = name && name !== "" ? name : "Guest";
        res.send("");
    });

    // Create Room
    router.post("/create_room", (req, res) => {
        if (!req.session.userId) {
            req.session.userId = uuidv4().replace(/-/g, "");
            req.session.name = "Guest";
        }

        let name = typeof req.body.name === "string" ? req.body.name.trim() : "";
        const password = typeof req.body.password === "string" ? req.body.password : "";
        if (name === "") name = generateRoomName();

        const id = uuidv4().replace(/-/g, "");
        roomManager.createRoom(id, name, password);
        req.session.roomId = id;

        res.json({ redirect: "/room/" + id });
        io.to("lobby").emit("rooms_changed");
    });

    // Join Room
    router.post("/join_room", (req, res) => {
        if (!req.session.userId) {
            req.session.userId = uuidv4().replace(/-/g, "");
            req.session.name = "Guest";
        }

        const id = typeof req.body.roomId === "string" ? req.body.roomId : "";
        const password = typeof req.body.password === "string" ? req.body.password : "";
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
            if (room.state !== "l") {
                return res.status(409).json({
                    error: "game_started",
                    message: "That game has already started.",
                });
            }
            if (room.players.length > 3) {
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
            req.session.userId = uuidv4().replace(/-/g, "");
            req.session.name = "Guest";
        }

        const id = req.params.id;
        const room = roomManager.getRoom(id);
        if (!room) return res.redirect("/");

        if (req.session.roomId !== id) {
            return res.redirect("/?join=" + encodeURIComponent(id));
        }

        res.render("room", { session: req.session, cards: CARDS });
    });

    return router;
};
