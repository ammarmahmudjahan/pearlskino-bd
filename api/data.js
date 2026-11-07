import { callApi } from "./_lib.js";

/*
 * Public shop data, kept for a few seconds at Vercel's edge so most visitors
 * get it in milliseconds instead of waiting ~2 seconds for Apps Script.
 * Only public READ actions are allowed here; nothing private passes through.
 */
const FAST = new Set(["bootstrap", "storeSettings", "products", "content"]);
const SLOW = new Set(["reviews", "together", "product"]);
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function reject(res, status, message) {
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json({ success: false, error: message });
}

export default async function handler(req, res) {
  const action = String(req.query.action || "");

  if (!FAST.has(action) && !SLOW.has(action)) {
    reject(res, 400, "This action is not available here.");
    return;
  }

  /* the client's version number (`v`) is deliberately NOT passed on: every
     different value would be a separate cache entry and a separate Apps Script
     call, which anyone could use to use up the daily Apps Script quota */
  const params = { action };

  for (const key of ["id", "productId"]) {
    const value = req.query[key];

    if (value === undefined || value === "") continue;

    if (typeof value !== "string" || !ID_PATTERN.test(value)) {
      reject(res, 400, "That product id is not valid.");
      return;
    }

    params[key] = value;
  }

  try {
    const data = await callApi(params);

    res.setHeader(
      "Cache-Control",
      FAST.has(action)
        ? "public, max-age=0, s-maxage=20, stale-while-revalidate=120"
        : "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
    );
    res.status(200).json(data);
  } catch {
    reject(res, 502, "The shop data is not available right now.");
  }
}
