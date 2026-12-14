import { useEffect, useMemo, useRef, useState } from "react";

import { adminCall } from "../../lib/adminApi";
import { CourierBadge, CourierCard, RiskBadge, RiskCard, TellCustomerBar, COURIER_TEXT } from "./Courier";
import BulkOrdersModal from "./BulkOrders";
import BulkBookModal from "./BulkBook";
import { printLabels, codAmount } from "../labels";
import { printOrders } from "../printing";
import { downloadFile, formatDate, isBdMobile, money, normalizePhone, toCsv, whatsappLink } from "../../lib/format";
import {
  Badge,
  Card,
  Empty,
  ErrorBox,
  Field,
  Modal,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PageHead,
  Pager,
  PayPill,
  Spinner,
  StatusPill,
  Tabs,
  Toggle,
  act,
  askConfirm,
  toast,
  useAdmin,
  useDebounced,
  useLoad,
} from "../ui";

const PAGE_SIZE = 25;
const EDITABLE = ["New", "Confirmed", "Processing"];

/* pick a product (and variant) from the catalog */
export function ProductPicker({ onPick, products }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];

    return (products || [])
      .filter((p) => p.visibility !== "deleted" && `${p.name} ${p.sku || ""} ${p.brand || ""}`.toLowerCase().includes(needle))
      .slice(0, 8);
  }, [q, products]);

  return (
    <div>
      <input type="search" placeholder="Search a product to add…" value={q} onChange={(e) => setQ(e.target.value)} />

      {list.length > 0 && (
        <div className="ad-tablewrap" style={{ marginTop: 8 }}>
          <table className="ad-table">
            <tbody>
              {list.map((p) =>
                p.variants?.length ? (
                  p.variants.map((v) => (
                    <tr key={`${p.id}-${v.id}`} className="click" onClick={() => { onPick(p, v); setQ(""); }}>
                      <td>
                        {p.name} <small>{v.label}</small>
                      </td>
                      <td className="num">{money(v.price ?? p.price)}</td>
                      <td className="num">{v.stock} in stock</td>
                    </tr>
                  ))
                ) : (
                  <tr key={p.id} className="click" onClick={() => { onPick(p, null); setQ(""); }}>
                    <td>{p.name}</td>
                    <td className="num">{money(p.price)}</td>
                    <td className="num">{p.stock} in stock</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* "Auto" or one of the couriers that are ready */
function CourierSelect({ value, onChange, allLabel = "Auto-pick" }) {
  const { data } = useLoad("courierConfig");
  const list = (data?.couriers || []).filter((c) => c.ready && c.enabled);
  return (
    <select value={value || ""} onChange={(e) => onChange(e.target.value)}>
      <option value="">{allLabel}</option>
      {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}

/* ------------------------------------------------------------------ */
/* manual order                                                         */
/* ------------------------------------------------------------------ */
function NewOrderModal({ onClose, onDone }) {
  const { data: catalog } = useLoad("products");
  const [f, setF] = useState({
    name: "",
    phone: "",
    phone2: "",
    whatsapp: "",
    email: "",
    address: "",
    area: "",
    district: "",
    codAmount: "",
    weightKg: "",
    courierPref: "",
    courierNote: "",
    delivery: "Home Delivery",
    payment: "Cash on Delivery",
    paymentStatus: "Unpaid",
    note: "",
    notify: false,
    skipStock: false,
  });
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));

  function addItem(p, v) {
    setItems((list) => {
      const idx = list.findIndex((i) => i.id === p.id && i.variantId === (v?.id || ""));
      if (idx >= 0) return list.map((i, n) => (n === idx ? { ...i, qty: i.qty + 1 } : i));
      return [...list, { id: p.id, variantId: v?.id || "", name: p.name, variant: v?.label || "", qty: 1, price: v?.price ?? p.price }];
    });
  }

  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);

  async function save() {
    if (!items.length) return toast("Add at least one product.", "error");
    if (!isBdMobile(f.phone)) return toast("Enter a valid mobile number (01XXXXXXXXX).", "error");

    setBusy(true);
    const data = await act(
      "orderCreate",
      {
        customer: { name: f.name, phone: normalizePhone(f.phone), phone2: f.phone2 ? normalizePhone(f.phone2) : "", whatsapp: f.whatsapp, email: f.email, address: f.address, area: f.area },
        district: f.district,
        codAmount: f.codAmount === "" ? undefined : Number(f.codAmount),
        weightKg: f.weightKg === "" ? undefined : Number(f.weightKg),
        courierPref: f.courierPref,
        courierNote: f.courierNote,
        items: items.map((i) => ({ id: i.id, variantId: i.variantId, qty: i.qty, price: i.price })),
        delivery: f.delivery,
        payment: f.payment,
        paymentStatus: f.paymentStatus,
        note: f.note,
        notify: f.notify,
        skipStock: f.skipStock,
        clientRef: `adm-${Date.now()}`,
      },
      "Order created."
    );
    setBusy(false);

    if (data) onDone(data.order);
  }

  return (
    <Modal
      title="New order (phone / Messenger / walk-in)"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ad-btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="ad-btn primary" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Create order"}
          </button>
        </>
      }
    >
      <div className="ad-form">
        <div className="ad-row">
          <Field label="Customer name *"><input value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Mobile *"><input type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="01XXXXXXXXX" /></Field>
          <Field label="Second phone (optional)"><input type="tel" value={f.phone2} onChange={(e) => set("phone2", e.target.value)} /></Field>
          <Field label="WhatsApp (optional)"><input type="tel" value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></Field>
          <Field label="Email (optional)"><input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        </div>
        <div className="ad-row">
          <Field label="Address"><input value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
          <Field label="Area / zone"><input value={f.area} onChange={(e) => set("area", e.target.value)} /></Field>
          <Field label="District" hint="Leave empty to detect it from the address"><input value={f.district} onChange={(e) => set("district", e.target.value)} /></Field>
        </div>

        <div>
          <strong>Products</strong>
          <ProductPicker products={catalog?.products} onPick={addItem} />
          {items.length > 0 && (
            <table className="ad-items" style={{ marginTop: 10 }}>
              <tbody>
                {items.map((i, n) => (
                  <tr key={`${i.id}-${i.variantId}`}>
                    <td>{i.name} {i.variant && <small className="ad-muted">({i.variant})</small>}</td>
                    <td><input type="number" min="1" value={i.qty} onChange={(e) => setItems((l) => l.map((x, k) => (k === n ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))} /></td>
                    <td><input type="number" min="0" value={i.price} onChange={(e) => setItems((l) => l.map((x, k) => (k === n ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x)))} /></td>
                    <td className="num">{money(i.price * i.qty)}</td>
                    <td><button type="button" className="ad-btn small danger" onClick={() => setItems((l) => l.filter((_, k) => k !== n))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="ad-muted">Items subtotal {money(subtotal)}. Delivery charge and discounts are calculated by the store rules when the order is saved.</p>
        </div>

        <div className="ad-row">
          <Field label="Delivery">
            <select value={f.delivery} onChange={(e) => set("delivery", e.target.value)}>
              <option>Home Delivery</option>
              <option>Pickup</option>
            </select>
          </Field>
          <Field label="Payment method">
            <select value={f.payment} onChange={(e) => set("payment", e.target.value)}>
              <option>Cash on Delivery</option>
              <option>bKash</option>
              <option>Pickup</option>
            </select>
          </Field>
          <Field label="Payment status">
            <select value={f.paymentStatus} onChange={(e) => set("paymentStatus", e.target.value)}>
              {PAYMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="ad-row">
          <Field label="Cash to collect (Tk)" hint="Empty = order total (0 if paid)"><input type="number" min="0" value={f.codAmount} onChange={(e) => set("codAmount", e.target.value)} /></Field>
          <Field label="Weight (kg)"><input type="number" min="0" step="0.1" value={f.weightKg} onChange={(e) => set("weightKg", e.target.value)} placeholder="0.5" /></Field>
          <Field label="Courier"><CourierSelect value={f.courierPref} onChange={(v) => set("courierPref", v)} /></Field>
        </div>
        <Field label="Note (customer's own request)"><textarea value={f.note} onChange={(e) => set("note", e.target.value)} /></Field>
        <Field label="Special instruction for the courier"><input value={f.courierNote} maxLength={200} onChange={(e) => set("courierNote", e.target.value)} placeholder="e.g. call before coming, fragile" /></Field>
        <Toggle checked={f.notify} onChange={(v) => set("notify", v)} label="Send the normal new-order alerts" hint="Admin alert + customer confirmation email (if an email is given)" />
        <Toggle checked={f.skipStock} onChange={(v) => set("skipStock", v)} label="Do not reduce stock" hint="Use when the stock was already taken off by hand" />
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* returns                                                              */
/* ------------------------------------------------------------------ */
function ReturnForm({ order, onClose, onDone }) {
  const [type, setType] = useState("return");
  const [reason, setReason] = useState("");
  const [amount, setAmount] = useState(order.total);
  const [restock, setRestock] = useState(true);
  const [pick, setPick] = useState(() => Object.fromEntries((order.items || []).map((i, n) => [n, i.qty])));
  const [busy, setBusy] = useState(false);

  async function save() {
    const items = (order.items || [])
      .map((i, n) => ({ id: i.id, variantId: i.variantId, name: i.name, qty: Number(pick[n]) || 0 }))
      .filter((i) => i.qty > 0);

    setBusy(true);
    const data = await act("returnCreate", { orderId: order.orderId, type, items, amount: Number(amount) || 0, reason, restock }, "Return recorded.");
    setBusy(false);

    if (data) onDone();
  }

  return (
    <Modal
      title={`Return / refund · ${order.orderId}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ad-btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="ad-btn primary" disabled={busy} onClick={save}>Save</button>
        </>
      }
    >
      <div className="ad-form">
        <div className="ad-row">
          <Field label="Type">
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="return">Return</option>
              <option value="refund">Refund only</option>
              <option value="exchange">Exchange</option>
            </select>
          </Field>
          <Field label="Refund amount (৳)"><input type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        </div>

        <table className="ad-items">
          <tbody>
            {(order.items || []).map((i, n) => (
              <tr key={n}>
                <td>{i.name} {i.variant && <small className="ad-muted">({i.variant})</small>}</td>
                <td className="num">
                  <input type="number" min="0" max={i.qty} value={pick[n]} onChange={(e) => setPick((p) => ({ ...p, [n]: Math.min(i.qty, Math.max(0, Number(e.target.value) || 0)) }))} /> / {i.qty}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <Field label="Reason *"><textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Toggle checked={restock} onChange={setRestock} label="Put the items back in stock when received" />
      </div>
    </Modal>
  );
}

export function Returns() {
  const { data, loading, error, reload } = useLoad("returns");
  const { can, go } = useAdmin();
  const [tab, setTab] = useState("open");

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  const all = data.returns || [];
  const open = all.filter((r) => ["requested", "approved", "received"].includes(r.status));
  const list = tab === "open" ? open : all;

  async function update(r, patch, ok) {
    const res = await act("returnUpdate", { id: r.id, ...patch }, ok);
    if (res) reload();
  }

  return (
    <>
      <PageHead title="Returns & refunds" sub="Create a return from an order's detail window" />
      <Tabs tabs={[["open", "Open", open.length], ["all", "All", all.length]]} value={tab} onChange={setTab} />

      {!list.length ? (
        <Empty>No returns here.</Empty>
      ) : (
        <div className="ad-tablewrap">
          <table className="ad-table">
            <thead>
              <tr><th>Order</th><th>Type</th><th>Items</th><th>Reason</th><th className="num">Refund</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id}>
                  <td>
                    <a href="#/orders" onClick={(e) => { e.preventDefault(); go("orders", { open: r.orderId }); }}>{r.orderId}</a>
                    <small>{r.customer?.name} · {formatDate(r.created)}</small>
                  </td>
                  <td style={{ textTransform: "capitalize" }}>{r.type}</td>
                  <td>{(r.items || []).map((i) => `${i.name} × ${i.qty}`).join(", ") || "—"}</td>
                  <td>{r.reason}</td>
                  <td className="num">{money(r.amount)}</td>
                  <td><Badge tone={r.status === "refunded" ? "green" : r.status === "rejected" ? "red" : "amber"}>{r.status}</Badge></td>
                  <td>
                    {can("orders.edit") && (
                      <select
                        value={r.status}
                        onChange={(e) => update(r, { status: e.target.value }, "Return updated.")}
                      >
                        {["requested", "approved", "received", "refunded", "rejected"].map((s) => <option key={s}>{s}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* one order                                                            */
/* ------------------------------------------------------------------ */
function OrderModal({ orderId, onClose, onChanged }) {
  const { can } = useAdmin();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [items, setItems] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [newStatus, setNewStatus] = useState("");
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(false);
  const [notify, setNotify] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showReturn, setShowReturn] = useState(false);
  const [waText, setWaText] = useState("");

  /* edits you have typed but not saved yet (COD, address, items...) */
  const dirty = useRef(false);

  /* keepEdits: refresh the data (status, courier, risk) but never wipe what you are typing */
  async function load(keepEdits = false) {
    try {
      const data = await adminCall("orderDetail", { orderId });
      setDetail(data);
      const o = data.order;
      setNewStatus(o.status);
      if (keepEdits === true && (dirty.current || itemsChanged)) {
        /* fields the system fills in (tracking code, district, COD) must not go stale */
        setForm((f) => ({ ...f, trackingCode: o.trackingCode || "", district: f.district || o.district || "", codOverride: o.courierBookedAt ? (o.codOverride ?? "") : f.codOverride }));
        return setError("");
      }
      dirty.current = false;
      setForm({
        name: o.name, phone: o.phone, phone2: o.phone2 || "", whatsapp: o.whatsapp || "", email: o.email || "", address: o.address || "", area: o.area || "",
        district: o.district || "", codOverride: o.codOverride ?? "", weightKg: o.weightKg ?? "", courierNote: o.courierNote || "", courierPref: o.courierPref || "",
        note: o.note || "", adminNote: o.adminNote || "", trackingCode: o.trackingCode || "", paymentStatus: o.paymentStatus,
        payment: o.payment, delivery: o.delivery,
      });
      setItems((o.items || []).map((i) => ({ ...i })));
      setNewStatus(o.status);
      setWaText(data.whatsapp?.text || "");
      setError("");
    } catch (problem) {
      setError(problem.message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  if (error) return <Modal title="Order" onClose={onClose}><ErrorBox error={error} onRetry={load} /></Modal>;
  if (!detail || !form) return <Modal title="Order" onClose={onClose}><Spinner /></Modal>;

  const o = detail.order;
  const canEdit = can("orders.edit") && !o.trashed;
  const itemsEditable = canEdit && EDITABLE.includes(o.status);
  const itemsChanged = JSON.stringify(items.map((i) => [i.id, i.variantId, i.qty, i.price])) !== JSON.stringify((o.items || []).map((i) => [i.id, i.variantId, i.qty, i.price]));
  const set = (k, v) => { dirty.current = true; setForm((s) => ({ ...s, [k]: v })); };
  const refresh = () => load(true);
  const newSubtotal = items.reduce((s, i) => s + i.price * i.qty, 0);

  async function ensureCatalog() {
    if (catalog) return;
    try {
      const d = await adminCall("products");
      setCatalog(d.products || []);
    } catch (problem) {
      toast(problem.message, "error");
    }
  }

  async function saveDetails() {
    const patch = { ...form, codOverride: form.codOverride === "" ? "" : Number(form.codOverride), weightKg: form.weightKg === "" ? "" : Number(form.weightKg) };
    if (o.courierBookedAt) { delete patch.codOverride; delete patch.weightKg; delete patch.courierNote; delete patch.courierPref; }
    if (itemsEditable && itemsChanged) patch.items = items.map((i) => ({ id: i.id, variantId: i.variantId, qty: i.qty, price: i.price }));

    setBusy(true);
    const data = await act("orderEdit", { orderId: o.orderId, patch }, "Order saved.");
    setBusy(false);

    if (data) {
      await load();
      onChanged();
    }
  }

  /* one step: the reason is typed in the same card, no second pop-up */
  const reopening = ["Cancelled", "Returned"].includes(o.status) && newStatus !== o.status;
  const reasonNeeded = newStatus !== o.status && (newStatus === "Cancelled" || reopening);
  const reasonMissing = reasonNeeded && reason.trim().length < 3;

  async function changeStatus() {
    if (newStatus === o.status) return;

    const why = reason.trim();
    if (reasonNeeded && why.length < 3) return;

    setBusy(true);
    const data = await act("orderStatus", { orderId: o.orderId, status: newStatus, reason: why, restock, notify }, `Status: ${newStatus}`);
    setBusy(false);

    if (data) {
      setReason("");
      setRestock(false);

      if (data.notified && (data.notified.email || data.notified.whatsapp)) {
        toast(`Customer notified${data.notified.email ? " by email" : ""}${data.notified.whatsapp ? " on WhatsApp" : ""}.`);
      }

      await load(true);
      onChanged();
    }
  }

  async function trash() {
    if (!(await askConfirm({ title: "Move to trash?", message: "Stock is given back if it was taken. You can restore it later.", confirmLabel: "Move to trash", danger: true }))) return;
    if (await act("orderTrash", { orderId: o.orderId }, "Moved to trash.")) { onChanged(); onClose(); }
  }

  async function restoreOrder() {
    if (await act("orderRestore", { orderId: o.orderId }, "Order restored.")) { await load(); onChanged(); }
  }

  async function purge() {
    if (!(await askConfirm({ title: "Delete forever?", message: "This cannot be undone.", confirmLabel: "Delete forever", danger: true }))) return;
    if (await act("orderPurge", { orderId: o.orderId }, "Order deleted.")) { onChanged(); onClose(); }
  }

  async function notifyCustomerEmail() {
    if (await act("orderNotify", { orderId: o.orderId, what: "customerEmail", kind: "status" }, "Email sent.")) load(true);
  }

  function sendWhatsApp() {
    const to = detail.whatsapp?.to || o.whatsapp || o.phone;
    const url = whatsappLink(to, waText);
    if (!url) return toast("No phone number.", "error");
    window.open(url, "_blank", "noopener");
  }

  const waMode = !detail.whatsapp?.to && !o.whatsapp ? "phone" : "";

  return (
    <>
      <Modal
        wide
        title={`Order ${o.orderId}`}
        onClose={onClose}
        footer={
          <>
            <button type="button" className="ad-btn" onClick={() => printOrders([o], "invoice", detail.print)}>Print invoice</button>
            <button type="button" className="ad-btn" onClick={() => printOrders([o], "slip", detail.print)}>Packing slip</button>
            <button type="button" className="ad-btn" onClick={() => printLabels([o], "a4", detail.print)}>Label + QR</button>
            {can("orders.trash") && !o.trashed && <button type="button" className="ad-btn danger" onClick={trash}>Trash</button>}
            {o.trashed && can("orders.trash") && <button type="button" className="ad-btn" onClick={restoreOrder}>Restore</button>}
            {o.trashed && can("orders.delete") && <button type="button" className="ad-btn danger" onClick={purge}>Delete forever</button>}
            {canEdit && <button type="button" className="ad-btn primary" disabled={busy} onClick={saveDetails}>Save changes</button>}
          </>
        }
      >
        <TellCustomerBar o={o} detail={detail} reload={refresh} onChanged={onChanged} />
        <div className="ad-btn-row" style={{ marginBottom: 14 }}>
          <StatusPill status={o.status} />
          <PayPill status={o.paymentStatus} />
          {o.trashed && <Badge tone="red">In trash</Badge>}
          <RiskBadge level={o.riskLevel} score={o.riskScore} />
          <Badge tone={codAmount(o) > 0 ? "amber" : "green"}>{codAmount(o) > 0 ? `COD ${money(codAmount(o))}` : "Nothing to collect"}</Badge>
          <CourierBadge status={o.courierStatus} />
          <Badge>{o.source || "web"}</Badge>
          <span className="ad-muted">{formatDate(o.timestamp, true)}</span>
        </div>

        <div className="ad-split">
          <div>
            <Card title="Customer" className="">
              <div className="ad-form">
                <div className="ad-row">
                  <Field label="Name"><input value={form.name} disabled={!canEdit} onChange={(e) => set("name", e.target.value)} /></Field>
                  <Field label="Mobile"><input value={form.phone} disabled={!canEdit} onChange={(e) => set("phone", e.target.value)} /></Field>
                  <Field label="Second phone"><input value={form.phone2} disabled={!canEdit} onChange={(e) => set("phone2", e.target.value)} /></Field>
                  <Field label="WhatsApp (optional)"><input value={form.whatsapp} disabled={!canEdit} onChange={(e) => set("whatsapp", e.target.value)} /></Field>
                  <Field label="Email (optional)"><input value={form.email} disabled={!canEdit} onChange={(e) => set("email", e.target.value)} /></Field>
                </div>
                <div className="ad-row">
                  <Field label="Address"><textarea rows={2} value={form.address} disabled={!canEdit} onChange={(e) => set("address", e.target.value)} /></Field>
                  <Field label="Area"><input value={form.area} disabled={!canEdit} onChange={(e) => set("area", e.target.value)} /></Field>
                  <Field label="District" hint="Used to match the courier area"><input value={form.district} disabled={!canEdit} onChange={(e) => set("district", e.target.value)} placeholder="auto from address" /></Field>
                </div>
                {o.note && <div className="ad-note"><strong>Customer note:</strong> {o.note}</div>}
                {detail.customer?.blocked && <div className="ad-note bad">This customer is blocked. {detail.customer.note}</div>}
                {detail.customer?.otherOrders > 0 && <div className="ad-muted">{detail.customer.otherOrders} other order(s) from this number.</div>}
              </div>
            </Card>

            <Card title="Items" actions={itemsEditable && <button type="button" className="ad-btn small" onClick={ensureCatalog}>+ Add product</button>}>
              {itemsEditable && catalog && (
                <div style={{ marginBottom: 10 }}>
                  <ProductPicker
                    products={catalog}
                    onPick={(p, v) =>
                      setItems((list) => {
                        const idx = list.findIndex((i) => i.id === p.id && i.variantId === (v?.id || ""));
                        if (idx >= 0) return list.map((i, n) => (n === idx ? { ...i, qty: i.qty + 1 } : i));
                        return [...list, { id: p.id, variantId: v?.id || "", name: p.name, variant: v?.label || "", qty: 1, price: v?.price ?? p.price, cost: 0 }];
                      })
                    }
                  />
                </div>
              )}

              <table className="ad-items">
                <thead><tr><th>Product</th><th>Qty</th><th>Price</th><th className="num">Total</th>{itemsEditable && <th></th>}</tr></thead>
                <tbody>
                  {items.map((i, n) => (
                    <tr key={`${i.id}-${i.variantId}-${n}`}>
                      <td>{i.name} {i.variant && <small className="ad-muted">({i.variant})</small>}</td>
                      <td>
                        {itemsEditable ? <input type="number" min="1" value={i.qty} onChange={(e) => setItems((l) => l.map((x, k) => (k === n ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))} /> : i.qty}
                      </td>
                      <td>
                        {itemsEditable ? <input type="number" min="0" value={i.price} onChange={(e) => setItems((l) => l.map((x, k) => (k === n ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x)))} /> : money(i.price)}
                      </td>
                      <td className="num">{money(i.price * i.qty)}</td>
                      {itemsEditable && <td><button type="button" className="ad-btn small danger" disabled={items.length < 2} onClick={() => setItems((l) => l.filter((_, k) => k !== n))}>×</button></td>}
                    </tr>
                  ))}
                  {!items.length && <tr><td colSpan={5} className="ad-muted">{o.products}</td></tr>}
                </tbody>
              </table>

              <div className="ad-sum">
                <div><span>Subtotal</span><span>{money(itemsChanged ? newSubtotal : o.subtotal)}</span></div>
                {o.discount > 0 && <div><span>Discount {o.coupon && `(${o.coupon})`}</span><span>- {money(o.discount)}</span></div>}
                <div><span>Delivery</span><span>{money(o.deliveryCharge)}</span></div>
                <div className="total"><span>Total</span><span>{itemsChanged ? "recalculated on save" : money(o.total)}</span></div>
              </div>
              {!itemsEditable && canEdit && <p className="ad-muted">Items can be edited while the order is New, Confirmed or Processing.</p>}
            </Card>

            {(detail.returns || []).length > 0 && (
              <Card title="Returns on this order">
                {detail.returns.map((r) => (
                  <div key={r.id} className="ad-muted">{r.type} · {money(r.amount)} · <b>{r.status}</b> · {r.reason}</div>
                ))}
              </Card>
            )}
          </div>

          <div>
            <RiskCard detail={detail} orderId={o.orderId} reload={refresh} />
            <CourierCard detail={detail} o={o} canEdit={canEdit} reload={refresh} onChanged={onChanged} cod={form.codOverride} setCod={(v) => set("codOverride", v)} />

            {canEdit && (
              <Card title="Change status">
                <div className="ad-form">
                  <Field label="New status">
                    <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                      {ORDER_STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </Field>
                  <Field label={reasonNeeded ? (reopening ? "Reason for reopening (required)" : "Why is it cancelled? (required, the customer sees it)") : "Reason / note (shown to customer for cancellations)"}>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={reasonNeeded ? "write a few words" : "optional"} style={reasonMissing ? { borderColor: "#c0564b" } : undefined} />
                  </Field>
                  {newStatus === "Returned" && <Toggle checked={restock} onChange={setRestock} label="Put items back in stock" />}
                  <Toggle checked={notify} onChange={setNotify} label="Tell the customer" hint="Email, and automatic WhatsApp if it is switched on in Settings" />
                  <button type="button" className="ad-btn primary" disabled={busy || newStatus === o.status || reasonMissing} onClick={changeStatus}>
                    Update status
                  </button>
                </div>
              </Card>
            )}

            <Card title="Payment & delivery">
              <div className="ad-form">
                <Field label="Payment status">
                  <select value={form.paymentStatus} disabled={!canEdit} onChange={(e) => set("paymentStatus", e.target.value)}>
                    {PAYMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </Field>
                <div className="ad-row">
                  <Field label="Method">
                    <select value={form.payment} disabled={!canEdit} onChange={(e) => set("payment", e.target.value)}>
                      <option>Cash on Delivery</option><option>bKash</option><option>Pickup</option>
                    </select>
                  </Field>
                  <Field label="Delivery">
                    <select value={form.delivery} disabled={!canEdit} onChange={(e) => set("delivery", e.target.value)}>
                      <option>Home Delivery</option><option>Pickup</option>
                    </select>
                  </Field>
                </div>
                {o.payRef && <div className="ad-note">bKash payment reference: <b>{o.payRef}</b></div>}
                <div className="ad-row">
                  <Field label="Cash to collect (Tk)" hint={o.courierBookedAt ? `Locked: already booked with ${o.courierName || "the courier"} for ${money(codAmount(o))}. Change it in the courier's own panel.` : "Empty = order total (0 if paid)"}><input type="number" min="0" value={form.codOverride} disabled={!canEdit || Boolean(o.courierBookedAt)} onChange={(e) => set("codOverride", e.target.value)} /></Field>
                  <Field label="Weight (kg)"><input type="number" min="0" step="0.1" value={form.weightKg} disabled={!canEdit || Boolean(o.courierBookedAt)} onChange={(e) => set("weightKg", e.target.value)} placeholder="0.5" /></Field>
                </div>
                {!o.courierBookedAt && <Field label="Courier"><CourierSelect value={form.courierPref} onChange={(v) => set("courierPref", v)} /></Field>}
                <Field label="Special instruction for the courier"><input value={form.courierNote} maxLength={200} disabled={!canEdit || Boolean(o.courierBookedAt)} onChange={(e) => set("courierNote", e.target.value)} /></Field>
                <Field label="Courier tracking code"><input value={form.trackingCode} disabled={!canEdit} onChange={(e) => set("trackingCode", e.target.value)} /></Field>
                <Field label="Private admin note"><textarea rows={2} value={form.adminNote} disabled={!canEdit} onChange={(e) => set("adminNote", e.target.value)} /></Field>
              </div>
            </Card>

            {can("orders.notify") && (
              <Card title="Message the customer">
                <div className="ad-form">
                  <Field label="WhatsApp message" hint={waMode ? "Using the order phone number (no separate WhatsApp number given)" : undefined}>
                    <textarea rows={4} value={waText} onChange={(e) => setWaText(e.target.value)} />
                  </Field>
                  <div className="ad-btn-row">
                    <button type="button" className="ad-btn wa" onClick={sendWhatsApp}>Open WhatsApp</button>
                    <button type="button" className="ad-btn" disabled={!o.email} onClick={notifyCustomerEmail} title={o.email ? "" : "No email on this order"}>Send email update</button>
                  </div>
                  {detail.trackUrl && <small className="ad-muted ad-mono">{detail.trackUrl}</small>}
                </div>
              </Card>
            )}

            <Card title="History">
              <ul className="ad-timeline">
                {[...(detail.history || [])].reverse().map((h, n) => (
                  <li key={n}>
                    <strong>{h.action}{h.to ? ` → ${h.to}` : ""}</strong>
                    {h.note && <div>{h.note}</div>}
                    <small>{formatDate(h.time, true)} · {h.actor}</small>
                  </li>
                ))}
              </ul>
              {can("orders.edit") && !o.trashed && (
                <button type="button" className="ad-btn small" onClick={() => setShowReturn(true)}>Record a return / refund</button>
              )}
            </Card>
          </div>
        </div>
      </Modal>

      {showReturn && (
        <ReturnForm
          order={o}
          onClose={() => setShowReturn(false)}
          onDone={() => { setShowReturn(false); load(true); onChanged(); }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* list                                                                 */
/* ------------------------------------------------------------------ */
/* yyyy-mm-dd in the browser's own day (the shop and its owner share a time zone) */
const dayString = (date) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
};

function quickRange(id) {
  const now = new Date();
  const back = (days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);

  if (id === "today") return [dayString(now), dayString(now)];
  if (id === "yesterday") return [dayString(back(1)), dayString(back(1))];
  if (id === "7") return [dayString(back(6)), dayString(now)];
  if (id === "30") return [dayString(back(29)), dayString(now)];
  if (id === "month") return [dayString(new Date(now.getFullYear(), now.getMonth(), 1)), dayString(now)];
  return ["", ""];
}

const QUICK = [["today", "Today"], ["yesterday", "Yesterday"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["month", "This month"]];
const FORWARD = ["Confirmed", "Processing", "Shipped", "Delivered"];

function BulkStatusModal({ ids, onClose, onDone }) {
  const [status, setStatus] = useState("Confirmed");
  const [notify, setNotify] = useState(true);
  const [progress, setProgress] = useState(null);

  async function run() {
    let ok = 0;
    let skipped = 0;
    const problems = [];

    for (let i = 0; i < ids.length; i++) {
      setProgress(`${i + 1} / ${ids.length}`);

      try {
        const res = await adminCall("orderStatus", { orderId: ids[i], status, notify });
        if (res.unchanged) skipped++;
        else ok++;
      } catch (problem) {
        problems.push(`${ids[i]}: ${problem.message}`);
      }
    }

    setProgress(null);
    toast(`${ok} order${ok === 1 ? "" : "s"} set to ${status}${skipped ? `, ${skipped} already were` : ""}${problems.length ? `, ${problems.length} failed` : ""}.`, problems.length ? "error" : "ok");
    if (problems.length) await askConfirm({ title: "Some orders were not changed", message: problems.slice(0, 8).join("\n"), confirmLabel: "OK", cancelLabel: "Close" });
    onDone();
  }

  return (
    <Modal
      title={`Change status of ${ids.length} order${ids.length === 1 ? "" : "s"}`}
      onClose={progress ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="ad-btn ghost" disabled={Boolean(progress)} onClick={onClose}>Cancel</button>
          <button type="button" className="ad-btn primary" disabled={Boolean(progress)} onClick={run}>{progress ? `Working… ${progress}` : "Apply"}</button>
        </>
      }
    >
      <div className="ad-form">
        <Field label="New status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {FORWARD.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Toggle checked={notify} onChange={setNotify} label="Tell the customers" hint="Sends the usual status email / WhatsApp message to each customer" />
        <p className="ad-muted" style={{ margin: 0 }}>Cancel and Return need a reason for each order, so do those one by one from the order page.</p>
      </div>
    </Modal>
  );
}

export function Orders() {
  const { arg, can } = useAdmin();
  const [trashed, setTrashed] = useState(false);
  const { data, loading, error, reload } = useLoad("orders", { includeTrashed: trashed }, [trashed]);
  const [tab, setTab] = useState("All");
  const [pay, setPay] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState(arg?.open || "");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkStatus, setBulkStatus] = useState(false);
  const [bulkBook, setBulkBook] = useState(false);
  const [bulkAdd, setBulkAdd] = useState(false);
  const [courierF, setCourierF] = useState("");
  const [cStatusF, setCStatusF] = useState("");
  const [riskF, setRiskF] = useState("");
  const [bookedF, setBookedF] = useState("");
  const [toldF, setToldF] = useState(false);
  const [loc, setLoc] = useState("");
  const query = useDebounced(q);
  const locQuery = useDebounced(loc);

  useEffect(() => setPage(1), [tab, pay, query, trashed, from, to, courierF, cStatusF, riskF, bookedF, toldF, locQuery]);

  const orders = useMemo(() => (data?.orders || []).filter((o) => (trashed ? o.trashed : !o.trashed)), [data, trashed]);

  const counts = useMemo(() => {
    const c = { All: orders.length };
    ORDER_STATUSES.forEach((s) => { c[s] = orders.filter((o) => o.status === s).length; });
    return c;
  }, [orders]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();

    return orders.filter((o) => {
      if (tab !== "All" && o.status !== tab) return false;
      if (pay && o.paymentStatus !== pay) return false;
      if (from || to) {
        const day = String(o.timestamp || "").slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
      }
      if (courierF && (o.courier || "") !== courierF) return false;
      if (cStatusF && (o.courierStatus || "") !== cStatusF) return false;
      if (riskF && (o.riskLevel || "") !== riskF) return false;
      if (bookedF === "booked" && !o.courierBookedAt) return false;
      if (bookedF === "unbooked" && (o.courierBookedAt || o.delivery === "Pickup" || !["New", "Confirmed", "Processing"].includes(o.status))) return false;
      if (toldF && !o.needsNotify) return false;
      const place = locQuery.trim().toLowerCase();
      if (place && !`${o.address} ${o.area} ${o.district}`.toLowerCase().includes(place)) return false;
      if (!needle) return true;
      return `${o.orderId} ${o.name} ${o.phone} ${o.phone2 || ""} ${o.whatsapp || ""} ${o.email} ${o.products} ${o.area} ${o.trackingCode} ${o.consignmentId || ""}`.toLowerCase().includes(needle);
    });
  }, [orders, tab, pay, query, from, to, courierF, cStatusF, riskF, bookedF, toldF, locQuery]);

  const toldCount = useMemo(() => orders.filter((o) => o.needsNotify).length, [orders]);
  const filtersOn = Boolean(courierF || cStatusF || riskF || bookedF || toldF || loc);
  const courierNames = useMemo(() => [...new Set(orders.map((o) => o.courier).filter(Boolean))].map((id) => [id, orders.find((o) => o.courier === id)?.courierName || id]), [orders]);

  const rangeTotal = useMemo(
    () => filtered.filter((o) => !["Cancelled", "Returned"].includes(o.status)).reduce((sum, o) => sum + (Number(o.total) || 0), 0),
    [filtered]
  );

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shown = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const allShownSelected = shown.length > 0 && shown.every((o) => selected.has(o.orderId));
  const picked = filtered.filter((o) => selected.has(o.orderId));
  const rangeOn = Boolean(from || to);

  function toggle(id) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exportCsv() {
    const head = ["Order", "Date", "Status", "Name", "Phone", "Phone 2", "Email", "Address", "Area", "District", "Items", "Subtotal", "Discount", "Coupon", "Delivery", "Total", "COD to collect", "Payment", "Payment status", "Courier", "Tracking", "Courier status", "Risk", "Note"];
    const rows = filtered.map((o) => [o.orderId, o.timestamp, o.status, o.name, o.phone, o.phone2, o.email, o.address, o.area, o.district, o.products, o.subtotal, o.discount, o.coupon, o.deliveryCharge, o.total, o.codOverride ?? (o.paymentStatus === "Paid" ? 0 : o.total), o.payment, o.paymentStatus, o.courierName, o.trackingCode, o.courierStatusText, o.riskLevel, o.note]);
    downloadFile(`orders-${new Date().toISOString().slice(0, 10)}.csv`, toCsv([head, ...rows]));
  }

  return (
    <>
      <PageHead title={trashed ? "Order trash" : "Orders"} sub={`${filtered.length} of ${orders.length} orders${rangeOn ? ` · ${money(rangeTotal)} sales in this range` : ""}`}>
        <button type="button" className="ad-btn" onClick={reload}>Refresh</button>
        <button type="button" className="ad-btn" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button>
        {can("orders.trash") && (
          <button type="button" className="ad-btn" onClick={() => setTrashed((v) => !v)}>{trashed ? "Back to orders" : "Trash"}</button>
        )}
        {can("orders.bulk") && !trashed && (
          <button type="button" className="ad-btn" onClick={() => setBulkAdd(true)}>+ Add many</button>
        )}
        {can("orders.edit") && !trashed && (
          <button type="button" className="ad-btn primary" onClick={() => setCreating(true)}>+ New order</button>
        )}
      </PageHead>

      {!trashed && <Tabs tabs={["All", ...ORDER_STATUSES].map((s) => [s, s, counts[s]])} value={tab} onChange={(t) => { setTab(t); setSelected(new Set()); }} />}

      <div className="ad-toolbar">
        <input type="search" placeholder="Search order no, name, phone, product…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={pay} onChange={(e) => setPay(e.target.value)} aria-label="Payment status">
          <option value="">Any payment</option>
          {PAYMENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <input type="search" placeholder="Location: district, area, address…" value={loc} onChange={(e) => setLoc(e.target.value)} />
      </div>

      {!trashed && (
        <div className="ad-toolbar">
          <select value={courierF} onChange={(e) => setCourierF(e.target.value)} aria-label="Courier">
            <option value="">Any courier</option>
            {courierNames.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select value={cStatusF} onChange={(e) => setCStatusF(e.target.value)} aria-label="Courier status">
            <option value="">Any parcel status</option>
            {Object.entries(COURIER_TEXT).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <select value={bookedF} onChange={(e) => setBookedF(e.target.value)} aria-label="Booking">
            <option value="">Booked or not</option>
            <option value="unbooked">Ready to book (not booked)</option>
            <option value="booked">Already booked</option>
          </select>
          <select value={riskF} onChange={(e) => setRiskF(e.target.value)} aria-label="Risk">
            <option value="">Any risk</option>
            <option value="high">High risk</option>
            <option value="medium">Medium risk</option>
            <option value="low">Low risk</option>
            <option value="new">New / unknown</option>
          </select>
          <button type="button" className={`ad-chipbtn ${toldF ? "on" : ""}`} onClick={() => setToldF((v) => !v)}>
            Customer not told{toldCount ? ` (${toldCount})` : ""}
          </button>
          {filtersOn && <button type="button" className="ad-chipbtn clear" onClick={() => { setCourierF(""); setCStatusF(""); setRiskF(""); setBookedF(""); setToldF(false); setLoc(""); }}>✕ Clear filters</button>}
        </div>
      )}

      <div className="ad-daterow">
        <label>From <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="ad-chips">
          {QUICK.map(([id, label]) => (
            <button key={id} type="button" className="ad-chipbtn" onClick={() => { const [a, b] = quickRange(id); setFrom(a); setTo(b); }}>{label}</button>
          ))}
          {rangeOn && <button type="button" className="ad-chipbtn clear" onClick={() => { setFrom(""); setTo(""); }}>✕ All dates</button>}
        </div>
      </div>

      {picked.length > 0 && !trashed && (
        <div className="ad-note ad-bulkbar">
          <b>{picked.length} selected</b>
          {picked.length < filtered.length && <button type="button" className="ad-btn small" onClick={() => setSelected(new Set(filtered.map((o) => o.orderId)))}>Select all {filtered.length} matching</button>}
          {can("orders.courier") && <button type="button" className="ad-btn small primary" onClick={() => setBulkBook(true)}>Book with courier…</button>}
          <button type="button" className="ad-btn small" onClick={() => printOrders(picked, "slip", data?.print)}>Packing slips</button>
          <button type="button" className="ad-btn small" onClick={() => printOrders(picked, "invoice", data?.print)}>Invoices</button>
          <button type="button" className="ad-btn small" onClick={() => printLabels(picked, "a4", data?.print)}>Labels + QR (A4)</button>
          <button type="button" className="ad-btn small" onClick={() => printLabels(picked, "thermal", data?.print)}>Labels (thermal)</button>
          {can("orders.notify") && picked.some((o) => o.needsNotify) && (
            <button type="button" className="ad-btn small" onClick={async () => { if (await act("orderMarkNotified", { orderIds: picked.map((o) => o.orderId) }, "Marked as told.")) { setSelected(new Set()); reload(); } }}>I told these customers</button>
          )}
          {can("orders.edit") && <button type="button" className="ad-btn small" onClick={() => setBulkStatus(true)}>Change status…</button>}
          <button type="button" className="ad-btn small ghost" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorBox error={error} onRetry={reload} />
      ) : !shown.length ? (
        <Empty>No orders match.</Empty>
      ) : (
        <>
          <div className="ad-tablewrap">
            <table className="ad-table">
              <thead>
                <tr>
                  {!trashed && (
                    <th style={{ width: 34 }}>
                      <input type="checkbox" checked={allShownSelected} onChange={() => setSelected(allShownSelected ? new Set() : new Set([...selected, ...shown.map((o) => o.orderId)]))} aria-label="Select all on this page" />
                    </th>
                  )}
                  <th>Order</th><th>Customer</th><th>Items</th><th className="num">Total</th><th>Payment</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((o) => (
                  <tr key={o.orderId} className={`click ${o.needsNotify ? "cr-hot" : ""}`} onClick={() => setOpenId(o.orderId)}>
                    {!trashed && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(o.orderId)} onChange={() => toggle(o.orderId)} aria-label={`Select ${o.orderId}`} />
                      </td>
                    )}
                    <td>
                      <strong>{o.orderId}</strong>
                      <small>{formatDate(o.timestamp, true)}</small>
                    </td>
                    <td>
                      {o.name}{" "}
                      <RiskBadge level={o.riskLevel} score={o.riskScore} />
                      {o.needsNotify && <Badge tone="amber">Tell customer</Badge>}
                      <small>{o.phone}{o.phone2 ? ` / ${o.phone2}` : ""}{o.district || o.area ? ` · ${[o.area, o.district].filter(Boolean).join(", ")}` : ""}</small>
                    </td>
                    <td style={{ maxWidth: 260 }}>
                      <small style={{ color: "inherit", fontSize: 12.5 }}>{o.products}</small>
                      {o.returns > 0 && <Badge tone="amber">{o.returns} return</Badge>}
                    </td>
                    <td className="num">
                      {money(o.total)}
                      <small style={{ fontWeight: 600, color: codAmount(o) > 0 ? "#8a5a00" : "#2f6b3f" }}>{codAmount(o) > 0 ? `COD ${money(codAmount(o))}` : "Paid"}</small>
                    </td>
                    <td>
                      {o.payment}
                      <small><PayPill status={o.paymentStatus} /></small>
                    </td>
                    <td>
                      <StatusPill status={o.status} />
                      {o.courierStatus && <small><CourierBadge status={o.courierStatus} /></small>}
                      {o.courier && <small>{o.courierName}{o.trackingCode ? ` · ${o.trackingCode}` : ""}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} onPage={setPage} />
        </>
      )}

      {openId && <OrderModal orderId={openId} onClose={() => setOpenId("")} onChanged={reload} />}
      {bulkStatus && (
        <BulkStatusModal
          ids={picked.map((o) => o.orderId)}
          onClose={() => setBulkStatus(false)}
          onDone={() => { setBulkStatus(false); setSelected(new Set()); reload(); }}
        />
      )}
      {bulkBook && (
        <BulkBookModal
          orders={picked}
          onClose={() => setBulkBook(false)}
          onDone={() => { setBulkBook(false); setSelected(new Set()); reload(); }}
        />
      )}
      {bulkAdd && <BulkOrdersModal onClose={() => setBulkAdd(false)} onDone={() => { setBulkAdd(false); reload(); }} />}
      {creating && (
        <NewOrderModal
          onClose={() => setCreating(false)}
          onDone={(order) => { setCreating(false); reload(); if (order?.orderId) setOpenId(order.orderId); }}
        />
      )}
    </>
  );
}
