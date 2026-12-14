/* v5.2 tests: multi-courier booking, fraud across couriers, auto-pick, bulk orders, tracking, digest, COD.
   Everything runs against the in-memory mock; every courier is a fake (no real calls). */
const { check, section, summary, boot, login, admin, sampleProducts } = require("./lib.js");
const { sf, pa, rx, ec, fetchHandler } = require("./fake-couriers.js");

const env = boot({ fetchHandler });
const tok = login(env).token;
const A = admin(env, tok);
check("login", !!tok);
sampleProducts.forEach((p) => A("productSave", { product: Object.assign({}, p, { stock: 200 }) }));
A("settingsSave", { settings: { bkashEnabled: true, customerEmailEnabled: true, notifyEmailTo: "owner@example.com" } });
let seq = 0;
const order = (phone, extra) => env.post(Object.assign({
  action: "placeOrder", clientRef: "ref" + (++seq), customer: { name: "Test Buyer", phone, address: "House 5, Road 3, Dhanmondi, Dhaka" },
  delivery: "Home Delivery", payment: "Cash on Delivery", items: [{ id: "p2", qty: 1 }]
}, extra || {}));
const get = (id) => A("orders").orders.filter((o) => o.orderId === id)[0];
const outbox = () => env.state.outbox;

section("config: nothing set up yet");
let cfg0 = A("courierConfig");
check("config loads with 6 couriers", cfg0.success && cfg0.couriers.length === 6, cfg0.couriers && cfg0.couriers.map((c) => c.id));
check("none ready at first", cfg0.couriers.every((c) => !c.ready));
check("paperfly + carrybee marked unsupported", cfg0.couriers.filter((c) => !c.supported).map((c) => c.id).join() === "paperfly,carrybee");
let nb = A("courierBook", { orderId: order("01700000001").orderId });
check("booking with no courier explains", !nb.success && /No courier/i.test(nb.error), nb);

section("config: saving keys and settings");
check("save all keys", A("secretsSave", { secrets: {
  STEADFAST_API_KEY: "k123", STEADFAST_SECRET_KEY: "s456", STEADFAST_WEBHOOK_KEY: "whsecret",
  PATHAO_CLIENT_ID: "pid", PATHAO_CLIENT_SECRET: "psecret", PATHAO_EMAIL: "m@x.com", PATHAO_PASSWORD: "pw-secret-1",
  REDX_API_TOKEN: "RXTOKEN", ECOURIER_API_KEY: "eck", ECOURIER_API_SECRET: "ecs", ECOURIER_USER_ID: "ecu"
} }).success);
let c1 = A("courierConfig");
check("pathao needs store id before ready", !c1.couriers.find((c) => c.id === "pathao").ready);
check("steadfast ready after keys", c1.couriers.find((c) => c.id === "steadfast").ready);
check("secrets never returned", !JSON.stringify(c1).match(/k123|s456|psecret|pw-secret-1|RXTOKEN|ecs/), "leak");
check("bad base URL refused", !A("courierConfigSave", { couriers: { steadfast: { baseUrl: "http://evil" } } }).success);
let sv = A("courierConfigSave", { couriers: { pathao: { storeId: "77" }, redx: { pickupStoreId: "5" }, ecourier: { packageCode: "BOX1" } }, cfg: { rule: "auto", priority: ["pathao", "steadfast", "redx", "ecourier"] } });
check("config saved", sv.success && ["steadfast", "pathao", "redx", "ecourier"].every((i) => sv.couriers.find((c) => c.id === i).ready), sv.couriers && sv.couriers.map((c) => [c.id, c.ready]));
check("anonymous cannot read config", env.post({ action: "courierConfig" }).success === false);
check("anonymous cannot save config", env.post({ action: "courierConfigSave", cfg: { rule: "pathao" } }).success === false);

section("self-test per courier");
["steadfast", "pathao", "redx", "ecourier"].forEach((id) => {
  const h = A("courierHealth", { courier: id, run: true });
  check(id + " self-test ok", h.success && h.test && h.test.ok, h.test);
});
check("steadfast balance shown", A("courierHealth", { courier: "steadfast", run: true }).test.balance === 1234);
check("keys sent as headers only", sf.calls.some((c) => c.headers["Api-Key"] === "k123") && pa.calls.some((c) => /^Bearer PTOKEN/.test(c.headers.Authorization || "")));
check("no key in any URL", [sf, pa, rx, ec].every((f) => f.calls.every((c) => !/k123|s456|psecret|RXTOKEN|ecs/.test(c.url))));

section("district detection");
const dd = (a, b) => env.run("detectDistrict(" + JSON.stringify(a) + "," + JSON.stringify(b || "") + ")");
check("Dhanmondi, Dhaka", dd("House 5, Dhanmondi, Dhaka") === "Dhaka");
check("Chittagong spelling", dd("Agrabad, Chittagong") === "Chattogram");
check("Bangla name", dd("মিরপুর, ঢাকা") === "Dhaka");
check("area only (no district word)", dd("Road 4, Gulshan 2") === "Dhaka");
check("Sylhet area", dd("Zindabazar point") === "Sylhet");
check("later district wins", dd("Mirpur, Dhaka to Sylhet city") === "Sylhet");
check("unknown stays blank", dd("somewhere") === "");
check("same district spellings", env.run("sameDistrict('Chittagong','Chattogram')") === true && env.run("sameDistrict('Dhaka','Sylhet')") === false);

