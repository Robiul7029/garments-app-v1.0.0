export default async function run(page) {
  const result = {};

  async function shot(orientation, width, height) {
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => document.body.classList.add('print-att-matrix'));
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(700);
    const metrics = await page.evaluate(() => {
      const table = document.querySelector('.att-matrix-print-table');
      // Any element whose content is wider than its own box is being clipped.
      const clipped = [];
      table.querySelectorAll('.att-print-name, .att-print-name span, .att-print-dept, .att-print-time, .att-print-late, .att-print-ot, .att-print-absent, td').forEach((el) => {
        if (el.scrollWidth > el.clientWidth + 1) {
          clipped.push({ cls: el.className || el.tagName, text: el.textContent.trim().slice(0, 22), scroll: el.scrollWidth, client: el.clientWidth });
        }
      });
      return {
        tableWidth: Math.round(table.getBoundingClientRect().width),
        pageWidth: window.innerWidth,
        overflowX: table.scrollWidth - table.clientWidth,
        clippedCount: clipped.length,
        clippedSample: clipped.slice(0, 6),
      };
    });
    await page.screenshot({ path: `qa-clip-${orientation}.png`, fullPage: false });
    await page.evaluate(() => document.body.classList.remove('print-att-matrix'));
    await page.emulateMedia({ media: 'screen' });
    return metrics;
  }

  result.landscape = await shot('landscape', 1200, 794);
  result.portrait = await shot('portrait', 794, 1123);
  return result;
}
