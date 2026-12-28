export default async function run(page, ui) {
  await page.waitForTimeout(1500);

  await page.getByRole('button', { name: /Show all \d+ colours/ }).first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'qa-colour.png' });
  const colourRect = await page.evaluate(() => {
    const m = document.querySelector('.mv-modal').getBoundingClientRect();
    return [Math.round(m.x), Math.round(m.y), Math.round(m.width), Math.round(m.height)];
  });

  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);

  await page.locator('#oi-size_range').click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'qa-size.png' });
  const sizeRect = await page.evaluate(() => {
    const m = document.querySelector('.mv-modal').getBoundingClientRect();
    return [Math.round(m.x), Math.round(m.y), Math.round(m.width), Math.round(m.height)];
  });

  return { colourRect, sizeRect };
}
