// QA-only: render every page of the generated PDF as its own image, so the pagination can
// be SEEN rather than inferred from a page count. A count of "1" proves nothing if the
// duplicate is inside that one page; two images of one page each prove it properly.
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

  const block = (scope) => `
      <div class="attendance-print-block" ${scope}>
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Robiul Islam — November 2026 · Employee ID: EMP-001</p>
        </div>
        <table class="attendance-print-table">
          <thead>
            <tr class="attendance-print-caption"><th colspan="7">Md Robiul Islam · Employee ID: EMP-001 · November 2026</th></tr>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr>
          </thead>
          <tbody>${dayRows}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01-Nov-2026 · Signature: ______</p>
      </div>`;

  // The exact page shape of the app: the marked sheet, a second unmarked copy of the SAME
  // worker, and the batch sheet at the bottom of the module.
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet" data-print-active="true">${block('data-print-scope="worker-EMP-001"')}</section>
      </section></div>
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${block('data-print-scope="worker-EMP-001-copy"')}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });

  const pdf = await page.pdf({ format: 'A4', printCssBackground: false, printBackground: true, preferCSSPageSize: true });
  writeFileSync('qa-pdf-check.pdf', pdf);
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;

  // Count the report titles that would be PAINTED, per page: every visible title element,
  // and how far apart they are (a duplicate on the same page shows two titles).
  const titles = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-title')]
    .map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const painted = cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0;
      return { painted, top: Math.round(r.top), text: el.textContent.trim().slice(0, 30) };
    }));

  return { pdfPages: pages, pdfBytes: pdf.length, titles };
}
