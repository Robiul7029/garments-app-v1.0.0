export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1500 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1000);

  // Type into the FIRST colour's Alter box.
  const alterInputs = page.locator('.qc-color-data input[type=number]');
  const count = await alterInputs.count();

  const before = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll('.qc-color-data')].map((card) => ({
      name: card.querySelector('.qc-color-data-name')?.innerText.trim(),
      auto: [...card.querySelectorAll('input[disabled]')].map((i) => i.value),
      typed: [...card.querySelectorAll('input[type=number]')].map((i) => i.value),
    }));
    const mainAuto = [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell input')].map((i) => ({ v: i.value, dis: i.disabled }));
    return { boxes, mainAuto };
  });

  let typed = null;
  if (count > 0) {
    await alterInputs.first().click();
    await alterInputs.first().fill('12');
    await page.waitForTimeout(600);
    // second colour: alter / defect / rework
    if (count >= 4) {
      await alterInputs.nth(3).fill('8');
      await page.waitForTimeout(300);
    }
    typed = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.qc-color-data')].map((card) => ({
        name: card.querySelector('.qc-color-data-name')?.innerText.trim(),
        auto: [...card.querySelectorAll('input[disabled]')].map((i) => i.value),
        typed: [...card.querySelectorAll('input[type=number]')].map((i) => i.value),
      }));
      const main = [...document.querySelectorAll('.qc-grid.qc-grid-five > .qc-cell')].map((c) => ({
        label: c.querySelector('span')?.innerText.trim(),
        value: c.querySelector('input')?.value,
        disabled: c.querySelector('input')?.disabled,
      }));
      return { cards, main };
    });
  }

  return { inputCount: count, before, typed };
}
