/* ADMR PDF maker: page-fitted PDF of the finished ADMR report (engine ported unchanged from the ADMR Maker).
   Reads the finished .xlsx (needs JSZip + pdf-lib) so the PDF always matches the Excel. */
(function (root) {
'use strict';
const PAPER = { A4: [595.28, 841.89], Letter: [612, 792] };
const MARGIN = 20;
const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
let fontsCache = null, __title = "ADMR";
// ---------- fonts ----------
async function embedFonts(doc){
  const S = PDFLib.StandardFonts;
  const f = { n: await doc.embedFont(S.Helvetica), b: await doc.embedFont(S.HelveticaBold),
              i: await doc.embedFont(S.HelveticaOblique), bi: await doc.embedFont(S.HelveticaBoldOblique) };
  return f;
}
async function measureFonts(){
  if (fontsCache) return fontsCache;
  const doc = await PDFLib.PDFDocument.create();
  const f = await embedFonts(doc);
  const charset = new Set(f.n.getCharacterSet());
  fontsCache = { f, charset };
  return fontsCache;
}
function clean(s){
  const cs = fontsCache.charset;
  let out = "";
  for (const ch of (s || "").normalize("NFC")) {
    const cp = ch.codePointAt(0);
    if (ch === "\n") out += "\n";
    else if (ch === "\t" || ch === "\r") out += " ";
    else if (cs.has(cp)) out += ch;
    else { const base = ch.normalize("NFD").replace(/[̀-ͯ]/g, ""); out += (base && [...base].every(c => cs.has(c.codePointAt(0)))) ? base : (cp > 0xffff ? "" : "?"); }
  }
  return out;
}

// ---------- model ----------
function rgb(c){ if (!c) return null; const s = c.rgbColor || c; if (typeof s !== "object") return null; return [s.red||0, s.green||0, s.blue||0]; }
function isWhite(c){ return !c || (c[0] > 0.995 && c[1] > 0.995 && c[2] > 0.995); }
const BW = { SOLID: 0.5, SOLID_MEDIUM: 1, SOLID_THICK: 1.6, DOUBLE: 1.2, DOTTED: 0.5, DASHED: 0.5 };
function bw(b){ if (!b || !b.style || b.style === "NONE") return 0; return BW[b.style] || 0.5; }

function buildModel(sheet){
  const grid = (sheet.data && sheet.data[0]) || {};
  const R0 = grid.startRow || 0, C0 = grid.startColumn || 0;
  const rowData = grid.rowData || [], rowMeta = grid.rowMetadata || [], colMeta = grid.columnMetadata || [];
  const cell = (r, c) => { const row = rowData[r - R0]; return row && row.values ? row.values[c - C0] : undefined; };
  const text = v => (v && v.formattedValue != null) ? String(v.formattedValue) : "";
  const fmt = v => (v && v.effectiveFormat) || {};
  const borders = v => { const e = (v && v.effectiveFormat && v.effectiveFormat.borders) || {}, u = (v && v.userEnteredFormat && v.userEnteredFormat.borders) || {};
    const o = {}; for (const k of ["top","bottom","left","right"]) o[k] = Math.max(bw(e[k]), bw(u[k])); return o; };

  // start at the "Airport Daily Report" title: anything above or left of it (Draft's row 1 / column A) is left out
  let top = 0, left = 0;
  outer: for (let i = 0; i < Math.min(rowData.length, 10); i++) { const vals = (rowData[i] && rowData[i].values) || []; for (let j = 0; j < vals.length; j++) if (/airport\s+daily\s+report/i.test(text(vals[j]))) { top = R0 + i; left = C0 + j; break outer; } }
  let lastR = -1, lastC = -1;
  rowData.forEach((row, i) => (row.values || []).forEach((v, j) => {
    const b = borders(v);
    if (R0 + i < top || C0 + j < left) return;
    if (text(v).trim() || b.top || b.bottom || b.left || b.right) { lastR = Math.max(lastR, R0 + i); lastC = Math.max(lastC, C0 + j); }
  }));
  if (lastR < 0) return null;
  const merges = (sheet.merges || []).map(m => ({ r0: m.startRowIndex||0, r1: m.endRowIndex||0, c0: m.startColumnIndex||0, c1: m.endColumnIndex||0 }));
  merges.forEach(m => { if (m.r0 >= top && m.c0 >= left && text(cell(m.r0, m.c0)).trim() && m.r0 <= lastR) { lastR = Math.max(lastR, m.r1 - 1); lastC = Math.max(lastC, m.c1 - 1); } });

  const hiddenR = r => { const m = rowMeta[r - R0]; return m && (m.hiddenByUser || m.hiddenByFilter); };
  const hiddenC = c => { const m = colMeta[c - C0]; return m && m.hiddenByUser; };
  const rows = [], cols = [];
  for (let r = top; r <= lastR; r++) if (!hiddenR(r)) rows.push(r);
  for (let c = left; c <= lastC; c++) if (!hiddenC(c)) cols.push(c);
  // trim leading empty rows
  const rIdx = new Map(rows.map((r,i)=>[r,i])), cIdx = new Map(cols.map((c,i)=>[c,i]));
  const colPx = cols.map(c => (colMeta[c - C0] && colMeta[c - C0].pixelSize) || 100);
  const rowPx = rows.map(r => (rowMeta[r - R0] && rowMeta[r - R0].pixelSize) || 21);
  const nR = rows.length, nC = cols.length;

  const covered = Array.from({length: nR}, () => new Array(nC).fill(false));
  const regions = [];
  const visRange = (a, b, idx) => { let s = -1, e = -1; for (let x = a; x < b; x++) if (idx.has(x)) { if (s < 0) s = idx.get(x); e = idx.get(x) + 1; } return s < 0 ? null : [s, e]; };
  for (const m of merges) {
    const rr = visRange(m.r0, Math.min(m.r1, lastR + 1), rIdx), cc = visRange(m.c0, Math.min(m.c1, lastC + 1), cIdx);
    if (!rr || !cc) continue;
    let clash = false;
    for (let i = rr[0]; i < rr[1]; i++) for (let j = cc[0]; j < cc[1]; j++) if (covered[i][j]) clash = true;
    if (clash) continue;
    for (let i = rr[0]; i < rr[1]; i++) for (let j = cc[0]; j < cc[1]; j++) covered[i][j] = true;
    regions.push({ r0: rr[0], r1: rr[1], c0: cc[0], c1: cc[1], v: cell(m.r0, m.c0) });
  }
  for (let i = 0; i < nR; i++) for (let j = 0; j < nC; j++) if (!covered[i][j]) regions.push({ r0: i, r1: i+1, c0: j, c1: j+1, v: cell(rows[i], cols[j]) });

  // unit edges
  const H = Array.from({length: nR + 1}, () => new Array(nC).fill(0));
  const V = Array.from({length: nR}, () => new Array(nC + 1).fill(0));
  for (let i = 0; i < nR; i++) for (let j = 0; j < nC; j++) {
    const b = borders(cell(rows[i], cols[j]));
    H[i][j] = Math.max(H[i][j], b.top); H[i+1][j] = Math.max(H[i+1][j], b.bottom);
    V[i][j] = Math.max(V[i][j], b.left); V[i][j+1] = Math.max(V[i][j+1], b.right);
  }
  let anyBorder = false;
  for (const g of regions) {
    const b = borders(g.v), f = fmt(g.v);
    g.text = text(g.v);
    g.fill = rgb(f.backgroundColorStyle || f.backgroundColor);
    if (isWhite(g.fill)) g.fill = null;
    g.halign = f.horizontalAlignment || (g.v && g.v.effectiveValue && g.v.effectiveValue.numberValue != null ? "RIGHT" : (/^-?[\d.,]+%?$/.test(g.text.trim()) ? "RIGHT" : "LEFT"));
    g.valign = f.verticalAlignment || "BOTTOM";
    g.wrapS = f.wrapStrategy || "OVERFLOW_CELL";
    const side = (arr) => Math.max(0, ...arr);
    g.bt = side([b.top, ...range(g.c0, g.c1).map(j => H[g.r0][j])]);
    g.bb = side([b.bottom, ...range(g.c0, g.c1).map(j => H[g.r1][j])]);
    g.bl = side([b.left, ...range(g.r0, g.r1).map(i => V[i][g.c0])]);
    g.br = side([b.right, ...range(g.r0, g.r1).map(i => V[i][g.c1])]);
    if (g.bt || g.bb || g.bl || g.br) anyBorder = true;
    // text segments
    const tf = f.textFormat || {};
    const baseStyle = { bold: !!tf.bold, italic: !!tf.italic, size: tf.fontSize || 10, color: rgb(tf.foregroundColorStyle || tf.foregroundColor) || [0,0,0], strike: !!tf.strikethrough, underline: !!tf.underline };
    const runs = (g.v && g.v.textFormatRuns) || [];
    g.segs = [];
    if (!runs.length) g.segs.push(Object.assign({ text: g.text }, baseStyle));
    else {
      const sorted = runs.map(r => ({ start: r.startIndex || 0, f: r.format || {} })).sort((a,b) => a.start - b.start);
      if (sorted[0].start > 0) sorted.unshift({ start: 0, f: {} });
      const chars = [...g.text];
      sorted.forEach((r, k) => {
        const end = k + 1 < sorted.length ? sorted[k+1].start : chars.length;
        const t = chars.slice(r.start, end).join(""); if (!t) return;
        const fc = rgb(r.f.foregroundColorStyle || r.f.foregroundColor);
        g.segs.push({ text: t, bold: r.f.bold != null ? !!r.f.bold : baseStyle.bold, italic: r.f.italic != null ? !!r.f.italic : baseStyle.italic,
          size: r.f.fontSize || baseStyle.size, color: fc || baseStyle.color, strike: r.f.strikethrough != null ? r.f.strikethrough : baseStyle.strike,
          underline: r.f.underline != null ? r.f.underline : baseStyle.underline });
      });
    }
    g.allBold = g.text.trim() !== "" && g.segs.every(s => !s.text.trim() || s.bold);
  }
  if (!anyBorder) for (const g of regions) g.bt = g.bb = g.bl = g.br = 0.5;
  return { nR, nC, colPx, rowPx, regions, title: sheet.properties && sheet.properties.title };
}
function range(a, b){ const o = []; for (let i = a; i < b; i++) o.push(i); return o; }
function findDate(model, tab){
  const texts = model.regions.filter(g => g.r0 < 6 && g.text).sort((a,b) => a.r0 - b.r0 || a.c0 - b.c0).map(g => g.text);
  texts.push(tab || "");
  const mre = MONTHS.join("|") + "|" + MONTHS.map(m => m.slice(0,3)).join("|");
  for (const t of texts) {
    let m = t.match(new RegExp("(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-.,]+(" + mre + ")[a-z]*[\\s\\-.,]+(\\d{4})", "i"));
    if (m) return fmtDate(+m[1], monthIdx(m[2]), +m[3]);
    m = t.match(new RegExp("(" + mre + ")[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})", "i"));
    if (m) return fmtDate(+m[2], monthIdx(m[1]), +m[3]);
    m = t.match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})/);
    if (m && +m[2] <= 12) return fmtDate(+m[1], +m[2] - 1, +m[3]);
  }
  const d = new Date(); return fmtDate(d.getDate(), d.getMonth(), d.getFullYear());
}
function monthIdx(s){ s = s.slice(0,3).toLowerCase(); return MONTHS.findIndex(m => m.slice(0,3).toLowerCase() === s); }
function ordinal(n){ const v = n % 100; return n + ((v >= 11 && v <= 13) ? "th" : ({1:"st",2:"nd",3:"rd"}[n % 10] || "th")); }
function fmtDate(d, m, y){ return ordinal(d) + " " + MONTHS[m] + " " + y; }
// ---------- layout ----------
function fontKey(s){ return s.bold ? (s.italic ? "bi" : "b") : (s.italic ? "i" : "n"); }

