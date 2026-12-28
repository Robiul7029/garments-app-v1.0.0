// QA-only: find what occupies the extra pages, by measuring every box that still has height
// inside the modal, in print media. The sheet is 742px; the page is 1017px. Anything else
// with a positive height is the overflow.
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
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <header class="app-header"><h1>Garments</h1></header>
      <aside class="sidebar">nav</aside>
      <main class="app-main"><div class="module">
        <div class="attendance-modal-backdrop"><section class="attendance-modal">
          <div class="attendance-modal-header"><h2>Sumon</h2></div>
          <section class="attendance-print-sheet" data-print-active="true">${block}</section>
          <div class="table-wrap">SCREEN TABLE ROWS</div>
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

  return page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden') {
        out.push({
          sel: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/)[0] : ''),
          top: Math.round(r.top), height: Math.round(r.height), display: cs.display,
        });
      }
    }
    // Anything past the first page's printable area.
    return { docHeight: document.documentElement.scrollHeight, tallBoys: out.filter((o) => o.top + o.height > 1017).slice(0, 12) };
  });
}