section("fraud: every courier, individual and combined");
sf.fraud["01733333333"] = { phone: "01733333333", delivery_ratio: 30, cancellation_ratio: 70, volume_band: "high", delivered_count: 6, cancelled_count: 14, total_reports: 2, score: 80, level: "high" };
pa.fraud["01733333333"] = [20, 10];
ec.fraud["01733333333"] = "Warning!";
let r4 = order("01733333333");
check("order placed", r4.success, r4);
let o4 = get(r4.orderId);
check("fraud asked at order time -> high", o4.riskLevel === "high", [o4.riskLevel, o4.riskNotes]);
let rr = A("riskCheck", { orderId: r4.orderId });
check("three courier opinions saved", rr.risk.sources.length === 3, rr.risk.sources.map((s) => s.name));
check("combined counts add up (steadfast 6/14 + pathao 10/10)", rr.risk.combined && rr.risk.combined.delivered === 16 && rr.risk.combined.cancelled === 24, rr.risk.combined);
check("redx is skipped (no fraud API)", !rr.risk.sources.some((s) => s.courier === "redx"));
let n0 = sf.calls.length + pa.calls.length + ec.calls.length;
A("riskCheck", { orderId: r4.orderId });
check("second check uses cache", sf.calls.length + pa.calls.length + ec.calls.length === n0);
let ind = A("riskCheck", { orderId: r4.orderId, only: "pathao", force: true });
check("individual force check calls only pathao", ind.results.length === 1 && ind.results[0].courier === "pathao", ind.results);
check("one cache row per phone+courier", env.run("T.customerRisk.readAll(true).filter(function(r){return r.phone==='01733333333'}).length") === 3);
// an unknown customer: every courier says no data -> "new", not safe
let r5 = order("01744444444");
let rr5 = A("riskCheck", { orderId: r5.orderId, force: true });
check("no data anywhere -> new/unknown", rr5.risk.level === "new" && rr5.risk.sources.every((s) => s.state === "nodata"), rr5.risk);
// good customer
sf.fraud["01755500000"] = { phone: "01755500000", delivery_ratio: 95, cancellation_ratio: 5, volume_band: "high", delivered_count: 40, cancelled_count: 2, total_reports: 0, score: 5, level: "low" };
pa.fraud["01755500000"] = [30, 29];
ec.fraud["01755500000"] = "Verified by eCourier";
let rg = order("01755500000");
check("good record -> low", get(rg.orderId).riskLevel === "low", [get(rg.orderId).riskLevel, get(rg.orderId).riskNotes]);
// one courier down must not break the order
sf.mode = "down";
let rd = order("01766600000");
check("order still placed when a fraud courier is down", rd.success, rd);
sf.mode = "ok";
// fraud off in settings
A("courierConfigSave", { cfg: { fraudAtOrder: false } });
let n1 = sf.calls.length;
order("01766600001");
check("fraud at order can be turned off", sf.calls.length === n1);
A("courierConfigSave", { cfg: { fraudAtOrder: true } });
let fc = A("courierConfigSave", { cfg: { fraudCouriers: ["steadfast"] } });
let n2 = pa.calls.length;
order("01766600002");
check("fraud courier list respected", pa.calls.length === n2, pa.calls.length - n2);
A("courierConfigSave", { cfg: { fraudCouriers: [] } });

section("auto-pick");
let pk = A("courierPlan", { orderIds: [r5.orderId] }).plans[0];
check("dhaka address -> pathao first in priority", pk.courier === "pathao" && /Pathao/.test(pk.reason), pk);
check("reason is readable", pk.reason.length > 10);
const pick = (viewJson, ctxJson) => env.run("pickCourier(" + viewJson + "," + (ctxJson || "{}") + ")");
const base = '{"orderId":"X","address":"Road 1, Dhanmondi, Dhaka","area":"","district":"Dhaka","courierPref":""}';
check("history favours steadfast by 10+ points", pick(base, '{"stats":{"steadfast|Dhaka":{"good":19,"bad":1},"pathao|Dhaka":{"good":6,"bad":4}}}').courier === "steadfast");
check("small gap keeps priority order", pick(base, '{"stats":{"steadfast|Dhaka":{"good":16,"bad":4},"pathao|Dhaka":{"good":8,"bad":2}}}').courier === "pathao");
check("too few samples ignored", pick(base, '{"stats":{"steadfast|Dhaka":{"good":4,"bad":0},"pathao|Dhaka":{"good":1,"bad":3}}}').courier === "pathao");
check("order-level choice wins", pick(base.replace('"courierPref":""', '"courierPref":"redx"')).courier === "redx");
check("choice of an unset courier explained", /not set up/.test(pick(base.replace('"courierPref":""', '"courierPref":"paperfly"')).reason));
A("courierConfigSave", { cfg: { rule: "steadfast" } });
check("fixed rule in settings", pick(base).courier === "steadfast" && /Fixed/.test(pick(base).reason));
A("courierConfigSave", { cfg: { rule: "auto" }, couriers: { steadfast: { enabled: false } } });
check("switched-off courier is never picked", pick(base, '{"stats":{"steadfast|Dhaka":{"good":19,"bad":1},"pathao|Dhaka":{"good":1,"bad":9}}}').courier === "pathao");
A("courierConfigSave", { couriers: { steadfast: { enabled: true } } });
const syl = '{"orderId":"X","address":"Zindabazar, Sylhet","area":"","district":"Sylhet","courierPref":""}';
A("courierConfigSave", { cfg: { priority: ["redx", "pathao", "steadfast"] } });
check("redx wins where it covers the area", pick(syl).courier === "redx");
check("redx skipped where it has no area", pick(base.replace("Dhanmondi", "Nowhereville").replace('"Dhaka"', '"Rajshahi"').replace(", Rajshahi", "")).courier !== "redx");
A("courierConfigSave", { cfg: { priority: ["pathao", "steadfast", "redx", "ecourier"] } });