function wrap(segs, maxW, F, k){
  // atoms: words split by spaces/newlines, keeping style changes inside words
  const pieces = [];
  for (const s of segs) {
    const t = clean(s.text); const size = s.size * k;
    for (const part of t.split(/(\n| +)/)) {
      if (!part) continue;
      if (part === "\n") pieces.push({ nl: true, size });
      else if (/^ +$/.test(part)) pieces.push({ sp: true, size, key: fontKey(s) });
      else pieces.push({ text: part, key: fontKey(s), size, color: s.color, strike: s.strike, underline: s.underline });
    }
  }
  const words = []; let cur = null;
  for (const p of pieces) {
    if (p.nl) { cur = null; words.push({ nl: true, size: p.size }); }
    else if (p.sp) { cur = null; words.push({ sp: true, size: p.size, key: p.key }); }
    else { if (!cur) { cur = { parts: [] }; words.push(cur); } cur.parts.push(p); }
  }
  const width = p => F[p.key].widthOfTextAtSize(p.text, p.size);
  const lines = []; let line = { toks: [], w: 0, size: 0 }; let pendingSpace = 0;
  const push = () => { lines.push(line); line = { toks: [], w: 0, size: 0 }; pendingSpace = 0; };
  const addTok = (p, w, lead) => { line.toks.push(Object.assign({}, p, { x: line.w + lead, w })); line.w += lead + w; line.size = Math.max(line.size, p.size); };
  for (const wd of words) {
    if (wd.nl) { line.size = Math.max(line.size, wd.size); push(); continue; }
    if (wd.sp) { if (line.toks.length) pendingSpace = F[wd.key].widthOfTextAtSize(" ", wd.size); continue; }
    const ws = wd.parts.map(width), total = ws.reduce((a,b)=>a+b, 0);
    if (line.toks.length && line.w + pendingSpace + total > maxW) push();
    if (total <= maxW || maxW <= 0) {
      let lead = line.toks.length ? pendingSpace : 0;
      wd.parts.forEach((p, i) => { addTok(p, ws[i], lead); lead = 0; });
      pendingSpace = 0;
    } else {
      // break long word by characters
      let lead = line.toks.length ? pendingSpace : 0; pendingSpace = 0;
      for (const p of wd.parts) {
        let buf = "";
        for (const ch of p.text) {
          const tw = F[p.key].widthOfTextAtSize(buf + ch, p.size);
          if (line.w + lead + tw > maxW && (buf || line.toks.length)) {
            if (buf) addTok(Object.assign({}, p, { text: buf }), F[p.key].widthOfTextAtSize(buf, p.size), lead);
            push(); lead = 0; buf = ch;
          } else buf += ch;
        }
        if (buf) { addTok(Object.assign({}, p, { text: buf }), F[p.key].widthOfTextAtSize(buf, p.size), lead); lead = 0; }
      }
    }
  }
  if (line.toks.length || !lines.length) push();
  // drop trailing empty lines
  while (lines.length > 1 && !lines[lines.length-1].toks.length) lines.pop();
  for (const l of lines) { if (!l.size) l.size = (segs[0] ? segs[0].size : 10) * k; l.h = l.size * 1.2; }
  return lines;
}

