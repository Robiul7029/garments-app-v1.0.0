export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  // 1. blank check type: colour box must be absent
  const blank = await page.evaluate(() => ({
    present: !!document.querySelector('.qc-color-block'),
    hint: document.querySelector('.qc-empty-hint')?.innerText || null,
  }));
  // 2. pick a check type: box must appear in the marked cell
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);
  const hours = await page.locator('.hourly-day-fixed').first().boundingBox();
  const color = await page.locator('.qc-color-block').first().boundingBox();
  await page.screenshot({
    path: 'qa-tight-header.png',
    clip: {
      x: Math.max(0, hours.x - 12),
      y: Math.max(0, hours.y - 70),
      width: Math.min(1200, color.x + color.width - hours.x + 24),
      height: color.height + 130,
    },
  });
  return {
    blank,
    hours: { x: Math.round(hours.x), y: Math.round(hours.y), w: Math.round(hours.width) },
    color: { x: Math.round(color.x), y: Math.round(color.y), w: Math.round(color.width) },
    sameRow: Math.abs(hours.y - color.y) < 6,
  };
}
