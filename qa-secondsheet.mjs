// QA-only: reproduce the screenshot exactly.
//
// The user printed one worker's month. The A4 content box is ~1010px tall. A 30-day month
// ends near the bottom of that box, and the batch summary block (which is NOT a fixed-
// positioned sheet the way I first assumed) then begins right after it. Measure where each
// element starts, in print media, and how tall the page box is — that is the arithmetic
// behind "my sheet is finished, then another month starts at day 1".
export default async function run(page) {
  await page.goto('http://localhost:5212/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1500);

  const css = await page.evaluate(async () => {
    for (const el of document.querySelectorAll('style')) {
      const text = el.textContent || '';
      if (text.includes('.attendance-print-sheet')) return text;
    }
    return '';
  });

  const dayRow = (d) => `<tr><td>2026-11-0${d}</td><td>-</td><td>-</td><td>-</td><td>No Entry</td><td></td><td></td></tr>`;

  const body = `
  <div class="app-content"><div class="module">
    <section class="attendance-print-sheet">
      <div class="attendance-print-block" data-print-scope="worker-EMP-043">
        <div class="attendance-print-head">
          <h1 class="attendance-print-title">Smart Attendance — Monthly Report</h1>
          <p class="attendance-print-meta">Md Zakirul Islam — November 2026 · Employee ID: EMP-043</p>
          <p class="attendance-print-summary">Present: 0 · Late: 0 · Absent: 0 · Leave: 0 · No Entry: 30 · Total OT Hours: 0</p>
        </div>
        <table class="attendance-print-table">
          <thead><tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th></tr></thead>
          <tbody>${Array.from({ length: 30 }, (_, i) => dayRow(String(i + 1).padStart(2, '0'))).join('')}</tbody>
        </table>
        <p class="attendance-print-foot">Printed from Smart Attendance · Signature: ______</p>
      </div>
    </section>

    <section class="attendance-print-sheet attendance-print-bulk">
      <div class="attendance-print-head">
        <h1 class="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
        <p class="attendance-print-meta">December 2026 · 51 workers</p>
      </div>
      <table class="attendance-print-table">
        <thead><tr><th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th></tr></thead>
        <tbody>${Array.from({ length: 51 }, (_, i) => `<tr><td>${i + 1}</td><td>EMP-${String(i + 1).padStart(3, '0')}</td><td>Worker ${i + 1}</td><td>Sewing</td><td>22</td><td>20</td><td>1</td><td>1</td><td>0</td><td>4.50</td></tr>`).join('')}</tbody>
      </table>
    </section>
  </div></div>`;

  const measure = async (score) => {
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(200);
    if (score) await page.evaluate((text) => { const s = document.createElement('style'); s.textContent = text; document.head.appendChild(s); }, score);
    return page.evaluate(() => {
      const sheets = [...document.querySelectorAll('.attendance-print-sheet')];
      return {
        sheetsDisplayed: sheets.filter((el) => getComputedStyle(el).display !== 'none').length,
        sheetsOnScreen: sheets.filter((el) => el.getBoundingClientRect().height > 0)
          .map((el) => ({ bulk: el.classList.contains('attendance-print-bulk'), top: Math.round(el.getBoundingClientRect().top + window.scrollY), height: Math.round(el.getBoundingClientRect().height) })),
        // Where the second report's title physically sits, in CSS px from the top of the page.
        secondTitleTop: Math.round([...document.querySelectorAll('.attendance-print-title')][1]?.getBoundingClientRect().top + window.scrollY || 0),
        firstSheetBottom: Math.round(sheets[0].getBoundingClientRect().bottom + window.scrollY),
        contentBoxHeight: Math.round((11.69 * 96) - (2 * 14 * 96 / 25.4)),
      };
    });
  };

  return {
    'before the fix (no body flag)': await measure(''),
    'after the fix (.print-single-worker)': await measure('.attendance-print-sheet{display:none!important} .attendance-print-sheet:not(.attendance-print-bulk){display:block!important}'),
  };
}
