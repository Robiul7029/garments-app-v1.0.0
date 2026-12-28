export default async function run(page, ui) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.waitForTimeout(1200);

  // 1) Before a Check Type is chosen the colour box must NOT be on screen.
  const before = await page.evaluate(() => ({
    colorBlock: !!document.querySelector('.qc-color-block'),
    checkType: document.querySelector('.hourly-check-type select')?.value || '',
  }));
  await page.screenshot({ path: 'qa-step1-blank.png' });

  // 2) Choose a Check Type, then look at the header row.
  const select = page.locator('.hourly-check-type select');
  await select.selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(900);

  const after = await page.evaluate(() => {
    const rect = (el) => (el ? el.getBoundingClientRect() : null);
    const r = (b) => (b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null);
    return {
      colorBlock: !!document.querySelector('.qc-color-block'),
      colorRect: r(rect(document.querySelector('.qc-color-block'))),
      orderNoRect: r(rect(document.querySelector('.hourly-order-no'))),
      hoursRect: r(rect(document.querySelector('.hourly-day-fixed'))),
      addColourButton: !!document.querySelector('.qc-color-add'),
      placeholders: [...document.querySelectorAll('.qc-color-block button')].map((b) => b.innerText.trim().slice(0, 60)),
    };
  });
  await page.screenshot({ path: 'qa-step2-checktype.png' });
  return { before, after };
}
