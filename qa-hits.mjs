// QA-only: find the SECOND painted copy by walking the rendered output, not by counting.
//
// The proof image shows the report twice with the second title overlapping itself. A count
// of "displayedSheets: 1" cannot explain that, so something other than a
// `.attendance-print-sheet` descendant must be re-rendering the block. This dumps every
// element whose text starts the report, with its own class and its full ancestor chain.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const block = `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Robiul Islam — November 2026 · Employee ID: EMP-001</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th></tr></thead>
          <tbody><tr><td>01-Nov-2026</td></tr><tr><td>02-Nov-2026</td></tr></tbody>
        </table>
        <p class="attendance-print-foot">Printed on 01-Nov-2026</p>
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet" data-print-active="true">${block}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const report = await page.evaluate(() => {
    // Every element that renders the report's first line, anywhere in the document.
    const hits = [];
    for (const el of document.querySelectorAll('*')) {
      const own = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.includes('Smart Attendance'));
      if (!own) continue;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const chain = [];
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        chain.push(`${n.tagName.toLowerCase()}${n.className ? '.' + String(n.className).trim().split(/\s+/).join('.') : ''}`);
      }
      hits.push({
        tag: el.tagName.toLowerCase(),
        cls: el.className,
        text: el.textContent.trim().slice(0, 46),
        display: cs.display,
        position: cs.position,
        visibility: cs.visibility,
        top: Math.round(r.top + window.scrollY),
        height: Math.round(r.height),
        chain: chain.reverse().join(' > '),
      });
    }
    return { hits, sheetCount: document.querySelectorAll('.attendance-print-sheet').length };
  });

  writeFileSync('qa-hits.json', JSON.stringify(report, null, 2));
  return report.hits;
}
