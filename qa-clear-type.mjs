export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  const out = [];
  const inputs = page.locator('.qc-color-data input[type=number]');
  const n = await inputs.count();
  for (let i = 0; i < n; i++) {
    const el = inputs.nth(i);
    const label = await el.getAttribute('aria-label');
    await el.click();
    await el.press('Control+A');
    await el.press('Backspace');
    await page.waitForTimeout(100);
    const cleared = await el.inputValue();
    await el.type('15', { delay: 40 });
    await page.waitForTimeout(150);
    out.push({ label, cleared, typed: await el.inputValue() });
  }
  const summary = await page.evaluate(() => [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')]
    .map((c) => `${c.querySelector('span')?.innerText.trim().split('(')[0].trim()} = ${c.querySelector('input')?.value}`));
  return { out, summary };
}
