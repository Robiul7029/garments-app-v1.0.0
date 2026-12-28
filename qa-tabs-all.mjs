// QA-only: sign in, then verify the Attendance tab bar and the relocated report — all in one
// run, because the session does not outlive a timeout.
export default async function run(page) {
  // 1. Sign in.
  await page.waitForSelector('input', { timeout: 25000 });
  const inputs = page.locator('input');
  await inputs.nth(0).fill('robiulislam7029r');
  await inputs.nth(1).fill('robiulislam7029r');
  await page.getByRole('button', { name: 'Sign In', exact: true }).last().click();
  await page.waitForTimeout(8000);

  // 2. Attendance page — the tab bar.
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 40000 });
  await page.waitForTimeout(6000);

  const heading = await page.evaluate(() => document.querySelector('.module-header h2')?.textContent || null);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim()));
  const selectedFirst = await page.evaluate(() => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim());

  // 3. Switch tab and confirm the panel actually changed.
  const exportTab = page.getByRole('tab', { name: /Monthly Attendance Export/ });
  await exportTab.click();
  await page.waitForTimeout(3000);
  const afterSwitch = await page.evaluate(() => ({
    selected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim(),
    snippet: document.body.innerText.slice(0, 200).replace(/\s+/g, ' '),
  }));

  // 4. The report must no longer be a tab on this page.
  const hasReportTab = tabs.some((t) => /Attendance Report/i.test(t));

  return { heading, tabs, selectedFirst, afterSwitch, hasReportTab };
}
