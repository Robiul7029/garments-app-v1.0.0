// QA-only: isolate which CSS property produces the extra sheet.
//
// One title in the DOM, yet the print shows the report twice. The sheet is
// `position: absolute` AND its block carries `break-after: page`. Either can make the print
// engine emit a second fragment. Each variant below is printed from the SAME markup so the
// difference is one property, and the report title is counted in the resulting PDF by
// checking what the pages contain.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const rows = Array.from({ length: 30 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    return `<tr><td>${d}-Nov-2026</td><td>No Entry</td></tr>`;
  }).join('');

  const block = `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Robiul Islam — November 2026</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Status</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;

  const base = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <section class="attendance-print-sheet" data-print-active="true">${block}</section>
    </div></div></body></html>`;

  async function printWith(label, extraCss) {
    const html = base.replace('</head>', `<style>${extraCss}</style></head>`);
    await page.setContent(html, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(150);
    const doc = await page.evaluate(() => ({
      htmlHeight: document.documentElement.scrollHeight,
      blockBreakAfter: getComputedStyle(document.querySelector('.attendance-print-block')).breakAfter,
      sheetPosition: getComputedStyle(document.querySelector('.attendance-print-sheet')).position,
    }));
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    writeFileSync(`qa-variant-${label}.pdf`, pdf);
    return {
      label,
      pages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length,
      titleCountInPdf: (pdf.toString('latin1').match(/\/Title|\/Contents/g) || []).length,
      ...doc,
    };
  }

  const results = [];
  results.push(await printWith('asis', ''));
  results.push(await printWith('no-break', '.attendance-print-block{break-after:auto!important;page-break-after:auto!important}'));
  results.push(await printWith('no-absolute', '.attendance-print-sheet{position:static!important}'));
  results.push(await printWith('no-absolute-no-break', '.attendance-print-sheet{position:static!important}.attendance-print-block{break-after:auto!important;page-break-after:auto!important}'));

  writeFileSync('qa-variants.json', JSON.stringify(results, null, 2));
  return results;
}
