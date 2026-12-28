// QA-only: how much of the A4 page does the report actually use?
// Prints the sheet's own geometry against the printable area so the filler can be sized.
export default async function run(page) {
  await page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(400);

  return page.evaluate(() => {
    const sheet = document.querySelector('[data-print-active="true"]');
    const block = sheet.querySelector('.attendance-print-block');
    const table = sheet.querySelector('.attendance-print-table');
    const rows = [...sheet.querySelectorAll('tbody tr')];
    const A4W = 793.7, A4H = 1122.5, MARGIN = 14 * 96 / 25.4;
    const printableH = A4H - 2 * MARGIN;
    const printableW = A4W - 2 * MARGIN;
    const bodyRow = rows[0]?.getBoundingClientRect();
    return {
      printableW: Math.round(printableW),
      printableH: Math.round(printableH),
      sheetW: Math.round(sheet.getBoundingClientRect().width),
      contentH: Math.round(block.getBoundingClientRect().height),
      tableH: Math.round(table.getBoundingClientRect().height),
      bodyRowH: bodyRow ? Math.round(bodyRow.height) : null,
      rowCount: rows.length,
      unusedPx: Math.round(printableH - block.getBoundingClientRect().height),
      unusedPct: Math.round(((printableH - block.getBoundingClientRect().height) / printableH) * 100),
      fontSize: getComputedStyle(rows[0]).fontSize,
      headFont: getComputedStyle(sheet.querySelector('.attendance-print-title')).fontSize,
    };
  });
}
