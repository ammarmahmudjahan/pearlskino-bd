import { useState } from "react";

import "../courier.css";
import { API_URL } from "../../config/api";
import { adminCall } from "../../lib/adminApi";
import { formatDate, money, todayKey, whatsappLink } from "../../lib/format";
import { Badge, Card, Empty, ErrorBox, Field, PageHead, Spinner, Tabs, Toggle, act, askConfirm, toast, useAdmin, useLoad } from "../ui";
import { CourierBadge, COURIER_TEXT } from "./Courier";

const WHERE = {
  steadfast: "Steadfast merchant panel → API settings → generate the API key and secret key.",
  pathao: "Pathao merchant panel → Developer API (parcel.pathao.com/courier/developer-api): Client ID and Client secret. The email and password are the ones you log in to Pathao with. The Store ID is in Pathao → Stores.",
  redx: "RedX merchant panel → Developer API page: copy the access token. The pickup store ID is in RedX → Pickup stores.",
  ecourier: "eCourier gives you the API key, API secret and User ID with your merchant account (ask your account manager if you cannot find them). Ask them for your package code too.",
  paperfly: "Paperfly does not publish its API. Ask Paperfly for the API document and send it to me - until then the keys are only stored.",
  carrybee: "Carrybee's API document is needed before this can be switched on. Keys are only stored for now.",
};

