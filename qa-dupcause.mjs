// QA-only: isolate WHAT causes the second copy of a worker's sheet on page 2.
//
// Your printout showed the same report twice. The last round's scoping prints one sheet
// when the scope flag is present, so this measures the cases where it is not — and, more
// importantly, whether anything OTHER than the flag can still print a duplicate.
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

  const workerBlock = (scope) => `
      <div class="attendance-print-block" data-print-scope="${scope}">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Robiul Islam — November 2026 · Employee ID: EMP-001</p>
          <p class="attendance-print-summary">Present: 0 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 30 · Total OT Hours: 0</p>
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

  // Case A: what the app holds TODAY — one dialog sheet, one bulk sheet, + the flag.
  const caseA = `<div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${workerBlock('worker-EMP-001')}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div>`;

  // Case B: the same page with the SAME worker opened twice — which is what a second
  // "View Days" click leaves behind if two dialogs are ever mounted together.
  const caseB = `<div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${workerBlock('worker-EMP-001')}</section>
      </section></div>
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${workerBlock('worker-EMP-001')}</section>
      </section></div>
    </div></div>`;

  // Case C: the flag missing entirely — the pre-fix state.
  const caseC = caseA;

  const print = async (label, body, flag) => {
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body class="${flag}">${body}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    writeFileSync(`qa-case-${label}.pdf`, pdf);
    const titles = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-sheet')]
      .filter((el) => getComputedStyle(el).display !== 'none')
      .reduce((n, el) => n + el.querySelectorAll('.attendance-print-title').length, 0));
    return {
      pages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length,
      printedReportTitles: titles,
    };
  };

  return {
    'A: one dialog + bulk, flag on': await print('a', caseA, 'print-single-worker'),
    'B: same worker opened twice, flag on': await print('b', caseB, 'print-single-worker'),
    'C: no flag (pre-fix)': await print('c', caseC, ''),
  };
}
