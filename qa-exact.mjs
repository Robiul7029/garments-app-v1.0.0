// QA-only: print the EXACT structure SmartAttendance.jsx renders.
//
//   div.module.smart-attendance-page
//     div.module-header
//     form.entry-form
//     div.attendance-accordion  (summary, tables…)
//     div.attendance-modal-backdrop            <- View Days dialog
//       section.attendance-modal                 <- TWO modals can be mounted
//         div.attendance-modal-header
//         div.attendance-detail-controls
//         section.attendance-print-sheet         <- the report
//         div.table-wrap.attendance-detail-table
//     section.attendance-print-sheet.attendance-print-bulk
//
// Anyone editing the print CSS is editing THIS shape, so the fixture has to match it.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1000);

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
          <p class="attendance-print-meta">Md Mostakim Hosen — November 2026 · Employee ID: EMP-001 · Sewing</p>
          <p class="attendance-print-summary">Present: 31 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 0 · Total OT Hours: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead>
            <tr class="attendance-print-caption"><th colspan="7">Md Mostakim Hosen · Employee ID: EMP-001 · November 2026</th></tr>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr>
          </thead>
          <tbody>${days}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 02-Nov-2026 · Signature: ______</p>
      </div>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>exact</title><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-shell">
      <aside class="sidebar">nav links</aside>
      <div class="app-main">
        <header class="app-header"><h1>Garments Production</h1></header>
        <div class="module smart-attendance-page">
          <div class="module-header"><h2>📅 Smart Attendance</h2><p class="hint">Daily entries</p></div>
          <form class="entry-form"><label>Worker</label><label>Department</label></form>
          <div class="attendance-accordion"><button>Monthly Summary</button></div>

          <div class="attendance-modal-backdrop">
            <section class="attendance-modal">
              <div class="attendance-modal-header"><h2>Md Mostakim Hosen</h2></div>
              <div class="attendance-detail-controls">tabs + month picker</div>
              <section class="attendance-print-sheet" data-print-active="true">${block}</section>
              <div class="table-wrap attendance-detail-table">screen rows</div>
            </section>
          </div>

          <section class="attendance-print-sheet attendance-print-bulk">
            <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
          </section>
        </div>
      </div>
    </div>
  </body></html>`;

  writeFileSync('dist/qa-exact.html', html);
  await page.goto('http://localhost:5214/qa-exact.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const geo = await page.evaluate(() => {
    const R = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return { sel, top: Math.round(r.top + window.scrollY), height: Math.round(r.height), display: s.display, position: s.position };
    };
    return {
      docHeight: document.documentElement.scrollHeight,
      printable: Math.round(1123 - 2 * (14 * 96) / 25.4),
      paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length,
      boxes: ['.module', '.module-header', '.entry-form', '.attendance-modal-backdrop',
        '.attendance-modal', '.attendance-print-sheet[data-print-active="true"]',
        '.attendance-print-block', '.attendance-print-foot'].map(R).filter(Boolean),
    };
  });

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-exact.pdf', pdf);
  const raw = pdf.toString('latin1');
  geo.pdfPages = Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]);
  geo.mediaBox = /\/MediaBox\s*\[([^\]]+)\]/.exec(raw)?.[1];

  writeFileSync('qa-exact.json', JSON.stringify(geo, null, 2));
  return geo;
}
