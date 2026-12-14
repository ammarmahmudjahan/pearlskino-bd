/* Turns whatever the owner pastes or uploads into order rows.
   Nothing here talks to the server: the rows are shown in an editable table first. */
import { parseCsv, toEnglishDigits } from "./format";

/* the row shape every input method produces */
export const EMPTY_ROW = {
  name: "", phone: "", phone2: "", address: "", area: "", district: "", product: "", qty: 1, cod: "",
  note: "", courierNote: "", courier: "", weightKg: "", email: "", productId: "", variantId: "",
};

export const newRow = (over = {}) => ({ ...EMPTY_ROW, ...over });

/* header words (English + Bangla + short forms) -> our field */
const HEADERS = {
  name: ["name", "customer", "customer name", "client", "নাম", "গ্রাহক"],
  phone: ["phone", "mobile", "number", "contact", "cell", "phone number", "mobile number", "মোবাইল", "ফোন", "নম্বর"],
  phone2: ["phone2", "phone 2", "second phone", "secondary phone", "alt phone", "alternative phone", "alternate", "alternate phone", "whatsapp", "বিকল্প ফোন", "২য় ফোন"],
  address: ["address", "full address", "delivery address", "ঠিকানা"],
  area: ["area", "thana", "upazila", "zone", "এলাকা", "থানা"],
  district: ["district", "city", "জেলা"],
  product: ["product", "item", "items", "product name", "order", "পণ্য", "প্রোডাক্ট"],
  qty: ["qty", "quantity", "pcs", "piece", "pieces", "পরিমাণ", "পিস"],
  cod: ["cod", "cod amount", "amount", "collect", "total", "price", "cash", "টাকা", "মোট"],
  note: ["note", "notes", "customer note", "remark", "remarks", "message", "নোট"],
  courierNote: ["courier note", "courier instruction", "instruction", "special instruction", "delivery instruction"],
  courier: ["courier", "courier name", "delivery by"],
  weightKg: ["weight", "weight kg", "kg"],
  email: ["email", "e-mail", "mail"],
};

const norm = (s) => String(s ?? "").toLowerCase().replace(/[_\-./]+/g, " ").replace(/\s+/g, " ").trim();

function headerField(cell) {
  const c = norm(cell);
  if (!c) return "";
  return Object.keys(HEADERS).find((k) => HEADERS[k].some((h) => norm(h) === c)) || "";
}

/* table (array of arrays) -> rows.  Uses the header line when there is one, otherwise a sensible column order */
export function tableToRows(table) {
  const lines = (table || []).filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (!lines.length) return [];

  const first = lines[0].map(headerField);
  const hasHeader = first.filter(Boolean).length >= 2;
  const order = hasHeader ? first : ["name", "phone", "address", "product", "qty", "cod", "note"];
  const body = hasHeader ? lines.slice(1) : lines;

  return body.map((cells) => {
    const row = newRow();
    order.forEach((field, i) => {
      if (!field) return;
      const value = String(cells[i] ?? "").trim();
      if (value === "") return;
      row[field] = field === "qty" ? Math.max(1, parseInt(toEnglishDigits(value), 10) || 1) : value;
    });
    if (row.cod !== "") row.cod = toEnglishDigits(row.cod).replace(/[^\d.]/g, "");
    return row;
  });
}

/* text pasted from Excel / Google Sheets (tabs) or a CSV (commas) */
export function parsePasted(text) {
  const t = String(text || "").trim();
  if (!t) return [];
  const table = t.includes("\t") ? t.split(/\r?\n/).map((l) => l.split("\t")) : parseCsv(t);
  return tableToRows(table);
}

/* .csv / .xlsx / .xls from the file picker */
export async function parseFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xlsx")) {
    const mod = await import("read-excel-file/browser");
    const readXlsx = mod.default || mod.readSheet || mod;
    const table = await readXlsx(file);
    return tableToRows(table.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c ?? ""))));
  }
  if (name.endsWith(".xls")) throw new Error("Old .xls files are not supported. In Excel choose Save as → .xlsx or .csv.");
  return parsePasted(await file.text());
}

/* ---------------------------------------------------------------- */
/* Facebook / Messenger text                                          */
/* ---------------------------------------------------------------- */
const LABELS = [
  ["name", /^(?:name|customer|customer name|নাম)(?![\p{L}\p{M}\p{N}])/iu],
  ["phone", /^(?:phone|mobile|mob|number|contact|cell|ph|মোবাইল|ফোন|নাম্বার|নম্বর)(?![\p{L}\p{M}\p{N}])/iu],
  ["address", /^(?:address|addr|ঠিকানা|location)(?![\p{L}\p{M}\p{N}])/iu],
  ["product", /^(?:product|item|order|products|প্রোডাক্ট|পণ্য|অর্ডার)(?![\p{L}\p{M}\p{N}])/iu],
  ["qty", /^(?:qty|quantity|পরিমাণ)(?![\p{L}\p{M}\p{N}])/iu],
  ["cod", /^(?:cod|total|amount|collect|price|bill|মোট|টাকা)(?![\p{L}\p{M}\p{N}])/iu],
  ["note", /^(?:note|notes|remark|instruction|নোট)(?![\p{L}\p{M}\p{N}])/iu],
];

const PHONE_RE = /(?:\+?88)?01[3-9]\d{8}/g;

