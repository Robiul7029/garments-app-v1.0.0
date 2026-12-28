export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1000);
  const grid = await page.locator('.hourly-header-grid').first().boundingBox();
  await page.screenshot({
    path: 'qa-crop-header.png',
    clip: { x: grid.x - 10, y: grid.y - 10, width: grid.width + 20, height: grid.height + 30 },
  });
  // also the multi-grid row, to prove no Color there
  const multi = await page.locator('.qc-multi-grid').first().boundingBox();
  await page.screenshot({
    path: 'qa-crop-multi.png',
    clip: { x: multi.x - 10, y: multi.y - 10, width: multi.width + 20, height: multi.height + 20 },
  });
  return { grid, multi };
}
