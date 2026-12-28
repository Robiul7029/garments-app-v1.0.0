export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1500);

  // Select two colours through the UI.
  const open = async () => page.locator('.qc-color-block button.ss-control').first().click();
  await open();
  await page.waitForTimeout(500);
  const boxes = page.locator('.qc-color-block .ss-option input[type=checkbox]');
  const n = await boxes.count();
  if (n > 0) await boxes.nth(0).click();
  if (n > 1) await boxes.nth(1).click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);

  const info = await page.evaluate(() => {
    const cb = document.querySelector('.qc-color-block');
    const hours = document.querySelector('.hourly-day-fixed');
    const rect = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
    return {
      colors: cb ? cb.innerText.replace(/\s+/g, ' ').trim().slice(0, 80) : null,
      colorRect: cb ? rect(cb) : null,
      hoursRect: hours ? rect(hours) : null,
      colorCards: [...document.querySelectorAll('.qc-color-data-name')].map((n) => n.innerText.trim()),
      colorInputs: [...document.querySelectorAll('.qc-color-data input')].map((i) => i.getAttribute('aria-label')),
      colorInMultiGrid: !!document.querySelector('.qc-multi-grid .qc-color-block'),
    };
  });
  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-live.png', clip: { x: form.x, y: form.y, width: form.width, height: 640 } });
  return info;
}
