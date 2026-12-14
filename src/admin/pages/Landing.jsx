import { useState } from "react";

import { adminCall } from "../../lib/adminApi";
import { Badge, Card, Empty, ErrorBox, Field, Modal, PageHead, Spinner, Toggle, act, askConfirm, toast, useAdmin, useLoad } from "../ui";

const EMPTY = { slug: "", title: "", productId: "", headline: "", subline: "", bullets: "", image: "", ctaText: "Order now", coupon: "", active: true };

function LandingModal({ page, products, onClose, onSaved }) {
  const isNew = !page;
  const [f, setF] = useState(page ? { ...page, bullets: (page.bullets || []).join("\n"), originalSlug: page.slug } : EMPTY);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    setBusy(true);
    const res = await act("landingSave", f, "Page saved.");
    setBusy(false);
    if (res) onSaved();
  }

  return (
    <Modal
      title={isNew ? "New landing page" : "Edit landing page"}
      onClose={onClose}
      footer={<button type="button" className="ad-btn primary" disabled={busy} onClick={save}>Save page</button>}
    >
      <div className="ad-form">
        <Field label="Page address" hint={`Will open at /lp/${f.slug || "your-address"} - letters, numbers and dashes`}>
          <input value={f.slug} onChange={(e) => set("slug", e.target.value)} placeholder="rose-perfume-offer" />
        </Field>
        <Field label="Product" hint="The price, variants and stock always come from the product, so they can never go out of date.">
          <select value={f.productId} onChange={(e) => set("productId", e.target.value)}>
            <option value="">Choose a product…</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Headline"><input value={f.headline} onChange={(e) => set("headline", e.target.value)} placeholder="Defaults to the product name" /></Field>
        <Field label="Sub-headline"><input value={f.subline} onChange={(e) => set("subline", e.target.value)} /></Field>
        <Field label="Selling points" hint="One per line (max 8)"><textarea rows={4} value={f.bullets} onChange={(e) => set("bullets", e.target.value)} /></Field>
        <Field label="Picture link (optional)" hint="Leave empty to use the product photo"><input value={f.image} onChange={(e) => set("image", e.target.value)} placeholder="https://…" /></Field>
        <div className="ad-row">
          <Field label="Button text"><input value={f.ctaText} onChange={(e) => set("ctaText", e.target.value)} /></Field>
          <Field label="Coupon applied to every order (optional)" hint="Create it under Coupons first"><input value={f.coupon} onChange={(e) => set("coupon", e.target.value.toUpperCase())} /></Field>
        </div>
        <Toggle checked={f.active} onChange={(v) => set("active", v)} label="Page is live" />
      </div>
    </Modal>
  );
}

export default function LandingPages() {
  const { can } = useAdmin();
  const { data, loading, error, reload } = useLoad("landingPages");
  const [products, setProducts] = useState(null);
  const [edit, setEdit] = useState(undefined);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;

  async function open(page) {
    if (!products) {
      try {
        const res = await adminCall("products", {});
        setProducts((res.products || []).map((p) => ({ id: p.id, name: p.name })));
      } catch (problem) {
        return toast(problem.message, "error");
      }
    }
    setEdit(page);
  }

  async function remove(p) {
    if (!(await askConfirm({ title: `Delete /lp/${p.slug}?`, message: "Links people already have will stop working.", confirmLabel: "Delete", danger: true }))) return;
    if (await act("landingDelete", { slug: p.slug }, "Page deleted.")) reload();
  }

  async function toggle(p) {
    if (await act("landingSave", { ...p, bullets: p.bullets.join("\n"), originalSlug: p.slug, active: !p.active })) reload();
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const pages = data.pages || [];

  return (
    <>
      <PageHead title="Landing pages" sub="One-product pages with an order form - ideal for Facebook ads and posts. Orders arrive in Orders like any other and are tagged with the page they came from.">
        {can("banners.manage") && <button type="button" className="ad-btn primary" onClick={() => open(null)}>＋ New page</button>}
      </PageHead>

      {!pages.length ? <Empty>No landing pages yet.</Empty> : (
        <div className="ad-grid c2">
          {pages.map((p) => (
            <Card key={p.slug} className="">
              <strong>{p.title}</strong>
              <div className="ad-mono" style={{ fontSize: 12.5, wordBreak: "break-all" }}>{origin}/lp/{p.slug}</div>
              <small className="ad-muted">Product: {p.productName}{p.coupon ? ` · coupon ${p.coupon}` : ""}</small>
              <div style={{ margin: "6px 0" }}>{p.active ? <Badge tone="green">Live</Badge> : <Badge>Hidden</Badge>}</div>
              <div className="ad-btn-row">
                <a className="ad-btn small" href={`/lp/${p.slug}`} target="_blank" rel="noreferrer">Open</a>
                <button type="button" className="ad-btn small" onClick={() => { navigator.clipboard?.writeText(`${origin}/lp/${p.slug}`); toast("Link copied."); }}>Copy link</button>
                <button type="button" className="ad-btn small" onClick={() => open(p)}>Edit</button>
                <button type="button" className="ad-btn small" onClick={() => toggle(p)}>{p.active ? "Hide" : "Show"}</button>
                <button type="button" className="ad-btn small danger" onClick={() => remove(p)}>Delete</button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {edit !== undefined && products && (
        <LandingModal page={edit} products={products} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); reload(); }} />
      )}
    </>
  );
}
