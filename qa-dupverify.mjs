// QA-only: the duplicate sheet, re-tested against the FIX.
//
// Case B is the one that reproduced the user's printout: the same worker's dialog mounted
// twice. With the mark on the single sheet being printed, only that element may display —
// so one month can never print as two identical pages.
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
          <thead>
            <tr class="attendance-print-caption"><th colspan="7">Md Robiul Islam · Employee ID: EMP-001 · November 2026</th></tr>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr>
          </thead>
          <tbody>${dayRows}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01-Nov-2026 · Signature: ______</p>
      </div>`;

  // TWO dialogs for the same worker, plus the batch sheet — the worst case.
  const html = `<!doctype html><html><head><style>${css}</style></head><body class="print-single-worker">
    <div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section id="the-one" class="attendance-print-sheet" data-print-active="true">${block}</section>
      </section></div>
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${block}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-dup-after.pdf', pdf);
  await page.setViewportSize({ width: 794, height: 1123 });
  writeFileSync('qa-dup-after.png', await page.screenshot({ fullPage: true }));

  const audit = await page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.attendance-print-sheet')];
    return {
      totalMounted: sheets.length,
      displayed: sheets.filter((el) => getComputedStyle(el).display !== 'none').length,
      titlesPrinted: sheets
        .filter((el) => getComputedStyle(el).display !== 'none')
        .reduce((n, el) => n + el.querySelectorAll('.attendance-print-title').length, 0),
    };
  });

  return {
    ...audit,
    pdfPages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length,
  };
}
