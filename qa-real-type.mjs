export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  const out = [];

  // Walk EVERY number input inside the colour blocks, click it like a user would,
  // type with the keyboard, and read it back.
  const inputs = page.locator('.qc-color-data input[type=number]');
  const n = await inputs.count();
  for (let i = 0; i < n; i++) {
    const el = inputs.nth(i);
    const label = await el.getAttribute('aria-label');
    const disabled = await el.isDisabled();
    const readOnly = await el.getAttribute('readonly');
    const hasPE = await el.evaluate((node) => {
      let cur = node;
      while (cur && cur !== document.body) {
        if (getComputedStyle(cur).pointerEvents === 'none') return cur.className || cur.tagName;
        cur = cur.parentElement;
      }
      return null;
    });
    let typed = null;
    let err = null;
    if (!disabled && readOnly === null && !hasPE) {
      try {
        await el.click();
        await el.type('15', { delay: 40 });
        await page.waitForTimeout(150);
        typed = await el.inputValue();
      } catch (e) { err = String(e).slice(0, 120); }
    }
    out.push({ label, disabled, readOnly, pointerBlock: hasPE, typed, err });
  }

  const summary = await page.evaluate(() => [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')]
    .map((c) => ({
      label: c.querySelector('span')?.innerText.trim().replace(/\s+/g, ' '),
      value: c.querySelector('input')?.value,
      disabled: c.querySelector('input')?.disabled,
    })));

  // Also report how many colour blocks and their names.
  const blocks = await page.evaluate(() => [...document.querySelectorAll('.qc-color-data-name')].map((x) => x.innerText.trim()));

  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-real-type.png', clip: { x: form.x, y: form.y, width: form.width, height: Math.min(1100, 2400) } });
  return { count: n, blocks, inputs: out, summary };
}
