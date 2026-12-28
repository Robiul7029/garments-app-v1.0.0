// QA-only: click through every attendance tab and confirm the active tab and the panel change.
export default async function run(page) {
  await page.waitForSelector('[role=tab]');
  const results = [];

  for (const key of ['present-absent', 'late', 'attendance-leave', 'monthly-export', 'daily-attendance']) {
    await page.click(`#att-tab-${key}`);
    await page.waitForTimeout(200);
    results.push(await page.evaluate(() => ({
      selected: document.querySelector('[role=tab][aria-selected=true]')?.id,
      activeTabLabel: document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim(),
      panelText: document.querySelector('.oi-tabpanel')?.textContent.trim(),
      activeCount: document.querySelectorAll('[role=tab][aria-selected=true]').length,
      tabIndexOnlyOnActive: [...document.querySelectorAll('[role=tab]')]
        .filter((t) => t.tabIndex === 0).length,
    })));
  }
  return results;
}
