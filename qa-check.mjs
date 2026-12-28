export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  const data = await page.evaluate(() => {
    const cb = document.querySelector('.qc-color-block');
    const hours = document.querySelector('.hourly-day-fixed');
    const r = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    };
    return {
      colorRect: r(cb),
      hoursRect: r(hours),
      sameRow: cb && hours ? Math.abs(cb.getBoundingClientRect().top - hours.getBoundingClientRect().top) < 5 : false,
      colorRightOfHours: cb && hours ? cb.getBoundingClientRect().left > hours.getBoundingClientRect().left : false,
      parent: cb ? cb.parentElement.className : null,
      colorText: cb ? cb.innerText.replace(/\s+/g, ' ').trim() : null,
    };
  });
  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-mark.png', clip: { x: form.x, y: form.y, width: form.width, height: 460 } });
  return data;
}
