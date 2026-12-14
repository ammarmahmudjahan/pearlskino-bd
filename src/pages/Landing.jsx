import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import "../landing.css";
import { useStore } from "../context/StoreContext";
import { useSeo } from "../hooks/useSeo";
import { apiGet, apiPost, ApiError } from "../lib/api";
import { deliveryFor, listZones, pickZone } from "../lib/delivery";
import { isBdMobile, money, normalizePhone } from "../lib/format";
import { trackEvent } from "../lib/analytics";
import NotFound from "./NotFound";

const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

function newClientRef() {
  try {
    return `c_${crypto.randomUUID()}`;
  } catch {
    return `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
}

/* a dropped connection is retried with the SAME reference, so one tap can never make two orders */
async function sendOrder(payload) {
  let attempt = 0;
  for (;;) {
    try {
      return await apiPost(payload, { timeout: 35000 });
    } catch (error) {
      const retryable = error instanceof ApiError && ["network", "timeout", "http"].includes(error.code);
      if (!retryable || attempt >= 2) throw error;
      attempt += 1;
      await sleep(1500 * attempt);
    }
  }
}

export default function Landing() {
  const { slug } = useParams();
  const { storeSettings } = useStore();
  const [state, setState] = useState({ loading: true, missing: false, page: null, product: null });
  const [form, setForm] = useState({ name: "", phone: "", address: "", area: "", note: "" });
  const [variantId, setVariantId] = useState("");
  const [qty, setQty] = useState(1);
  const [zoneId, setZoneId] = useState("");
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const clientRef = useRef(newClientRef());

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, missing: false, page: null, product: null });
    apiGet({ action: "landing", slug })
      .then((res) => {
        if (cancelled) return;
        setState({ loading: false, missing: false, page: res.page, product: res.product });
        const first = (res.product.variants || []).find((v) => v.stock > 0) || (res.product.variants || [])[0];
        setVariantId(first ? first.id : "");
        trackEvent("view_item", { items: [{ id: res.product.id, name: res.product.name, price: res.product.price, qty: 1 }] });
      })
      .catch(() => !cancelled && setState({ loading: false, missing: true, page: null, product: null }));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const { page, product } = state;

  useSeo({
    title: page ? `${page.headline || product?.name || page.title}` : undefined,
    description: page?.subline || product?.description,
    image: page?.image || product?.image,
    path: `/lp/${slug}`,
  });

  const variants = product?.variants || [];
  const variant = variants.find((v) => v.id === variantId) || null;
  const unit = variant && variant.price !== null && variant.price !== undefined ? variant.price : product?.price || 0;
  const available = variant ? variant.stock : product?.stock ?? 0;
  const soldOut = !available || available < 1;

  const zones = listZones(storeSettings);
  const zone = pickZone(storeSettings, zoneId, form.area);
  const subtotal = unit * qty;
  const delivery = useMemo(
    () => deliveryFor(storeSettings, subtotal, "Home Delivery", zone?.id || "", form.area),
    [storeSettings, subtotal, zone, form.area]
  );
  const change = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    if (busy || soldOut) return;
    const phone = normalizePhone(form.phone);
    if (form.name.trim().length < 2) return setError("Please enter your full name.");
    if (!isBdMobile(phone)) return setError("Please enter a valid mobile number, like 01XXXXXXXXX.");
    if (form.address.trim().length < 5) return setError("Please enter your delivery address.");
    if (qty > available) return setError(`Only ${available} left.`);

    setError("");
    setBusy(true);
    try {
      const result = await sendOrder({
        action: "placeOrder",
        clientRef: clientRef.current,
        hp: trap,
        source: `landing:${slug}`,
        customer: { name: form.name.trim(), phone, address: form.address.trim(), area: form.area.trim(), whatsapp: phone },
        delivery: "Home Delivery",
        payment: "Cash on Delivery",
        zoneId: zone?.id || "",
        coupon: page.coupon || "",
        note: form.note.trim(),
        items: [{ id: product.id, variantId, qty }],
      });
      trackEvent("purchase", {
        orderId: result.orderId,
        value: result.total,
        items: [{ id: product.id, name: product.name, price: unit, qty }],
      });
      clientRef.current = newClientRef();
      setDone(result);
    } catch (problem) {
      setError(problem.message || "Could not place the order. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (state.loading) return <main className="lp"><p className="lp-sub">Loading…</p></main>;
  if (state.missing || !page) return <NotFound />;

  const image = page.image || product.image;
  const brand = storeSettings?.storeName || "PearlSkino BD";

  return (
    <main className="lp">
      <div className="lp-hero">
        <div>
          {image && <img className="lp-pic" src={image} alt={product.name} />}
        </div>
        <div>
          <p className="lp-sub" style={{ margin: 0 }}>{brand}</p>
          <h1>{page.headline || product.name}</h1>
          {page.subline && <p className="lp-sub">{page.subline}</p>}
          {page.bullets?.length > 0 && (
            <ul className="lp-points">
              {page.bullets.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
          )}
          <div className="lp-price">
            {money(unit)}
            {product.oldPrice > unit && <s>{money(product.oldPrice)}</s>}
          </div>
          {page.coupon && <p className="lp-note">Offer code <b>{page.coupon}</b> is applied automatically when you order.</p>}
        </div>
      </div>

      <section className="lp-card" style={{ marginTop: 26 }} id="order">
        {done ? (
          <div className="lp-done" role="status">
            <h2>Thank you! Your order is placed.</h2>
            <p>Order number <b>{done.orderId}</b></p>
            <p>Total to pay on delivery: <b>{money(done.total)}</b></p>
            <p className="lp-note">We will call or message you shortly to confirm.</p>
            <Link className="lp-link" to={`/track?o=${encodeURIComponent(done.orderId)}&t=${encodeURIComponent(done.token || "")}`}>Track my order →</Link>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <h2>{page.ctaText || "Order now"} - pay on delivery</h2>
            {error && <div className="lp-err" role="alert">{error}</div>}
            {variants.length > 0 && (
              <div className="lp-field">
                <label htmlFor="lp-variant">{product.variantLabel || "Option"}</label>
                <select id="lp-variant" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
                  {variants.map((v) => (
                    <option key={v.id} value={v.id} disabled={v.stock < 1}>
                      {v.label}{v.stock < 1 ? " (sold out)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="lp-field">
              <label>Quantity</label>
              <div className="lp-qty">
                <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Fewer">−</button>
                <b>{qty}</b>
                <button type="button" onClick={() => setQty((q) => Math.min(Math.max(available, 1), 20, q + 1))} aria-label="More">+</button>
              </div>
            </div>
            <div className="lp-field"><label htmlFor="lp-name">Your name</label><input id="lp-name" name="name" value={form.name} onChange={change} autoComplete="name" /></div>
            <div className="lp-field"><label htmlFor="lp-phone">Mobile number</label><input id="lp-phone" name="phone" type="tel" value={form.phone} onChange={change} placeholder="01XXXXXXXXX" autoComplete="tel" inputMode="numeric" /></div>
            <div className="lp-field"><label htmlFor="lp-address">Full address</label><textarea id="lp-address" name="address" rows={2} value={form.address} onChange={change} autoComplete="street-address" /></div>
            <div className="lp-row">
              <div className="lp-field"><label htmlFor="lp-area">Area / city</label><input id="lp-area" name="area" value={form.area} onChange={change} /></div>
              {zones.length > 0 && (
                <div className="lp-field">
                  <label htmlFor="lp-zone">Delivery zone</label>
                  <select id="lp-zone" value={zone?.id || ""} onChange={(e) => setZoneId(e.target.value)}>
                    {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div className="lp-field"><label htmlFor="lp-note">Note (optional)</label><input id="lp-note" name="note" value={form.note} onChange={change} /></div>
            <div className="lp-trap" aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></div>

            <div className="lp-sum">
              <div><span>{product.name} × {qty}</span><span>{money(subtotal)}</span></div>
              <div><span>Delivery</span><span>{delivery.charge === 0 ? "Free" : money(delivery.charge)}</span></div>
              <div className="tot"><span>Total (before offer code)</span><span>{money(subtotal + delivery.charge)}</span></div>
            </div>
            <button type="submit" className="lp-btn" disabled={busy || soldOut}>
              {soldOut ? "Sold out" : busy ? "Placing order…" : page.ctaText || "Order now"}
            </button>
            <p className="lp-note">Cash on delivery. You pay when the parcel arrives.</p>
          </form>
        )}
      </section>
    </main>
  );
}
