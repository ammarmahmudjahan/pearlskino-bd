import { useMemo, useRef, useState } from "react";

import "../courier.css";
import { adminCall } from "../../lib/adminApi";
import { downloadFile, isBdMobile, normalizePhone, toCsv } from "../../lib/format";
import { newRow, parseFacebookText, parseFile, parsePasted, templateCsv } from "../../lib/bulkParse";
import { printLabels } from "../labels";
import { Badge, Field, Modal, Toggle, askConfirm, toast, useLoad } from "../ui";
import { RiskBadge } from "./Courier";

const MODES = [
  ["paste", "Paste from Excel / Sheets"],
  ["facebook", "Paste Facebook / Messenger text"],
  ["file", "Upload CSV / Excel"],
  ["table", "Type in a table"],
];

const HELP = {
  paste: "Copy the cells (with the header row if you have one) in Excel or Google Sheets and paste them here. Columns it understands: name, phone, phone 2, address, district, product, qty, cod, note, courier, courier note. Without a header row the order is name, phone, address, product, qty, cod, note.",
  facebook: "Paste customers' messages from Messenger / Facebook. Put a blank line between two customers. Lines like \"Name:\", \"Mobile:\", \"Address:\", \"Product:\", \"Qty:\", \"COD:\" (English or Bangla) are used; plain text such as \"Rafiq 01712345678 Mirpur 10 Dhaka 2 pcs glow serum cod 1600\" is understood too. You check everything before anything is created.",
  file: "Choose a .csv or .xlsx file. The first row can be a header. Download the template to see the columns.",
  table: "Fill the table yourself. Add as many rows as you need.",
};

