export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);
  return page.evaluate(() => {
    const grid = document.querySelector('.hourly-header-grid');
    const cb = document.querySelector('.qc-color-block');
    const hours = document.querySelector('.hourly-day-fixed');
    const gcs = getComputedStyle(grid);
    const ccs = cb ? getComputedStyle(cb) : null;
    const hcs = hours ? getComputedStyle(hours) : null;
    return {
      gridDisplay: gcs.display,
      gridTemplate: gcs.gridTemplateColumns,
      gridRect: (() => { const b = grid.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })(),
      colorBlockIsGridChild: cb?.parentElement === grid,
      colorBlockClass: cb?.className,
      colorBlock: ccs ? { col: ccs.gridColumnStart, row: ccs.gridRowStart, x: cb.getBoundingClientRect().x, y: cb.getBoundingClientRect().y } : null,
      hoursIsGridChild: hours?.parentElement === grid,
      hours: hcs ? { col: hcs.gridColumnStart, row: hcs.gridRowStart, x: hours.getBoundingClientRect().x, y: hours.getBoundingClientRect().y } : null,
    };
  });
}