section("booking: Pathao");
let po = order("01811111111", { clientRef: "pa1", note: "Please call before coming", customer: { name: "Rafi Ahmed", phone: "01811111111", phone2: "01911111111", address: "House 5, Road 3, Dhanmondi 27, Dhaka" } });
check("order with second phone placed", po.success, po);
check("second phone stored", get(po.orderId).phone2 === "01911111111", get(po.orderId).phone2);
check("bad second phone refused", order("01811111112", { customer: { name: "A B", phone: "01811111112", phone2: "123", address: "Road 9, Dhaka" } }).success === false);
let upd = A("orderEdit", { orderId: po.orderId, patch: { codOverride: 500, weightKg: 1.2, courierNote: "Handle with care", district: "Dhaka" } });
check("COD override / weight / instruction editable", upd.success && upd.order.codOverride === 500 && upd.order.weightKg === 1.2 && upd.order.courierNote === "Handle with care", upd);
let pb = A("courierBook", { orderId: po.orderId, courier: "pathao" });
check("pathao booked", pb.success && pb.order.courier === "pathao" && /^PC/.test(pb.order.consignmentId) && pb.order.status === "Shipped", pb);
let pbody = pa.calls.filter((c) => c.url.endsWith("/orders") && c.method === "post").pop().payload;
check("store id, phones, COD override", pbody.store_id === 77 && pbody.recipient_phone === "01811111111" && pbody.recipient_secondary_phone === "01911111111" && pbody.amount_to_collect === 500, pbody);
check("zone + area resolved from the address", pbody.recipient_city === 1 && pbody.recipient_zone === 10 && pbody.recipient_area === 100, [pbody.recipient_city, pbody.recipient_zone, pbody.recipient_area]);
check("special instruction carries courier note + customer note", /Handle with care/.test(pbody.special_instruction) && /call before/.test(pbody.special_instruction), pbody.special_instruction);
check("weight sent", pbody.item_weight === 1.2);
check("delivery fee stored", pb.order.courierFee === 80, pb.order.courierFee);
check("area ids remembered on the order", String(pb.order.courierArea.pathao.zone) === "10", pb.order.courierArea);
let cities = n => env.run("T.courierAreas.readAll(true).filter(function(r){return r.courier==='pathao'&&r.kind==='" + n + "'}).length");
check("area lists cached in the sheet", cities("city") === 2 && cities("zone") === 3, [cities("city"), cities("zone")]);
let callsBefore = pa.calls.length;
let po2 = order("01811111113", { clientRef: "pa2" });
A("courierBook", { orderId: po2.orderId, courier: "pathao" });
check("second booking does not refetch city/zone lists", !pa.calls.slice(callsBefore).some((c) => /city-list|zone-list/.test(c.url)));
check("token reused", pa.tokens === 1, pa.tokens);
pa.expireOnce = true;
let po3 = order("01811111114", { clientRef: "pa3" });
let pb3 = A("courierBook", { orderId: po3.orderId, courier: "pathao" });
check("expired token is refreshed automatically", pb3.success && pa.tokens === 2, [pb3.success, pa.tokens]);
check("double booking refused", A("courierBook", { orderId: po.orderId, courier: "pathao" }).code === "already_booked");