/* one customer's message -> one row */
export function parseOneMessage(raw, products = []) {
  const text = toEnglishDigits(raw).replace(/\r/g, "").trim();
  const row = newRow();
  if (!text) return row;

  const phones = (text.replace(/[\s-]/g, "").match(PHONE_RE) || []).map((p) => p.replace(/^\+?88/, ""));
  row.phone = phones[0] || "";
  row.phone2 = phones[1] && phones[1] !== phones[0] ? phones[1] : "";

  /* "label: value" lines first */
  const rest = [];
  text.split("\n").forEach((line) => {
    const m = /^\s*([^:=\-–]{2,22})\s*[:=–-]\s*(.+)$/.exec(line);
    const hit = m && LABELS.find(([, re]) => re.test(m[1].trim()));
    if (!hit) { rest.push(line); return; }
    const [field] = hit;
    const value = m[2].trim();
    if (field === "phone") return; /* phones already found */
    if (field === "qty") row.qty = Math.max(1, parseInt(value.replace(/\D/g, ""), 10) || 1);
    else if (field === "cod") row.cod = value.replace(/[^\d.]/g, "");
    else row[field] = row[field] ? `${row[field]}, ${value}` : value;
  });

  /* what is left: strip phones, COD, qty words */
  let left = rest.join("\n").replace(/(?:\+?88)?[\s-]*01[3-9][\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{3}/g, " ");
  if (!row.cod) {
    const m = /(?:cod|collect|total|bill|মোট)\s*[:=-]?\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:tk|taka|৳|টাকা|bdt)\b|৳\s*(\d[\d,]*)/i.exec(left);
    if (m) { row.cod = String(m[1] || m[2] || m[3]).replace(/,/g, ""); left = left.replace(m[0], " "); }
  }
  const q = /(?:qty|quantity)\s*[:=-]?\s*(\d+)|(\d+)\s*(?:pcs?|pieces?|টা|পিস|টি)\b|[x×*]\s*(\d+)\b/i.exec(left);
  if (q && row.qty === 1) { row.qty = Math.max(1, parseInt(q[1] || q[2] || q[3], 10)); left = left.replace(q[0], " "); }

  /* "Sara Khan 01812345678 Flat 4, Gulshan": the words in front of the first number are the name */
  if (!row.name && phones[0]) {
    const flat = text.replace(/[\s-]+/g, " ");
    const at = flat.search(/(?:\+?88)?\s?01[3-9]/);
    const before = at > 0 ? flat.slice(0, at).replace(/^[\s,:;]+|[\s,:;]+$/g, "") : "";
    if (before && !before.includes("\n") && before.split(" ").length <= 4 && !/\d/.test(before) && !LABELS.some(([, re]) => re.test(before))) {
      row.name = before;
      left = left.replace(before, " ");
    }
  }
  left = left.replace(/(^|\s)[\/|,;&]+(?=\s|$)/g, " ");
  const lines = left.split("\n").map((l) => l.replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").trim()).filter(Boolean);
  if (!row.name && lines.length) {
    const first = lines[0];
    if (first.split(" ").length <= 4 && !/\d/.test(first) && lines.length > 1) row.name = lines.shift();
    else if (!row.address) {
      /* "Rafiq Mirpur 10 Dhaka": text before the first digit or comma, up to 3 words, is the name */
      const m = /^([^\d,]+?)(?=\s+\S*\d|\s*,|$)/.exec(first);
      const words = m ? m[1].trim().split(" ") : [];
      if (words.length >= 1 && words.length <= 4) { row.name = words.join(" "); lines[0] = first.slice(m[0].length).trim(); }
    }
  }
  const remain = lines.filter(Boolean).join(", ");
  if (!row.address) row.address = remain;
  else if (remain && !row.product) row.product = remain;

  /* guess the product from the catalog */
  if (products.length) {
    const hay = norm(`${text} ${row.product}`);
    let best = null;
    products.forEach((p) => {
      const n = norm(p.name);
      let score = 0;
      if (n && hay.includes(n)) score = 100 + n.length;
      else {
        const toks = n.split(" ").filter((t) => t.length >= 4);
        const hit = toks.filter((t) => hay.includes(t)).length;
        if (toks.length && hit === toks.length) score = 60 + hit;
        else if (hit >= 2) score = 30 + hit;
      }
      if (score && (!best || score > best.score)) best = { p, score };
    });
    if (best) {
      row.productId = best.p.id;
      row.product = best.p.name;
      const esc = best.p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      row.address = row.address.replace(new RegExp(esc, "ig"), " ").replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "");
    }
  }
  return row;
}

/* a whole Messenger paste: orders separated by blank lines (or a line of dashes) */
export function parseFacebookText(text, products = []) {
  const t = String(text || "").replace(/\r/g, "").trim();
  if (!t) return [];
  let blocks = t.split(/\n\s*\n+|\n\s*[-=_*]{3,}\s*\n/).map((b) => b.trim()).filter(Boolean);

  /* one block holding several phones and no blank lines: split before each line that starts a new customer */
  if (blocks.length === 1) {
    const lines = t.split("\n");
    const phoneLines = lines.filter((l) => PHONE_RE.test(toEnglishDigits(l).replace(/[\s-]/g, ""))).length;
    PHONE_RE.lastIndex = 0;
    if (phoneLines > 1 && phoneLines === lines.length) blocks = lines;
  }
  return blocks.map((b) => parseOneMessage(b, products)).filter((r) => r.phone || r.name || r.address);
}

export function templateCsv() {
  return [
    ["name", "phone", "phone 2", "address", "district", "product", "qty", "cod", "note", "courier", "courier note"],
    ["Rafiq Ahmed", "01712345678", "01912345678", "House 5, Road 3, Dhanmondi, Dhaka", "Dhaka", "Velvet Rose Perfume", "1", "1500", "Call before delivery", "auto", "Fragile"],
  ];
}
