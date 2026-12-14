/* A pretend Steadfast for local testing: nothing leaves your computer.
   sf.mode: "ok" | "down" | "badkey"    sf.parcels[invoice].status can be changed by hand to simulate deliveries. */
const sf = { parcels: {}, mode: "ok", calls: [], fraud: {}, nextCid: 5000 };
function fetchHandler(url, o) {
  sf.calls.push({ url, method: o.method, headers: o.headers, payload: o.payload ? JSON.parse(o.payload) : null });
  const path = url.replace("https://portal.packzy.com/api/v1", "");
  if (sf.mode === "down") return { code: 503, text: "<html>unavailable</html>" };
  if (sf.mode === "badkey") return { code: 401, text: JSON.stringify({ status: 401, message: "Unauthorized" }) };
  if (path === "/get_balance") return { code: 200, text: JSON.stringify({ status: 200, current_balance: 1234 }) };
  if (path.indexOf("/fraud_check/score/") === 0) {
    const phone = decodeURIComponent(path.split("/").pop());
    return { code: 200, text: JSON.stringify(sf.fraud[phone] || { phone, delivery_ratio: null, cancellation_ratio: null, volume_band: "none", delivered_count: null, cancelled_count: null, total_reports: 0, score: null, level: null }) };
  }
  if (path === "/create_order") {
    const b = JSON.parse(o.payload);
    if (sf.parcels[b.invoice]) return { code: 200, text: JSON.stringify({ status: 400, errors: { invoice: ["The invoice has already been taken."] } }) };
    const cid = ++sf.nextCid;
    sf.parcels[b.invoice] = { cid, status: "in_review" };
    return { code: 200, text: JSON.stringify({ status: 200, message: "Consignment has been created successfully.", consignment: { consignment_id: cid, invoice: b.invoice, tracking_code: "TRK" + cid, status: "in_review" } }) };
  }
  let m = /^\/status_by_cid\/(\d+)$/.exec(path);
  if (m) {
    const p = Object.values(sf.parcels).filter((x) => String(x.cid) === m[1])[0];
    return p ? { code: 200, text: JSON.stringify({ status: 200, delivery_status: p.status }) } : { code: 404, text: JSON.stringify({ status: 404, message: "Not found" }) };
  }
  m = /^\/status_by_invoice\/(.+)$/.exec(path);
  if (m) {
    const p = sf.parcels[decodeURIComponent(m[1])];
    return p ? { code: 200, text: JSON.stringify({ status: 200, delivery_status: p.status }) } : { code: 404, text: JSON.stringify({ status: 404, message: "Not found" }) };
  }
  return { code: 404, text: "{}" };
}


module.exports = { sf, fetchHandler };