function layout(model, F, paper, tsize){
  const [PW, PH] = paper;
  const availW = PW - 2 * MARGIN, availH = PH - 2 * MARGIN;
  const totalPx = model.colPx.reduce((a,b)=>a+b, 0);
  const s = availW / totalPx;
  const k = Math.max(0.42, Math.min(1, s / 0.75)) * tsize;
  const padH = Math.max(1.5, 3 * k), padV = Math.max(1, 2 * k);
  const { nR, regions } = model;
  // one text size everywhere. If a word is wider than its column, widen that column (taking room from columns that have spare)
  const colW = model.colPx.map(p => p * s);
  const needW = colW.map(() => 0);
  const widestWord = g => { let w = 0; for (const sg of g.segs) for (const word of clean(sg.text).split(/\s+/)) if (word) w = Math.max(w, F[fontKey(sg)].widthOfTextAtSize(word, sg.size * k)); return w; };
  for (const g of regions) if (g.text.trim() && g.c1 - g.c0 === 1) needW[g.c0] = Math.max(needW[g.c0], widestWord(g) + 2 * padH + 0.5);
  for (let iter = 0; iter < 5; iter++) {
    let deficit = 0; colW.forEach((w, j) => { if (needW[j] > w) { deficit += needW[j] - w; colW[j] = needW[j]; } });
    if (deficit < 0.01) break;
    const slack = colW.map((w, j) => Math.max(0, w - needW[j])), total = slack.reduce((a, b) => a + b, 0);
    if (total <= 0) break;
    const f = Math.min(1, deficit / total);
    colW.forEach((w, j) => { colW[j] = w - slack[j] * f; });
  }
  const sumW = colW.reduce((a, b) => a + b, 0);
  if (sumW > availW) for (let j = 0; j < colW.length; j++) colW[j] *= availW / sumW;
  const colX = [0]; colW.forEach((w, i) => colX.push(colX[i] + w));

  for (const g of regions) { g.x = colX[g.c0]; g.w = colX[g.c1] - colX[g.c0]; g.kk = k; g.tx = g.x; g.tw = g.w; }
  // cells set to "overflow" in Sheets spill into empty neighbours (like Sheets does) instead of becoming tall and narrow
  const at = range(0, nR).map(() => new Array(model.nC).fill(null));
  for (const g of regions) for (let i = g.r0; i < g.r1; i++) for (let j = g.c0; j < g.c1; j++) at[i][j] = g;
  const spans = {};
  const emptyCell = (i, j) => { const n = at[i] && at[i][j]; return n && !n.text.trim() && n.r1 - n.r0 === 1 && n.c1 - n.c0 === 1 && !n.spill; };
  for (const g of regions) {
    if (!g.text.trim() || g.wrapS !== "OVERFLOW_CELL" || g.r1 - g.r0 !== 1 || g.text.includes("\n")) continue;
    const natural = wrap(g.segs, 1e9, F, g.kk)[0].w + 2 * padH;
    let L = g.c0, Rr = g.c1, side = g.halign === "RIGHT" ? -1 : 1;
    while (colX[Rr] - colX[L] < natural) {
      const canR = Rr < model.nC && emptyCell(g.r0, Rr), canL = L > 0 && emptyCell(g.r0, L - 1);
      if (g.halign === "CENTER") { if (canR && (side > 0 || !canL)) { at[g.r0][Rr].spill = true; Rr++; } else if (canL) { at[g.r0][L-1].spill = true; L--; } else break; side = -side; }
      else if (g.halign === "RIGHT") { if (canL) { at[g.r0][L-1].spill = true; L--; } else break; }
      else { if (canR) { at[g.r0][Rr].spill = true; Rr++; } else break; }
    }
    g.tx = colX[L]; g.tw = colX[Rr] - colX[L];
    if (Rr - L > g.c1 - g.c0) (spans[g.r0] = spans[g.r0] || []).push([L, Rr]);
  }
  for (const g of regions) {
    g.lines = g.text.trim() ? wrap(g.segs, g.tw - 2 * padH, F, g.kk) : [];
    g.textH = g.lines.reduce((a, l) => a + l.h, 0);
  }
  // row roles
  const textRegs = range(0, nR).map(() => []);
  for (const g of regions) if (g.text.trim()) textRegs[g.r0].push(g);
  const heading = range(0, nR).map(i => textRegs[i].length === 1 && (textRegs[i][0].c1 - textRegs[i][0].c0 >= Math.max(2, model.nC * 0.4) || textRegs[i][0].allBold) && textRegs[i].every(g => g.r1 - g.r0 === 1));
  const header = new Array(nR).fill(false);
  for (let i = 1; i < nR; i++) {
    let p = i - 1; while (p >= 0 && !textRegs[p].length) p--;
    if (p >= 0 && heading[p] && textRegs[i].length >= 3 && textRegs[i].every(g => g.allBold) && textRegs[i].every(g => g.r1 - g.r0 === 1)) header[i] = true;
  }
  const activeHeader = new Array(nR).fill(-1);
  let ah = -1;
  for (let i = 0; i < nR; i++) { if (heading[i]) ah = -1; activeHeader[i] = ah; if (header[i]) ah = i; }

  // data rows: 55-65 px (sheet scale) — keeps the sheet's height if it's in that band, else 55; grows only if text needs more
  const ROW_MIN = 55, ROW_MAX = 65;
  const hasText = new Array(nR).fill(false);
  for (const g of regions) if (g.text.trim()) for (let i = g.r0; i < g.r1; i++) hasText[i] = true;
  const h = model.rowPx.map((px, i) => (hasText[i] && !heading[i] && !header[i]) ? Math.min(ROW_MAX, Math.max(ROW_MIN, px)) * s : Math.min(px, 21) * s);
  for (const g of regions) if (g.r1 - g.r0 === 1 && g.lines.length) h[g.r0] = Math.max(h[g.r0], g.textH + 2 * padV, 21 * s);
  const multi = regions.filter(g => g.r1 - g.r0 > 1 && g.lines.length).sort((a,b) => (a.r1-a.r0) - (b.r1-b.r0));
  for (const g of multi) {
    const need = g.textH + 2 * padV; let have = 0; for (let i = g.r0; i < g.r1; i++) have += h[i];
    if (need > have) { const add = (need - have) / (g.r1 - g.r0); for (let i = g.r0; i < g.r1; i++) h[i] += add; }
  }

  // pagination
  const cost = b => {
    let c = 0;
    for (const g of regions) if (g.r0 < b && b < g.r1) c += g.text.trim() ? 10 : 2;
    let p = b - 1; while (p >= 0 && !textRegs[p].length) p--;
    if (p >= 0 && (heading[p] || header[p])) c += 1000;
    return c;
  };
  for (let attempt = 0; ; attempt++) {
  const pages = [];
  let start = 0;
  while (start < nR) {
    const rep = -1; // header row is not repeated on later pages
    const room = availH - (rep >= 0 ? h[rep] : 0);
    let used = 0, kmax = start;
    while (kmax < nR && used + h[kmax] <= room + 0.01) { used += h[kmax]; kmax++; }
    let end;
    if (kmax >= nR) end = nR;
    else if (kmax === start) end = start + 1;
    else {
      let best = Infinity; end = kmax; let acc = 0; const accAt = {};
      for (let i = start; i < kmax; i++) { acc += h[i]; accAt[i+1] = acc; }
      for (let b = start + 1; b <= kmax; b++) {
        const score = cost(b) + 25 * (1 - accAt[b] / room);
        if (score < best - 1e-9 || (Math.abs(score - best) < 1e-9 && b > end)) { best = score; end = b; }
      }
    }
    pages.push({ a: start, b: end, rep });
    start = end;
  }

  // build display lists
  const grow = [];
  const fills = pages.map(() => []), texts = pages.map(() => []), lines_ = pages.map(() => []);
  const rowY = pages.map(pg => { const y = {}; let cy = MARGIN + (pg.rep >= 0 ? h[pg.rep] : 0); for (let i = pg.a; i < pg.b; i++) { y[i] = cy; cy += h[i]; } y.end = cy; return y; });

  // gather parts per region
  for (const g of regions) {
    const parts = [];
    pages.forEach((pg, pi) => {
      const a = Math.max(g.r0, pg.a), b = Math.min(g.r1, pg.b);
      if (a < b) parts.push({ pi, y: rowY[pi][a], h: rowY[pi][b - 1] + h[b - 1] - rowY[pi][a], top: a === g.r0, bottom: b === g.r1 });
      if (pg.rep >= 0 && g.r0 === pg.rep) parts.push({ pi, y: MARGIN, h: h[pg.rep], top: true, bottom: true, rep: true });
    });
    if (!parts.length) continue;
    // text distribution
    const real = parts.filter(p => !p.rep);
    const fitsAll = real.every(p => g.textH + 2 * padV <= p.h + 0.5);
    let li = 0;
    for (const p of parts) {
      const o = texts[p.pi];
      const x = MARGIN + g.x;
      if (g.fill) fills[p.pi].push({ t: "rect", x, y: p.y, w: g.w, h: p.h, fill: g.fill });
      let lines;
      if (p.rep || fitsAll || real.length === 1) lines = g.lines;
      else {
        lines = []; let used = 0;
        while (li < g.lines.length && (used + g.lines[li].h <= p.h - 2 * padV + 0.5 || !lines.length)) { used += g.lines[li].h; lines.push(g.lines[li++]); }
        if (p === real[real.length-1]) {
          while (li < g.lines.length) lines.push(g.lines[li++]);
          const over = lines.reduce((a, l) => a + l.h, 0) + 2 * padV - p.h;
          if (over > 0.5) grow.push([g.r1 - 1, over]);
        }
      }
      if (lines.length) drawText(o, g, lines, MARGIN + g.tx, p.y, p.h, padH, padV);
      p.border = { t: p.top ? g.bt : (g.bl || g.br ? 0.5 : 0), b: p.bottom ? g.bb : (g.bl || g.br ? 0.5 : 0), l: g.bl, r: g.br };
    }
    g.parts = parts;
  }
  // borders on top of fills/text
  for (const g of regions) for (const p of (g.parts || [])) {
    const o = lines_[p.pi], x = MARGIN + g.x, B = p.border;
    if (B.t) o.push({ t: "line", x1: x, y1: p.y, x2: x + g.w, y2: p.y, w: B.t });
    if (B.b) o.push({ t: "line", x1: x, y1: p.y + p.h, x2: x + g.w, y2: p.y + p.h, w: B.b });
    const inSpan = j => g.r1 - g.r0 === 1 && (spans[g.r0] || []).some(([L, Rr]) => L < j && j < Rr);
    if (B.l && !inSpan(g.c0)) o.push({ t: "line", x1: x, y1: p.y, x2: x, y2: p.y + p.h, w: B.l });
    if (B.r && !inSpan(g.c1)) o.push({ t: "line", x1: x + g.w, y1: p.y, x2: x + g.w, y2: p.y + p.h, w: B.r });
  }
  if (grow.length && attempt < 6) { for (const [r, add] of grow) h[r] += add; continue; }
  return { PW, PH, pages: pages.map((_, i) => fills[i].concat(texts[i], lines_[i])) };
  }
}

