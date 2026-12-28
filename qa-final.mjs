export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  const header = await page.locator('.hourly-header-grid').first().boundingBox();
  await page.screenshot({
    path: 'qa-final-header.png',
    clip: { x: header.x - 8, y: header.y - 8, width: header.width + 16, height: header.height + 20 },
  });
  const multi = await page.locator('.qc-multi-grid').first().boundingBox();
  await page.screenshot({
    path: 'qa-final-multi.png',
    clip: { x: multi.x - 8, y: multi.y - 8, width: multi.width + 16, height: multi.height + 16 },
  });

  return page.evaluate(() => {
    const label = [...document.querySelectorAll('.hourly-form span')]
      .filter((s) => s.textContent.trim().startsWith('Color'));
    return {
      colorLabels: label.map((s) => ({ text: s.textContent.trim(), where: s.closest('.hourly-header-grid') ? 'header' : s.closest('.qc-multi-grid') ? 'multi-grid' : 'other' })),
      required: label.map((s) => !!s.querySelector('.req-star')),
      perColorCards: document.querySelectorAll('.qc-color-data').length,
      addColourButton: !!document.querySelector('.qc-color-add'),
    };
  });
}
