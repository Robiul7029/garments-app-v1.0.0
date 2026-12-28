// QA-only: find what is taller than the printable area.
//
// One report (790px) in a 1017px page prints 2 pages, so something outside the sheet still
// occupies space. `document.body`'s children are measured one by one — a `display: contents`
// parent looks fine while a sibling keeps its margin/padding and spills over.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const days = Array.from({ length: 31 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    return `<tr><td>${d}-Nov-2026</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`;
  }).join('');

  const block = `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md M U Sumon — November 2026 · Employee ID: EMP-002</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Dept</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
          <tbody>${days}</tbody>
        </table>
        <p class="attendance-print-foot">Printed on 01-Nov-2026</p>
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <header class="app-header"><h1>Garments</h1></header>
      <aside class="sidebar">nav</aside>
      <main class="app-main"><div class="module">
        <div class="attendance-modal-backdrop"><section class="attendance-modal">
          <section class="attendance-print-sheet" data-print-active="true">${block}</section>
          <div>screen table</div>
        </section></div>
        <section class="attendance-print-sheet attendance-print-bulk">
          <table class="attendance-print-table"><thead><tr><th>Sl</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
        </section>
      </div></main>
    </div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const boxes = await page.evaluate(() => {
    const pick = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        sel: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''),
        top: Math.round(r.top), height: Math.round(r.height),
        display: cs.display, position: cs.position,
        marginTop: cs.marginTop, marginBottom: cs.marginBottom,
        padding: cs.padding, overflow: cs.overflow,
      };
    };
    return {
      body: { scrollHeight: document.body.scrollHeight, offsetHeight: document.body.offsetHeight },
      html: document.documentElement.scrollHeight,
      nodes: [document.body, ...document.body.children,
        document.querySelector('.app-shell'), document.querySelector('.app-main'),
        document.querySelector('.module'), document.querySelector('.attendance-modal-backdrop'),
        document.querySelector('.attendance-modal'), document.querySelector('.attendance-print-sheet'),
        document.querySelector('[data-print-active="true"]')].filter(Boolean).map(pick),
    };
  });

  writeFileSync('qa-boxes.json', JSON.stringify(boxes, null, 2));
  return boxes;
}