function drawText(o, g, lines, x, y, h, padH, padV){
  const th = lines.reduce((a, l) => a + l.h, 0);
  let ty;
  if (g.valign === "TOP") ty = y + padV;
  else if (g.valign === "MIDDLE") ty = y + (h - th) / 2;
  else ty = y + h - padV - th;
  ty = Math.max(ty, y + Math.min(padV, Math.max(0, (h - th) / 2)));
  for (const l of lines) {
    const base = ty + (l.h - l.size) / 2 + l.size * 0.8;
    let lx;
    if (g.halign === "CENTER") lx = x + (g.tw - l.w) / 2;
    else if (g.halign === "RIGHT") lx = x + g.tw - padH - l.w;
    else lx = x + padH;
    for (const t of l.toks) {
      o.push({ t: "text", x: lx + t.x, y: base, s: t.text, key: t.key, size: t.size, color: t.color });
      if (t.underline) o.push({ t: "line", x1: lx + t.x, y1: base + t.size * 0.12, x2: lx + t.x + t.w, y2: base + t.size * 0.12, w: Math.max(0.3, t.size * 0.06), color: t.color });
      if (t.strike) o.push({ t: "line", x1: lx + t.x, y1: base - t.size * 0.3, x2: lx + t.x + t.w, y2: base - t.size * 0.3, w: Math.max(0.3, t.size * 0.06), color: t.color });
    }
    ty += l.h;
  }
}

