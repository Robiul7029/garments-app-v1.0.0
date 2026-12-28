export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await page.waitForSelector('.hourly-header-grid', { timeout: 20000 });
  await page.waitForTimeout(600);

  const info = await page.evaluate(() => {
    const cb = document.querySelector('.qc-color-block');
    const hours = document.querySelector('.hourly-day-fixed');
    const rect = (el) => { const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) }; };
    return {
      checkTypes: [...document.querySelectorAll('.hourly-check-type option')].map((o) => o.textContent),
      colorLabel: cb?.querySelector('span')?.textContent?.trim(),
      colorRect: cb ? rect(cb) : null,
      hoursRect: hours ? rect(hours) : null,
      sameRow: cb && hours ? Math.abs(cb.getBoundingClientRect().top - hours.getBoundingClientRect().top) < 6 : false,
      colorInHeader: !!cb?.closest('.hourly-header-grid'),
      colorInMulti: !!document.querySelector('.qc-multi-grid .qc-color-block'),
      addColourButton: !!document.querySelector('.qc-color-add'),
      colorCards: [...document.querySelectorAll('.qc-color-data-name')].map((n) => n.innerText.trim()),
      colorInputs: [...document.querySelectorAll('.qc-color-data input')].map((i) => i.getAttribute('aria-label')),
    };
  });
  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-ok-verify.png', clip: { x: form.x, y: form.y, width: form.width, height: 700 } });
  return info;
}
