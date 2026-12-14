/* Minimal Google Apps Script environment for testing Code.gs in Node */
const vm = require("vm");
const crypto = require("crypto");
const fs = require("fs");

const TZ = "Asia/Dhaka";

function partsIn(date, tz) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  });
  const o = {};
  f.formatToParts(date).forEach(p => { o[p.type] = p.value; });
  return o;
}

function formatDate(date, tz, pattern) {
  const p = partsIn(date, tz || TZ);
  return pattern
    .replace("yyyy", p.year).replace("MM", p.month).replace("dd", p.day)
    .replace("HH", p.hour).replace("mm", p.minute).replace("ss", p.second);
}

function toSigned(buf) { return Array.from(buf).map(b => (b > 127 ? b - 256 : b)); }
function fromSigned(arr) { return Buffer.from(arr.map(b => (b < 0 ? b + 256 : b))); }

function createEnv(opts = {}) {
  const state = {
    outbox: [], fetches: [], props: { PEARLSKINO_OWNER_START: "62316231" }, cache: {}, clock: Date.now(),
    triggers: [], drive: { folders: [], files: {} }, mailQuota: 100,
    fetchHandler: opts.fetchHandler || (() => ({ code: 200, text: "OK" })),
    lockHeld: false, logs: []
  };

  /* ---------------- Spreadsheet ---------------- */
  class Range {
    constructor(sheet, r, c, nr, nc) { this.sheet = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          const v = this.sheet._get(this.r + i, this.c + j);
          row.push(v === undefined || v === null ? "" : (v && typeof v === "object" && v.formula !== undefined && "value" in v ? (v.value === null || v.value === undefined ? "" : v.value) : v));
        }
        out.push(row);
      }
      return out;
    }
    getValue() { return this.getValues()[0][0]; }
    getSheet() { return this.sheet; }
    getRow() { return this.r; }
    getColumn() { return this.c; }
    setValues(vals) {
      if (vals.length !== this.nr || vals[0].length !== this.nc) {
        throw new Error(`setValues size mismatch: range ${this.nr}x${this.nc}, data ${vals.length}x${vals[0] && vals[0].length}`);
      }
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet._set(this.r + i, this.c + j, vals[i][j]);
      return this;
    }
    setValue(v) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet._set(this.r + i, this.c + j, v); return this; }
    setNumberFormat(f) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet._fmt(this.r + i, this.c + j, f); return this; }
    setNumberFormats(fs_) {
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet._fmt(this.r + i, this.c + j, fs_[i][j]);
      return this;
    }
    clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet._clear(this.r + i, this.c + j); return this; }
    setFontWeight() { return this; }
  }

  class Sheet {
    constructor(name) { this.name = name; this.cells = {}; this.formats = {}; this.maxRows = 1000; this.frozen = 0; }
    getName() { return this.name; }
    hideSheet() { this.hidden = true; return this; }
    isSheetHidden() { return !!this.hidden; }
    getIndex() { return sheets.indexOf(this) + 1; }
    _k(r, c) { return r + ":" + c; }
    _get(r, c) { return this.cells[this._k(r, c)]; }
    _fmt(r, c, f) { this.formats[this._k(r, c)] = f; }
    _clear(r, c) { delete this.cells[this._k(r, c)]; }
    _set(r, c, v) {
      if (r < 1 || c < 1) throw new Error("Bad cell " + r + "," + c);
      if (r > this.maxRows) this.maxRows = r;
      const f = this.formats[this._k(r, c)];
      if (typeof v === "string" && f !== "@") {
        if (/^=/.test(v)) v = { formula: v };
        else if (/^-?\d+(\.\d+)?$/.test(v) && v.length < 16) v = Number(v);                  // "0157.." -> 157..
        else if (/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/.test(v)) v = new Date((v.length === 10 ? v + "T00:00:00" : v.replace(" ", "T")) + "+06:00"); // auto date
      }
      if (v === "" || v === null || v === undefined) delete this.cells[this._k(r, c)];
      else this.cells[this._k(r, c)] = v;
    }
    getLastRow() { let m = 0; for (const k of Object.keys(this.cells)) { const r = +k.split(":")[0]; if (r > m) m = r; } return m; }
    getLastColumn() { let m = 0; for (const k of Object.keys(this.cells)) { const c = +k.split(":")[1]; if (c > m) m = c; } return m; }
    getMaxRows() { return this.maxRows; }
    getRange(r, c, nr = 1, nc = 1) { if (r < 1 || c < 1 || nr < 1 || nc < 1) throw new Error(`Bad range ${r},${c},${nr},${nc}`); return new Range(this, r, c, nr, nc); }
    setFrozenRows(n) { this.frozen = n; }
    insertRowsAfter(r, n) { this.maxRows += n; }
    deleteRow(row) { this.deleteRows(row, 1); }
    deleteRows(row, n) {
      const next = {}; const nf = {};
      for (const k of Object.keys(this.cells)) {
        const [r, c] = k.split(":").map(Number);
        if (r >= row && r < row + n) continue;
        const nr = r >= row + n ? r - n : r;
        next[nr + ":" + c] = this.cells[k];
      }
      for (const k of Object.keys(this.formats)) {
        const [r, c] = k.split(":").map(Number);
        if (r >= row && r < row + n) continue;
        const nr = r >= row + n ? r - n : r;
        nf[nr + ":" + c] = this.formats[k];
      }
      this.cells = next; this.formats = nf;
    }
    /* test helpers */
    dump() {
      const rows = this.getLastRow(); const cols = this.getLastColumn(); const out = [];
      for (let r = 1; r <= rows; r++) { const row = []; for (let c = 1; c <= cols; c++) row.push(this._get(r, c) === undefined ? "" : this._get(r, c)); out.push(row); }
      return out;
    }
    appendRaw(arr) { const r = this.getLastRow() + 1; arr.forEach((v, i) => { if (v !== "" && v !== undefined) this.cells[this._k(r, i + 1)] = v; }); return r; }
  }

  const sheets = [];
  function originalForm() {
    if (!state.origFormId) state.origFormId = makeFile({ name: state.formName || "Order Form", mime: "FORM" }, null).id;
    return state.origFormId;
  }
  const ss = {
    getFormUrl: () => (state.linkedForm ? "https://docs.google.com/forms/d/" + originalForm() + "/edit" : null),
    getId: () => "SPREADSHEET_ID",
    getSheets: () => sheets,
    getSheetByName: (n) => sheets.find(s => s.name === n) || null,
    insertSheet: (n, idx) => { if (sheets.find(s => s.name === n)) throw new Error("Sheet exists: " + n); const s = new Sheet(n); if (typeof idx === "number") sheets.splice(idx, 0, s); else sheets.push(s); return s; }
  };
  const formSheet = new Sheet("Form Responses 1");
  sheets.push(formSheet);
  if (opts.formHeaders !== false) {
    (opts.formHeaders || ["Timestamp", "Name", "Phone", "Email", "Address", "Area", "Products", "Quantity", "Total", "Payment", "Delivery", "Note", "Cost Data"])
      .forEach((h, i) => { formSheet.cells["1:" + (i + 1)] = h; });
  }

  /* optional: load a recalculated workbook dump (tools/dump-workbook.py) as the sheet's tabs */
  if (opts.workbook) {
    const dump = JSON.parse(fs.readFileSync(opts.workbook, "utf8"));
    const wantForm = !!opts.keepFormTab;
    if (!wantForm) sheets.length = 0;
    dump.forEach((d) => {
      const sh = new Sheet(d.name);
      sh.maxRows = d.maxRows;
      Object.keys(d.cells).forEach((k) => {
        let v = d.cells[k];
        if (v && typeof v === "object" && v.formula !== undefined && typeof v.value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v.value)) v = { formula: v.formula, value: new Date(v.value) };
        else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v)) v = new Date(v + "+06:00");
        sh.cells[k] = v;
      });
      sheets.push(sh);
    });
  }

  /* ---------------- Services ---------------- */
  const Utilities = {
    DigestAlgorithm: { SHA_256: "SHA_256" },
    Charset: { UTF_8: "UTF_8" },
    getUuid: () => crypto.randomUUID(),
    computeDigest: (algo, value) => toSigned(crypto.createHash("sha256").update(typeof value === "string" ? value : fromSigned(value)).digest()),
    computeHmacSha256Signature: (value, key) => toSigned(crypto.createHmac("sha256", String(key)).update(String(value)).digest()),
    base64Encode: (v) => (typeof v === "string" ? Buffer.from(v, "utf8") : fromSigned(v)).toString("base64"),
    base64Decode: (s) => { if (/[^A-Za-z0-9+/=\s]/.test(s)) throw new Error("Invalid base64"); return toSigned(Buffer.from(s, "base64")); },
    base64EncodeWebSafe: (v) => (typeof v === "string" ? Buffer.from(v, "utf8") : fromSigned(v)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
    base64DecodeWebSafe: (s) => toSigned(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64")),
    newBlob: (bytes, mime, name) => ({
      bytes, mime, name,
      getBytes() { return bytes; }, getContentType() { return mime; }, getName() { return name; },
      getDataAsString() { return fromSigned(bytes).toString("utf8"); }
    }),
    formatDate,
    parseDate: (str, tz, pattern) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(str));
      if (!m) throw new Error("Cannot parse date: " + str);
      return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - 6 * 3600 * 1000);
    },
    sleep: () => {}
  };

  const Session = { getScriptTimeZone: () => TZ };

  const props = {
    getProperty: (k) => (k in state.props ? state.props[k] : null),
    setProperty: (k, v) => { state.props[k] = String(v); },
    deleteProperty: (k) => { delete state.props[k]; },
    getProperties: () => Object.assign({}, state.props),
    setProperties: (o) => Object.assign(state.props, o)
  };
  const PropertiesService = { getScriptProperties: () => props };

  const cacheApi = {
    get: (k) => { const e = state.cache[k]; if (!e) return null; if (e.exp < state.clock) { delete state.cache[k]; return null; } return e.v; },
    getAll: (keys) => { const o = {}; keys.forEach(k => { const v = cacheApi.get(k); if (v !== null) o[k] = v; }); return o; },
    put: (k, v, ttl = 600) => {
      if (Buffer.byteLength(v, "utf8") > 100 * 1024) throw new Error("Argument too large: value (" + Buffer.byteLength(v) + " bytes)");
      if (k.length > 250) throw new Error("key too long");
      state.cache[k] = { v: String(v), exp: state.clock + ttl * 1000 };
    },
    putAll: (o, ttl) => Object.keys(o).forEach(k => cacheApi.put(k, o[k], ttl)),
    remove: (k) => { delete state.cache[k]; }
  };
  const CacheService = { getScriptCache: () => cacheApi };

  const lock = {
    tryLock: () => { if (state.lockHeld) return false; state.lockHeld = true; return true; },
    waitLock: () => { if (state.lockHeld) throw new Error("lock timeout"); state.lockHeld = true; },
    releaseLock: () => { state.lockHeld = false; }
  };
  const LockService = { getScriptLock: () => lock };

  const MailApp = {
    sendEmail: (m) => { if (opts.mailFails) throw new Error("Mail service failure"); state.outbox.push(m); state.mailQuota--; },
    getRemainingDailyQuota: () => state.mailQuota
  };

  const UrlFetchApp = {
    fetch: (url, o) => {
      state.fetches.push({ url, options: o });
      const r = state.fetchHandler(url, o) || { code: 200, text: "OK" };
      return { getResponseCode: () => r.code, getContentText: () => r.text };
    }
  };

  const ContentService = {
    MimeType: { JSON: "JSON", TEXT: "TEXT" },
    createTextOutput: (text) => ({ text, mime: "TEXT", setMimeType(m) { this.mime = m; return this; }, getContent() { return this.text; } })
  };

  /* Drive */
  let fileCounter = 0;
  function makeFile(blob, folder) {
    const id = "FILE" + (++fileCounter);
    const f = {
      id, blob, folder, trashed: false, created: new Date(state.clock + fileCounter),
      getId: () => id, getBlob: () => blob, setSharing() {}, getDownloadUrl: () => "https://drive.google.com/uc?id=" + id + "&export=download",
      getUrl: () => "https://drive.google.com/file/d/" + id, getDateCreated: () => f.created, setTrashed(v) { f.trashed = v; },
      getMimeType: () => (blob && blob.mime) || "SHEET", getName: () => (blob && blob.name) || "",
      makeCopy: (name, fld) => makeFile({ name, getBytes: () => [] }, fld)
    };
    state.drive.files[id] = f;
    return f;
  }
  function makeFolder(name) {
    const fld = {
      name,
      createFile: (blob) => makeFile(blob, fld),
      getFilesByName: (n) => iter(Object.values(state.drive.files).filter(f => f.folder === fld && !f.trashed && f.blob.name === n)),
      getFiles: () => iter(Object.values(state.drive.files).filter(f => f.folder === fld && !f.trashed))
    };
    state.drive.folders.push(fld);
    return fld;
  }
  function iter(arr) { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; }
  const DriveApp = {
    Access: { ANYONE_WITH_LINK: "ANYONE_WITH_LINK" }, Permission: { VIEW: "VIEW" },
    getFoldersByName: (n) => iter(state.drive.folders.filter(f => f.name === n)),
    createFolder: (n) => makeFolder(n),
    getFileById: (id) => { const f = state.drive.files[id]; if (!f) throw new Error("File not found: " + id); return f; },
    searchFiles: (q) => iter(Object.values(state.drive.files).filter(f => !f.trashed && f.blob && f.blob.mime === "FORM" && (!/title contains 'Copy of'/.test(q) || /Copy of/.test(f.blob.name || ""))))
  };

  const ScriptApp = {
    getProjectTriggers: () => state.triggers.map(t => ({ getHandlerFunction: () => t.fn, t })),
    deleteTrigger: (tw) => { state.triggers = state.triggers.filter(t => t !== tw.t); },
    newTrigger: (fn) => {
      const t = { fn, kind: null };
      const b = {
        forSpreadsheet: () => ({
          onFormSubmit: () => ({ create: () => { t.kind = "form"; state.triggers.push(t); return t; } }),
          onEdit: () => ({ create: () => { t.kind = "edit"; state.triggers.push(t); return t; } })
        }),
        timeBased: () => ({
          everyDays: () => ({ atHour: () => ({ create: () => { t.kind = "daily"; state.triggers.push(t); return t; } }) }),
          everyMinutes: () => ({ create: () => { t.kind = "tick"; state.triggers.push(t); return t; } }),
          everyHours: () => ({ create: () => { t.kind = "hourly"; state.triggers.push(t); return t; } })
        })
      };
      return b;
    }
  };

  state.formOf = {};
  state.drive.files["SPREADSHEET_ID"] = { id: "SPREADSHEET_ID", getId: () => "SPREADSHEET_ID", makeCopy: (name, fld) => {
    const copy = makeFile({ name, getBytes: () => [] }, fld);
    if (state.linkedForm) {
      /* like Google: copying a sheet that has a Form also copies the Form into My Drive */
      const form = makeFile({ name: "Copy of Order Form", mime: "FORM" }, null);
      if (!state.formUrlBroken) state.formOf[copy.id] = form.id;
    }
    return copy;
  } };
  const SpreadsheetApp = {
    getActiveSpreadsheet: () => ss,
    openById: (id) => ({ getFormUrl: () => (state.formOf[id] ? "https://docs.google.com/forms/d/" + state.formOf[id] + "/edit" : null) })
  };

  const context = {
    Utilities, Session, PropertiesService, CacheService, LockService, MailApp, UrlFetchApp, ContentService,
    DriveApp, ScriptApp, SpreadsheetApp, MimeType: { GOOGLE_FORMS: "FORM" },
    console: { log: (...a) => state.logs.push(a.join(" ")), error: (...a) => state.logs.push("ERR " + a.join(" ")) },
    Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error, isFinite, parseInt, parseFloat, Intl, Set, Map
  };
  vm.createContext(context);

  const code = fs.readFileSync(opts.codePath || process.env.GS_CODE_PATH || require("path").join(__dirname, "..", "src", "admin", "Code.gs"), "utf8");
  vm.runInContext(code, context, { filename: "Code.gs" });

  const run = (src) => vm.runInContext(src, context);

  function post(body) {
    const out = context.doPost({ postData: { contents: JSON.stringify(body) } });
    return JSON.parse(out.getContent());
  }
  function get(params) {
    const out = context.doGet({ parameter: params });
    const text = out.getContent();
    try { return JSON.parse(text); } catch (e) { return text; }
  }
  function advance(ms) { state.clock += ms; }
  /* type into a cell like a person would, then fire the installed edit trigger */
  function editCell(sheetName, row, col, value, fire) {
    const sh = ss.getSheetByName(sheetName);
    sh.getRange(row, col).setValue(value);
    if (fire !== false && state.triggers.some(t => t.fn === "onSheetEditTrigger")) {
      context.onSheetEditTrigger({ range: sh.getRange(row, col) });
    }
  }
  function tick() { context.bizTick(); }

  return { context, state, ss, sheets, formSheet, post, get, run, advance, Sheet, editCell, tick };
}

module.exports = { createEnv, formatDate };
