export default async function run(page, ui) {
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'qa-table.png', fullPage: true });

  await page.getByRole('button', { name: /Show all \d+ colours/ }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'qa-dialog.png', fullPage: true });

  return { done: true };
}
