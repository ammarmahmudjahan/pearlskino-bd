import { useEffect, useState } from "react";

import { adminCall } from "../../lib/adminApi";
import { whatsappLink } from "../../lib/format";
import { Badge, Card, Field, Modal, Toggle, act, askConfirm, toast, useAdmin } from "../ui";

/* the normalised statuses every courier is mapped onto (the server uses the same keys) */
export const COURIER_TEXT = {
  booked: "Booked - waiting for pickup",
  picked: "Picked up",
  transit: "In transit",
  out: "Out for delivery",
  hold: "On hold",
  delivered: "Delivered",
  partial_delivered: "Partly delivered",
  returning: "Returning to you",
  returned: "Returned to you",
  cancelled: "Cancelled by courier",
  exceptional: "Problem - lost or damaged",
};

const COURIER_TONE = {
  delivered: "green", out: "blue", picked: "blue", transit: "blue", booked: "grey",
  partial_delivered: "amber", hold: "amber", returning: "red", returned: "red", cancelled: "red", exceptional: "red",
};

const RISK_TEXT = { low: "Low risk", medium: "Medium risk", high: "High risk", new: "New - unknown" };
const RISK_TONE = { low: "green", medium: "amber", high: "red", new: "grey" };

export function RiskBadge({ level, score }) {
  if (!level) return null;
  const hasScore = score !== null && score !== undefined && score !== "" && level !== "new";
  return <Badge tone={RISK_TONE[level] || "grey"}>{RISK_TEXT[level] || level}{hasScore ? ` · ${score}` : ""}</Badge>;
}

export function CourierBadge({ status }) {
  if (!status) return null;
  return <Badge tone={COURIER_TONE[status] || "blue"}>{COURIER_TEXT[status] || status}</Badge>;
}

function sourceLine(s) {
  if (s.state === "nodata") return "no record of this number";
  const bits = [];
  if (s.deliveredCount !== "" && s.deliveredCount !== undefined) bits.push(`delivered ${s.deliveredCount}`);
  if (s.cancelledCount !== "" && s.cancelledCount !== undefined) bits.push(`cancelled ${s.cancelledCount}`);
  if (s.cancellationRatio !== "" && s.cancellationRatio !== undefined) bits.push(`${s.cancellationRatio}% cancelled`);
  if (s.totalReports > 0) bits.push(`${s.totalReports} warning/report(s)`);
  if (!bits.length && s.note) return s.note;
  return bits.join(" · ") || "checked";
}

