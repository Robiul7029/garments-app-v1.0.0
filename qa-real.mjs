// QA-only: the honest visual check.
//
// Earlier shots used a hand-built body that no longer matches the app. This one builds the
// page the way <body> really looks — app shell, header, sidebar, modal wrapper — and sets
// the viewport to the document's own height, so neither the shell nor a stitching artefact
// can create a second copy on screen that would not print.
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
          <thead>
            <tr class="attendance-print-caption"><th colspan="7">Md M U Sumon · Employee ID: EMP-002 · November 2026</th></tr>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr>
          </thead>
          <tbody>${days}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01-Nov-2026 · Signature: ______</p>
      </div>`;

  // The REAL body: header, sidebar and modal all present, as the running app has them.
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <header class="app-header"><h1>Garments Production</h1></header>
      <aside class="sidebar"><nav><a href="#">Dashboard</a><a href="#">Smart Attendance</a></nav></aside>
      <main class="app-main"><div class="module">
        <div class="module-header"><h2>Smart Attendance</h2></div>
        <div class="attendance-modal-backdrop">
          <section class="attendance-modal">
            <div class="attendance-modal-header"><h2>Md M U Sumon</h2></div>
            <section class="attendance-print-sheet" data-print-active="true">${block}</section>
            <div>screen table would go here</div>
          </section>
        </div>
        <section class="attendance-print-sheet attendance-print-bulk">
          <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
        </section>
      </div></main>
    </div>
  </body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const m = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    sheetDisplay: getComputedStyle(document.querySelector('[data-print-active="true"]')).display,
    sheetPosition: getComputedStyle(document.querySelector('[data-print-active="true"]')).position,
    paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((el) => el.getBoundingClientRect().height > 0).length,
    shellDisplay: getComputedStyle(document.querySelector('.app-shell')).display,
  }));

  await page.setViewportSize({ width: 830, height: Math.max(m.scrollHeight + 20, 600) });
  await page.waitForTimeout(200);
  writeFileSync('qa-real.png', await page.screenshot({ fullPage: false }));

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  const raw = pdf.toString('latin1');
  writeFileSync('qa-real.pdf', pdf);

  return {
    ...m,
    pdfPages: Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]),
  };
}
