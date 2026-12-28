export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1500 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1000);

  const reading = () => page.evaluate(() => {
    const main = [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')].map((c) => ({
      label: c.querySelector('span')?.innerText.replace(/\s*\(.*\)\s*/g, '').trim(),
      value: c.querySelector('input')?.value,
      locked: !!c.querySelector('input')?.disabled,
    }));
    const cards = [...document.querySelectorAll('.qc-color-data')].map((card) => ({
      color: card.querySelector('.qc-color-data-name')?.innerText.trim(),
      fields: [...card.querySelectorAll('.qc-cell')].map((c) => ({
        label: c.querySelector('span')?.innerText.replace(/\s*\(.*\)\s*/g, '').trim(),
        value: c.querySelector('input')?.value,
        locked: !!c.querySelector('input')?.disabled,
      })),
    }));
    return { main, cards };
  });

  const empty = await reading();

  // Type per colour: Navy qty 500, alter 50, defect 35, rework 0
  const navy = page.locator('.qc-color-data').first();
  await navy.locator('input[aria-label*="total check quantity"]').fill('500');
  await navy.locator('input[aria-label*="alter pieces"]').fill('50');
  await navy.locator('input[aria-label*="defect or reject"]').fill('35');
  await navy.locator('input[aria-label*="rework or re-check"]').fill('0');
  await page.waitForTimeout(800);

  const filled = await reading();

  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-sum.png', clip: { x: form.x, y: form.y, width: form.width, height: 820 } });
  return { empty, filled };
}
