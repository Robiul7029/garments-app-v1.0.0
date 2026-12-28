// QA-only: print a FULL 31-day month as the app builds it, and report what each page
// actually contains — the check that matters is page 2's first row, which must continue the
// month (e.g. 24-Nov) and must NOT restart at 01-Nov with a repeated title.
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

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head>
  <body class="print-single-worker">
    <div class="app-content"><div class="module">
      <section class="attendance-print-sheet" data-print-active="true">${block}</section>
      <section class="attendance-print-sheet attendance-print-bulk">
        <table class="attendance-print-table"><thead><tr><th>Sl No</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>
      </section>
    </div></div></body></html>`;

  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-month.pdf', pdf);

  // Where each DATE and each TITLE sits in the paginated layout.
  const layout = await page.evaluate(() => {
    const A4 = (1123 - 2 * (14 * 96) / 25.4);
    const items = [...document.querySelectorAll('.attendance-print-title, .attendance-print-meta, .attendance-print-caption, .attendance-print-table tbody td:first-child')]
      .map((el) => {
        const r = el.getBoundingClientRect();
        const top = r.top + window.scrollY;
        return {
          kind: el.className || el.tagName,
          text: el.textContent.trim().slice(0, 34),
          top: Math.round(top),
          page: Math.floor(top / A4) + 1,
        };
      });
    return { titles: items.filter((i) => i.kind.includes('title')), dates: items.filter((i) => /\d{2}-Nov/.test(i.text)) };
  });

  const pageCount = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  const byPage = {};
  for (const d of layout.dates) {
    byPage[d.page] = byPage[d.page] || { first: d.text, last: d.text, count: 0 };
    byPage[d.page].last = d.text;
    byPage[d.page].count += 1;
  }

  return {
    pdfPages: pageCount,
    titleCount: layout.titles.length,
    titles: layout.titles.map((t) => `p${t.page}: ${t.text}`),
    pages: byPage,
  };
}
