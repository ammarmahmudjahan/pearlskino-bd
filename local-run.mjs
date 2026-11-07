/*
 * Runs the whole shop on your own computer, nothing is sent to Google or the internet:
 *   1) a fake "Apps Script" that runs your real Code.gs with sample data (port 8787)
 *   2) the website (port 5173) wired to it
 * Start:  npm run local        Stop: Ctrl + C
 *   Shop   http://localhost:5173
 *   Admin  http://localhost:5173/admin   (user owner, password 62316231 - only for this local copy)
 *
 * Works with spaces in the folder name (e.g. "D:\BIZNES\PearlSkino BD") because nothing
 * here goes through a shell: node is started directly with the script path.
 */
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const BACKEND_PORT = 8787;
const SITE_PORT = 5173;

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, "127.0.0.1");
  });
}

function waitFor(port, tries = 60) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const c = net.connect(port, "127.0.0.1");
      c.once("connect", () => { c.destroy(); resolve(); });
      c.once("error", () => {
        c.destroy();
        if (n <= 0) reject(new Error("port " + port + " did not open"));
        else setTimeout(() => attempt(n - 1), 250);
      });
    };
    attempt(tries);
  });
}

let viteBin;
try {
  viteBin = path.join(path.dirname(require.resolve("vite/package.json")), "bin", "vite.js");
} catch {
  console.error("\nvite is not installed here. Run  npm install  first, then  npm run local\n");
  process.exit(1);
}

for (const [port, what] of [[BACKEND_PORT, "the local backend"], [SITE_PORT, "the website"]]) {
  if (!(await portFree(port))) {
    console.error(`\nPort ${port} is already in use, so ${what} cannot start.`);
    console.error("Close the other terminal that is running  npm run local  (Ctrl + C) and try again.\n");
    process.exit(1);
  }
}

const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) { try { c.kill(); } catch { /* already gone */ } }
  setTimeout(() => process.exit(code), 200);
}

function start(label, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: here,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  child.on("exit", (code) => {
    if (!stopping) {
      console.error(`\n${label} stopped (code ${code}). Shutting everything down.\n`);
      stop(code || 1);
    }
  });
  children.push(child);
  return child;
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

start("backend", [path.join("local-backend", "http-server.js"), String(BACKEND_PORT)]);
try {
  await waitFor(BACKEND_PORT);
} catch (e) {
  console.error("\nThe local backend did not start: " + e.message + "\n");
  stop(1);
}

start("website", [viteBin, "--port", String(SITE_PORT), "--strictPort", "--host", "127.0.0.1"], {
  VITE_API_URL: `http://localhost:${BACKEND_PORT}/`,
});
