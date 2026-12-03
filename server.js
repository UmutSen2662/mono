require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const session = require("express-session");
const expressLayouts = require("express-ejs-layouts");
const path = require("path");

// --- Custom Imports ---
const socketController = require("./src/controllers/socketController");
const routes = require("./src/routes");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- Configuration ---
const PORT = process.env.PORT || 3000;
const isProduction = process.env.NODE_ENV === "production";
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET && isProduction) {
    throw new Error("SESSION_SECRET must be set when NODE_ENV=production");
}

if (!SESSION_SECRET) {
    console.warn("SESSION_SECRET is not set; using an insecure development secret.");
}

// Trust Caddy
app.set("trust proxy", 1);
app.disable("x-powered-by");

// --- Middleware ---
const sessionMiddleware = session({
    secret: SESSION_SECRET || "dev-only-insecure-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 24 * 60 * 60 * 1000,
        secure: process.env.COOKIE_SECURE === "true",
        httpOnly: true,
        sameSite: "lax",
    },
});

app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});
app.use(express.json({ limit: "16kb" }));
app.use("/public", express.static(path.join(__dirname, "public")));
app.use(sessionMiddleware);

app.use(expressLayouts);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.set("layout", "layout");

io.engine.use(sessionMiddleware);

// --- Initialize Controllers ---
socketController(io); // Handle Game Logic
app.use("/", routes(io)); // Handle Web Routes

// --- Start Server ---
server.listen(PORT, () => {
    console.log(`MONO server running on port ${PORT}`);
});
