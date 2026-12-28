// QA-only: is the trailing page real content, or a blank sheet? Measures the sheet's height
// against the printable area, and dumps what sits on page 2.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const days = Array.from({ length: 31 }, (_, i) => {
    const d = String(i + 1).padStart(2, '0');
    return `<tr><td>${d}-Nov-2026</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`;
  }).join('');

  const block = `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md M U Sumon — November 2026 · Employee ID: EMP-002 · Sewing</p>
          <p class="attendance-print-summary">Present: 31 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 0 · Total OT Hours: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>${days}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01-Nov-2026 · Signature: ______</p>
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker"><div class="app-content"><div class="module">
    <section class="attendance-print-sheet" data-print-active="true">${block}</section>
    <section class="attendance-print-sheet attendance-print-bulk">
      <table class="attendance-print-table"><thead><tr><th>Sl</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
    </section>
  </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const metrics = await page.evaluate(() => {
    const sheet = document.querySelector('[data-print-active="true"]');
    const r = sheet.getBoundingClientRect();
    const blockEl = sheet.querySelector('.attendance-print-block');
    const br = blockEl.getBoundingClientRect();
    return {
      sheetHeight: Math.round(r.height),
      blockHeight: Math.round(br.height),
      blockBreakAfter: getComputedStyle(blockEl).breakAfter,
      blockBreakInside: getComputedStyle(blockEl).breakInside,
      docHeight: document.documentElement.scrollHeight,
      printableA4Px: Math.round(1123 - 2 * (14 * 96) / 25.4),
    };
  });

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-month2.pdf', pdf);

  return { ...metrics, pdfPages: (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length };
}
