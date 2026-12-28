// QA-only: render ONE worker's 31-day sheet — with the fix and with the page-break rules
// stripped — and write a PNG of each. The numbers say the pagination changed; the pictures
// say what a reader would actually see on the second sheet.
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

  const worker = (n, name) => `
    <div class="attendance-print-block">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
        <p class="attendance-print-meta">${name} — December 2026 · Employee ID: EMP-0${n} · Sewing</p>
        <p class="attendance-print-summary">Present: 20 · Late: 2 · Absent: 1 · Leave: 0 · No Entry: 7 · Total OT Hours: 4.5</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
        <tbody>${Array.from({ length: 31 }, (_, d) => `<tr><td>2026-12-${String(d + 1).padStart(2, '0')}</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`).join('')}</tbody>
      </table>
      <p class="attendance-print-foot">Printed from Smart Attendance · Signature: ______________</p>
    </div>`;

  const body = `<section class="attendance-print-sheet">${worker(1, 'Md Olil')}${worker(2, 'Md Saddam')}${worker(3, 'Md Rasel')}</section>`;

  async function shot(styleCss, file) {
    await page.setContent(`<!doctype html><html><head><style>${styleCss}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    // Screenshot of the whole flow at page width, so the seams between workers are visible.
    await page.setViewportSize({ width: 794, height: 1123 });
    const png = await page.screenshot({ fullPage: true });
    writeFileSync(file, png);
    return pages;
  }

  const withFix = await shot(css, 'qa-print-with-fix.png');
  const broken = css.replace(/page-break-after:\s*always;/g, '').replace(/break-after:\s*page;/g, '');
  const withoutFix = await shot(broken, 'qa-print-without-fix.png');

  return {
    fixPages: withFix,
    noFixPages: withoutFix,
    files: ['qa-print-with-fix.png', 'qa-print-without-fix.png'],
  };
}
