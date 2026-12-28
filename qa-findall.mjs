// QA-only: find EVERY rendered "Smart Attendance — Monthly Report", regardless of class.
//
// The duplicate header is smeared over the table, so it is a second element at the same
// position — and `paintedTitles: 1` only counted `.attendance-print-title`. This walks the
// DOM by TEXT, so a copy carrying a different class (or none) cannot hide from the check.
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
          <p class="attendance-print-meta">Md M U Sumon — November 2026 · Employee ID: EMP-002 · Sewing</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Dept</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
          <tbody>${days}</tbody>
        </table>
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <header class="app-header"><h1>Garments</h1></header>
      <main class="app-main"><div class="module">
        <div class="attendance-modal-backdrop">
          <section class="attendance-modal">
            <section class="attendance-print-sheet" data-print-active="true">${block}</section>
            <div>screen table</div>
          </section>
        </div>
        <section class="attendance-print-sheet attendance-print-bulk">
          <table class="attendance-print-table"><thead><tr><th>Sl</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
        </section>
      </div></main>
    </div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const found = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('*')) {
      // Only elements whose OWN text node contains the phrase (not ancestors that merely wrap it).
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
      if (!own.includes('Smart Attendance')) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      out.push({
        tag: el.tagName,
        cls: String(el.className),
        text: own.trim().slice(0, 40),
        top: Math.round(r.top),
        left: Math.round(r.left),
        height: Math.round(r.height),
        display: cs.display,
        visibility: cs.visibility,
        position: cs.position,
      });
    }
    return out;
  });

  writeFileSync('qa-found.json', JSON.stringify(found, null, 2));
  return found;
}
