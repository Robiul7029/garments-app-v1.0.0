export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  const select = page.locator('.hourly-check-type select');
  const opts = await select.locator('option').allInnerTexts().catch(() => []);
  await select.selectOption({ label: 'Final QC Check' });
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    // Find EVERY element whose label text is "Color" and report its container class.
    const labels = [...document.querySelectorAll('.hourly-form span')]
      .filter((s) => /^Color\b/.test(s.textContent.trim()))
      .map((s) => ({
        text: s.textContent.trim().slice(0, 40),
        parentCls: s.parentElement.className,
        inHeader: !!s.closest('.hourly-header-grid'),
        inMulti: !!s.closest('.qc-multi-grid'),
        inColorData: !!s.closest('.qc-color-data'),
      }));
    const header = document.querySelector('.hourly-header-grid');
    return {
      labels,
      headerKids: [...header.children].map((el) => el.className),
      hasColorBlock: !!document.querySelector('.qc-color-block'),
      colorDataBlocks: document.querySelectorAll('.qc-color-data').length,
    };
  });
  await page.screenshot({ path: 'qa-question.png', fullPage: true });
  return { opts, info };
}
