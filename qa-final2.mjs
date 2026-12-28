export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.waitForSelector('.hourly-header-grid', { timeout: 20000 });
  await page.waitForTimeout(1200);

  const info = await page.evaluate(() => {
    const boxes = (sel) => [...document.querySelectorAll(sel)].map((el) => el.innerText.trim());
    const val = (label) => {
      const el = document.querySelector(`input[aria-label="${label}"]`);
      return el ? el.value : null;
    };
    const rect = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y) }; };
    const cb = document.querySelector('.qc-color-block');
    const hours = document.querySelector('.hourly-day-fixed');
    return {
      mainLabels: boxes('.qc-grid:not(.qc-grid-two):not(.qc-grid-repair) > .qc-cell > span'),
      colorBlocks: boxes('.qc-color-data-name'),
      colorLabels: boxes('.qc-color-data .qc-cell > span').slice(0, 10),
      totals: {
        totalQty: val('Total check quantity'),
        okComplete: val('Total pcs OK or check complete'),
        navyQty: val('Navy total check quantity'),
        whiteQty: val('White total check quantity'),
      },
      colorPosition: { color: rect(cb), hours: rect(hours), sameRow: cb && hours ? Math.abs(rect(cb).y - rect(hours).y) < 6 : false },
      oldOkPcsBox: !!document.querySelector('input[aria-label="OK pieces"]'),
    };
  });
  const form = await page.locator('form.hourly-form').first().boundingBox();
  await page.screenshot({ path: 'qa-final-full.png', clip: { x: form.x, y: form.y, width: form.width, height: 760 } });
  return info;
}
