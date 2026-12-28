// QA-only: measure the REAL Smart Attendance print page and find what reserves page 1.
//
// The screenshot of Chrome's own print dialog says "Total: 2 pages" for a single worker,
// with page 1 empty. So something occupies the first page before the report sheet starts.
// This paints the app's actual nesting (sidebar / header / modal / sheet) with the built
// stylesheet and reports the geometry of every box in the print layout.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1000);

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
          <p class="attendance-print-meta">Md M U Sumon — November 2026 · Employee ID: EMP-002 · Sewing</p>
          <p class="attendance-print-summary">Present: 31 · Late: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>${days}</tbody>
        </table>
        <p class="attendance-print-foot">Printed on 01-Nov-2026</p>
      </div>`;

  // The app's real structure: dashboard shell, then the module, then the dialog.
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <aside class="sidebar">Dashboard Smart Attendance Production Payroll</aside>
      <div class="app-main">
        <header class="app-header"><h1>Garments Production</h1></header>
        <main class="module smart-attendance-page">
          <div class="module-header"><h2>Smart Attendance</h2><p class="hint">Entry and reporting</p></div>
          <div class="entry-form"><label>Worker</label><label>Department</label></div>
          <div class="attendance-modal-backdrop">
            <section class="attendance-modal">
              <div class="attendance-modal-header"><h2>Md M U Sumon</h2></div>
              <div class="attendance-detail-controls">tabs</div>
              <section class="attendance-print-sheet" data-print-active="true">${block}</section>
              <div class="table-wrap attendance-detail-table">screen table rows</div>
            </section>
          </div>
          <section class="attendance-print-sheet attendance-print-bulk">
            <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
          </section>
        </main>
      </div>
    </div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const geo = await page.evaluate(() => {
    const R = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        sel,
        top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height),
        display: s.display, position: s.position,
        margin: `${s.marginTop}/${s.marginBottom}`,
        padding: `${s.paddingTop}/${s.paddingBottom}`,
      };
    };
    return {
      docHeight: document.documentElement.scrollHeight,
      a4: 1123,
      printable: Math.round(1123 - 2 * (14 * 96) / 25.4),
      boxes: [
        R('body'), R('.app-shell'), R('.sidebar'), R('.app-main'),
        R('.module'), R('.attendance-modal-backdrop'), R('.attendance-modal'),
        R('.attendance-print-sheet[data-print-active="true"]'), R('.attendance-print-block'),
        R('.attendance-modal-header'),
      ].filter(Boolean),
    };
  });

  writeFileSync('qa-geo.json', JSON.stringify(geo, null, 2));
  return geo;
}
