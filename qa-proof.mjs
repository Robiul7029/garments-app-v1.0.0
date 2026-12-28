// QA-only: the definitive visual proof.
//
// Earlier screenshots disagreed with the measurements. The cause was the viewport: the
// print sheet is `position: absolute` against the page, so a viewport SHORTER than the
// document made Chrome's fullPage stitch paint the same absolute content twice — a capture
// artefact, not a layout bug. This sets the viewport to the document's real height first
// (from scrollHeight, never a guess) and never asks for fullPage stitching.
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
          <p class="attendance-print-summary">Present: 0 · No Entry: 30</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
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
      <div class="attendance-modal-backdrop"><section class="attendance-modal">
        <section class="attendance-print-sheet">${block}</section>
      </section></div>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const metrics = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    bodyHeight: document.body.scrollHeight,
    displayedSheets: [...document.querySelectorAll('.attendance-print-sheet')]
      .filter((el) => getComputedStyle(el).display !== 'none').length,
  }));

  await page.setViewportSize({ width: 820, height: metrics.scrollHeight + 40 });
  await page.waitForTimeout(200);
  // NO fullPage: the viewport already covers the document, so nothing is stitched.
  writeFileSync('qa-proof.png', await page.screenshot({ fullPage: false }));

  return metrics;
}