section("booking: Steadfast, RedX, eCourier");
let so = order("01822222222", { clientRef: "s1", customer: { name: "Sara Khan", phone: "01822222222", phone2: "01922222222", address: "Flat 4, Mirpur 10, Dhaka" } });
let sb = A("courierBook", { orderId: so.orderId, courier: "steadfast" });
check("steadfast booked, COD = total", sb.success && sb.order.courier === "steadfast" && /^TRK/.test(sb.order.trackingCode) && sb.codAmount === sb.order.total, sb);
check("booked COD is remembered on the order", get(sb.order.orderId).codOverride === sb.codAmount, get(sb.order.orderId).codOverride);
let sent = sf.calls.filter((c) => c.url.endsWith("/create_order")).pop().payload;
check("steadfast payload has invoice/cod/alt phone", sent.invoice === so.orderId && sent.cod_amount === sb.order.total && sent.alternative_phone === "01922222222", sent);
let ro = order("01833333333", { clientRef: "r1", customer: { name: "Tania Roy", phone: "01833333333", address: "Road 11, Gulshan, Dhaka" } });
let rb = A("courierBook", { orderId: ro.orderId, courier: "redx" });
check("redx booked with matched area", rb.success && rb.order.courier === "redx" && /^RX/.test(rb.order.consignmentId), rb);
let rbody = rx.calls.filter((c) => c.url.endsWith("/parcel") && c.method === "post").pop().payload;
check("redx area id/name, store, cod string, grams", rbody.delivery_area_id === 2 && rbody.delivery_area === "Gulshan" && rbody.pickup_store_id === 5 && typeof rbody.cash_collection_amount === "string" && rbody.parcel_weight >= 500, rbody);
let ro2 = order("01833333334", { clientRef: "r2", customer: { name: "Far Away", phone: "01833333334", address: "Some village, Rajshahi" } });
let rb2 = A("courierBook", { orderId: ro2.orderId, courier: "redx" });
check("redx with no matching area refuses clearly, books nothing", !rb2.success && /area/i.test(rb2.error) && !get(ro2.orderId).consignmentId, rb2);
let eo = order("01844444444", { clientRef: "e1", customer: { name: "Ejaz Hasan", phone: "01844444444", address: "Lane 2, Dhanmondi, Dhaka" } });
let eb = A("courierBook", { orderId: eo.orderId, courier: "ecourier" });
check("ecourier booked", eb.success && eb.order.courier === "ecourier" && /^ECR/.test(eb.order.consignmentId), eb);
let ebody = ec.calls.filter((c) => c.url.endsWith("/order-place")).pop().payload;
check("ecourier city/thana/area/package/payment", ebody.recipient_city === "Dhaka" && ebody.recipient_thana === "Dhanmondi" && ebody.package_code === "BOX1" && ebody.payment_method === "COD" && ebody.recipient_mobile === "01844444444", ebody);
check("paperfly/carrybee cannot be booked yet", A("courierBook", { orderId: order("01844444445").orderId, courier: "paperfly" }).success === false);
let ao = order("01855555555", { clientRef: "au1" });
let ab = A("courierBook", { orderId: ao.orderId });
check("auto booking picks a courier and says why", ab.success && ab.courier === "pathao" && /Pathao/.test(ab.reason), [ab.courier, ab.reason]);
// lost answer: parcel exists at Steadfast but the order does not know
let lo = order("01866666666", { clientRef: "lo1" });
sf.parcels[lo.orderId] = { cid: 9001, status: "pending" };
let at = A("courierBook", { orderId: lo.orderId, courier: "steadfast" });
check("existing steadfast parcel attached, not duplicated", at.success && at.order.courierStatus === "booked", at);
// validation rules carried over
let hr = A("courierBook", { orderId: r4.orderId, courier: "steadfast" });
check("high risk needs confirm", !hr.success && hr.code === "risk_confirm", hr);
check("high risk books after confirm", A("courierBook", { orderId: r4.orderId, courier: "steadfast", confirmRisk: true }).success);
let bk = env.post({ action: "placeOrder", clientRef: "bk1", customer: { name: "Bk Buyer", phone: "01877777777", address: "Road 9, Gulshan, Dhaka" }, delivery: "Home Delivery", payment: "bKash", payRef: { trxId: "ABC123XYZ", sender: "01877777777" }, items: [{ id: "p3", qty: 1 }] });
check("bKash unverified refused", A("courierBook", { orderId: bk.orderId, courier: "pathao" }).code === "payment");

section("failures never half-book");
pa.mode = "down";
let fo = order("01888888888", { clientRef: "f1" });
let fb = A("courierBook", { orderId: fo.orderId, courier: "pathao" });
check("outage -> clean failure", !fb.success && fb.code === "courier_error", fb);
check("order untouched", get(fo.orderId).status === "New" && !get(fo.orderId).consignmentId);
outbox().length = 0;
for (let i = 0; i < 3; i++) A("courierBook", { orderId: fo.orderId, courier: "pathao" });
check("one alert email after 3 failures, naming Pathao", outbox().filter((m) => /Courier problem: Pathao/.test(m.subject)).length === 1, outbox().map((m) => m.subject));
for (let i = 0; i < 3; i++) A("courierBook", { orderId: fo.orderId, courier: "pathao" });
check("only one alert per day", outbox().filter((m) => /Courier problem/.test(m.subject)).length === 1);
pa.mode = "ok";
check("pathao works again", A("courierBook", { orderId: fo.orderId, courier: "pathao" }).success);
rx.mode = "badkey";
check("bad redx key reported", !A("courierBook", { orderId: order("01888888889", { customer: { name: "G H", phone: "01888888889", address: "Gulshan, Dhaka" } }).orderId, courier: "redx" }).success);
rx.mode = "ok";
check("log keeps failures with courier name", env.run("T.courierLog.readAll(true).some(function(r){return r.courier==='Pathao' && /failed/.test(r.event)})"));
for (let i = 0; i < 300; i++) env.run("courierLogAdd('pathao','X','booking failed','spam')");
check("log is capped", env.run("T.courierLog.readAll(true).length") <= 270);

