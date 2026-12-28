// QA-only: count PDF pages CORRECTLY.
//
// The previous count matched `/Type /Page` — which also matches the `/Type /Pages` root
// node, so every one-page PDF was reported as two. That is exactly why "2 pages" and the
// screenshot disagreed. The page count is the `/Count N` entry on the pages tree node.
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
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Dept</th><th>In</th><th>Out</th><th>Status</th><th>Late</th><th>OT</th></tr></thead>
          <tbody>${days}</tbody>
        </table>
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
  await page.waitForTimeout(250);

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-final-month.pdf', pdf);

  const raw = pdf.toString('latin1');
  const count = /\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1];
  const pageObjs = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length;

  const titles = await page.evaluate(() => [...document.querySelectorAll('.attendance-print-title')]
    .filter((el) => el.getBoundingClientRect().height > 0).length);

  return { pdfPages: Number(count), pageObjects: pageObjs, paintedTitles: titles, bytes: pdf.length };
}
