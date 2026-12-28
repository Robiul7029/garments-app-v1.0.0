export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1500 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1000);

  const state = () => page.evaluate(() => {
    const card = (sel) => {
      const c = document.querySelector(sel);
      if (!c) return null;
      const autos = [...c.querySelectorAll('input[disabled]')];
      const typed = [...c.querySelectorAll('input[type=number]')];
      return {
        color: c.querySelector('.qc-color-data-name')?.innerText.trim(),
        auto: autos.map((i) => i.value),
        typed: typed.map((i) => ({ v: i.value, ro: i.readOnly, dis: i.disabled })),
      };
    };
    const summary = [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')].map((c) => ({
      label: c.querySelector('span')?.innerText.trim(),
      value: c.querySelector('input')?.value,
      readOnly: c.querySelector('input')?.readOnly,
      disabled: c.querySelector('input')?.disabled,
    }));
    return {
      cards: [...document.querySelectorAll('.qc-color-data')].map((c) => ({
        color: c.querySelector('.qc-color-data-name')?.innerText.trim(),
        auto: [...c.querySelectorAll('input[disabled]')].map((i) => i.value),
        typed: [...c.querySelectorAll('input[type=number]')].map((i) => i.value),
      })),
      summary,
      summaryAlterTypable: !document.querySelector('input[aria-label="Alter pieces"]')?.disabled,
    };
  });

  const before = await state();

  // Type into Navy: alter=12, defect=3, rework=5
  const navyAlter = page.locator('.qc-color-data').first().locator('input[aria-label*="alter pieces"]');
  await navyAlter.fill('12');
  const navyDefect = page.locator('.qc-color-data').first().locator('input[aria-label*="defect or reject"]');
  await navyDefect.fill('3');
  const navyRework = page.locator('.qc-color-data').first().locator('input[aria-label*="rework or re-check"]');
  await navyRework.fill('5');
  await page.waitForTimeout(700);

  const after = await state();

  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-verify.png', clip: { x: form.x, y: form.y, width: form.width, height: 700 } });
  return { before, after };
}