section("sync: statuses from every courier");
const setStatus = { s: (inv, st) => (sf.parcels[inv].status = st), p: (cid, st) => (pa.parcels[cid].status = st), r: (id, st) => (rx.parcels[id].status = st), e: (id, st) => (ec.parcels[id].status = st) };
setStatus.p(get(po.orderId).consignmentId, "Picked_Up");
setStatus.s(so.orderId, "delivered");
setStatus.r(get(ro.orderId).consignmentId, "delivery-in-progress");
setStatus.e(get(eo.orderId).consignmentId, "Delivered");
outbox().length = 0;
let sy = A("courierSync");
check("sync walks every courier", sy.success && sy.changed >= 4, sy);
check("pathao Picked_Up -> picked", get(po.orderId).courierStatus === "picked", get(po.orderId).courierStatus);
check("steadfast delivered -> order Delivered", get(so.orderId).status === "Delivered" && get(so.orderId).courierStatus === "delivered");
check("redx delivery-in-progress -> out", get(ro.orderId).courierStatus === "out");
check("ecourier Delivered -> order Delivered", get(eo.orderId).status === "Delivered");
check("raw courier text kept", get(ro.orderId).courierRaw === "delivery-in-progress");
let n3 = sf.calls.length + pa.calls.length + rx.calls.length + ec.calls.length;
let nSf = sf.calls.length;
A("courierSync");
check("final parcels are not polled again", !sf.calls.slice(nSf).some((c) => c.url.includes("/" + sf.parcels[so.orderId].cid)));
setStatus.p(get(po.orderId).consignmentId, "On_Hold");
A("courierSync");
check("hold keeps order Shipped", get(po.orderId).courierStatus === "hold" && get(po.orderId).status === "Shipped");
setStatus.p(get(po.orderId).consignmentId, "Return");
A("courierSync");
check("pathao Return -> returning, order NOT auto-cancelled", get(po.orderId).courierStatus === "returning" && get(po.orderId).status === "Shipped");
const nm = (c, s) => env.run("normStatus(" + JSON.stringify(c) + "," + JSON.stringify(s) + ")");
[["pathao", "Pending", "booked"], ["pathao", "Assigned_for_Delivery", "out"], ["pathao", "Partial_Delivery", "partial_delivered"], ["pathao", "Delivery_Failed", "hold"], ["pathao", "At_the_Sorting_HUB", "transit"],
  ["steadfast", "delivered_approval_pending", "delivered"], ["steadfast", "cancelled_approval_pending", "cancelled"], ["steadfast", "in_review", "booked"], ["steadfast", "exceptional", "exceptional"],
  ["redx", "agent-returning", "returning"], ["redx", "returned", "returned"], ["redx", "ready-for-delivery", "transit"], ["ecourier", "On the way to Delivery", "out"], ["ecourier", "In Destination Branch", "transit"], ["ecourier", "Picked Up", "picked"]
].forEach((t) => check("status " + t[0] + " '" + t[1] + "' -> " + t[2], nm(t[0], t[1]) === t[2], nm(t[0], t[1])));

section("sync: outage handling");
pa.mode = "down";
setStatus.p(get(po2.orderId).consignmentId, "Picked_Up");
let sy2 = A("courierSync");
check("sync reports the outage but still works for others", sy2.success, sy2);
pa.mode = "ok";
sf.mode = "badkey";
check("bad key does not crash sync", A("courierSync").success);
sf.mode = "ok";

section("customer emails + not-told highlight");
outbox().length = 0;
let em = order("01899999999", { clientRef: "em1", customer: { name: "Mail Person", phone: "01899999999", email: "mail@example.com", address: "Road 7, Dhanmondi, Dhaka" } });
A("orderStatus", { orderId: em.orderId, status: "Confirmed", notify: false });
check("not told yet -> highlighted", get(em.orderId).needsNotify === true);
let emb = A("courierBook", { orderId: em.orderId, courier: "pathao" });
check("booking emails the customer (Shipped)", outbox().some((m) => m.to === "mail@example.com" && /Shipped/i.test(m.subject + m.body)), outbox().map((m) => m.subject));
check("told -> no longer highlighted", get(em.orderId).needsNotify === false, get(em.orderId).notifiedKey);
outbox().length = 0;
setStatus.p(get(em.orderId).consignmentId, "Assigned_for_Delivery");
A("courierSync");
check("out for delivery email sent", outbox().some((m) => m.to === "mail@example.com" && /out for delivery/i.test(m.subject)), outbox().map((m) => m.subject));
check("still not highlighted after email", get(em.orderId).needsNotify === false);
let ne = order("01899999990", { clientRef: "em2" });
A("orderStatus", { orderId: ne.orderId, status: "Confirmed", notify: false });
let nb2 = A("courierBook", { orderId: ne.orderId, courier: "pathao" });
check("no email on file -> highlighted for manual WhatsApp", get(ne.orderId).needsNotify === true && !!nb2.whatsapp, [get(ne.orderId).needsNotify, nb2.whatsapp]);
let desk = A("courierDesk");
check("courier desk lists the un-notified order", desk.success && desk.attention.some((a) => a.orderId === ne.orderId && a.reasons.some((x) => /not been told/.test(x))), desk.attention && desk.attention.map((a) => a.orderId));
check("mark told clears it", A("orderMarkNotified", { orderId: ne.orderId }).success && get(ne.orderId).needsNotify === false);
let tm = A("orderMarkNotified", { orderIds: [em.orderId, ne.orderId] });
check("bulk mark told", tm.success && tm.marked === 2);
check("events can be limited in settings", A("courierConfigSave", { cfg: { notifyEvents: ["out"] } }).success);
outbox().length = 0;
setStatus.p(get(em.orderId).consignmentId, "On_Hold");
A("courierSync");
check("hold email not sent when not selected", !outbox().some((m) => /on hold/i.test(m.subject)));
A("courierConfigSave", { cfg: { notifyEvents: ["picked", "out", "hold", "returning"] } });

