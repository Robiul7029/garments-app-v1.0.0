// QA-only: sign in and report where it lands, with a hard time budget.
export default async function run(page) {
  await page.waitForSelector('input', { timeout: 20000 });
  const inputs = page.locator('input');
  await inputs.nth(0).fill('robiulislam7029r');
  await inputs.nth(1).fill('robiulislam7029r');

  const buttons = page.getByRole('button', { name: 'Sign In', exact: true });
  await buttons.last().click();

  await page.waitForTimeout(9000);
  return { url: page.url(), text: (await page.evaluate(() => document.body.innerText)).slice(0, 250) };
}
