export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  // Select two colours through the real multi-select.
  await page.locator('.qc-color-block button.ss-control').first().click();
  await page.waitForTimeout(400);
  const boxes = page.locator('.qc-color-block .ss-option input[type=checkbox]');
  const n = await boxes.count();
  if (n > 0) await boxes.nth(0).click();
  if (n > 1) await boxes.nth(1).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  const html = await page.evaluate(() => {
    const module = document.querySelector('.module');
    const form = document.querySelector('form.hourly-form');
    // Keep the whole module: header bar, entry form and the day's sections.
    return (module || form).outerHTML;
  });
  return { length: html.length, html };
}
