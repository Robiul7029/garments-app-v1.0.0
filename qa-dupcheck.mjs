// QA-only: reproduce the user's printout EXACTLY as the app builds it, then look at the PDF.
//
// The app's page holds two print sheets at once:
//   * the worker's sheet, inside the View Days dialog's `.attendance-modal-backdrop`;
//   * the module's batch summary sheet.
// Every other piece of chrome on the page (sidebar, module shell) is still there too.
// The job below paints that structure with the BUILT stylesheet and prints it with the
// single-worker scope, which is what the Print button does.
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

  const workerSheet = `
    <section class="attendance-print-sheet" aria-hidden="true">
      <div class="attendance-print-block" data-print-scope="worker-EMP-001">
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
      </div>
    </section>`;

  const bulkSheet = `
    <section class="attendance-print-sheet attendance-print-bulk" aria-hidden="true">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
        <p class="attendance-print-meta">November 2026 · 51 workers</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th></tr></thead>
        <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td></tr>`).join('')}</tbody>
      </table>
    </section>`;

  // The real page shape: app shell, then the dialog (backdrop > modal > sheet), then the module.
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="sidebar">Sidebar that must not print</div>
    <div class="app-content">
      <div class="module smart-attendance-page">
        <div class="module-header"><h2>Smart Attendance</h2></div>
        <div class="attendance-modal-backdrop">
          <section class="attendance-modal">
            <div class="attendance-modal-header"><h2>Md Robiul Islam</h2></div>
            ${workerSheet}
          </section>
        </div>
        ${bulkSheet}
      </div>
    </div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-dup-before.pdf', pdf);

  // What physically printed, page by page: the visible sheet elements and where they start.
  const audit = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.attendance-print-sheet')];
    return sheets.map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        bulk: el.classList.contains('attendance-print-bulk'),
        display: cs.display,
        position: cs.position,
        top: Math.round(r.top + window.scrollY),
        height: Math.round(r.height),
        titles: el.querySelectorAll('.attendance-print-title').length,
      };
    });
  });

  return { pdfPages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, sheets: audit };
}