/* ------------------------------------------------------------------ */
/* setup: one card per courier                                          */
/* ------------------------------------------------------------------ */
function CourierSetup({ c, canEdit, reload }) {
  const [typed, setTyped] = useState({});
  const [enabled, setEnabled] = useState(c.enabled);
  const [sandbox, setSandbox] = useState(c.sandbox);
  const [baseUrl, setBaseUrl] = useState(c.baseUrl || "");
  const [fields, setFields] = useState(() => Object.fromEntries(c.fields.map((f) => [f.k, f.value])));
  const [busy, setBusy] = useState("");
  const h = c.health || {};

  const dirty = Object.keys(typed).length > 0 || enabled !== c.enabled || sandbox !== c.sandbox || baseUrl !== (c.baseUrl || "") || c.fields.some((f) => fields[f.k] !== f.value);

  async function save(test) {
    setBusy(test ? "test" : "save");
    try {
      const filled = Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== ""));
      if (Object.keys(filled).length) await adminCall("secretsSave", { secrets: filled });
      await adminCall("courierConfigSave", { couriers: { [c.id]: { enabled, sandbox, baseUrl, ...fields } } });
      setTyped({});
      if (test) {
        const r = await adminCall("courierHealth", { courier: c.id, run: true });
        if (r.test?.ok) toast(`${c.name} answered - the connection works${r.test.balance !== null && r.test.balance !== undefined ? ` (balance ${r.test.balance} Tk)` : ""}.`);
        else toast(`${c.name} problem: ${r.test?.error || "no answer"}`, "error");
      } else toast(`${c.name} saved.`);
      reload();
    } catch (problem) {
      toast(problem.message || "Could not save.", "error");
    }
    setBusy("");
  }

  const status = !c.supported ? <Badge tone="grey">Waiting for API document</Badge> : c.ready ? (c.enabled ? <Badge tone="green">Ready</Badge> : <Badge tone="amber">Ready, switched off</Badge>) : <Badge tone="amber">Not set up</Badge>;

  return (
    <Card title={c.name} actions={status}>
      <div className="ad-form">
        {c.note && <div className="ad-note">{c.note}</div>}
        <small className="ad-muted">{WHERE[c.id]}</small>

        <div className="cr-grid">
          {c.secrets.map((s) => (
            <Field key={s.key} label={s.label} hint={s.help || undefined}>
              <input
                type="password"
                autoComplete="new-password"
                disabled={!canEdit}
                value={typed[s.key] ?? ""}
                placeholder={s.set ? "✓ saved (type to replace)" : "paste it here"}
                onChange={(e) => setTyped((t) => ({ ...t, [s.key]: e.target.value }))}
              />
            </Field>
          ))}
          {c.fields.map((f) => (
            <Field key={f.k} label={f.label} hint={f.help}>
              {f.type === "select" ? (
                <select disabled={!canEdit} value={fields[f.k]} onChange={(e) => setFields((x) => ({ ...x, [f.k]: e.target.value }))}>
                  {f.options.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input disabled={!canEdit} value={fields[f.k]} onChange={(e) => setFields((x) => ({ ...x, [f.k]: e.target.value }))} />
              )}
            </Field>
          ))}
        </div>

        {c.supported && (
          <>
            <Toggle checked={enabled} onChange={setEnabled} disabled={!canEdit} label={`Use ${c.name} for bookings`} hint="Switch off to stop auto-pick and bulk booking from using it, without losing the keys." />
            <details>
              <summary style={{ cursor: "pointer", fontWeight: 600 }}>Advanced: test mode and address</summary>
              <div className="ad-form" style={{ marginTop: 8 }}>
                {c.sandboxUrl && <Toggle checked={sandbox} onChange={setSandbox} disabled={!canEdit} label="Test (sandbox) mode" hint={`Uses ${c.sandboxUrl}. Real parcels are not created.`} />}
                <Field label="API address (leave empty for the normal one)" hint={`Normal: ${c.defaultUrl}. If ${c.name} changes its API address, paste the new one here.`}>
                  <input disabled={!canEdit} value={baseUrl} placeholder={c.defaultUrl} onChange={(e) => setBaseUrl(e.target.value)} />
                </Field>
              </div>
            </details>
          </>
        )}

        {c.supported && (
          <div className="ad-muted" style={{ fontSize: 13 }}>
            {h.lastOk && <>Last good answer: {h.lastOk}. </>}
            {h.selfTestAt && <>Last test: {h.selfTestAt} ({h.selfTestOk ? "ok" : "failed"}){h.balance !== null && h.balance !== undefined ? ` · balance ${h.balance} Tk` : ""}. </>}
            {h.fails > 0 && <Badge tone="red">{h.fails} failure(s) in a row</Badge>}
            {h.lastError && <><br />Last problem: {h.lastError} ({h.lastErrorAt})</>}
          </div>
        )}

        {canEdit && (
          <div className="ad-btn-row">
            <button type="button" className="ad-btn primary" disabled={!dirty || Boolean(busy)} onClick={() => save(false)}>{busy === "save" ? "Saving…" : "Save"}</button>
            {c.supported && <button type="button" className="ad-btn" disabled={Boolean(busy)} onClick={() => save(true)}>{busy === "test" ? "Testing…" : "Save & test connection"}</button>}
          </div>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* rules: which courier, fraud, emails                                  */
/* ------------------------------------------------------------------ */
function Rules({ data, canEdit, reload }) {
  const [cfg, setCfg] = useState(data.cfg);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setCfg((c) => ({ ...c, [k]: v }));
  const supported = data.couriers.filter((c) => c.supported);
  const fraudCapable = supported.filter((c) => c.fraud);
  const toggleIn = (key, id) => set(key, cfg[key].includes(id) ? cfg[key].filter((x) => x !== id) : [...cfg[key], id]);
  const order = [...cfg.priority.filter((id) => supported.some((c) => c.id === id)), ...supported.map((c) => c.id).filter((id) => !cfg.priority.includes(id))];

  function move(id, dir) {
    const i = order.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    set("priority", next);
  }

  async function save() {
    setBusy(true);
    const res = await act("courierConfigSave", { cfg: { ...cfg, priority: order } }, "Rules saved.");
    setBusy(false);
    if (res) reload();
  }

  async function trigger() {
    if (await act("courierTriggerInstall", {}, "Hourly check switched on.")) reload();
  }

  const name = (id) => data.couriers.find((c) => c.id === id)?.name || id;
  const hookKey = data.couriers.find((c) => c.id === "steadfast")?.secrets.find((s) => s.key === "STEADFAST_WEBHOOK_KEY")?.set;

  return (
    <>
      <Card title="Which courier gets the parcel?" sub="You can always change it on an order, or for many orders at once.">
        <div className="ad-form">
          <Field label="Default">
            <select disabled={!canEdit} value={cfg.rule} onChange={(e) => set("rule", e.target.value)}>
              <option value="auto">Auto-pick (recommended)</option>
              {supported.map((c) => <option key={c.id} value={c.id}>Always {c.name}</option>)}
            </select>
          </Field>
          {cfg.rule === "auto" && (
            <>
              <div className="ad-note">
                Auto-pick looks at the couriers that are ready and switched on. It keeps the ones that cover the customer's area, then follows your order below -
                unless one courier has delivered clearly better (10+ points, at least 5 parcels) in that district in <b>your own</b> past orders.
                There is no courier that can tell "who is closest", so this is the honest version of it.
              </div>
              <strong>Priority order</strong>
              <ol className="cr-prio">
                {order.map((id, i) => (
                  <li key={id}>
                    <span>{name(id)}</span>
                    <span>
                      <button type="button" className="ad-btn small ghost" disabled={!canEdit || i === 0} onClick={() => move(id, -1)} aria-label="Move up">▲</button>
                      <button type="button" className="ad-btn small ghost" disabled={!canEdit || i === order.length - 1} onClick={() => move(id, 1)} aria-label="Move down">▼</button>
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </Card>

      <Card title="Fraud check" sub="Every courier is asked about the customer's phone number; results are kept for 14 days.">
        <div className="ad-form">
          <Toggle checked={cfg.fraudAtOrder} onChange={(v) => set("fraudAtOrder", v)} disabled={!canEdit} label="Check every new order automatically" hint="Adds a few seconds to checkout when the courier answers slowly. Switch off to check only when you press the button." />
          <div>
            <strong>Ask these couriers</strong>
            <div className="cr-checks">
              {fraudCapable.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" disabled={!canEdit} checked={cfg.fraudCouriers.length === 0 || cfg.fraudCouriers.includes(c.id)} onChange={() => {
                    const all = fraudCapable.map((x) => x.id);
                    const cur = cfg.fraudCouriers.length === 0 ? all : cfg.fraudCouriers;
                    const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id];
                    set("fraudCouriers", next.length === all.length ? [] : next);
                  }} /> {c.name}
                </label>
              ))}
            </div>
            <small className="ad-muted">RedX has no public fraud-check, so it is skipped. The result is a hint: the worst opinion counts, and "no record" is never shown as "safe".</small>
          </div>
          <Field label="Flag a customer after this many returned parcels" hint="Only a flag and an email to you - the customer is never blocked automatically.">
            <input type="number" min="1" max="10" disabled={!canEdit} value={cfg.returnFlagAt} onChange={(e) => set("returnFlagAt", Number(e.target.value) || 2)} />
          </Field>
        </div>
      </Card>

      <Card title="Telling customers" sub="Status emails for the courier's own events (the normal order-status emails are in Settings → Notifications).">
        <div className="ad-form">
          <div className="cr-checks">
            {Object.entries(COURIER_TEXT).filter(([k]) => ["picked", "out", "hold", "returning", "returned", "delivered"].includes(k)).map(([k, label]) => (
              <label key={k}><input type="checkbox" disabled={!canEdit} checked={cfg.notifyEvents.includes(k)} onChange={() => toggleIn("notifyEvents", k)} /> {label}</label>
            ))}
          </div>
          <small className="ad-muted">Customers without an email are not forgotten: the order is highlighted for you with a WhatsApp button until you press "I told them".</small>
          <Toggle checked={cfg.digest} onChange={(v) => set("digest", v)} disabled={!canEdit} label="Daily problem-parcels email to you" hint="Sent once a day after 9am when something is on hold, returning, stuck, or a customer was not told." />
          <Field label="Call a parcel 'stuck' after (days)"><input type="number" min="1" max="14" disabled={!canEdit} value={cfg.digestDays} onChange={(e) => set("digestDays", Number(e.target.value) || 3)} /></Field>
        </div>
      </Card>

      <Card title="Automatic checking" sub="Google runs this for you once an hour.">
        <div className="ad-form">
          <div className="ad-btn-row">
            {data.trigger ? <Badge tone="green">Hourly check on</Badge> : <Badge tone="amber">Hourly check off</Badge>}
            <button type="button" className="ad-btn small" disabled={!canEdit} onClick={trigger}>{data.trigger ? "Re-install" : "Switch on"}</button>
            <button type="button" className="ad-btn small" onClick={async () => { const r = await act("courierSync", {}); if (r) toast(`Looked at ${r.checked || 0} parcel(s), ${r.changed || 0} changed.`); }}>Check parcels now</button>
            <button type="button" className="ad-btn small" onClick={async () => { const r = await act("courierDigest", {}); if (r) toast(r.sent ? `Email sent (${r.count} parcels).` : r.count ? `Not sent: ${r.error || "email failed"}` : "Nothing needs attention right now."); }}>Send the problem email now</button>
          </div>
          <details>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Optional: live updates from Steadfast (webhook)</summary>
            <div className="ad-note" style={{ marginTop: 8 }}>
              The hourly check is enough. If you also want Steadfast to push updates, save a long random text as the Steadfast webhook key, then give Steadfast this address:
              <div className="ad-mono" style={{ wordBreak: "break-all", margin: "6px 0" }}>{API_URL}?action=courierWebhook&amp;key={hookKey ? "YOUR-WEBHOOK-KEY" : "(save a webhook key first)"}</div>
              Google does not let a script read the Bearer header Steadfast sends, so the secret sits in the address instead.
            </div>
          </details>
        </div>
      </Card>

      {canEdit && <div style={{ marginBottom: 20 }}><button type="button" className="ad-btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save rules"}</button></div>}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* attention list                                                       */
/* ------------------------------------------------------------------ */
function Desk() {
  const { go, can } = useAdmin();
  const { data, loading, error, reload } = useLoad("courierDesk");
  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const list = data.attention || [];
  if (!list.length) return <Empty>Nothing needs attention. Every booked parcel is moving and every customer has been told.</Empty>;

  return (
    <div className="ad-tablewrap">
      <table className="ad-table">
        <thead><tr><th>Order</th><th>Customer</th><th>Parcel</th><th>Why it is here</th><th></th></tr></thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.orderId} className={p.needsNotify ? "cr-hot" : ""}>
              <td><strong>{p.orderId}</strong><small>{p.status}</small></td>
              <td>{p.name}<small>{p.phone}{p.phone2 ? ` / ${p.phone2}` : ""}{p.district ? ` · ${p.district}` : ""}</small></td>
              <td>{p.courierName || "-"}<small className="ad-mono">{p.trackingCode}</small>{p.courierStatus && <small><CourierBadge status={p.courierStatus} /></small>}{p.days > 0 && <small>{p.days} day(s) since booking</small>}</td>
              <td><ul className="cr-reasons">{p.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></td>
              <td>
                <div className="ad-btn-row">
                  <button type="button" className="ad-btn small" onClick={() => go("orders", { open: p.orderId })}>Open</button>
                  {p.whatsapp?.to && <a className="ad-btn small wa" target="_blank" rel="noreferrer" href={whatsappLink(p.whatsapp.to, p.whatsapp.text)}>WhatsApp</a>}
                  {p.needsNotify && can("orders.notify") && <button type="button" className="ad-btn small primary" onClick={async () => { if (await act("orderMarkNotified", { orderId: p.orderId }, "Marked as told.")) reload(); }}>I told them</button>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* return report                                                        */
/* ------------------------------------------------------------------ */
function DateRange({ from, to, setFrom, setTo }) {
  return (
    <div className="ad-daterow">
      <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
      <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
      {(from || to) && <button type="button" className="ad-chipbtn clear" onClick={() => { setFrom(""); setTo(""); }}>✕ All dates</button>}
    </div>
  );
}

const rate = (v) => (v === null || v === undefined ? "-" : `${v}%`);
const rateTone = (v) => (v === null ? "grey" : v >= 30 ? "red" : v >= 15 ? "amber" : "green");

function Report() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, loading, error, reload } = useLoad("courierReport", { from, to }, [from, to]);

  return (
    <>
      <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
      {loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : !data.byCourier.length ? <Empty>No booked parcels in this range.</Empty> : (
        <>
          <Card title="Per courier" sub="Return rate = returned or cancelled out of the parcels that already finished.">
            <div className="ad-tablewrap">
              <table className="ad-table">
                <thead><tr><th>Courier</th><th className="num">Booked</th><th className="num">Delivered</th><th className="num">Returned</th><th className="num">On the way</th><th>Return rate</th></tr></thead>
                <tbody>
                  {data.byCourier.map((c) => (
                    <tr key={c.courier}><td><strong>{c.name}</strong></td><td className="num">{c.booked}</td><td className="num">{c.delivered}</td><td className="num">{c.returned}</td><td className="num">{c.open}</td><td><Badge tone={rateTone(c.returnRate)}>{rate(c.returnRate)}</Badge></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Per district" sub="Which courier works best where. Auto-pick uses exactly these numbers.">
            <div className="ad-tablewrap">
              <table className="ad-table">
                <thead><tr><th>District</th><th>Courier</th><th className="num">Booked</th><th className="num">Delivered</th><th className="num">Returned</th><th>Return rate</th></tr></thead>
                <tbody>
                  {data.byDistrict.map((d) => (
                    <tr key={`${d.district}|${d.courier}`}><td>{d.district}</td><td>{d.name}</td><td className="num">{d.booked}</td><td className="num">{d.delivered}</td><td className="num">{d.returned}</td><td><Badge tone={rateTone(d.returnRate)}>{rate(d.returnRate)}</Badge></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* COD cash                                                             */
/* ------------------------------------------------------------------ */
function Cod() {
  const { can } = useAdmin();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sel, setSel] = useState(() => new Set());
  const [ref, setRef] = useState("");
  const { data, loading, error, reload } = useLoad("courierCod", { from, to }, [from, to]);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const unpaid = data.unpaid || [];
  const pickedSum = unpaid.filter((u) => sel.has(u.orderId)).reduce((s, u) => s + u.cod, 0);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function markPaid() {
    if (!sel.size) return;
    if (!(await askConfirm({ title: `Mark ${sel.size} parcel(s) as paid out?`, message: `${money(pickedSum)} that the courier has paid you${ref ? ` (ref ${ref})` : ""}.`, confirmLabel: "Mark paid" }))) return;
    if (await act("courierMarkPaid", { orderIds: [...sel], ref }, "Marked as paid.")) { setSel(new Set()); setRef(""); reload(); }
  }

  return (
    <>
      <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
      {!data.couriers.length ? <Empty>No delivered COD parcels yet.</Empty> : (
        <>
          <div className="cr-stats">
            {data.couriers.map((c) => (
              <div key={c.courier} className="cr-stat">
                <b>{c.name}</b>
                <div>Collected <strong>{money(c.collected)}</strong> ({c.parcels} parcels)</div>
                <div>Paid out <strong>{money(c.paid)}</strong></div>
                <div className={c.outstanding > 0 ? "cr-owed" : ""}>Still to receive <strong>{money(c.outstanding)}</strong> ({c.unpaidParcels})</div>
              </div>
            ))}
          </div>
          <Card title="Not paid out yet" sub="When a courier transfers money to you, tick those parcels and press Mark paid.">
            {can("orders.courier") && (
              <div className="ad-btn-row" style={{ marginBottom: 10 }}>
                <input placeholder="Payment reference (optional)" value={ref} onChange={(e) => setRef(e.target.value)} />
                <button type="button" className="ad-btn primary" disabled={!sel.size} onClick={markPaid}>Mark paid {sel.size ? `(${sel.size} · ${money(pickedSum)})` : ""}</button>
                <button type="button" className="ad-btn ghost" onClick={() => setSel(new Set(sel.size === unpaid.length ? [] : unpaid.map((u) => u.orderId)))}>{sel.size === unpaid.length && unpaid.length ? "Clear" : "Select all"}</button>
              </div>
            )}
            <div className="ad-tablewrap">
              <table className="ad-table">
                <thead><tr><th style={{ width: 34 }}></th><th>Order</th><th>Courier</th><th>Tracking</th><th className="num">COD</th><th className="num">Days</th></tr></thead>
                <tbody>
                  {unpaid.map((u) => (
                    <tr key={u.orderId}>
                      <td><input type="checkbox" checked={sel.has(u.orderId)} onChange={() => toggle(u.orderId)} aria-label={`Select ${u.orderId}`} /></td>
                      <td><strong>{u.orderId}</strong><small>{u.name}</small></td>
                      <td>{u.courierName}</td>
                      <td className="ad-mono">{u.trackingCode}</td>
                      <td className="num">{money(u.cod)}</td>
                      <td className="num">{u.days}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
export default function Couriers() {
  const { can } = useAdmin();
  const { data, loading, error, reload } = useLoad("courierConfig");
  const { data: desk } = useLoad("courierDesk");
  const [tab, setTab] = useState("setup");
  const canEdit = can("settings.secrets");

  return (
    <>
      <PageHead title="Couriers" sub="Connect your couriers once. Everything else - booking, fraud check, tracking, reports - uses these settings.">
        <button type="button" className="ad-btn" onClick={reload}>Refresh</button>
      </PageHead>
      <Tabs
        tabs={[["setup", "Connections"], ["rules", "Rules"], ["desk", "Needs attention", desk?.total], ["report", "Return report"], ["cod", "COD cash"]]}
        value={tab}
        onChange={setTab}
      />
      {tab === "setup" && (loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : (
        <>
          {!canEdit && <div className="ad-note">Only the owner can change keys. You can see which couriers are connected.</div>}
          <div className="cr-cards">{data.couriers.map((c) => <CourierSetup key={c.id} c={c} canEdit={canEdit} reload={reload} />)}</div>
          <small className="ad-muted">Keys are stored in your Google Apps Script's private properties - never in the website or on GitHub. {formatDate(todayKey())}</small>
        </>
      ))}
      {tab === "rules" && (loading ? <Spinner /> : error ? <ErrorBox error={error} onRetry={reload} /> : <Rules data={data} canEdit={canEdit} reload={reload} />)}
      {tab === "desk" && <Desk />}
      {tab === "report" && <Report />}
      {tab === "cod" && <Cod />}
    </>
  );
}