/* order screen: how risky is this order?  A signal only - the owner decides. */
export function RiskCard({ detail, orderId, reload }) {
  const { can } = useAdmin();
  const [busy, setBusy] = useState("");
  const risk = detail.risk || {};
  const sources = risk.sources || [];

  async function check(only) {
    setBusy(only || "all");
    const res = await act("riskCheck", { orderId, force: true, only: only || undefined });
    setBusy("");
    if (res) {
      if (res.courierNote) toast(res.courierNote, "error");
      reload();
    }
  }

  return (
    <Card title="Order risk" sub="A hint to help you decide - nothing is ever rejected automatically.">
      <div className="ad-btn-row" style={{ marginBottom: 8 }}>
        <RiskBadge level={risk.level} />
        {risk.score !== null && risk.score !== undefined && <span className="ad-muted">score {risk.score}/100</span>}
      </div>
      {risk.notes?.length > 0 && (
        <ul style={{ margin: "0 0 10px 18px", padding: 0, fontSize: 13 }}>
          {risk.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}

      {sources.length > 0 && (
        <div className="cr-risk">
          {risk.combined && (
            <div className="cr-risk-row all">
              <b>All couriers together</b>
              <span>delivered {risk.combined.delivered} · cancelled {risk.combined.cancelled}{risk.combined.cancellationRatio !== "" && ` · ${risk.combined.cancellationRatio}% cancelled`}</span>
            </div>
          )}
          {sources.map((s) => (
            <div key={s.courier} className="cr-risk-row">
              <b>{s.name}</b>
              <span>{sourceLine(s)}<small> · {s.checkedAt}</small></span>
            </div>
          ))}
        </div>
      )}
      {!sources.length && <div className="ad-note">No courier has been asked about this number yet.</div>}
      {sources.some((s) => s.state === "nodata") && sources.every((s) => s.state === "nodata") && (
        <div className="ad-note">None of the couriers has a record of this number (that is not the same as "safe").</div>
      )}

      {can("orders.courier") && (
        <div className="ad-btn-row" style={{ marginTop: 8 }}>
          <button type="button" className="ad-btn small" disabled={Boolean(busy) || !detail.courierReady} onClick={() => check("")} title={detail.courierReady ? "" : "Set up a courier in Couriers first"}>
            {busy === "all" ? "Checking…" : sources.length ? "Check all again" : "Check with all couriers"}
          </button>
          {(risk.couriers || []).map((c) => (
            <button key={c.id} type="button" className="ad-btn small ghost" disabled={Boolean(busy)} onClick={() => check(c.id)}>
              {busy === c.id ? "…" : `${c.name} only`}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

/* pick the right area at a courier when the address could not be matched */
function AreaPicker({ order, courier, onClose, onSaved }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminCall("courierAreas", { op: "list", courier, orderId: order.orderId })
      .then(setData)
      .catch((problem) => setData({ error: problem.message, areas: [] }));
  }, [courier, order.orderId]);

  const list = (data?.areas || []).filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 80);

  async function pick(a) {
    setBusy(true);
    const res = await act("courierAreas", { op: "save", courier, orderId: order.orderId, areaId: a.id, areaName: a.name, district: data.district, cityId: data.cityId }, "Area saved for this order.");
    setBusy(false);
    if (res) onSaved();
  }

  return (
    <Modal title={`${courier === "pathao" ? "Pathao zone" : "RedX area"} for ${order.orderId}`} onClose={onClose}>
      <div className="ad-form">
        <div className="ad-muted">Address: {order.address}{order.area ? `, ${order.area}` : ""} · District: {data?.district || "…"}</div>
        {data?.error && <div className="ad-note bad">{data.error}</div>}
        {data?.note && <div className="ad-note">{data.note}</div>}
        <input type="search" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="cr-arealist">
          {list.map((a) => (
            <button key={a.id} type="button" className="ad-btn small" disabled={busy} onClick={() => pick(a)}>{a.name}</button>
          ))}
          {data && !list.length && <span className="ad-muted">Nothing found.</span>}
        </div>
      </div>
    </Modal>
  );
}

/* order screen: book with a courier, see where the parcel is */
export function CourierCard({ detail, o, canEdit, reload, onChanged, cod: codIn, setCod: setCodIn }) {
  const { can } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [notify, setNotify] = useState(true);
  /* the same value as the "Cash to collect" box in the order form (one number, not two) */
  const [codOwn, setCodOwn] = useState(o.codOverride ?? "");
  const cod = setCodIn ? (codIn ?? "") : codOwn;
  const setCod = setCodIn || setCodOwn;
  const [instruction, setInstruction] = useState(o.courierNote || "");
  const [courier, setCourier] = useState(o.courierPref || "auto");
  const [plan, setPlan] = useState(null);
  const [areaFor, setAreaFor] = useState("");
  const booked = !!(o.courier && o.courierBookedAt);
  const bookable = canEdit && can("orders.courier") && !booked && o.delivery !== "Pickup" && ["New", "Confirmed", "Processing"].includes(o.status);
  const couriers = detail.couriers || [];

  useEffect(() => {
    if (!bookable || !couriers.length) return undefined;
    let alive = true;
    adminCall("courierPlan", { orderIds: [o.orderId] }).then((r) => alive && setPlan(r.plans?.[0] || null)).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.orderId, o.courierPref, o.district, o.address, bookable, couriers.length]);

  const chosen = courier === "auto" ? plan?.courier : courier;

  async function book(confirmRisk = false) {
    setBusy(true);
    try {
      const body = { orderId: o.orderId, courier: courier === "auto" ? undefined : courier, notify, confirmRisk };
      if (cod !== "" && cod !== null) body.codAmount = Number(cod);
      if (instruction.trim()) body.note = instruction.trim();
      const res = await adminCall("courierBook", body);
      toast(`Booked with ${couriers.find((c) => c.id === res.courier)?.name || res.courier}. Cash to collect: ${res.codAmount} Tk.`);
      reload();
      onChanged();
    } catch (problem) {
      if (problem.code === "risk_confirm" && (await askConfirm({ title: "Book a high-risk order?", message: problem.message, confirmLabel: "Book anyway" }))) {
        setBusy(false);
        return book(true);
      }
      if (problem.code !== "risk_confirm") toast(problem.message || "Could not book.", "error");
    }
    setBusy(false);
  }

  if (!booked && !bookable) {
    if (!can("orders.courier")) return null;
    return (
      <Card title="Courier">
        <div className="ad-muted">{o.delivery === "Pickup" ? "Pickup order - no courier needed." : "Only New, Confirmed or Processing orders can be booked."}</div>
      </Card>
    );
  }

  return (
    <Card title="Courier">
      {booked ? (
        <div className="ad-form">
          <div className="ad-btn-row"><Badge tone="blue">{o.courierName || o.courier}</Badge><CourierBadge status={o.courierStatus} /></div>
          <div className="ad-muted">
            {o.trackingCode && <>Tracking <b className="ad-mono">{o.trackingCode}</b> · </>}
            {o.consignmentId && o.consignmentId !== o.trackingCode && <>Consignment <b className="ad-mono">{o.consignmentId}</b> · </>}
            booked {o.courierBookedAt}
            {o.courierFee !== null && o.courierFee !== undefined && <> · courier fee {o.courierFee} Tk</>}
          </div>
          {o.courierRaw && <div className="ad-muted">The courier's own words: “{o.courierRaw}”</div>}
          <small className="ad-muted">The status is checked automatically every hour. When the courier confirms delivery, the order moves to Delivered by itself. Returned or cancelled parcels stay as they are - you decide about stock and returns.</small>
        </div>
      ) : (
        <div className="ad-form">
          {!detail.courierReady && <div className="ad-note bad">No courier is connected yet. Open <b>Couriers</b> in the menu and save the keys.</div>}
          <Field label="Courier">
            <select value={courier} onChange={(e) => setCourier(e.target.value)} disabled={!couriers.length}>
              <option value="auto">Auto-pick{plan?.courierName ? ` (now: ${plan.courierName})` : ""}</option>
              {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          {courier === "auto" && plan?.reason && <small className="ad-muted">Why: {plan.reason}</small>}
          {(chosen === "pathao" || chosen === "redx") && (
            <div className="ad-btn-row">
              <small className="ad-muted">District: <b>{o.district || plan?.district || "not detected"}</b></small>
              <button type="button" className="ad-btn small ghost" onClick={() => setAreaFor(chosen)}>Fix the {chosen === "pathao" ? "zone" : "area"}…</button>
            </div>
          )}
          <Field label="Cash to collect (Tk)" hint="Leave empty to use the order total (0 if already paid). Use 0 when the customer already paid.">
            <input type="number" min="0" value={cod} placeholder={o.paymentStatus === "Paid" ? "0 (paid)" : String(o.total)} onChange={(e) => setCod(e.target.value)} />
          </Field>
          <Field label="Special instruction for the courier" hint="Pathao and RedX show this to the rider; Steadfast shows it as a note.">
            <input value={instruction} maxLength={200} placeholder="e.g. Call before coming, fragile" onChange={(e) => setInstruction(e.target.value)} />
          </Field>
          {o.note && <div className="ad-note"><b>Customer's own request:</b> {o.note} <small>(sent with the instruction)</small></div>}
          <Toggle checked={notify} onChange={setNotify} label="Tell the customer it is on the way" hint="Uses the same email / WhatsApp rules as a Shipped status." />
          <button type="button" className="ad-btn primary" disabled={busy || !detail.courierReady || (courier === "auto" && !plan?.courier)} onClick={() => book(false)}>
            {busy ? "Booking…" : `Book with ${courier === "auto" ? plan?.courierName || "auto-pick" : couriers.find((c) => c.id === courier)?.name}`}
          </button>
          <small className="ad-muted">The order becomes Shipped. If the courier is down nothing changes - you can still ship by hand and type the tracking code.</small>
        </div>
      )}
      {areaFor && <AreaPicker order={o} courier={areaFor} onClose={() => setAreaFor("")} onSaved={() => { setAreaFor(""); reload(); }} />}
    </Card>
  );
}

/* "the customer has not been told" banner, with the one-tap fixes */
export function TellCustomerBar({ o, detail, reload, onChanged }) {
  const { can } = useAdmin();
  if (!o.needsNotify || !can("orders.notify")) return null;
  const text = detail.whatsapp?.text || "";
  const to = detail.whatsapp?.to || o.whatsapp || o.phone;
  const what = o.courierStatusText ? `${o.status} · ${o.courierStatusText}` : o.status;

  async function done() {
    if (await act("orderMarkNotified", { orderId: o.orderId, via: "WhatsApp or phone" }, "Marked as told.")) { reload(); onChanged(); }
  }

  return (
    <div className="ad-note warn cr-tell">
      <div><b>The customer has not been told the latest update</b> ({what}). {o.email ? "The email did not go out." : "No email on this order."}</div>
      <div className="ad-btn-row">
        <button type="button" className="ad-btn small wa" onClick={() => { const url = whatsappLink(to, text); if (url) window.open(url, "_blank", "noopener"); }}>Open WhatsApp</button>
        {o.email && <button type="button" className="ad-btn small" onClick={async () => { if (await act("orderNotify", { orderId: o.orderId, what: "customerEmail", kind: "status" }, "Email sent.")) { await done(); } }}>Send email</button>}
        <button type="button" className="ad-btn small primary" onClick={done}>I told them</button>
      </div>
    </div>
  );
}
