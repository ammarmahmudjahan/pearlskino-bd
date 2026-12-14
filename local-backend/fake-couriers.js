/* Pretend couriers for local testing: nothing leaves your computer.
   Each has a "mode": "ok" | "down" | "badkey", and a table of parcels whose status can be changed by hand. */
const steadfast = require("./fake-steadfast.js");
const sf = steadfast.sf;

const pa = { mode: "ok", calls: [], parcels: {}, fraud: {}, next: 100, tokens: 0, expireOnce: false, stores: [{ store_id: 77 }] };
const rx = { mode: "ok", calls: [], parcels: {}, next: 200 };
const ec = { mode: "ok", calls: [], parcels: {}, fraud: {}, next: 300 };

const json = (code, obj) => ({ code, text: JSON.stringify(obj) });

function pathao(url, o) {
  const path = url.replace("https://api-hermes.pathao.com", "");
  const body = o.payload ? JSON.parse(o.payload) : null;
  pa.calls.push({ url, method: o.method, headers: o.headers, payload: body });
  if (pa.mode === "down") return { code: 503, text: "<html>down</html>" };
  if (path === "/aladdin/api/v1/issue-token") {
    if (pa.mode === "badkey" || body.client_secret === "wrong") return json(400, { message: "invalid credentials" });
    pa.tokens++;
    return json(200, { token_type: "Bearer", expires_in: 432000, access_token: "PTOKEN" + pa.tokens, refresh_token: "r" });
  }
  const auth = (o.headers || {}).Authorization;
  if (pa.expireOnce) { pa.expireOnce = false; return json(401, { message: "Unauthenticated." }); }
  if (!auth || auth !== "Bearer PTOKEN" + pa.tokens) return json(401, { message: "Unauthenticated." });
  const api = path.replace("/aladdin/api/v1", "");
  if (api === "/city-list") return json(200, { code: 200, data: { data: [{ city_id: 1, city_name: "Dhaka" }, { city_id: 2, city_name: "Chattogram" }] } });
  if (api === "/cities/1/zone-list") return json(200, { code: 200, data: { data: [{ zone_id: 10, zone_name: "Dhanmondi" }, { zone_id: 11, zone_name: "Gulshan" }, { zone_id: 12, zone_name: "Mirpur" }] } });
  if (api === "/zones/10/area-list") return json(200, { code: 200, data: { data: [{ area_id: 100, area_name: "Dhanmondi 27" }, { area_id: 101, area_name: "Road 3" }] } });
  if (api === "/zones/11/area-list") return json(200, { code: 200, data: { data: [{ area_id: 110, area_name: "Gulshan 1" }] } });
  if (api === "/stores") return json(200, { code: 200, data: { data: pa.stores } });
  if (api === "/user/success") {
    const f = pa.fraud[body.phone];
    return json(200, { code: 200, data: { customer: f ? { total_delivery: f[0], successful_delivery: f[1] } : { total_delivery: 0, successful_delivery: 0 } } });
  }
  if (api === "/orders") {
    if (String(body.store_id) !== "77") return json(422, { message: "The given data was invalid.", errors: { store_id: ["The selected store id is invalid."] } });
    if (!body.recipient_name || !body.recipient_phone) return json(422, { message: "invalid", errors: { recipient_name: ["required"] } });
    const cid = "PC" + (++pa.next);
    pa.parcels[cid] = { status: "Pending", invoice: body.merchant_order_id, body };
    return json(200, { type: "success", code: 200, message: "Order Created Successfully", data: { consignment_id: cid, merchant_order_id: body.merchant_order_id, order_status: "Pending", delivery_fee: 80 } });
  }
  const m = /^\/orders\/(.+)\/info$/.exec(api);
  if (m) {
    const p = pa.parcels[decodeURIComponent(m[1])];
    return p ? json(200, { code: 200, data: { consignment_id: m[1], order_status_slug: p.status } }) : json(404, { message: "not found" });
  }
  return json(404, { message: "no such route " + api });
}

