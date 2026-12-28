export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(900);
  return page.evaluate(() => {
    const grid = document.querySelector('.hourly-header-grid');
    const kids = [...grid.children].map((el) => {
      const cs = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      return {
        cls: el.className,
        col: cs.gridColumnStart + '/' + cs.gridColumnEnd,
        row: cs.gridRowStart + '/' + cs.gridRowEnd,
        x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width),
      };
    });
    const cb = document.querySelector('.qc-color-block');
    return {
      gridCols: getComputedStyle(grid).gridTemplateColumns,
      parentOfColorBlock: cb ? cb.parentElement.className : null,
      kids,
      colorBlockStyle: cb ? {
        col: getComputedStyle(cb).gridColumnStart,
        row: getComputedStyle(cb).gridRowStart,
      } : null,
    };
  });
}
