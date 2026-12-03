const { execFileSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
const { join } = require("node:path");

function jsFiles(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return jsFiles(path);
        return entry.name.endsWith(".js") ? [path] : [];
    });
}

const files = ["server.js", ...jsFiles("src"), ...jsFiles("test")];

for (const file of files) {
    execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}

console.log(`Syntax check passed for ${files.length} files.`);
