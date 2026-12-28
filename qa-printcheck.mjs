// QA-only: paint a page built from the app's OWN components and print stylesheet, then
// measure the print layout. No auth and no Firestore — the harness only has to put the
// app's markup and CSS into a browser, so the page itself writes it in one go and then
// reports what Chromium decided to do with it.
export default async function run(page, ui) {
  await page.goto('http://localhost:5212/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  // Pull the app's real stylesheet SOURCE (dev mode injects it as an inline <style>), so
  // the harness paints with the shipped CSS rather than a copy of it.
  const result = await page.evaluate(async () => {
    const styleLinks = [];
    for (const el of document.querySelectorAll('style')) {
      const text = el.textContent || '';
      if (text.includes('.attendance-print-sheet')) styleLinks.push(text);
    }
    for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
      if (!l.href.includes('index.css')) continue;
      const css = await fetch(l.href).then((r) => r.text()).catch(() => '');
      if (css.includes('.attendance-print-sheet')) styleLinks.push(css);
    }

    // The markup the SmartAttendance dialog emits for ONE worker, repeated three times —
    // three different people, so if the page break is missing they will be visibly stacked.
    const worker = (n, name) => `
      <div class="attendance-print-block">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">${name} — December 2026 · Employee ID: EMP-0${n} · Sewing</p>
          <p class="attendance-print-summary">Present: 20 · Late: 2 · Absent: 1 · Leave: 0 · No Entry: 7 · Total OT Hours: 4.5</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>
            ${Array.from({ length: 31 }, (_, d) => `<tr><td>2026-12-${String(d + 1).padStart(2, '0')}</td><td>Sewing</td><td>08:00</td><td>18:30</td><td>Present</td><td>0</td><td>0.00</td></tr>`).join('')}
          </tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01/11/2026 · Signature: ______________________</p>
      </div>`;

    const bulkRows = Array.from({ length: 51 }, (_, i) => `
      <tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td>
      <td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('');

    const html = `<!doctype html><html><head><meta charset="utf-8">
      ${styleLinks.map((css) => `<style>${css}</style>`).join('')}
      </head><body>
      <section class="attendance-print-sheet" id="single">${worker(1, 'Md Olil')}${worker(2, 'Md Saddam')}${worker(3, 'Md Rasel')}</section>
      <section class="attendance-print-sheet attendance-print-bulk" id="bulk">
        <div class="attendance-print-head"><h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
        <p class="attendance-print-meta">December 2026 · 51 workers</p></div>
        <table class="attendance-print-table">
          <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr></thead>
          <tbody>${bulkRows}</tbody>
          <tfoot><tr><td colspan="4">Total — 51 workers</td><td>1122</td><td>1020</td><td>51</td><td>51</td><td>0</td><td>229.50</td></tr></tfoot>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance on 01/11/2026</p>
      </section>
      </body></html>`;

    return { styleLinks: styleLinks.map((css) => `${css.length} bytes`), html };
  });

  await page.setContent(result.html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const measurements = await page.evaluate(() => {
    const read = (id, sel) => {
      const sheet = document.getElementById(id);
      const box = sheet.getBoundingClientRect();
      const blocks = [...sheet.querySelectorAll(sel)];
      return {
        sheetHeight: Math.round(box.height),
        blocks: blocks.map((b) => {
          const r = b.getBoundingClientRect();
          const cs = getComputedStyle(b);
          return {
            top: Math.round(r.top - box.top),
            height: Math.round(r.height),
            breakAfter: cs.breakAfter,
            pageBreakAfter: cs.pageBreakAfter,
            head: b.querySelector('.attendance-print-meta')?.textContent?.slice(0, 40)
              || b.querySelector('.attendance-print-title')?.textContent,
          };
        }),
      };
    };
    return {
      single: read('single', '.attendance-print-block'),
      bulk: read('bulk', '.attendance-print-block'),
    };
  });

  // And a real PDF, so the pagination is a fact about the file rather than an inference.
  const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  const text = pdf.toString('latin1');
  const pageCount = (text.match(/\/Type\s*\/Page[^s]/g) || []).length;
  return { stylesheets: result.styleLinks, measurements, pdfPages: pageCount, pdfBytes: pdf.length };
}