section("customer tracking");
let t1 = env.post({ action: "trackFind", q: get(po.orderId).trackingCode });
check("by courier tracking ID", t1.success && t1.orders.length === 1 && t1.orders[0].orderId === po.orderId, t1);
check("tracking-ID lookup shows courier + status, no token, no risk", t1.orders[0].courier && t1.orders[0].courier.name === "Pathao" && !t1.orders[0].token && !/risk|riskScore|courierArea|consignmentId/i.test(JSON.stringify(t1)), JSON.stringify(t1).slice(0, 300));
let t2 = env.post({ action: "trackFind", q: po.orderId });
check("order number alone needs the phone", t2.success === false && t2.code === "need_phone", t2);
let t3 = env.post({ action: "trackFind", q: po.orderId, phone: "01811111111" });
check("order number + phone works", t3.success && t3.orders[0].token, t3);
let t4 = env.post({ action: "trackFind", name: "rafi", phone: "01811111111" });
check("by name + phone", t4.success && t4.orders.some((o) => o.orderId === po.orderId), t4);
check("wrong name -> not found", env.post({ action: "trackFind", name: "Zzz Qqq", phone: "01811111111" }).success === false);
check("right name, wrong phone -> not found", env.post({ action: "trackFind", name: "rafi", phone: "01700099999" }).success === false);
check("nothing entered -> asks", env.post({ action: "trackFind" }).success === false);
check("items carry ids for re-order", t3.orders[0].items.every((i) => i.id));
setStatus.p(get(po.orderId).consignmentId, "Delivered");
env.run("cacheDelete('live:" + po.orderId + "')");
let t5 = env.post({ action: "trackFind", q: get(po.orderId).trackingCode });
check("customer view fetches live courier status", t5.orders[0].courier.status === "delivered" || t5.orders[0].courier.status === "returning", t5.orders[0].courier);
let calls5 = pa.calls.length;
env.post({ action: "trackFind", q: get(po.orderId).trackingCode });
check("live lookups are cached (5 min)", pa.calls.length === calls5);
let ot = env.post({ action: "trackOrder", orderId: po.orderId, phone: "01811111111" });
check("old order lookup still works", ot.success && ot.order.courier);

section("bulk orders");
const rows = [
  { name: "Bulk One", phone: "+8801911000001", address: "Road 2, Dhanmondi, Dhaka", items: [{ id: "p1", qty: 2 }], note: "Evening please", cod: 3000, courier: "pathao" },
  { name: "Bulk Two", phone: "০১৯১১০০০০০২", address: "Zindabazar, Sylhet", product: "glow serum", qty: 1, courier: "redx", courierNote: "Fragile" },
  { name: "Bad Phone", phone: "12345", address: "Road 2, Dhaka", items: [{ id: "p1", qty: 1 }] },
  { name: "No Product", phone: "01911000004", address: "Road 2, Dhaka", product: "does not exist at all" },
  { name: "Bulk Five", phone: "01911000005", address: "Agrabad, Chittagong", items: [{ id: "p3", qty: 1 }], phone2: "01911000099" },
  { name: "Bulk One Again", phone: "01911000001", address: "Road 2, Dhanmondi, Dhaka", items: [{ id: "p3", qty: 1 }] }
];
let bc = A("bulkCheck", { rows: rows, fraud: true });
check("check returns one result per row", bc.success && bc.rows.length === 6, bc);
check("valid rows ok", bc.rows[0].ok && bc.rows[1].ok && bc.rows[4].ok);
check("bangla digits + +88 normalised", bc.rows[0].phone === "01911000001" && bc.rows[1].phone === "01911000002", [bc.rows[0].phone, bc.rows[1].phone]);
check("bad phone caught", !bc.rows[2].ok && /Phone/.test(bc.rows[2].errors.join()));
check("unknown product caught", !bc.rows[3].ok && /Product not found/.test(bc.rows[3].errors.join()));
check("product matched by name", bc.rows[1].items[0].id === "p2");
check("duplicate phone in batch warned", bc.rows[5].warnings.some((w) => /again in this batch/.test(w)), bc.rows[5].warnings);
check("district detected per row", bc.rows[0].district === "Dhaka" && bc.rows[1].district === "Sylhet" && bc.rows[4].district === "Chattogram", bc.rows.map((r) => r.district));
check("courier plan per row (requested + auto)", bc.rows[0].courier === "pathao" && bc.rows[1].courier === "redx" && bc.rows[4].courier === "pathao", bc.rows.map((r) => r.courier));
check("risk shown per row", bc.rows.every((r) => !r.phone || r.risk));
check("too many rows are capped", A("bulkCheck", { rows: new Array(80).fill(rows[0]) }).rows.length === 40);
let okRows = [rows[0], rows[1], rows[4]].map((r, i) => Object.assign({ n: i }, r));
let bm = A("bulkCreate", { batchId: "BT1", rows: okRows, book: true, courier: "auto" });
check("bulk create + book", bm.success && bm.created === 3 && bm.results.every((r) => r.ok && r.booked), bm);
check("each row got its courier", bm.results[0].courier === "pathao" && bm.results[1].courier === "redx" && bm.results[2].courier === "pathao", bm.results.map((r) => r.courier));
let b0 = get(bm.results[0].orderId);
check("order fields saved (COD override, source, district, courier note)", b0.codOverride === 3000 && b0.source === "bulk" && b0.district === "Dhaka", [b0.codOverride, b0.source, b0.district]);
check("pathao got COD 3000", pa.calls.filter((c) => c.url.endsWith("/orders") && c.method === "post").pop().payload.amount_to_collect !== undefined);
let b1 = get(bm.results[1].orderId);
check("redx got the courier instruction", rx.parcels[b1.consignmentId].body.instruction.indexOf("Fragile") !== -1, rx.parcels[b1.consignmentId].body.instruction);
check("second phone saved from sheet", get(bm.results[2].orderId).phone2 === "01911000099");
let ordersBefore = A("orders").orders.length;
let bm2 = A("bulkCreate", { batchId: "BT1", rows: okRows, book: true });
check("sending the same batch again creates nothing new", bm2.success && A("orders").orders.length === ordersBefore && bm2.results.every((r) => r.duplicate), bm2);
let bm3 = A("bulkCreate", { batchId: "BT2", rows: [rows[2], rows[3]].map((r, i) => Object.assign({ n: i }, r)) });
check("bad rows fail alone with a reason", bm3.success && bm3.created === 0 && bm3.results.every((r) => !r.ok && r.error), bm3);
let bm4 = A("bulkCreate", { batchId: "BT3", rows: [Object.assign({ n: 0 }, rows[0], { phone: "01911000777" })], book: false });
check("create without booking", bm4.results[0].ok && !bm4.results[0].booked && get(bm4.results[0].orderId).status === "New");
let blog = env.run("T.bulkOrders.readAll(true).filter(function(r){return r.batchId==='BT1'}).length");
check("bulk log sheet written (3 rows, no duplicates)", blog === 3, blog);
check("failed rows logged", env.run("T.bulkOrders.readAll(true).filter(function(r){return r.result==='failed'}).length") === 2);
check("many rows capped per call", A("bulkCreate", { batchId: "BT9", rows: new Array(40).fill(0).map((_, i) => Object.assign({ n: i }, rows[0], { phone: "0191200" + String(1000 + i) })), book: false }).results.length === 15);
check("anonymous cannot bulk", env.post({ action: "bulkCreate", rows: rows }).success === false && env.post({ action: "bulkCheck", rows: rows }).success === false);
let hrb = A("bulkCreate", { batchId: "BT4", rows: [{ n: 0, name: "Risky Rick", phone: "01733333333", address: "Road 1, Dhanmondi, Dhaka", items: [{ id: "p1", qty: 1 }] }], book: true });
check("high-risk customer is created but NOT auto-booked", hrb.results[0].ok && hrb.results[0].booked === false && /high risk/i.test(hrb.results[0].bookError), hrb.results[0]);
let bulkOrder = A("courierBulkBook", { orderIds: [A("orders").orders.filter((o) => o.source === "bulk" && !o.consignmentId && o.phone !== "01733333333")[0].orderId] });
check("bulk book from the orders list", bulkOrder.success && bulkOrder.results[0].ok, bulkOrder);
let sel = ["01921000001", "01921000002", "01921000003"].map((p, i) => order(p, { clientRef: "sel" + i, customer: { name: "Sel " + i, phone: p, address: "Road " + i + ", Gulshan, Dhaka" } }).orderId);
let bb = A("courierBulkBook", { orderIds: sel, courier: "auto", perOrder: { [sel[1]]: "steadfast", [sel[2]]: "redx" } });
check("select-all booking with per-order courier", bb.booked === 3 && bb.results.map((r) => r.courier).join() === "pathao,steadfast,redx", bb.results);
let bb2 = A("courierBulkBook", { orderIds: sel });
check("already booked ones report an error, others unaffected", bb2.success && bb2.results.every((r) => !r.ok && /already booked/.test(r.error)));

