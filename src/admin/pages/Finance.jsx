import { useMemo, useState } from "react";

import { downloadFile, money, toCsv } from "../../lib/format";
import { Badge, Card, Empty, ErrorBox, Field, Modal, PageHead, Spinner, Stat, Tabs, act, askConfirm, useAdmin, useLoad } from "../ui";

const STATUS_LABEL = { planned: "Planned", ordered: "Ordered", received: "Received", cancelled: "Cancelled" };
const STATUS_TONE = { planned: "grey", ordered: "amber", received: "green", cancelled: "red" };

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const n = (value) => (value === "" || value === null || value === undefined ? 0 : Number(value) || 0);
const pct = (value) => `${(Number(value) || 0).toFixed(1)}%`;
const signed = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${money(Math.abs(value))}`;

/* ------------------------------------------------------------------ */
/* one purchase (estimated first, real receipt later)                   */
/* ------------------------------------------------------------------ */
const BLANK_PURCHASE = {
  id: "", date: today(), batch: "", supplier: "", productId: "", product: "", qty: "", sellPrice: "",
  unitCost: "", weightG: "", ratePerKg: "", unitActual: "", shippingActual: "", discountActual: "", paid: "", status: "planned", notes: "",
};

function PurchaseModal({ initial, products, batches, onClose, onDone }) {
  const [f, setF] = useState({ ...BLANK_PURCHASE, ...initial });
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setF((old) => ({ ...old, [key]: value }));

  function pickProduct(id) {
    const p = products.find((item) => item.id === id);
    if (!p) {
      setF((old) => ({ ...old, productId: "", }));
      return;
    }
    setF((old) => ({
      ...old,
      productId: p.id,
      product: p.name,
      sellPrice: old.sellPrice || p.price || "",
      unitCost: old.unitCost || p.supplierPrice || p.costPrice || "",
      weightG: old.weightG || p.weightG || "",
    }));
  }

  const preview = useMemo(() => {
    const qty = Math.max(1, n(f.qty));
    const estShip = qty * (n(f.weightG) / 1000) * n(f.ratePerKg);
    const estTotal = qty * n(f.unitCost) + estShip;
    const hasActual = n(f.unitActual) > 0;
    const actTotal = qty * n(f.unitActual) + n(f.shippingActual) - n(f.discountActual);
    const total = hasActual ? actTotal : estTotal;
    const per = total / qty;
    const sell = n(f.sellPrice);
    return { estTotal, actTotal, hasActual, per, profit: (sell - per) * qty, margin: sell > 0 ? ((sell - per) / sell) * 100 : 0 };
  }, [f]);

  async function save() {
    setBusy(true);
    const res = await act("purchaseSave", { purchase: f }, "Saved.");
    setBusy(false);
    if (res) onDone();
  }

  return (
    <Modal
      wide
      title={f.id ? "Edit purchase" : "New purchase"}
      onClose={onClose}
      footer={<><button type="button" className="ad-btn ghost" onClick={onClose}>Cancel</button><button type="button" className="ad-btn primary" disabled={busy || !f.product || n(f.qty) < 1} onClick={save}>Save</button></>}
    >
      <div className="ad-form">
        <div className="ad-row">
          <Field label="Product (from your shop)">
            <select value={f.productId} onChange={(e) => pickProduct(e.target.value)}>
              <option value="">Not in the shop yet / type below</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Product name *"><input value={f.product} onChange={(e) => set("product", e.target.value)} maxLength={120} /></Field>
        </div>
        <div className="ad-row">
          <Field label="Date"><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></Field>
          <Field label="Batch / order code"><input list="batch-ids" value={f.batch} onChange={(e) => set("batch", e.target.value)} maxLength={60} placeholder="e.g. B-003" /><datalist id="batch-ids">{(batches || []).map((b) => <option key={b} value={b} />)}</datalist></Field>
          <Field label="Supplier"><input value={f.supplier} onChange={(e) => set("supplier", e.target.value)} maxLength={80} /></Field>
        </div>

        <h3 className="ad-subhead">Your plan (estimate)</h3>
        <div className="ad-row">
          <Field label="Quantity *"><input type="number" min="1" value={f.qty} onChange={(e) => set("qty", e.target.value)} /></Field>
          <Field label="Sell price per item (৳)"><input type="number" min="0" value={f.sellPrice} onChange={(e) => set("sellPrice", e.target.value)} /></Field>
          <Field label="Unit cost (৳)"><input type="number" min="0" value={f.unitCost} onChange={(e) => set("unitCost", e.target.value)} /></Field>
        </div>
        <div className="ad-row">
          <Field label="Weight per piece (g)" hint="Leave empty if there is no shipping by weight"><input type="number" min="0" value={f.weightG} onChange={(e) => set("weightG", e.target.value)} /></Field>
          <Field label="Shipping rate per kg (৳)" hint="Empty = 0"><input type="number" min="0" value={f.ratePerKg} onChange={(e) => set("ratePerKg", e.target.value)} /></Field>
        </div>

        <h3 className="ad-subhead">Real receipt (fill when you know it)</h3>
        <div className="ad-row">
          <Field label="Actual unit cost (৳)"><input type="number" min="0" value={f.unitActual} onChange={(e) => set("unitActual", e.target.value)} /></Field>
          <Field label="Total shipping, all couriers (৳)" hint="Empty = 0"><input type="number" min="0" value={f.shippingActual} onChange={(e) => set("shippingActual", e.target.value)} /></Field>
          <Field label="Discount (৳)"><input type="number" min="0" value={f.discountActual} onChange={(e) => set("discountActual", e.target.value)} /></Field>
        </div>
        <div className="ad-row">
          <Field label="Paid so far (৳)"><input type="number" min="0" value={f.paid} onChange={(e) => set("paid", e.target.value)} /></Field>
          <Field label="Status">
            <select value={f.status} onChange={(e) => set("status", e.target.value)}>
              {Object.entries(STATUS_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Notes"><input value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={400} /></Field>

        <div className="ad-note">
          {preview.hasActual ? "Real" : "Estimated"} total <b>{money(preview.hasActual ? preview.actTotal : preview.estTotal)}</b> · cost per piece <b>{money(preview.per)}</b> · profit <b>{money(preview.profit)}</b> ({pct(preview.margin)} margin)
        </div>
      </div>
    </Modal>
  );
}

function Purchases({ data, products, editable, reload }) {
  const [editing, setEditing] = useState(null);
  const [filter, setFilter] = useState("all");

  const list = (data.purchases || []).filter((p) => filter === "all" || p.status === filter);

  async function receive(p) {
    const ok = await askConfirm({
      title: "Goods arrived?",
      message: `This marks it received and sets the cost of "${p.product}" to ${money(p.calc.cost.perPiece)} per piece in your shop, so every profit figure uses the real cost.`,
      confirmLabel: "Mark received",
    });
    if (!ok) return;
    const res = await act("purchaseReceive", { id: p.id }, "Marked received.");
    if (res) reload();
  }

  async function remove(p) {
    if (!(await askConfirm({ title: "Delete this purchase?", message: `${p.product} · ${p.batch || p.date}`, confirmLabel: "Delete", danger: true }))) return;
    if (await act("purchaseDelete", { id: p.id }, "Deleted.")) reload();
  }

  function csv() {
    downloadFile("purchases.csv", toCsv([
      ["Date", "Batch", "Supplier", "Product", "Qty", "Sell", "Est cost/piece", "Actual cost/piece", "Profit", "Margin %", "ROI %", "Paid", "Due", "Status"],
      ...(data.purchases || []).map((p) => [p.date, p.batch, p.supplier, p.product, p.qty, p.sellPrice, p.calc.est.perPiece, p.calc.act ? p.calc.act.perPiece : "", p.calc.profit, p.calc.margin, p.calc.roi, p.paid, p.due, p.status]),
    ]));
  }

  return (
    <>
      <div className="ad-btn-row" style={{ marginBottom: 12 }}>
        <Tabs tabs={[["all", "All"], ["planned", "Planned"], ["ordered", "Ordered"], ["received", "Received"], ["cancelled", "Cancelled"]]} value={filter} onChange={setFilter} />
        {editable && <button type="button" className="ad-btn primary" onClick={() => setEditing({})}>+ New purchase</button>}
        <button type="button" className="ad-btn" onClick={csv} disabled={!list.length}>Export CSV</button>
      </div>

      {!list.length ? (
        <Empty>No purchases here yet. Add what you plan to buy, and fill in the real receipt when it arrives.</Empty>
      ) : (
        <div className="ad-tablewrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Product</th><th className="num">Qty</th><th className="num">Cost / piece</th><th className="num">Total cost</th>
                <th className="num">Profit</th><th className="num">Margin</th><th className="num">Price for target</th><th className="num">Due</th><th>Status</th><th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.product}</strong><small>{[p.batch, p.supplier, p.date].filter(Boolean).join(" · ")}</small></td>
                  <td className="num">{p.qty}</td>
                  <td className="num">
                    {money(p.calc.cost.perPiece)}
                    {p.calc.diff && <small style={{ color: p.calc.diff.perPiece > 0 ? "#b3261e" : "#1b7a3b" }}>{signed(p.calc.diff.perPiece)} vs plan</small>}
                  </td>
                  <td className="num">
                    {money(p.calc.cost.total)}
                    {p.calc.diff && <small style={{ color: p.calc.diff.total > 0 ? "#b3261e" : "#1b7a3b" }}>{signed(p.calc.diff.total)} ({pct(p.calc.diff.overrunPct)})</small>}
                  </td>
                  <td className="num">{money(p.calc.profit)}</td>
                  <td className="num">{pct(p.calc.margin)}</td>
                  <td className="num">{p.calc.targetPrice ? money(p.calc.targetPrice) : "—"}</td>
                  <td className="num">{p.due > 0 ? <b>{money(p.due)}</b> : "—"}</td>
                  <td><Badge tone={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge></td>
                  <td>
                    {editable && (
                      <div className="ad-btn-row" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                        {p.status === "ordered" && <button type="button" className="ad-btn small" onClick={() => receive(p)}>Received</button>}
                        <button type="button" className="ad-btn small" onClick={() => setEditing(p)}>Edit</button>
                        <button type="button" className="ad-btn small danger" onClick={() => remove(p)}>Delete</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <PurchaseModal initial={editing} products={products} batches={data.batches} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* expenses                                                             */
/* ------------------------------------------------------------------ */
function Expenses({ data, editable, reload }) {
  const blank = { id: "", date: today(), category: data.categories?.[0] || "Other", description: "", amount: "", notes: "" };
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const res = await act("expenseSave", { expense: editing }, "Saved.");
    setBusy(false);
    if (res) { setEditing(null); reload(); }
  }

  async function remove(e) {
    if (!(await askConfirm({ title: "Delete this expense?", message: `${e.description} · ${money(e.amount)}`, confirmLabel: "Delete", danger: true }))) return;
    if (await act("expenseDelete", { id: e.id }, "Deleted.")) reload();
  }

  const set = (key, value) => setEditing((old) => ({ ...old, [key]: value }));
  const list = data.expenses || [];

  return (
    <>
      <div className="ad-btn-row" style={{ marginBottom: 12 }}>
        {editable && <button type="button" className="ad-btn primary" onClick={() => setEditing(blank)}>+ New expense</button>}
        <span className="ad-note" style={{ margin: 0 }}>Packaging, fares, ads and other small costs. They are taken out of your profit in the Summary.</span>
      </div>

      {!list.length ? <Empty>No expenses yet.</Empty> : (
        <div className="ad-tablewrap">
          <table className="ad-table">
            <thead><tr><th>Date</th><th>What for</th><th>Type</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id}>
                  <td>{e.date}</td>
                  <td>{e.description}{e.notes && <small>{e.notes}</small>}</td>
                  <td><Badge>{e.category}</Badge></td>
                  <td className="num">{money(e.amount)}</td>
                  <td>
                    {editable && (
                      <div className="ad-btn-row" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                        <button type="button" className="ad-btn small" onClick={() => setEditing(e)}>Edit</button>
                        <button type="button" className="ad-btn small danger" onClick={() => remove(e)}>Delete</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal
          title={editing.id ? "Edit expense" : "New expense"}
          onClose={() => setEditing(null)}
          footer={<><button type="button" className="ad-btn ghost" onClick={() => setEditing(null)}>Cancel</button><button type="button" className="ad-btn primary" disabled={busy || !editing.description || n(editing.amount) <= 0} onClick={save}>Save</button></>}
        >
          <div className="ad-form">
            <div className="ad-row">
              <Field label="Date"><input type="date" value={editing.date} onChange={(e) => set("date", e.target.value)} /></Field>
              <Field label="Type">
                <select value={editing.category} onChange={(e) => set("category", e.target.value)}>
                  {(data.categories || []).map((c) => <option key={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <Field label="What for *"><input value={editing.description} onChange={(e) => set("description", e.target.value)} maxLength={120} placeholder="e.g. Bubble wrap" /></Field>
            <Field label="Amount (৳) *"><input type="number" min="0" value={editing.amount} onChange={(e) => set("amount", e.target.value)} /></Field>
            <Field label="Note"><input value={editing.notes} onChange={(e) => set("notes", e.target.value)} maxLength={300} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* partner investment                                                   */
/* ------------------------------------------------------------------ */
function Investment({ data, editable, reload }) {
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const partners = data.summary?.investment?.partners || [];
  const list = data.investments || [];
  const set = (key, value) => setEditing((old) => ({ ...old, [key]: value }));

  async function save() {
    setBusy(true);
    const res = await act("investmentSave", { investment: editing }, "Saved.");
    setBusy(false);
    if (res) { setEditing(null); reload(); }
  }

  async function remove(i) {
    if (!(await askConfirm({ title: "Delete this entry?", message: `${i.partner} · ${money(i.amount)}`, confirmLabel: "Delete", danger: true }))) return;
    if (await act("investmentDelete", { id: i.id }, "Deleted.")) reload();
  }

  return (
    <>
      <div className="ad-btn-row" style={{ marginBottom: 12 }}>
        {editable && <button type="button" className="ad-btn primary" onClick={() => setEditing({ id: "", date: today(), partner: partners[0]?.partner || "", kind: "investment", amount: "", notes: "" })}>+ Add money</button>}
      </div>

      {partners.length > 0 && (
        <div className="ad-tablewrap" style={{ marginBottom: 16 }}>
          <table className="ad-table">
            <thead><tr><th>Partner</th><th className="num">Put in</th><th className="num">Taken out</th><th className="num">Net</th><th className="num">Share</th><th className="num">Profit share (expected)</th></tr></thead>
            <tbody>
              {partners.map((p) => (
                <tr key={p.partner}>
                  <td><strong>{p.partner}</strong></td>
                  <td className="num">{money(p.invested)}</td>
                  <td className="num">{p.withdrawn ? money(p.withdrawn) : "—"}</td>
                  <td className="num">{money(p.net)}</td>
                  <td className="num">{pct(p.share)}</td>
                  <td className="num">{money(p.profitShare)}</td>
                </tr>
              ))}
              <tr><td><strong>Total</strong></td><td colSpan={2}></td><td className="num"><strong>{money(data.summary.investment.total)}</strong></td><td className="num">100%</td><td></td></tr>
            </tbody>
          </table>
        </div>
      )}

      {!list.length ? <Empty>No investment entered yet.</Empty> : (
        <div className="ad-tablewrap">
          <table className="ad-table">
            <thead><tr><th>Date</th><th>Partner</th><th>Type</th><th className="num">Amount</th><th></th></tr></thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id}>
                  <td>{i.date}</td>
                  <td>{i.partner}{i.notes && <small>{i.notes}</small>}</td>
                  <td>{i.kind === "withdrawal" ? <Badge tone="amber">Taken out</Badge> : <Badge tone="green">Put in</Badge>}</td>
                  <td className="num">{i.kind === "withdrawal" ? "−" : ""}{money(i.amount)}</td>
                  <td>
                    {editable && (
                      <div className="ad-btn-row" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                        <button type="button" className="ad-btn small" onClick={() => setEditing(i)}>Edit</button>
                        <button type="button" className="ad-btn small danger" onClick={() => remove(i)}>Delete</button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Modal
          title={editing.id ? "Edit entry" : "Add money"}
          onClose={() => setEditing(null)}
          footer={<><button type="button" className="ad-btn ghost" onClick={() => setEditing(null)}>Cancel</button><button type="button" className="ad-btn primary" disabled={busy || !editing.partner || n(editing.amount) <= 0} onClick={save}>Save</button></>}
        >
          <div className="ad-form">
            <div className="ad-row">
              <Field label="Date"><input type="date" value={editing.date} onChange={(e) => set("date", e.target.value)} /></Field>
              <Field label="Type">
                <select value={editing.kind} onChange={(e) => set("kind", e.target.value)}>
                  <option value="investment">Put in (investment)</option>
                  <option value="withdrawal">Taken out (withdrawal)</option>
                </select>
              </Field>
            </div>
            <Field label="Partner *"><input list="partner-names" value={editing.partner} onChange={(e) => set("partner", e.target.value)} maxLength={40} /></Field>
            <datalist id="partner-names">{partners.map((p) => <option key={p.partner} value={p.partner} />)}</datalist>
            <Field label="Amount (৳) *"><input type="number" min="0" value={editing.amount} onChange={(e) => set("amount", e.target.value)} /></Field>
            <Field label="Note"><input value={editing.notes} onChange={(e) => set("notes", e.target.value)} maxLength={300} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* summary                                                              */
/* ------------------------------------------------------------------ */
function SalesCard({ s }) {
  const [period, setPeriod] = useState("thisMonth");
  const x = s.sales?.[period];
  if (!x) return null;
  return (
    <Card
      title="Sales & real profit"
      sub="From the Sales Log tab: shop orders, Form orders and anything you type there"
      className="ad-mt"
      actions={<Tabs tabs={[["thisMonth", "This month"], ["allTime", "All time"]]} value={period} onChange={setPeriod} />}
    >
      <div className="ad-stats" style={{ marginBottom: 12 }}>
        <Stat label="Revenue" value={money(x.revenue)} sub={`${x.units} pieces · ${x.orders} orders`} />
        <Stat label="Gross profit" value={money(x.grossProfit)} sub={`cost of goods ${money(x.cogs)}`} />
        <Stat label="Net profit" value={money(x.netProfit)} sub={`${pct(x.margin)} of revenue · after fees, delivery & expenses`} tone={x.netProfit >= 0 ? "good" : "bad"} />
        <Stat label="Cash still to collect" value={money(x.pendingCash)} sub="Pending orders" />
      </div>
      <div className="ad-grid c2">
        <table className="ad-table">
          <thead><tr><th>Channel</th><th className="num">Pieces</th><th className="num">Revenue</th><th className="num">Net</th></tr></thead>
          <tbody>{(x.byChannel || []).map((c) => <tr key={c.channel}><td>{c.channel}</td><td className="num">{c.units}</td><td className="num">{money(c.revenue)}</td><td className="num">{money(c.net)}</td></tr>)}</tbody>
        </table>
        <table className="ad-table">
          <thead><tr><th>Top products</th><th className="num">Pieces</th><th className="num">Revenue</th><th className="num">Net</th></tr></thead>
          <tbody>{(x.topProducts || []).slice(0, 8).map((c) => <tr key={c.productId}><td>{c.name}</td><td className="num">{c.units}</td><td className="num">{money(c.revenue)}</td><td className="num">{money(c.net)}</td></tr>)}</tbody>
        </table>
      </div>
    </Card>
  );
}

function Summary({ data }) {
  const s = data.summary;
  const p = s.purchases;
  const hl = s.highlights;
  const hlRow = (label, item, format) => (
    <tr key={label}><td>{label}</td><td>{item ? <><strong>{item.product}</strong>{item.batch && <small>{item.batch}</small>}</> : "—"}</td><td className="num">{item ? format(item.value) : "—"}</td></tr>
  );

  return (
    <>
      <div className="ad-stats" style={{ marginBottom: 16 }}>
        <Stat label="Money put in" value={money(s.investment.total)} sub={`${s.investment.partners.length} partner${s.investment.partners.length === 1 ? "" : "s"}`} />
        <Stat label="Spent on stock" value={money(p.total)} sub={`${p.units} pieces · shipping ${pct(p.shippingPct)}`} />
        <Stat label="Expected sales" value={money(p.expectedSales)} sub="if everything sells" />
        <Stat label="Expected profit" value={money(p.expectedProfit)} sub={`${pct(p.margin)} margin · ROI ${pct(p.roi)}`} tone="good" />
        <Stat label="Small expenses" value={money(s.expenses.total)} />
        <Stat label="Profit after expenses" value={money(s.net.expectedNetProfit)} tone="good" />
        <Stat label="Funds left for stock" value={money(s.net.fundsLeft)} sub="put in − paid − expenses" />
        <Stat label="Still to pay suppliers" value={money(p.due)} />
        <Stat label="Pieces in stock" value={String(s.stock?.pieces ?? 0)} sub={`worth ${money(s.stock?.valueCost || 0)} at cost · ${money(s.stock?.valueSell || 0)} at price`} />
        <Stat label="Cash estimate" value={money(s.net.cashEstimate || 0)} sub="delivered sales only" />
      </div>
      <SalesCard s={s} />

      <div className="ad-grid c2">
        <Card title="Plan vs real receipt" sub={s.compare.lines ? `${s.compare.lines} purchase${s.compare.lines === 1 ? "" : "s"} with a real receipt` : "Appears once you fill in a real receipt"}>
          {s.compare.lines ? (
            <table className="ad-table">
              <tbody>
                <tr><td>Planned total cost</td><td className="num">{money(s.compare.estimatedTotal)}</td></tr>
                <tr><td>Real total cost</td><td className="num">{money(s.compare.actualTotal)}</td></tr>
                <tr><td><strong>Extra cost</strong></td><td className="num"><strong style={{ color: s.compare.extraCost > 0 ? "#b3261e" : "#1b7a3b" }}>{signed(s.compare.extraCost)}</strong></td></tr>
                <tr><td>Planned profit</td><td className="num">{money(s.compare.estimatedProfit)}</td></tr>
                <tr><td>Real profit</td><td className="num">{money(s.compare.actualProfit)}</td></tr>
                <tr><td><strong>Profit change</strong></td><td className="num"><strong style={{ color: s.compare.profitChange < 0 ? "#b3261e" : "#1b7a3b" }}>{signed(s.compare.profitChange)}</strong></td></tr>
              </tbody>
            </table>
          ) : <Empty>Nothing to compare yet.</Empty>}
        </Card>

        <Card title="Highlights">
          <table className="ad-table">
            <tbody>
              {hlRow("Highest profit", hl.highestProfit, money)}
              {hlRow("Highest margin", hl.highestMargin, pct)}
              {hlRow("Lowest margin", hl.lowestMargin, pct)}
              {hlRow("Heaviest shipment", hl.heaviest, (v) => `${v} kg`)}
              {hlRow("Biggest cost overrun", hl.biggestOverrun, pct)}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Expenses by type" className="ad-mt">
        {s.expenses.byCategory.length ? (
          <table className="ad-table"><tbody>{s.expenses.byCategory.map((c) => <tr key={c.category}><td>{c.category}</td><td className="num">{money(c.amount)}</td></tr>)}</tbody></table>
        ) : <Empty>No expenses yet.</Empty>}
      </Card>

      {s.planned.lines > 0 && (
        <Card title="Planned, not ordered yet" sub="Not counted above" className="ad-mt">
          <div className="ad-note" style={{ margin: 0 }}>{s.planned.lines} line{s.planned.lines === 1 ? "" : "s"} · {s.planned.units} pieces · cost {money(s.planned.total)} · expected sales {money(s.planned.expectedSales)} · expected profit {money(s.planned.expectedProfit)}</div>
        </Card>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* price calculator                                                     */
/* ------------------------------------------------------------------ */
function Calculator({ data }) {
  const [f, setF] = useState({ unitCost: "", weightG: "", ratePerKg: "", qty: "1", sellPrice: "", targetMargin: String(data.targetMarginDefault || 30) });
  const [out, setOut] = useState(null);
  const set = (key, value) => setF((old) => ({ ...old, [key]: value }));

  async function run() {
    const res = await act("priceCalc", f);
    if (res) setOut(res);
  }

  return (
    <div className="ad-grid c2">
      <Card title="Price calculator" sub="Leave shipping empty if there is none: it counts as 0">
        <div className="ad-form">
          <div className="ad-row">
            <Field label="Unit cost (৳)"><input type="number" min="0" value={f.unitCost} onChange={(e) => set("unitCost", e.target.value)} /></Field>
            <Field label="Quantity"><input type="number" min="1" value={f.qty} onChange={(e) => set("qty", e.target.value)} /></Field>
          </div>
          <div className="ad-row">
            <Field label="Weight per piece (g)"><input type="number" min="0" value={f.weightG} onChange={(e) => set("weightG", e.target.value)} /></Field>
            <Field label="Shipping rate per kg (৳)"><input type="number" min="0" value={f.ratePerKg} onChange={(e) => set("ratePerKg", e.target.value)} /></Field>
          </div>
          <div className="ad-row">
            <Field label="Margin you want (%)"><input type="number" min="0" max="95" value={f.targetMargin} onChange={(e) => set("targetMargin", e.target.value)} /></Field>
            <Field label="Your planned sell price (৳)" hint="Optional"><input type="number" min="0" value={f.sellPrice} onChange={(e) => set("sellPrice", e.target.value)} /></Field>
          </div>
          <button type="button" className="ad-btn primary" onClick={run} disabled={n(f.unitCost) <= 0}>Calculate</button>
        </div>
      </Card>

      <Card title="Result">
        {!out ? <Empty>Fill in the cost and press Calculate.</Empty> : (
          <table className="ad-table">
            <tbody>
              <tr><td>Shipping per piece</td><td className="num">{money(out.shippingPerPiece)}</td></tr>
              <tr><td>Cost per piece</td><td className="num"><strong>{money(out.costPerPiece)}</strong></td></tr>
              <tr><td>Total cost</td><td className="num">{money(out.totalCost)}</td></tr>
              <tr><td>Sell for at least</td><td className="num"><strong>{money(out.targetPrice)}</strong></td></tr>
              {out.margin !== undefined && (
                <>
                  <tr><td>Profit per piece (at your price)</td><td className="num">{money(out.profitPerPiece)}</td></tr>
                  <tr><td>Margin</td><td className="num">{pct(out.margin)}</td></tr>
                  <tr><td>ROI</td><td className="num">{pct(out.roi)}</td></tr>
                  <tr><td>Total profit</td><td className="num">{money(out.totalProfit)}</td></tr>
                </>
              )}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function SyncButton({ reload }) {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const res = await act("businessSync", {}, "Sheet and shop are in sync.");
    setBusy(false);
    if (res) reload();
  }
  return <button type="button" className="ad-btn" disabled={busy} onClick={run} title="Re-reads the sheet, updates Sales Log, costs and stock">{busy ? "Syncing…" : "Sync with sheet"}</button>;
}

/* ------------------------------------------------------------------ */
export default function Finance() {
  const { can } = useAdmin();
  const { data, loading, error, reload } = useLoad("financeData");
  const productsLoad = useLoad("products");
  const [tab, setTab] = useState("summary");

  if (loading || productsLoad.loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const editable = can("finance.edit");
  const products = (productsLoad.data?.products || []).filter((p) => p.visibility !== "deleted");
  if (data.ready === false) {
    return (
      <>
        <PageHead title="Finance" sub="Buying cost, shipping, profit, expenses and partner money" />
        <Empty>{data.message || "The Business Manager tabs are not in this spreadsheet yet."}</Empty>
      </>
    );
  }

  return (
    <>
      <PageHead title="Finance" sub="Buying cost, shipping, profit, expenses and partner money">
        {editable && <SyncButton reload={reload} />}
      </PageHead>
      <div className="ad-toolbar">
        <Tabs
          tabs={[["summary", "Summary"], ["purchases", "Purchases"], ["expenses", "Expenses"], ["investment", "Partners"], ["calc", "Price calculator"]]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === "summary" && <Summary data={data} />}
      {tab === "purchases" && <Purchases data={data} products={products} editable={editable} reload={reload} />}
      {tab === "expenses" && <Expenses data={data} editable={editable} reload={reload} />}
      {tab === "investment" && <Investment data={data} editable={editable} reload={reload} />}
      {tab === "calc" && <Calculator data={data} />}
    </>
  );
}
