export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  const colors = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('.qc-color-block .ss-chip')].map((c) => c.innerText.trim()),
    blocks: [...document.querySelectorAll('.qc-color-data-name')].map((n) => n.innerText.trim()),
  }));

  // Every visible number input inside the colour blocks: can it be typed into?
  const inputs = page.locator('.qc-color-data input[type=number]');
  const n = await inputs.count();
  const result = { colors, numberInputs: n, after: [] };

  for (let i = 0; i < n; i++) {
    const el = inputs.nth(i);
    const label = await el.getAttribute('aria-label');
    const disabled = await el.isDisabled();
    const readOnly = await el.getAttribute('readonly');
    let typed = null;
    if (!disabled && readOnly === null) {
      await el.fill('');
      await el.fill('7');
      await page.waitForTimeout(250);
      typed = await el.inputValue();
    }
    result.after.push({ label, disabled, readOnly, typed });
  }

  result.summary = await page.evaluate(() => [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')]
    .map((c) => ({
      label: c.querySelector('span')?.innerText.trim().replace(/\s+/g, ' '),
      value: c.querySelector('input')?.value,
      disabled: c.querySelector('input')?.disabled,
    })));
  return result;
}