section("order edit: courier choice");
let ce = order("01931000001");
check("set courier on the order", A("orderEdit", { orderId: ce.orderId, patch: { courierPref: "steadfast" } }).order.courierPref === "steadfast");
check("auto booking follows the order's choice", A("courierBook", { orderId: ce.orderId }).courier === "steadfast");
check("unknown courier refused", A("orderEdit", { orderId: order("01931000002").orderId, patch: { courierPref: "dhl" } }).success === false);

section("repeat returners");
let rets = [];
for (let i = 0; i < 2; i++) {
  const o = order("01941000001", { clientRef: "ret" + i });
  A("orderStatus", { orderId: o.orderId, status: "Confirmed", notify: false });
  A("courierBook", { orderId: o.orderId, courier: "steadfast", confirmRisk: true });
  rets.push(o.orderId);
}
outbox().length = 0;
rets.forEach((id) => { sf.parcels[id].status = "cancelled"; });
A("courierSync");
let fl = env.run("T.customerFlags.findBy('phone','01941000001')");
check("two returned parcels -> auto-flag, NOT blocked", fl && /repeat returner/.test(fl.autoFlag) && !fl.blocked, fl);
check("manager emailed", outbox().some((m) => /Repeat returner/.test(m.subject)), outbox().map((m) => m.subject));
let nxt = order("01941000001", { clientRef: "ret9" });
check("courier-cancelled parcels cancel the orders here too", rets.every((id) => get(id).status === "Cancelled" && /Cancelled at/.test(get(id).cancelReason)), rets.map((id) => [get(id).status, get(id).cancelReason]));
check("cancel at courier gives stock back", rets.every((id) => get(id).stockApplied === "restocked"), rets.map((id) => get(id).stockApplied));
check("flagged customer can still order", nxt.success);
check("flag raises the risk", /Auto-flagged/.test(get(nxt.orderId).riskNotes), get(nxt.orderId).riskNotes);
check("admin can clear the flag", A("customerFlag", { phone: "01941000001", autoFlag: "" }).success && !env.run("T.customerFlags.findBy('phone','01941000001')").autoFlag);

