// QA-only: with the SHIPPED stylesheet, print the page twice — once flagged for a single
// worker and once for the batch summary — and report how many sheets survive each job.
// This is the bug the user saw: a printout carrying other reports' sheets.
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

  const worker = (n, name) => `
    <div class="attendance-print-block" data-print-scope="worker-${n}">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
        <p class="attendance-print-meta">${name} — December 2026 · Employee ID: EMP-0${n}</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Date</th><th>Dept</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
        <tbody>${Array.from({ length: 20 }, (_, d) => `<tr><td>2026-12-${String(d + 1).padStart(2, '0')}</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`).join('')}</tbody>
      </table>
      <p class="attendance-print-foot">Printed from Smart Attendance · Signature: ______________</p>
    </div>`;

  // The page as the app builds it: the detail dialog's sheet (one worker) AND the module's
  // batch summary sheet, both mounted at once.
  const body = `
    <div class="app-content">
      <section class="attendance-print-sheet">${worker(43, 'Md Olil')}</section>
      <section class="attendance-print-sheet attendance-print-bulk">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
          <p class="attendance-print-meta">December 2026 · 51 workers</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr></thead>
          <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td><td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="4">Total — 51 workers</td><td>1122</td><td>1020</td><td>51</td><td>51</td><td>0</td><td>229.50</td></tr></tfoot>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance</p>
      </section>
    </div>`;

  async function runJob(flag) {
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body class="${flag}">${body}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    const shown = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-sheet')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => (el.classList.contains('attendance-print-bulk') ? 'bulk summary' : 'worker sheet')));
    return { pages, sheetsPrinted: shown };
  }

  return {
    'Print All Report (print-bulk-report)': await runJob('print-bulk-report'),
    "one worker's Print (print-single-worker)": await runJob('print-single-worker'),
  };
}
