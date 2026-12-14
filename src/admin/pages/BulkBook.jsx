import { useEffect, useMemo, useState } from "react";

import "../courier.css";
import { adminCall } from "../../lib/adminApi";
import { Badge, Modal, Spinner, Toggle, toast } from "../ui";

/* book many selected orders at once - one courier for all, or a courier per order */
export default function BulkBookModal({ orders, onClose, onDone }) {
  const ids = useMemo(() => orders.map((o) => o.orderId), [orders]);
  const [plans, setPlans] = useState(null);
  const [active, setActive] = useState([]);
  const [choice, setChoice] = useState({});
  const [all, setAll] = useState("");
  const [confirmRisk, setConfirmRisk] = useState(false);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState({});
  const [progress, setProgress] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const merged = {};
      let act = [];
      try {
        for (let s = 0; s < ids.length; s += 100) {
          const r = await adminCall("courierPlan", { orderIds: ids.slice(s, s + 100) });
          r.plans.forEach((p) => { merged[p.orderId] = p; });
          act = r.active;
        }
        if (alive) { setPlans(merged); setActive(act); }
      } catch (problem) {
        toast(problem.message, "error");
        if (alive) setPlans({});
      }
    })();
    return () => { alive = false; };
  }, [ids]);

  const shown = (id) => choice[id] || all || plans?.[id]?.courier || "";

  async function run() {
    setBusy(true);
    const out = { ...results };
    const todo = ids.filter((id) => !out[id]?.ok);
    try {
      for (let s = 0; s < todo.length; s += 12) {
        setProgress(`${Math.min(s + 12, todo.length)} / ${todo.length}`);
        const part = todo.slice(s, s + 12);
        const perOrder = Object.fromEntries(part.map((id) => [id, shown(id)]).filter(([, c]) => c));
        const res = await adminCall("courierBulkBook", { orderIds: part, perOrder, confirmRisk, notify });
        res.results.forEach((r) => { out[r.orderId] = r; });
        setResults({ ...out });
      }
    } catch (problem) {
      toast(problem.message || "Stopped.", "error");
    }
    setProgress("");
    setBusy(false);
    const ok = Object.values(out).filter((r) => r.ok).length;
    toast(`${ok} parcel(s) booked${ok < ids.length ? `, ${ids.length - ok} not booked - see the red rows` : ""}.`, ok < ids.length ? "error" : "ok");
  }

  const done = Object.values(results).filter((r) => r.ok).length;

  return (
    <Modal
      wide
      title={`Book ${ids.length} order${ids.length === 1 ? "" : "s"} with a courier`}
      onClose={busy ? () => {} : () => (done ? onDone() : onClose())}
      footer={
        <>
          <button type="button" className="ad-btn ghost" disabled={busy} onClick={() => (done ? onDone() : onClose())}>{done ? "Done" : "Cancel"}</button>
          <button type="button" className="ad-btn primary" disabled={busy || !plans || done === ids.length} onClick={run}>{busy ? `Booking… ${progress}` : done ? "Book the rest" : "Book now"}</button>
        </>
      }
    >
      {!plans ? <Spinner /> : (
        <div className="ad-form">
          <div className="bk-bar">
            <label>Courier for all&nbsp;
              <select value={all} onChange={(e) => { setAll(e.target.value); setChoice({}); }}>
                <option value="">Auto-pick for each</option>
                {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <Toggle checked={notify} onChange={setNotify} label="Tell customers (Shipped)" />
            <Toggle checked={confirmRisk} onChange={setConfirmRisk} label="Also book high-risk orders" hint="Off: high-risk orders are skipped with a note." />
          </div>
          <div className="bk-wrap">
            <table className="bk-table" style={{ minWidth: 700 }}>
              <thead><tr><th>Order</th><th>Customer</th><th>District</th><th>Courier</th><th>Result</th></tr></thead>
              <tbody>
                {orders.map((o) => {
                  const r = results[o.orderId];
                  const p = plans[o.orderId] || {};
                  return (
                    <tr key={o.orderId} className={r ? (r.ok ? "done" : "bad") : ""}>
                      <td><b>{o.orderId}</b><div className="bk-msg i">{o.status}</div></td>
                      <td>{o.name}<div className="bk-msg i">{o.phone}</div>{o.riskLevel === "high" && <Badge tone="red">High risk</Badge>}</td>
                      <td>{p.district || "-"}</td>
                      <td>
                        <select value={shown(o.orderId)} onChange={(e) => setChoice((c) => ({ ...c, [o.orderId]: e.target.value }))} disabled={Boolean(r?.ok)}>
                          <option value="">{p.courier ? "—" : "(none)"}</option>
                          {active.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        {!choice[o.orderId] && !all && p.reason && <div className="bk-msg i">{p.reason}</div>}
                      </td>
                      <td>{r ? (r.ok ? <div className="bk-msg i">Booked with <b>{r.courierName}</b> <span className="ad-mono">{r.tracking}</span></div> : <div className="bk-msg e">{r.error}</div>) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <small className="ad-muted">Only New, Confirmed or Processing orders can be booked. Already booked ones are reported, never booked twice.</small>
        </div>
      )}
    </Modal>
  );
}
