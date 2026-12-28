// QA-only: build the page from the REAL structure in src/App.jsx and SmartAttendance.jsx.
//
//   body > #root > .app-shell
//     Header
//     PendingApprovalBanner
//     .app-body
//       Sidebar
//       main.app-content
//         div.module.smart-attendance-page
//           .module-header, form.entry-form, .attendance-accordion
//           .attendance-modal-backdrop > section.attendance-modal
//             .attendance-modal-header, .attendance-detail-controls
//             section.attendance-print-sheet[data-print-active]
//             .table-wrap.attendance-detail-table
//           section.attendance-print-sheet.attendance-print-bulk
//
// This is the shape the CSS must work against. Every earlier fixture got a class name wrong
// (`.app-main` instead of `.app-body`/`.app-content`), which is why the bugs never showed.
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

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>real-structure</title><style>${css}</style></head>
  <body class="print-single-worker">
    <div id="root">
      <div class="app-shell">
        <header class="app-header"><h1>ART BOUTIQUE SRL</h1></header>
        <div class="pending-approval-banner">banner</div>
        <div class="app-body">
          <aside class="sidebar"><nav>Dashboard</nav><nav>Smart Attendance</nav></aside>
          <main class="app-content">
            <div class="module smart-attendance-page">
              <div class="module-header"><h2>Smart Attendance</h2><p class="hint">Daily entry</p></div>
              <form class="entry-form"><label>Worker</label><label>Department</label></form>
              <div class="attendance-accordion"><button class="attendance-accordion-title">Monthly Summary</button>
                <div class="attendance-summary-actions">actions</div>
                <div class="table-wrap attendance-scroll-area">summary table</div>
              </div>

              <div class="attendance-modal-backdrop">
                <section class="attendance-modal">
                  <div class="attendance-modal-header"><h2>Md Mostakim Hosen</h2></div>
                  <div class="attendance-detail-controls"><div class="attendance-detail-tabs">tabs</div></div>
                  <section class="attendance-print-sheet" data-print-active="true">${block}</section>
                  <div class="table-wrap attendance-detail-table">screen rows</div>
                </section>
              </div>

              <section class="attendance-print-sheet attendance-print-bulk">
                <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
              </section>
            </div>
          </main>
        </div>
      </div>
    </div>
  </body></html>`;

  writeFileSync('dist/qa-real-structure.html', html);
  await page.goto('http://localhost:5214/qa-real-structure.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const geo = await page.evaluate(() => {
    const R = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return { sel, top: Math.round(r.top + window.scrollY), height: Math.round(r.height), display: s.display };
    };
    return {
      docHeight: document.documentElement.scrollHeight,
      printable: Math.round(1123 - 2 * (14 * 96) / 25.4),
      paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length,
      visibleSheets: [...document.querySelectorAll('.attendance-print-sheet')].filter((e) => getComputedStyle(e).display !== 'none').length,
      boxes: ['.app-shell', '.app-body', '.app-content', '.module', '.module-header', '.entry-form',
        '.attendance-accordion', '.attendance-modal-backdrop', '.attendance-modal',
        '.attendance-print-sheet[data-print-active="true"]', '.attendance-print-block',
        '.attendance-print-foot', '.attendance-print-bulk'].map(R).filter(Boolean),
    };
  });

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-real-structure.pdf', pdf);
  const raw = pdf.toString('latin1');
  geo.pdfPages = Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]);
  geo.mediaBox = /\/MediaBox\s*\[([^\]]+)\]/.exec(raw)?.[1];

  writeFileSync('qa-real-structure.json', JSON.stringify(geo, null, 2));
  return geo;
}
