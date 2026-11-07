const { createEnv } = require("./mock-gas");
let passed = 0, failed = 0; const failures = [];
function check(name, cond, extra) {
  if (cond) { passed++; }
  else { failed++; failures.push(name + (extra !== undefined ? "  -> " + JSON.stringify(extra).slice(0, 400) : "")); console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ""); }
}
function section(t) { console.log("\n== " + t); }
function summary() {
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) { console.log(failures.join("\n")); process.exitCode = 1; }
}
function boot(opts) {
  const env = createEnv(opts);
  const out = env.run("setupPearlSkino()");
  env.setupOut = out;
  return env;
}
function login(env, password = "62316231", username) {
  const r = env.post({ action: "login", password, username });
  return r;
}
function admin(env, token) {
  return (action, body = {}) => env.post(Object.assign({ action, token }, body));
}
const sampleProducts = [
  { id: "p1", name: "Velvet Rose Perfume", brand: "Aura", category: "fragrance", price: 1500, oldPrice: 1800, stock: 10, costPrice: 900, description: "Rose scent", image: "https://example.com/a.jpg", notes: "internal note" },
  { id: "p2", name: "Glow Serum", brand: "Pearl", category: "Skincare", price: 800, stock: 5, costPrice: 400, image: "https://example.com/b.jpg" },
  { id: "p3", name: "Aloe Gel", brand: "Pearl", category: "SKINCARE", price: 350, stock: 2, costPrice: 150 }
];
module.exports = { check, section, summary, boot, login, admin, sampleProducts };