// ---------- render: PDF ----------
async function makePdf(L, which){
  const { PDFDocument, rgb: R } = PDFLib;
  const doc = await PDFDocument.create();
  const F = await embedFonts(doc);
  doc.setTitle(__title);
  doc.setCreator("ADMR PDF Maker");
  for (const pi of which) {
    const page = doc.addPage([L.PW, L.PH]);
    const Y = y => L.PH - y;
    for (const op of L.pages[pi]) {
      if (op.t === "rect") page.drawRectangle({ x: op.x, y: Y(op.y + op.h), width: op.w, height: op.h, color: R(...op.fill) });
      else if (op.t === "line") page.drawLine({ start: { x: op.x1, y: Y(op.y1) }, end: { x: op.x2, y: Y(op.y2) }, thickness: op.w, color: R(...(op.color || [0,0,0])) });
      else if (op.t === "box") page.drawRectangle({ x: op.x, y: Y(op.y + op.h), width: op.w, height: op.h, borderWidth: op.w2, borderColor: R(0,0,0) });
      else if (op.t === "text") page.drawText(op.s, { x: op.x, y: Y(op.y), size: op.size, font: F[op.key], color: R(...op.color) });
    }
  }
  return await doc.save();
}


// ---------- Boat Movement PDF → ADMR (converter by Hunain, unchanged) ----------