function redx(url, o) {
  const path = url.replace("https://openapi.redx.com.bd/v1.0.0-beta", "");
  const body = o.payload ? JSON.parse(o.payload) : null;
  rx.calls.push({ url, method: o.method, headers: o.headers, payload: body });
  if (rx.mode === "down") return { code: 503, text: "<html>down</html>" };
  if (rx.mode === "badkey" || (o.headers || {})["API-ACCESS-TOKEN"] !== "Bearer RXTOKEN") return json(401, { message: "Unauthorized" });
  if (path.indexOf("/areas?district_name=") === 0) {
    const d = decodeURIComponent(path.split("=")[1]);
    const all = { Dhaka: [{ id: 1, name: "Dhanmondi" }, { id: 2, name: "Gulshan" }], Sylhet: [{ id: 50, name: "Zindabazar" }] };
    return json(200, { areas: all[d] || [] });
  }
  if (path === "/pickup/stores") return json(200, { pickup_stores: [{ id: 5, name: "Main" }] });
  if (path === "/parcel") {
    if (!body.delivery_area_id) return json(422, { message: "delivery_area_id is required" });
    const id = "RX" + (++rx.next);
    rx.parcels[id] = { status: "pickup-pending", body };
    return json(201, { tracking_id: id });
  }
  const m = /^\/parcel\/info\/(.+)$/.exec(path);
  if (m) {
    const p = rx.parcels[decodeURIComponent(m[1])];
    return p ? json(200, { parcel: { tracking_id: m[1], status: p.status } }) : json(404, { message: "not found" });
  }
  return json(404, { message: "no such route " + path });
}

function ecourier(url, o) {
  const path = url.replace("https://backoffice.ecourier.com.bd/api", "");
  const body = o.payload ? JSON.parse(o.payload) : {};
  ec.calls.push({ url, method: o.method, headers: o.headers, payload: body });
  if (ec.mode === "down") return { code: 503, text: "<html>down</html>" };
  const h = o.headers || {};
  if (ec.mode === "badkey" || h["API-KEY"] !== "eck" || h["API-SECRET"] !== "ecs" || h["USER-ID"] !== "ecu") return json(401, { success: false, message: "Invalid credentials" });
  if (path === "/city-list") return json(200, ["Dhaka", "Chittagong"]);
  if (path === "/thana-list") return json(200, body.city === "Dhaka" ? ["Dhanmondi", "Gulshan"] : ["Kotwali"]);
  if (path === "/postcode-list") return json(200, [{ name: "Dhanmondi", postcode: "1205" }]);
  if (path === "/packages") return json(200, [{ name: "Box", package_code: "BOX1" }]);
  if (path === "/fraud-status-check") return json(200, { customer_status: ec.fraud[body.number] || "New Customer for eCourier" });
  if (path === "/order-place") {
    if (!body.recipient_thana || !body.package_code) return json(200, { success: false, message: "recipient_thana is required" });
    const id = "ECR" + (++ec.next);
    ec.parcels[id] = { status: "Initiated", body };
    return json(200, { success: true, message: "Order placed", ID: id });
  }
  if (path === "/track") {
    const p = ec.parcels[body.ecr];
    return p ? json(200, { success: true, query_data: [{ status: p.status }] }) : json(200, { success: false, message: "not found" });
  }
  return json(404, { message: "no such route " + path });
}

function fetchHandler(url, o) {
  url = String(url);
  if (url.indexOf("portal.packzy.com") !== -1) return steadfast.fetchHandler(url, o);
  if (url.indexOf("api-hermes.pathao.com") !== -1) return pathao(url, o);
  if (url.indexOf("openapi.redx.com.bd") !== -1) return redx(url, o);
  if (url.indexOf("backoffice.ecourier.com.bd") !== -1) return ecourier(url, o);
  return { code: 200, text: "{\"ok\":true}" };
}

module.exports = { sf, pa, rx, ec, fetchHandler };
