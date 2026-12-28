// QA-only: recreate the page a user prints from and dump the resulting PDF, so the pages
// can be looked at instead of guessed at.
//
// Two jobs:
//   "worker"  — one worker's report sheet (as the detail dialog mounts it) PLUS the module's
//               batch summary sheet, both in the document, printed with the new scoping flag.
//   "full"    — a deliberately tall worker sheet, to expose blank / spill pages.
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

  const dayRow = (d) => `<tr><td>2026-11-${String(d).padStart(2, '0')}</td><td>-</td><td>-</td><td>-</td><td>No Entry</td><td></td><td></td></tr>`;

  const workerSheet = (name, id, days) => `
    <section class="attendance-print-sheet">
      <div class="attendance-print-block" data-print-scope="worker-${id}">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">${name} — November 2026 · Employee ID: ${id}</p>
          <p class="attendance-print-summary">Present: 0 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 30 · Total OT Hours: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>${Array.from({ length: days }, (_, i) => dayRow(i + 1)).join('')}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance · Signature: ______________________</p>
      </div>
    </section>`;

  const bulkSheet = `
    <section class="attendance-print-sheet attendance-print-bulk">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
        <p class="attendance-print-meta">December 2026 · 51 workers</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr></thead>
        <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td><td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('')}</tbody>
      </table>
    </section>`;

  async function render(bodyClass, inner, file) {
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body class="${bodyClass}">${inner}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(250);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    writeFileSync(file, pdf);
    return (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  }

  // What a worker's Print does today: the dialog's sheet AND the module's batch sheet are
  // both in the document, exactly as the live page has them.
  const workerJob = await render(
    'print-single-worker',
    `<div class="app-content"><div class="module">${workerSheet('Md Olil', 'EMP-043', 30)}${bulkSheet}</div></div>`,
    'qa-inspect-worker.pdf',
  );

  // A deliberately over-long single sheet: 60 day rows cannot fit one A4 page, so this says
  // what happens at the page boundary — does it spill, and does it spill *continuously*?
  const longJob = await render(
    'print-single-worker',
    `<div class="app-content">${workerSheet('Long Month (60 rows)', 'EMP-099', 60)}</div>`,
    'qa-inspect-long.pdf',
  );

  // An EMPTY month: no records at all. This is the "blank page" case.
  const emptyJob = await render(
    'print-single-worker',
    `<div class="app-content">${workerSheet('Md Zakirul Islam', 'EMP-004', 0)}</div>`,
    'qa-inspect-empty.pdf',
  );

  return { workerJobPages: workerJob, longJobPages: longJob, emptyJobPages: emptyJob };
}
