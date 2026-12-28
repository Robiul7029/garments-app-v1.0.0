// QA-only: prove the fix is what changed the pagination. Same page, same markup, printed
// TWICE in one run — once with the current CSS and once with the `page-break-after: always`
// declarations stripped out, which is the pre-fix state as described in the diagnosis.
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
        <p class="attendance-print-meta">${name} — December 2026 · Employee ID: EMP-0${n}</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Date</th><th>Dept</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
        <tbody>${Array.from({ length: 31 }, (_, d) => `<tr><td>2026-12-${String(d + 1).padStart(2, '0')}</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`).join('')}</tbody>
      </table>
      <p class="attendance-print-foot">Printed from Smart Attendance · Signature: ______________</p>
    </div>`;

  const body = `<section class="attendance-print-sheet">${worker(1, 'Md Olil')}${worker(2, 'Md Saddam')}${worker(3, 'Md Rasel')}</section>`;

  async function printWith(styleCss) {
    await page.setContent(`<!doctype html><html><head><style>${styleCss}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const pdfPages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    return pdfPages;
  }

  const withFix = await printWith(css);
  // Strip every block-level page break — the state before the fix.
  const broken = css
    .replace(/page-break-after:\s*always;/g, '')
    .replace(/break-after:\s*page;/g, '');
  const withoutFix = await printWith(broken);

  return {
    '3 workers, WITH fix  (pdf pages)': withFix,
    '3 workers, WITHOUT fix (pdf pages)': withoutFix,
  };
}
