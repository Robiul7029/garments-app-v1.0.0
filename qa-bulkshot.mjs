// QA-only: a picture of the batch summary job, so the landscape layout and the repeated
// Total row can be looked at rather than inferred from page counts.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5212/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  const css = await page.evaluate(async () => {
    for (const el of document.querySelectorAll('style')) {
      const text = el.textContent || '';
      if (text.includes('.attendance-print-sheet')) return text;
    }
    return '';
  });

  const body = `
    <div class="app-content">
      <section class="attendance-print-sheet">SHOULD NOT PRINT</section>
      <section class="attendance-print-sheet attendance-print-bulk">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
          <p class="attendance-print-meta">December 2026 · 51 workers</p>
          <p class="attendance-print-summary">Working Days: 1122 · Present: 1020 · Absent: 51 · Late: 51 · Leave: 0 · Total Overtime: 229.50 hours</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr></thead>
          <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td><td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="4">Total — 51 workers</td><td>1122</td><td>1020</td><td>51</td><td>51</td><td>0</td><td>229.50</td></tr></tfoot>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance · Prepared by: ______ · Approved by: ______</p>
      </section>
    </div>`;

  await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body class="print-bulk-report">${body}</body></html>`, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 1123, height: 794 });
  await page.waitForTimeout(250);
  writeFileSync('qa-print-bulk-fixed.png', await page.screenshot({ fullPage: true }));
  return { file: 'qa-print-bulk-fixed.png' };
}
