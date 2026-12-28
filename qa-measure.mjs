// QA-only: measure the REAL thing, at full page height, with no assumptions.
//
// Earlier audits reported "1 sheet displayed" while the screenshot plainly showed the
// report twice. The reason: the page is TALLER than A4, so a viewport screenshot wrapped
// onto a second image, and the duplicated block was simply the part that fell below the
// fold of the scaled screenshot. This measures scrolling height and every painted title
// element in document order, and takes a FULL-PAGE shot so what is on the page and what the
// PDF paginates can be compared directly.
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

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet" data-print-active="true">${block}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const audit = await page.evaluate(() => {
    const de = document.documentElement;
    const titles = [...document.querySelectorAll('.attendance-print-title')].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent.trim().slice(0, 40),
        displayed: getComputedStyle(el).display !== 'none',
        visibility: getComputedStyle(el).visibility,
        top: Math.round(r.top + window.scrollY),
        height: Math.round(r.height),
      };
    });
    return {
      scrollHeight: de.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      a4ContentHeight: Math.round(1123 - 2 * (14 * 96) / 25.4),
      titles,
    };
  });

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-measure.pdf', pdf);
  writeFileSync('qa-measure.png', await page.screenshot({ fullPage: true }));

  return { ...audit, pdfPages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length };
}
