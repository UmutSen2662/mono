// Fixes JavaScript's negative modulo bug
const mod = (n, m) => ((n % m) + m) % m;

// Standard shuffle
const shuffle = (array) => {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
};

const generateRoomName = () => "Room " + Math.floor(1000 + Math.random() * 9000);

// Keeps display names short and free of control characters. Rendering still uses
// textContent, so this is about sane limits rather than HTML escaping.
const normalizeName = (value, fallback = "Guest", maxLength = 20) => {
    if (typeof value !== "string") return fallback;
    const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maxLength);
    return cleaned || fallback;
};

// Small in-memory fixed-window limiter. Good enough for a single-process game
// server; the goal is to make trivial request floods and password guessing cheap.
const rateLimit = ({ windowMs = 60_000, max = 30 } = {}) => {
    const buckets = new Map();

    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip || req.socket?.remoteAddress || "unknown";
        let bucket = buckets.get(key);

        if (!bucket || bucket.reset <= now) {
            bucket = { count: 0, reset: now + windowMs };
            buckets.set(key, bucket);
        }

        bucket.count += 1;

        if (bucket.count > max) {
            res.status(429).json({
                error: "rate_limited",
                message: "Too many requests. Try again in a minute.",
            });
            return;
        }

        if (buckets.size > 2000) {
            for (const [bucketKey, entry] of buckets) {
                if (entry.reset <= now) buckets.delete(bucketKey);
            }
        }

        next();
    };
};

module.exports = { mod, shuffle, generateRoomName, normalizeName, rateLimit };
