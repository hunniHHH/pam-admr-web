/* Arrange the "Arrivals: Detailed" report (Opera) in Boat Movement / ADMR order.
   - keeps only reservations whose room number is a villa on the Boat Movement arrivals
   - drops pages / page parts that have no room number (notes continued from the previous page, totals)
   - when one page holds several villas, the page is repeated and the other villas are covered in white
   Needs pdf.js (pdfjs) and pdf-lib (PDFLib). */
(function (root) {
  'use strict';
  const HEAD_Y = 441;      // body starts under the "Arrival Date" line (y 449)
  const FOOT_Y = 58;       // footer (Filter ... Page x of y) is below this
  const ROW_UP = 11;       // a reservation starts this far above its room-number baseline
  const ROOM = /^\d{2,3}[A-Za-z]?$/;

  const villaNumbers = (label) => { const m = String(label || '').match(/\d{2,3}[A-Za-z]?/g); return m ? m.map((x) => x.toUpperCase()) : []; };

  /* order of villas in the ADMR (boat movement) */
  function boatOrder(report) {
    const arr = AdmrLayout.orderedArrivals(report); const order = []; const seen = new Set();
    for (const g of arr) for (const v of villaNumbers(g.villa)) if (!seen.has(v)) { seen.add(v); order.push(v); }
    return order;
  }

  async function readDetail(pdfjs, data) {
    const doc = await pdfjs.getDocument({ data: data.slice(0), verbosity: 0 }).promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 1 });
      const tc = await pg.getTextContent();
      const items = tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width }));
      const rooms = items.filter((i) => i.x < 20 && i.y < HEAD_Y && i.y > FOOT_Y && ROOM.test(i.s)).sort((a, b) => b.y - a.y);
      const blocks = rooms.map((r, k) => ({ room: r.s.toUpperCase(), top: Math.min(HEAD_Y, r.y + ROW_UP), bottom: k + 1 < rooms.length ? Math.min(HEAD_Y, rooms[k + 1].y + ROW_UP) : FOOT_Y }));
      const totals = items.filter((i) => /^(Grand Total|Arrival Date Total)/i.test(i.s) && i.y < HEAD_Y && i.y > FOOT_Y).map((i) => i.y);
      pages.push({ n, width: vp.width, height: vp.height, blocks, totals });
    }
    return pages;
  }

  /* plan: for each villa in boat order, the (page, kept blocks) pieces */
  function plan(order, pages) {
    const out = []; const found = new Set(); const dropped = new Map();
    const pos = new Map(order.map((v, i) => [v, i]));
    for (const v of order) {
      for (const pg of pages) {
        const mine = pg.blocks.filter((b) => b.room === v);
        if (mine.length) { found.add(v); out.push({ villa: v, page: pg, keep: mine }); }
      }
    }
    for (const pg of pages) for (const b of pg.blocks) if (!pos.has(b.room)) dropped.set(b.room, (dropped.get(b.room) || 0) + 1);
    return { pieces: out, missing: order.filter((v) => !found.has(v)), dropped: [...dropped.keys()], droppedPages: pages.filter((p) => p.blocks.length === 0).map((p) => p.n) };
  }

  async function build(detailBytes, pieces) {
    const { PDFDocument, rgb } = PDFLib; const white = rgb(1, 1, 1);
    const src = await PDFDocument.load(detailBytes); const dst = await PDFDocument.create();
    for (const pc of pieces) {
      const [pg] = await dst.copyPages(src, [pc.page.n - 1]); dst.addPage(pg);
      const keep = pc.keep.slice().sort((a, b) => b.top - a.top); const W = pc.page.width + 20;
      let y = HEAD_Y;                                     // walk down the body, covering everything that is not kept
      const cover = (hi, lo) => { if (hi - lo > 0.5) pg.drawRectangle({ x: -10, y: lo, width: W, height: hi - lo, color: white, borderWidth: 0 }); };
      for (const k of keep) { cover(y, k.top); y = k.bottom; }
      cover(y, FOOT_Y);
      for (const ty of pc.page.totals) pg.drawRectangle({ x: -10, y: ty - 4, width: W, height: 14, color: white, borderWidth: 0 });
    }
    return await dst.save();
  }

  /* boatBytes / detailBytes: Uint8Array. Returns {bytes, lines[], summary} */
  async function arrange(pdfjs, boatBytes, detailBytes) {
    const doc = await pdfjs.getDocument({ data: boatBytes.slice(0), verbosity: 0 }).promise;
    const ex = await AdmrAdapter.extract(pdfjs, doc);
    if (!ex.chars.length) throw new Error('The Boat Movement PDF has no selectable text.');
    const report = AdmrCore.parse(ex.chars.map((c) => AdmrCore.Ch(c.x0, c.x1, c.y, c.size, c.text)), ex.rects.map((r) => AdmrCore.Rect(r.x0, r.x1, r.y0, r.y1, r.filled)));
    const order = boatOrder(report);
    if (!order.length) throw new Error('No villas were found on the Boat Movement arrivals.');
    const pages = await readDetail(pdfjs, detailBytes);
    if (!pages.some((p) => p.blocks.length)) throw new Error('No room numbers were found in the Detailed Arrival report. Is this the "Arrivals: Detailed" report?');
    const p = plan(order, pages);
    if (!p.pieces.length) throw new Error('None of the Boat Movement villas were found in this report.');
    const bytes = await build(detailBytes, p.pieces);
    const lines = [];
    lines.push('Boat Movement: ' + report.day + ' (' + order.length + ' villas)');
    lines.push('Report pages: ' + pages.length + ' → sheets made: ' + p.pieces.length);
    lines.push('Order: ' + p.pieces.map((x) => x.villa + ' (p' + x.page.n + (x.keep.length > 1 ? ', ×' + x.keep.length : '') + ')').join(', '));
    if (p.missing.length) lines.push('On the Boat Movement but NOT in the report: ' + p.missing.join(', '));
    if (p.dropped.length) lines.push('In the report but not on the Boat Movement (left out): ' + p.dropped.join(', '));
    if (p.droppedPages.length) lines.push('Pages without a room number (left out): ' + p.droppedPages.join(', '));
    return { bytes, lines, order, missing: p.missing, dropped: p.dropped, sheets: p.pieces.length, day: report.day, month: report.month };
  }
  root.AdmrArrange = { arrange, boatOrder, villaNumbers, readDetail, plan, build };
})(typeof self !== 'undefined' ? self : this);
