/*
 * Local stand-in for the Apps Script web app (no Google, no internet needed for data).
 *   node http-server.js [port] [workbook.json]
 * Runs the real src/admin/Code.gs on top of a copy of the new workbook-style Google Sheet
 * (Products with pictures, Sales Log, Purchases, Dashboard ...). Data lives in memory:
 * restart = fresh copy.
 */
const http = require("http");
const path = require("path");
const fs = require("fs");
const { createEnv } = require("./mock-gas");
const fake = require("./fake-couriers.js");
const PORT = Number(process.argv[2] || 8787);
const file = process.argv[3] || path.join(__dirname, "workbook-live.json");
/* with no workbook-live.json the shop starts empty; Steadfast is a pretend one (nothing leaves this computer) */
const env = createEnv({ workbook: fs.existsSync(file) ? file : undefined, keepFormTab: true, fetchHandler: (url, o) => fake.fetchHandler(url, o) });
env.run("setupPearlSkino()");
function cors(res) { res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Headers", "*"); res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS"); }
http.createServer((req, res) => {
  cors(res);
  const url = new URL(req.url, "http://localhost:" + PORT);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  if (req.method === "GET") {
    const params = Object.fromEntries(url.searchParams.entries());
    const out = env.get(params);
    res.writeHead(200, { "Content-Type": typeof out === "string" ? "text/plain" : "application/json" });
    return res.end(typeof out === "string" ? out : JSON.stringify(out));
  }
  let data = ""; req.on("data", (c) => (data += c));
  req.on("end", () => {
    let body = {}; try { body = JSON.parse(data || "{}"); } catch (e) { /* ignore */ }
    const out = env.post(body);
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(out));
  });
}).listen(PORT, () => console.log("local backend (workbook mode) on " + PORT));
