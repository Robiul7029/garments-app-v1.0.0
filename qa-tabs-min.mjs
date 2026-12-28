// QA-only: the minimal check — where the app loads and whether the tab bar renders.
// Written to finish in seconds: no waiting on Firestore, no clicking.
export default async function run(page) {
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 40000 });
  await page.waitForTimeout(7000);
  return await page.evaluate(() => ({
    url: location.pathname,
    heading: document.querySelector('.module-header h2')?.textContent || null,
    tabLabels: [...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim()),
    tabCount: document.querySelectorAll('[role="tab"]').length,
    hasReportTab: [...document.querySelectorAll('[role="tab"]')].some((t) => /Attendance Report/i.test(t.textContent)),
    reportsInSidebar: [...document.querySelectorAll('nav a, aside a')].map((a) => a.textContent.trim()).filter((t) => /report/i.test(t)),
  }));
}
