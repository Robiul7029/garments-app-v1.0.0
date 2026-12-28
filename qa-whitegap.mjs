// QA-only: on the live page, measure exactly where the paper ends vs. where the report ends.
// The dialog's preview shows a strip of white below the signature line, so the sheet's own
// height and its position are compared against the A4 content box.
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
    const foot = sheet.querySelector('.attendance-print-foot');
    const MARGIN = 14 * 96 / 25.4;
    const printable = 1122.5 - 2 * MARGIN;
    const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
    return {
      printable: Math.round(printable),
      sheet: r(sheet),
      block: r(block),
      table: r(table),
      foot: r(foot),
      gapSheetToBlock: Math.round(block.getBoundingClientRect().top - sheet.getBoundingClientRect().top),
      whiteBelowFoot: Math.round(printable - (foot.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top)),
      sheetHeightCss: getComputedStyle(sheet).height,
      blockFlex: getComputedStyle(block).flex,
      tableFlex: getComputedStyle(table).flex,
    };
  });
}
