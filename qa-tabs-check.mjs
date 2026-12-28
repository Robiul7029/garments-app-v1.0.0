// QA-only: the attendance tab bar and the relocated report.
export default async function run(page) {
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 40000 });
  await page.waitForTimeout(6000);

  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')]
    .map((t) => `${t.getAttribute('aria-selected') === 'true' ? '[x]' : '[ ]'} ${t.textContent.trim()}`));

  const heading = await page.evaluate(() => document.querySelector('.module-header h2')?.textContent || null);

  // Switch to the Monthly Export tab and confirm the panel changed.
  const exportTab = page.getByRole('tab', { name: /Monthly Attendance Export/ });
  await exportTab.click();
  await page.waitForTimeout(2500);
  const afterSwitch = await page.evaluate(() => ({
    selected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim(),
    body: document.body.innerText.slice(0, 160),
  }));

  // The report must NOT be a tab.
  const hasReportTab = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')]
    .some((t) => /Attendance Report/i.test(t.textContent)));

  return { heading, tabs, afterSwitch, hasReportTab };
}