// ---------- read the finished .xlsx into the same sheet shape the Maker reads from Google Sheets ----------
const XL = { thin: "SOLID", hair: "SOLID", medium: "SOLID_MEDIUM", thick: "SOLID_THICK", double: "DOUBLE", dotted: "DOTTED", dashed: "DASHED", dashDot: "DASHED", mediumDashed: "DASHED" };
function colIndex(ref){ let c = 0; for (const ch of ref.replace(/\d+/g, "")) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; }
function rowIndex(ref){ return parseInt(ref.replace(/\D+/g, ""), 10) - 1; }
function hexRgb(h){ h = (h || "").replace(/^FF/i, ""); if (h.length !== 6) return null; return { red: parseInt(h.slice(0,2),16)/255, green: parseInt(h.slice(2,4),16)/255, blue: parseInt(h.slice(4,6),16)/255 }; }
const kids = (el, name) => Array.from(el ? el.children : []).filter(n => n.localName === name);
const kid = (el, name) => kids(el, name)[0] || null;

async function xlsxToSheet(JSZipLib, bytes){
  const zip = await JSZipLib.loadAsync(bytes);
  const read = async (p) => { const f = zip.file(p); return f ? new DOMParser().parseFromString(await f.async("string"), "application/xml") : null; };
  const wb = await read("xl/workbook.xml"), rels = await read("xl/_rels/workbook.xml.rels");
  const first = wb.getElementsByTagName("sheet")[0];
  const rid = first.getAttribute("r:id") || first.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  let target = "worksheets/sheet1.xml";
  for (const r of Array.from(rels.getElementsByTagName("Relationship"))) if (r.getAttribute("Id") === rid) target = r.getAttribute("Target");
  target = target.replace(/^\/?(xl\/)?/, "");
  const sh = await read("xl/" + target), st = await read("xl/styles.xml"), ss = await read("xl/sharedStrings.xml");

  // fonts / fills / borders / xfs
  const fonts = kids(kid(st.documentElement, "fonts"), "font").map(f => {
    const sz = kid(f, "sz"), col = kid(f, "color");
    return { bold: !!kid(f, "b"), italic: !!kid(f, "i"), underline: !!kid(f, "u"), strike: !!kid(f, "strike"),
      size: sz ? parseFloat(sz.getAttribute("val")) : 10, color: col && col.getAttribute("rgb") ? hexRgb(col.getAttribute("rgb")) : { red: 0, green: 0, blue: 0 } };
  });
  const fills = kids(kid(st.documentElement, "fills"), "fill").map(f => {
    const p = kid(f, "patternFill"); if (!p || p.getAttribute("patternType") !== "solid") return null;
    const fg = kid(p, "fgColor"); return fg && fg.getAttribute("rgb") ? hexRgb(fg.getAttribute("rgb")) : null;
  });
  const borders = kids(kid(st.documentElement, "borders"), "border").map(b => {
    const o = {}; for (const k of ["top", "bottom", "left", "right"]) { const e = kid(b, k); const s = e && e.getAttribute("style"); o[k] = s ? { style: XL[s] || "SOLID" } : { style: "NONE" }; }
    return o;
  });
  const numFmts = {}; for (const n of Array.from(st.getElementsByTagName("numFmt"))) numFmts[n.getAttribute("numFmtId")] = n.getAttribute("formatCode");
  const xfs = kids(kid(st.documentElement, "cellXfs"), "xf").map(x => {
    const al = kid(x, "alignment"), h = al && al.getAttribute("horizontal"), v = al && al.getAttribute("vertical");
    return { font: fonts[+x.getAttribute("fontId")] || fonts[0], fill: fills[+x.getAttribute("fillId")] || null, border: borders[+x.getAttribute("borderId")] || {},
      halign: h === "center" || h === "centerContinuous" ? "CENTER" : h === "right" ? "RIGHT" : h === "left" ? "LEFT" : null,
      valign: v === "center" ? "MIDDLE" : v === "top" ? "TOP" : "BOTTOM", wrap: !!(al && (al.getAttribute("wrapText") === "1" || al.getAttribute("wrapText") === "true")),
      fmt: numFmts[x.getAttribute("numFmtId")] || "" };
  });

  // text with rich runs
  const runsOf = (si) => {
    const rs = kids(si, "r");
    if (!rs.length) return { text: Array.from(si.getElementsByTagName("t")).map(t => t.textContent).join(""), runs: [] };
    let text = "", runs = [];
    for (const r of rs) {
      const rp = kid(r, "rPr"), t = Array.from(r.getElementsByTagName("t")).map(x => x.textContent).join("");
      const fmt = {};
      if (rp) {
        if (kid(rp, "b")) fmt.bold = true; if (kid(rp, "i")) fmt.italic = true;
        const sz = kid(rp, "sz"); if (sz) fmt.fontSize = parseFloat(sz.getAttribute("val"));
        const c = kid(rp, "color"); if (c && c.getAttribute("rgb")) fmt.foregroundColor = hexRgb(c.getAttribute("rgb"));
      }
      runs.push({ startIndex: [...text].length, format: fmt }); text += t;
    }
    return { text, runs };
  };
  const sst = ss ? kids(ss.documentElement, "si").map(runsOf) : [];

  const pad = (n) => (n < 10 ? "0" : "") + n;
  const cells = new Map(); let maxR = 0, maxC = 0;
  for (const c of Array.from(sh.getElementsByTagName("c"))) {
    const ref = c.getAttribute("r"), r = rowIndex(ref), cc = colIndex(ref), xf = xfs[+(c.getAttribute("s") || 0)] || xfs[0];
    const t = c.getAttribute("t"); let text = "", runs = [];
    if (t === "inlineStr") { const is = kid(c, "is"); if (is) ({ text, runs } = runsOf(is)); }
    else if (t === "s") { const v = kid(c, "v"); const e = v && sst[+v.textContent]; if (e) ({ text, runs } = e); }
    else if (t === "str") { const v = kid(c, "v"); text = v ? v.textContent : ""; }
    else { const v = kid(c, "v"); if (v && v.textContent !== "") {
      const n = parseFloat(v.textContent);
      if (/h+:mm/i.test(xf.fmt)) { const mins = Math.round((n % 1) * 1440); text = pad(Math.floor(mins / 60) % 24) + ":" + pad(mins % 60); }
      else text = String(n); } }
    const f = xf.font;
    cells.set(r * 1000 + cc, { r, c: cc, v: {
      formattedValue: text, textFormatRuns: runs.length ? runs : undefined,
      effectiveFormat: { backgroundColor: xf.fill || { red: 1, green: 1, blue: 1 }, horizontalAlignment: xf.halign || undefined, verticalAlignment: xf.valign,
        wrapStrategy: xf.wrap ? "WRAP" : "OVERFLOW_CELL", borders: xf.border,
        textFormat: { bold: f.bold, italic: f.italic, fontSize: f.size, foregroundColor: f.color, underline: f.underline, strikethrough: f.strike } } } });
    maxR = Math.max(maxR, r); maxC = Math.max(maxC, cc);
  }
  const merges = Array.from(sh.getElementsByTagName("mergeCell")).map(m => {
    const [a, b] = m.getAttribute("ref").split(":"); const b2 = b || a;
    maxR = Math.max(maxR, rowIndex(b2)); maxC = Math.max(maxC, colIndex(b2));
    return { startRowIndex: rowIndex(a), endRowIndex: rowIndex(b2) + 1, startColumnIndex: colIndex(a), endColumnIndex: colIndex(b2) + 1 };
  });
  const fmtPr = sh.getElementsByTagName("sheetFormatPr")[0];
  const defRow = fmtPr && fmtPr.getAttribute("defaultRowHeight") ? parseFloat(fmtPr.getAttribute("defaultRowHeight")) * 4 / 3 : 21;
  const defCol = fmtPr && fmtPr.getAttribute("defaultColWidth") ? parseFloat(fmtPr.getAttribute("defaultColWidth")) * 7 + 5 : 100;
  const columnMetadata = []; for (let i = 0; i <= maxC; i++) columnMetadata.push({ pixelSize: defCol });
  for (const col of Array.from(sh.getElementsByTagName("col"))) {
    const a = +col.getAttribute("min") - 1, b = Math.min(+col.getAttribute("max") - 1, maxC), w = parseFloat(col.getAttribute("width"));
    for (let i = a; i <= b; i++) columnMetadata[i] = { pixelSize: Math.round(w * 7 + 5), hiddenByUser: col.getAttribute("hidden") === "1" };
  }
  const rowMetadata = []; for (let i = 0; i <= maxR; i++) rowMetadata.push({ pixelSize: defRow });
  for (const row of Array.from(sh.getElementsByTagName("row"))) {
    const i = +row.getAttribute("r") - 1; if (i > maxR) continue;
    const ht = row.getAttribute("ht"); rowMetadata[i] = { pixelSize: ht ? Math.round(parseFloat(ht) * 4 / 3) : defRow, hiddenByUser: row.getAttribute("hidden") === "1" };
  }
  const rowData = []; for (let i = 0; i <= maxR; i++) rowData.push({ values: [] });
  for (const e of cells.values()) { const vals = rowData[e.r].values; while (vals.length < e.c) vals.push({}); vals[e.c] = e.v; }
  return { merges, properties: { title: "ADMR" }, data: [{ startRow: 0, startColumn: 0, rowData, rowMetadata, columnMetadata }] };
}