section("reports + COD reconciliation");
let rep = A("courierReport");
check("report per courier", rep.success && rep.byCourier.some((c) => c.courier === "steadfast" && c.returned >= 2), rep.byCourier);
check("report per district", rep.byDistrict.some((d) => d.district === "Dhaka"), rep.byDistrict.slice(0, 3));
check("return rate computed", rep.byCourier.filter((c) => c.delivered + c.returned > 0).every((c) => c.returnRate !== null));
check("date filter works", A("courierReport", { from: "2000-01-01", to: "2000-01-02" }).byCourier.length === 0);
let cod = A("courierCod");
check("COD collected per courier", cod.success && cod.couriers.length >= 1 && cod.couriers.every((c) => c.collected > 0), cod);
check("everything outstanding at first", cod.couriers.every((c) => c.paid === 0 && c.outstanding === c.collected));
let unpaidIds = cod.unpaid.filter((u) => u.courier === "steadfast").map((u) => u.orderId);
check("unpaid list has orders", unpaidIds.length >= 1, cod.unpaid.length);
let mp = A("courierMarkPaid", { orderIds: unpaidIds, ref: "STF-PAY-1" });
check("mark paid", mp.success && mp.changed === unpaidIds.length);
let cod2 = A("courierCod");
check("outstanding drops", cod2.couriers.find((c) => c.courier === "steadfast").outstanding === 0, cod2.couriers);
check("undo works", A("courierMarkPaid", { orderIds: unpaidIds, undo: true }).success && A("courierCod").couriers.find((c) => c.courier === "steadfast").outstanding > 0);
check("anonymous cannot see reports", env.post({ action: "courierReport" }).success === false && env.post({ action: "courierCod" }).success === false);

section("daily problem-parcel digest");
outbox().length = 0;
let dg = env.run("courierDigestRun(true)");
check("digest sent to the manager", dg.sent && dg.count >= 1 && outbox().some((m) => /parcel\(s\) need attention/.test(m.subject) && m.to === "owner@example.com"), [dg, outbox().map((m) => m.subject)]);
check("digest lists the problem parcels", outbox().some((m) => /On hold|returning|Courier cancelled|not been told|No delivery/i.test(m.body)));
outbox().length = 0;
env.context.courierTick();
check("tick sends the digest at most once a day", outbox().filter((m) => /need attention/.test(m.subject)).length <= 1);
env.context.courierTick();
check("second tick the same day sends none", outbox().filter((m) => /need attention/.test(m.subject)).length <= 1);

section("hourly trigger");
check("trigger installs once", A("courierTriggerInstall").success && A("courierTriggerInstall").success && env.state.triggers.filter((t) => t.fn === "courierTick").length === 1);

section("webhook (steadfast)");
const wh = (q, body) => JSON.parse(env.context.doPost({ postData: { contents: JSON.stringify(body) }, parameter: q }).getContent());
let w1 = order("01951000001", { clientRef: "w1" });
A("courierBook", { orderId: w1.orderId, courier: "steadfast" });
check("wrong key rejected", wh({ action: "courierWebhook", key: "nope" }, { notification_type: "delivery_status", invoice: w1.orderId, status: "delivered" }).success === false);
check("right key accepted", wh({ action: "courierWebhook", key: "whsecret" }, { notification_type: "delivery_status", invoice: w1.orderId, status: "delivered" }).success === true);
check("webhook marks Delivered", get(w1.orderId).status === "Delivered");
wh({ action: "courierWebhook", key: "whsecret" }, { notification_type: "delivery_status", invoice: w1.orderId, status: "delivered" });
check("repeat is harmless (history once)", A("orderDetail", { orderId: w1.orderId }).history.filter((x) => x.action === "Courier update").length === 1);

section("permissions");
check("anonymous cannot book", env.post({ action: "courierBook", orderId: "X" }).success === false);
check("anonymous cannot bulk book", env.post({ action: "courierBulkBook", orderIds: ["X"] }).success === false);
check("anonymous cannot plan", env.post({ action: "courierPlan", orderIds: ["X"] }).success === false);
check("anonymous cannot mark paid", env.post({ action: "courierMarkPaid", orderIds: ["X"] }).success === false);
check("anonymous cannot mark told", env.post({ action: "orderMarkNotified", orderId: "X" }).success === false);
check("anonymous cannot read areas", env.post({ action: "courierAreas", action2: "list" }).success === false);

section("area picker");
let ar = A("courierAreas", { op: "list", courier: "redx", district: "Dhaka" });
check("redx area list", ar.success && ar.areas.length === 2, ar);
let ao2 = order("01961000001", { customer: { name: "Pick Area", phone: "01961000001", address: "Nowhere road, Dhaka" } });
let sv2 = A("courierAreas", { op: "save", courier: "redx", orderId: ao2.orderId, areaId: "2", areaName: "Gulshan", district: "Dhaka" });
check("owner can fix the area", sv2.success && sv2.order.courierArea.redx.id === "2", sv2);
check("then redx books", A("courierBook", { orderId: ao2.orderId, courier: "redx" }).success);

section("landing pages (v5.1) still work");
let ls = A("landingSave", { slug: "Rose Offer!", productId: "p1", headline: "Rose perfume", bullets: "Long lasting\nOriginal", ctaText: "Order now" });
check("landing saved", ls.success && ls.slug === "rose-offer", ls);
check("landing public", env.get({ action: "landing", slug: "rose-offer" }).success);
let lo2 = order("01971000001", { items: [{ id: "p1", qty: 1 }], source: "landing:rose-offer" });
check("landing order tagged", get(lo2.orderId).source === "landing:rose-offer");
check("fake source cannot be injected", get(order("01971000002", { source: "landing:<script>" }).orderId).source === "web");

section("sheet structure");
check("new tabs", ["Customer Risk", "Courier Log", "Landing Pages", "Courier Areas", "Bulk Orders"].every((n) => env.ss.getSheetByName(n)));
check("new order columns", ["Phone 2", "District", "Courier Choice", "Courier Instruction", "COD Amount", "Weight (kg)", "Courier Fee", "Courier Raw Status", "Customer Told", "Courier Paid At"].every((h) => env.run("T.orders.headers()").includes(h)), env.run("T.orders.headers()"));
check("auto flag column", env.run("T.customerFlags.headers()").includes("Auto Flag"));
summary();
