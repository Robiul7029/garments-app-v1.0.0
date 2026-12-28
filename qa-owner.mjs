// QA-only: identify the OWNER of each painted report title, and the chain that makes it
// paint. Reads the real element, its ancestors' display values, and its page offset, so a
// duplicate is attributed to a specific element instead of inferred from a count.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const dayRows = Array.from({ length: 30 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    return `<tr><td>${d}-Nov-2026</td><td>-</td><td>-</td><td>-</td><td>No Entry</td><td></td><td></td></tr>`;
  }).join('');

  const block = `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Robiul Islam — November 2026 · Employee ID: EMP-001</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>${dayRows}</tbody>
        </table>
        <p class="attendance-print-foot">Printed on 01-Nov-2026</p>
      </div>`;

  const caseHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet" data-print-active="true">${block}</section>
      </section></div>
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${block}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(caseHtml, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const report = await page.evaluate(() => {
    const titles = [...document.querySelectorAll('.attendance-print-title')];
    return {
      // Which sheets exist, and whether each one physically paints.
      sheets: [...document.querySelectorAll('.attendance-print-sheet')].map((el, i) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return {
          index: i,
          marked: el.getAttribute('data-print-active') === 'true',
          bulk: el.classList.contains('attendance-print-bulk'),
          parentClass: el.parentElement.className,
          display: cs.display,
          position: cs.position,
          top: Math.round(r.top + window.scrollY),
          height: Math.round(r.height),
          titleCount: el.querySelectorAll('.attendance-print-title').length,
        };
      }),
      paintedTitles: titles.map((t) => {
        const r = t.getBoundingClientRect();
        const sheet = t.closest('.attendance-print-sheet');
        return {
          text: t.textContent.trim().slice(0, 32),
          top: Math.round(r.top + window.scrollY),
          height: Math.round(r.height),
          sheetMarked: sheet?.getAttribute('data-print-active') === 'true',
          sheetDisplay: sheet ? getComputedStyle(sheet).display : null,
          sheetPosition: sheet ? getComputedStyle(sheet).position : null,
        };
      }),
    };
  });

  writeFileSync('qa-owner.json', JSON.stringify(report, null, 2));
  return report;
}