export default function BulkOrdersModal({ onClose, onDone }) {
  const { data: catalog } = useLoad("products");
  const { data: cfg } = useLoad("courierConfig");
  const products = useMemo(() => (catalog?.products || []).filter((p) => p.visibility !== "deleted").map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: p.price, stock: p.stock, variants: p.variants || [] })), [catalog]);
  const couriers = useMemo(() => (cfg?.couriers || []).filter((c) => c.ready && c.enabled), [cfg]);

  const [step, setStep] = useState("input");
  const [mode, setMode] = useState("paste");
  const [text, setText] = useState("");
  const [rows, setRows] = useState([]);
  const [checks, setChecks] = useState({});
  const [results, setResults] = useState({});
  const [courierAll, setCourierAll] = useState("");
  const [book, setBook] = useState(true);
  const [fraud, setFraud] = useState(true);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");
  const batch = useRef(`B${Date.now()}`);
  const fileInput = useRef(null);

  const setRow = (i, patch) => { setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x))); setChecks((c) => { const n = { ...c }; delete n[i]; return n; }); };
  const productById = (id) => products.find((p) => p.id === id);

  function addParsed(list) {
    if (!list.length) return toast("Nothing was found to add. Check the text and try again.", "error");
    setRows((r) => [...r, ...list]);
    setStep("review");
    setText("");
  }

  function parse() {
    if (mode === "paste") addParsed(parsePasted(text));
    else if (mode === "facebook") addParsed(parseFacebookText(text, products));
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { addParsed(await parseFile(file)); } catch (problem) { toast(problem.message || "Could not read that file.", "error"); }
  }

  function startTable() {
    setRows((r) => (r.length ? r : Array.from({ length: 5 }, () => newRow())));
    setStep("review");
  }

  /* what the server needs for one row */
  function payload(r, i) {
    const p = productById(r.productId);
    const out = {
      n: i, name: r.name, phone: r.phone, phone2: r.phone2, address: r.address, area: r.area, district: r.district,
      note: r.note, courierNote: r.courierNote, courier: r.courier || courierAll || "", weightKg: r.weightKg, email: r.email,
      cod: r.cod === "" ? undefined : r.cod,
    };
    if (p) out.items = [{ id: p.id, qty: Number(r.qty) || 1, variantId: r.variantId || "" }];
    else { out.product = r.product; out.qty = Number(r.qty) || 1; }
    return out;
  }

  async function check() {
    if (!rows.length) return;
    setBusy("check");
    const next = {};
    try {
      for (let s = 0; s < rows.length; s += 25) {
        setProgress(`Checking ${Math.min(s + 25, rows.length)} / ${rows.length}`);
        const part = rows.slice(s, s + 25).map((r, k) => payload(r, s + k));
        const res = await adminCall("bulkCheck", { rows: part.map((x, k) => ({ ...x, n: k })), fraud });
        res.rows.forEach((c) => { next[s + c.i] = c; });
      }
      setChecks((c) => ({ ...c, ...next }));
    } catch (problem) {
      toast(problem.message || "Could not check the rows.", "error");
    }
    setProgress("");
    setBusy("");
  }

  const errorCount = rows.filter((_, i) => checks[i] && !checks[i].ok).length;

  async function create() {
    const todo = rows.map((r, i) => ({ r, i })).filter(({ i }) => !results[i]?.ok);
    if (!todo.length) return;
    const unchecked = todo.filter(({ i }) => !checks[i]).length;
    if (unchecked && !(await askConfirm({ title: "Create without checking?", message: `${unchecked} row(s) have not been checked. Rows with a problem will simply fail and can be fixed afterwards.`, confirmLabel: "Create anyway" }))) return;
    setBusy("create");
    const out = { ...results };
    try {
      for (let s = 0; s < todo.length; s += 10) {
        setProgress(`Creating ${Math.min(s + 10, todo.length)} / ${todo.length}`);
        const part = todo.slice(s, s + 10);
        const res = await adminCall("bulkCreate", {
          batchId: batch.current, book, notify, courier: courierAll || undefined,
          rows: part.map(({ r, i }) => payload(r, i)),
        });
        res.results.forEach((x, k) => { out[part[k].i] = x; });
        setResults({ ...out });
      }
    } catch (problem) {
      toast(problem.message || "Stopped. Nothing is lost: press Create again to continue where it stopped.", "error");
    }
    setProgress("");
    setBusy("");
    setStep("result");
  }

  const created = Object.entries(results).filter(([, x]) => x.ok);
  const failed = rows.map((r, i) => ({ r, i })).filter(({ i }) => results[i] && !results[i].ok);

  async function labels(layout) {
    try {
      const ids = new Set(created.map(([, x]) => x.orderId));
      const all = await adminCall("orders", {});
      printLabels((all.orders || []).filter((o) => ids.has(o.orderId)), layout, all.print || {});
    } catch (problem) { toast(problem.message, "error"); }
  }

  function again() {
    setRows(failed.map(({ r }) => r));
    setResults({});
    setChecks({});
    setStep("review");
    batch.current = `B${Date.now()}`;
  }

  const allBlank = rows.length === 0;

  return (
    <Modal
      wide
      title="Add many orders at once"
      onClose={busy ? () => {} : () => { if (created.length) onDone(); else onClose(); }}
      footer={
        step === "input" ? <button type="button" className="ad-btn ghost" onClick={onClose}>Close</button> : step === "review" ? (
          <>
            <button type="button" className="ad-btn ghost" disabled={Boolean(busy)} onClick={() => setStep("input")}>← Add more</button>
            <button type="button" className="ad-btn" disabled={Boolean(busy) || allBlank} onClick={check}>{busy === "check" ? progress : "Check rows"}</button>
            <button type="button" className="ad-btn primary" disabled={Boolean(busy) || allBlank} onClick={create}>{busy === "create" ? progress : `Create ${rows.length} order(s)${book ? " + book" : ""}`}</button>
          </>
        ) : (
          <>
            {failed.length > 0 && <button type="button" className="ad-btn" onClick={again}>Fix the {failed.length} that failed</button>}
            <button type="button" className="ad-btn primary" onClick={() => onDone()}>Done</button>
          </>
        )
      }
    >
      {step === "input" && (
        <div className="ad-form">
          <div className="bk-tabs">
            {MODES.map(([id, label]) => <button key={id} type="button" className={`ad-btn small ${mode === id ? "primary" : ""}`} onClick={() => setMode(id)}>{label}</button>)}
          </div>
          <div className="ad-note">{HELP[mode]}</div>
          {(mode === "paste" || mode === "facebook") && (
            <>
              <textarea className="bk-area" value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === "paste" ? "name\tphone\taddress\tproduct\tqty\tcod\n…" : "Name: Rafiq\nMobile: 01712345678\nAddress: House 5, Mirpur 10, Dhaka\nProduct: Glow Serum x2\n\nSara 01812345678 Gulshan 1, Dhaka …"} />
              <div className="ad-btn-row">
                <button type="button" className="ad-btn primary" disabled={!text.trim()} onClick={parse}>Read the text</button>
                {rows.length > 0 && <button type="button" className="ad-btn ghost" onClick={() => setStep("review")}>Back to the {rows.length} rows</button>}
              </div>
            </>
          )}
          {mode === "file" && (
            <div className="ad-btn-row">
              <input ref={fileInput} type="file" accept=".csv,.xlsx,.txt,text/csv" onChange={onFile} style={{ display: "none" }} />
              <button type="button" className="ad-btn primary" onClick={() => fileInput.current?.click()}>Choose a file…</button>
              <button type="button" className="ad-btn" onClick={() => downloadFile("bulk-orders-template.csv", toCsv(templateCsv()))}>Download the template</button>
            </div>
          )}
          {mode === "table" && <div><button type="button" className="ad-btn primary" onClick={startTable}>Open the table</button></div>}
        </div>
      )}

      {step !== "input" && (
        <>
          <div className="bk-bar">
            <Field label="Courier for all rows">
              <select value={courierAll} onChange={(e) => setCourierAll(e.target.value)}>
                <option value="">Auto-pick for each</option>
                {couriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Toggle checked={book} onChange={setBook} label="Book with the courier right away" />
            <Toggle checked={fraud} onChange={setFraud} label="Fraud check when checking" />
            <Toggle checked={notify} onChange={setNotify} label="Tell customers (Shipped)" />
          </div>
          {!couriers.length && book && <div className="ad-note warn">No courier is set up yet, so orders will be created but not booked. Open Couriers to connect one.</div>}
          <small className="ad-muted">Each row can still have its own courier below. High-risk customers are created but never booked automatically.</small>

          <div className="bk-wrap">
            <table className="bk-table">
              <thead>
                <tr><th>#</th><th>Name *</th><th>Phone *</th><th>Phone 2</th><th style={{ minWidth: 200 }}>Address *</th><th>District</th><th style={{ minWidth: 170 }}>Product *</th><th style={{ width: 54 }}>Qty</th><th style={{ width: 70 }}>COD</th><th>Courier</th><th>Note</th><th>Courier note</th><th style={{ minWidth: 200 }}>Check</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const c = checks[i];
                  const res = results[i];
                  const p = productById(r.productId);
                  const cls = res ? (res.ok ? "done" : "bad") : c ? (!c.ok ? "bad" : c.warnings.length ? "warn" : "") : "";
                  return (
                    <tr key={i} className={cls}>
                      <td>{i + 1}</td>
                      <td><input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} /></td>
                      <td><input value={r.phone} className={r.phone && !isBdMobile(r.phone) ? "bad" : ""} onChange={(e) => setRow(i, { phone: e.target.value })} onBlur={(e) => setRow(i, { phone: normalizePhone(e.target.value) })} /></td>
                      <td><input value={r.phone2} onChange={(e) => setRow(i, { phone2: e.target.value })} onBlur={(e) => setRow(i, { phone2: normalizePhone(e.target.value) })} /></td>
                      <td><input value={r.address} onChange={(e) => setRow(i, { address: e.target.value })} /></td>
                      <td><input value={r.district} placeholder={c?.district || ""} onChange={(e) => setRow(i, { district: e.target.value })} /></td>
                      <td>
                        <select value={r.productId} onChange={(e) => setRow(i, { productId: e.target.value, variantId: "", product: productById(e.target.value)?.name || r.product })}>
                          <option value="">{r.product ? `? ${r.product}` : "Choose…"}</option>
                          {products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                        {p?.variants.length > 0 && (
                          <select value={r.variantId} onChange={(e) => setRow(i, { variantId: e.target.value })}>
                            <option value="">Option…</option>
                            {p.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                          </select>
                        )}
                      </td>
                      <td><input type="number" min="1" value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} /></td>
                      <td><input type="number" min="0" value={r.cod} placeholder="auto" onChange={(e) => setRow(i, { cod: e.target.value })} /></td>
                      <td>
                        <select value={r.courier} onChange={(e) => setRow(i, { courier: e.target.value })}>
                          <option value="">{courierAll ? "(all rows)" : "Auto"}</option>
                          {couriers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      </td>
                      <td><input value={r.note} onChange={(e) => setRow(i, { note: e.target.value })} /></td>
                      <td><input value={r.courierNote} onChange={(e) => setRow(i, { courierNote: e.target.value })} /></td>
                      <td>
                        {res ? (
                          res.ok ? (
                            <div className="bk-msg i"><b>{res.orderId}</b>{res.duplicate ? " (already created)" : ""}{res.booked && <> · booked with {res.courierName} <span className="ad-mono">{res.tracking}</span></>}{res.booked === false && <div className="bk-msg w">Created, not booked: {res.bookError}</div>}</div>
                          ) : <div className="bk-msg e">{res.error}</div>
                        ) : c ? (
                          <div>
                            {c.errors.map((e, k) => <div key={k} className="bk-msg e">{e}</div>)}
                            {c.warnings.map((e, k) => <div key={k} className="bk-msg w">{e}</div>)}
                            {c.ok && <div className="bk-msg i">{c.district || "district ?"} → <b>{c.courierName || "no courier"}</b>{c.courierReason ? <small> ({c.courierReason})</small> : ""}</div>}
                            {c.risk && (
                              <div className="bk-msg i">
                                <RiskBadge level={c.risk.level} />
                                {c.risk.sources?.map((s) => <span key={s.name}> {s.name}: {s.state === "nodata" ? "no record" : `${s.delivered ?? "?"} ok / ${s.cancelled ?? "?"} bad`};</span>)}
                              </div>
                            )}
                          </div>
                        ) : null}
                      </td>
                      <td><button type="button" className="ad-btn small danger" disabled={Boolean(busy)} onClick={() => { setRows((l) => l.filter((_, k) => k !== i)); setChecks({}); setResults({}); }} aria-label="Remove row">×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="bk-bar">
            <button type="button" className="ad-btn small" onClick={() => setRows((r) => [...r, newRow()])}>+ Add a row</button>
            <span className="ad-muted">{rows.length} row(s){Object.keys(checks).length ? ` · ${errorCount} with a problem` : ""}{created.length ? ` · ${created.length} created` : ""}</span>
          </div>
          {step === "result" && (
            <div className="ad-note ok">
              <b>{created.length} order(s) created</b>{failed.length ? `, ${failed.length} failed (see the red rows)` : ""}. {created.filter(([, x]) => x.booked).length} booked with a courier.
              {created.length > 0 && (
                <div className="ad-btn-row" style={{ marginTop: 8 }}>
                  <button type="button" className="ad-btn small" onClick={() => labels("a4")}>Print labels (A4 sheet)</button>
                  <button type="button" className="ad-btn small" onClick={() => labels("thermal")}>Print labels (thermal 4×6)</button>
                </div>
              )}
            </div>
          )}
          <p className="ad-muted" style={{ margin: "6px 0 0" }}>Every created order is also listed in the <b>Bulk Orders</b> tab of your Google Sheet. Sending the same batch twice never creates duplicates. <Badge>{batch.current}</Badge></p>
        </>
      )}
    </Modal>
  );
}