// ---------- public API ----------
async function make(JSZipLib, xlsxBytes, opts) {
  opts = opts || {};
  const sheet = await xlsxToSheet(JSZipLib, xlsxBytes);
  await measureFonts();
  const model = buildModel(sheet);
  if (!model) throw new Error("The report looks empty.");
  const L = layout(model, fontsCache.f, PAPER[opts.paper || "A4"], opts.textSize || 1);
  const name = "ADMR - " + findDate(model, opts.tab || "") + ".pdf";
  __title = name.replace(/\.pdf$/i, "");
  const bytes = await makePdf(L, [...Array(L.pages.length).keys()]);
  return { bytes, name, pages: L.pages.length };
}
async function makeFromSheet(sheet, opts) {
  opts = opts || {};
  await measureFonts();
  const model = buildModel(sheet);
  if (!model) throw new Error("That day looks empty.");
  const L = layout(model, fontsCache.f, PAPER[opts.paper || "A4"], opts.textSize || 1);
  const name = "ADMR - " + findDate(model, opts.tab || "") + ".pdf";
  __title = name.replace(/\.pdf$/i, "");
  const bytes = await makePdf(L, [...Array(L.pages.length).keys()]);
  return { bytes, name, pages: L.pages.length };
}
root.AdmrPdf = { make, makeFromSheet, xlsxToSheet };
})(typeof window !== 'undefined' ? window : globalThis);
