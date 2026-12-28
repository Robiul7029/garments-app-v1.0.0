export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1000);

  const reading = () => page.evaluate(() => {
    const main = [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')].map((c) => ({
      label: c.querySelector('span')?.innerText.trim().replace(/\s*\(.*\)\s*/g, ' ').trim(),
      value: c.querySelector('input')?.value,
      locked: !!c.querySelector('input')?.disabled,
    }));
    const cards = [...document.querySelectorAll('.qc-color-data')].map((card) => ({
      color: card.querySelector('.qc-color-data-name')?.innerText.trim(),
      fields: [...card.querySelectorAll('.qc-cell')].map((c) => ({
        label: c.querySelector('span')?.innerText.trim().replace(/\s*\(.*\)\s*/g, ' ').trim(),
        value: c.querySelector('input')?.value,
        locked: !!c.querySelector('input')?.disabled,
      })),
    }));
    return { main, cards };
  });

  // Type 500 into the main Total Check Quantity.
  const qty = page.locator('input[aria-label="Total check quantity"]');
  await qty.click();
  await qty.fill('500');
  await page.waitForTimeout(500);
  const afterQty = await reading();

  // Then faults on the first colour: alter 15, defect 9, rework 5 (= 29 faults)
  const card = page.locator('.qc-color-data').first();
  await card.locator('input[aria-label*="alter pieces"]').fill('15');
  await card.locator('input[aria-label*="defect or reject"]').fill('9');
  await card.locator('input[aria-label*="rework or re-check"]').fill('5');
  await page.waitForTimeout(700);
  const afterFaults = await reading();

  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-qty.png', clip: { x: form.x, y: form.y, width: form.width, height: 780 } });
  return { afterQty, afterFaults };
}
