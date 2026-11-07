import { API_URL, ADMIN_TOKEN_KEY } from "../config/api";

export class ApiError extends Error {
  constructor(message, code = "error", data = null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.data = data;
  }
}

async function send(url, init, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });

    if (!response.ok) {
      throw new ApiError(`The server answered with ${response.status}.`, "http");
    }

    const text = await response.text();

    try {
      return JSON.parse(text);
    } catch {
      throw new ApiError("The server sent an unexpected answer.", "parse");
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;

    if (error?.name === "AbortError") {
      throw new ApiError("The request took too long. Please try again.", "timeout");
    }

    throw new ApiError(
      "Could not reach the store. Please check your internet and try again.",
      "network"
    );
  } finally {
    window.clearTimeout(timer);
  }
}

/*
 * Public reads go through /api/data first: Vercel keeps the answer for a few
 * seconds at the edge, so most visitors get it in milliseconds instead of the
 * ~2 seconds a direct Apps Script call costs. If that route is missing or
 * fails for any reason we simply ask Apps Script directly (the old way).
 * The owner, while signed in to the admin, always reads fresh data.
 */
const EDGE_ACTIONS = new Set(["bootstrap", "storeSettings", "products", "content", "reviews", "together", "product"]);

function canUseEdge(action) {
  if (!import.meta.env.PROD || !EDGE_ACTIONS.has(action)) return false;

  try {
    return !localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return true;
  }
}

function checked(data) {
  if (data && data.success === false) {
    throw new ApiError(data.error || "Request failed.", data.code, data);
  }

  return data;
}

/* public, cacheable reads */
export async function apiGet(params, timeoutMs) {
  if (canUseEdge(params.action)) {
    try {
      /* _ts would make every request unique and defeat the shared copy */
      const stable = { ...params };
      delete stable._ts;
      const edge = await send(`/api/data?${new URLSearchParams(stable).toString()}`, { method: "GET" }, timeoutMs);

      if (edge && edge.success !== false) return edge;
    } catch {
      /* fall through to the direct call */
    }
  }

  const query = new URLSearchParams(params).toString();
  return checked(await send(`${API_URL}?${query}`, { method: "GET" }, timeoutMs));
}

/* everything that changes data (or needs a login) */
export async function apiPost(body, options = {}) {
  const data = await send(
    API_URL,
    {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body),
    },
    options.timeout
  );

  if (!data || data.success === false) {
    throw new ApiError(
      (data && data.error) || "Request failed.",
      (data && data.code) || "error",
      data
    );
  }

  return data;
}

/* text answer (logo proxy) */
export async function apiText(params) {
  const query = new URLSearchParams(params).toString();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${API_URL}?${query}`, { signal: controller.signal });
    if (!response.ok) throw new ApiError("Could not load the file.", "http");
    return (await response.text()).trim();
  } finally {
    window.clearTimeout(timer);
  }
}
