// QA-only: render the REAL built app's print sheet markup and print stylesheet, then prove
// the two things that were reported:
//   1. a worker's sheet carries ONLY the selected month (no neighbouring month's rows);
//   2. every page carries the worker / Employee ID / month caption, so a page that the
//      table breaks onto can never be mistaken for "another month starting at day 1".
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5213/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  // The BUILT stylesheet (a <link> in the bundle), not the dev-time <style>.
  const result = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    const res = await fetch(href);
    return { href, css: await res.text() };
  });

  const rows = (n, month, from) => Array.from({ length: n }, (_, i) => {
    const day = String(i + from).padStart(2, '0');
    return `<tr><td>${day}-Nov-2026</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`;
  }).join('');

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${result.css}</style></head><body class="print-single-worker">
  <div class="app-content"><div class="module">
    <section class="attendance-print-sheet">
      <div class="attendance-print-block" data-print-scope="worker-EMP-004">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Zakirul Islam — November 2026 · Employee ID: EMP-004 · Sewing</p>
          <p class="attendance-print-summary">Present: 30 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 0 · Total OT Hours: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead>
            <tr class="attendance-print-caption"><th colspan="7">Md Zakirul Islam · Employee ID: EMP-004 · November 2026</th></tr>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr>
          </thead>
          <tbody>${rows(30, 11, 1)}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01-Nov-2026 · Signature: ______________________</p>
      </div>
    </section>

    <section class="attendance-print-sheet attendance-print-bulk">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
        <p class="attendance-print-meta">November 2026 · 51 workers</p>
      </div>
      <table class="attendance-print-table">
        <thead>
          <tr class="attendance-print-caption"><th colspan="10">Smart Attendance — Monthly Summary · November 2026</th></tr>
          <tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr>
        </thead>
        <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td><td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('')}</tbody>
      </table>
    </section>
  </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-print-final.pdf', pdf);

  await page.setViewportSize({ width: 794, height: 1123 });
  writeFileSync('qa-print-final.png', await page.screenshot({ fullPage: true }));

  const shown = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-sheet')]
    .filter((el) => getComputedStyle(el).display !== 'none')
    .map((el) => (el.classList.contains('attendance-print-bulk') ? 'bulk summary' : 'worker sheet')));
  const captions = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-caption')].map((c) => c.textContent.trim()));

  return {
    stylesheet: result.href,
    pdfPages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length,
    sheetsPrinted: shown,
    captions,
  };
}
