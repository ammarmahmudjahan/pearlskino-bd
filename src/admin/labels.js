import QRCode from "qrcode";

import { money } from "../lib/format";
import { toast } from "./ui";

/*
 * Parcel labels with a QR code.
 *   A4      : 8 labels per sheet (2 x 4), cut or stick
 *   thermal : one label per page, 100 x 150 mm (for a label printer)
 * The QR opens the tracking page on your website with the parcel's tracking ID filled in.
 * Prints through a hidden frame, like invoices, so pop-up blockers never get in the way.
 */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function codAmount(o) {
  if (o.codOverride !== null && o.codOverride !== undefined && o.codOverride !== "") return Math.max(0, Math.round(Number(o.codOverride) || 0));
  const paid = /paid/i.test(o.paymentStatus || "") && !/unpaid/i.test(o.paymentStatus || "");
  return paid ? 0 : Math.round(Number(o.total) || 0);
}

function trackLink(o, base) {
  const code = o.trackingCode || o.consignmentId || o.orderId;
  return `${base || window.location.origin}/track?q=${encodeURIComponent(code)}`;
}

async function labelHtml(o, info) {
  const link = trackLink(o, info.siteUrl);
  const qr = await QRCode.toDataURL(link, { margin: 0, width: 220, errorCorrectionLevel: "M" });
  const cod = codAmount(o);
  const phones = [o.phone, o.phone2].filter(Boolean).map(esc).join(" / ");
  const code = o.trackingCode || o.consignmentId;
  return `<div class="lb">
    <div class="top"><b>${esc(info.storeName || "Store")}</b><span>${esc(o.orderId)}</span></div>
    <div class="mid">
      <div class="to">
        <h4>Deliver to</h4>
        <p class="nm">${esc(o.name)}</p>
        <p class="ph">${phones}</p>
        <p class="ad">${esc(o.address)}${o.area ? `, ${esc(o.area)}` : ""}${o.district ? ` <i>(${esc(o.district)})</i>` : ""}</p>
      </div>
      <img src="${qr}" alt="QR">
    </div>
    <div class="row">
      <div><h4>${o.courierName ? esc(o.courierName) : "Courier"}</h4><p class="cd">${code ? esc(code) : "&nbsp;"}</p></div>
      <div class="cod ${cod > 0 ? "yes" : "no"}">${cod > 0 ? `COLLECT ${money(cod)}` : "PAID"}</div>
    </div>
    ${o.courierNote || o.note ? `<p class="nt">${esc(o.courierNote || o.note)}</p>` : ""}
  </div>`;
}

const CSS = (thermal) => `
*{box-sizing:border-box}
body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#111}
h4{margin:0 0 2px;font-size:8px;letter-spacing:1.2px;text-transform:uppercase;color:#666}
p{margin:0}
.sheet{display:grid;grid-template-columns:${thermal ? "1fr" : "1fr 1fr"};gap:${thermal ? "0" : "4mm"};${thermal ? "" : "padding:4mm"}}
.lb{border:1.2px solid #111;border-radius:${thermal ? "0" : "3mm"};padding:${thermal ? "6mm" : "3mm"};${thermal ? "width:100mm;height:150mm;page-break-after:always;" : "height:63mm;break-inside:avoid;"}display:flex;flex-direction:column;gap:${thermal ? "5mm" : "1.6mm"};overflow:hidden}
.top{display:flex;justify-content:space-between;border-bottom:1px solid #111;padding-bottom:1.5mm;font-size:${thermal ? "13px" : "10px"}}
.mid{display:flex;gap:3mm;flex:1;min-height:0}
.to{flex:1;min-width:0}
.mid img{width:${thermal ? "34mm" : "21mm"};height:${thermal ? "34mm" : "21mm"};align-self:flex-start}
.nm{font-weight:700;font-size:${thermal ? "20px" : "13px"}}
.ph{font-size:${thermal ? "16px" : "11px"};margin:.5mm 0}
.ad{font-size:${thermal ? "14px" : "10.5px"};line-height:1.3}
.row{display:flex;justify-content:space-between;align-items:flex-end;gap:3mm}
.cd{font-family:monospace;font-weight:700;font-size:${thermal ? "16px" : "11px"}}
.cod{padding:1.5mm 3mm;font-weight:700;font-size:${thermal ? "20px" : "12px"};border:2px solid #111;white-space:nowrap}
.cod.no{border-style:dashed}
.nt{font-size:${thermal ? "13px" : "9.5px"};border-top:1px dashed #888;padding-top:1mm;max-height:${thermal ? "22mm" : "9mm"};overflow:hidden}
@page{size:${thermal ? "100mm 150mm" : "A4"};margin:${thermal ? "0" : "6mm"}}
`;

export async function printLabels(orders, layout = "a4", info = {}) {
  const list = (orders || []).filter(Boolean);
  if (!list.length) return toast("Choose at least one order.", "error");

  let labels;
  try {
    labels = await Promise.all(list.map((o) => labelHtml(o, info)));
  } catch {
    return toast("Could not make the QR codes.", "error");
  }

  const thermal = layout === "thermal";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>${CSS(thermal)}</style></head><body><div class="sheet">${labels.join("")}</div></body></html>`;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  const cleanup = () => setTimeout(() => frame.remove(), 1500);
  let printed = false;

  frame.onload = () => {
    if (printed) return;
    printed = true;
    try {
      const win = frame.contentWindow;
      win.focus();
      win.onafterprint = cleanup;
      win.print();
      setTimeout(cleanup, 60000);
    } catch {
      cleanup();
      toast("Could not open the print window.", "error");
    }
  };

  frame.srcdoc = html;
  document.body.appendChild(frame);
}
