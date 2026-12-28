// QA-only: log in, open Attendance, and verify the tab bar works and the report moved.
export default async function run(page, ui) {
  await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);

  const snap = await ui.snapshot();
  const id = snap.match(/@(e\d+) textbox "your@email\.com or User ID"/)?.[1];
  const pw = snap.match(/@(e\d+) textbox "Password"/)?.[1];
  const submit = [...snap.matchAll(/@(e\d+) button "Sign In"/g)].map((m) => m[1]).pop();
  if (!id || !pw || !submit) return { error: 'login fields not found', snap: snap.slice(0, 1000) };

  await ui.fill(id, 'robiulislam7029r');
  await ui.fill(pw, 'robiulislam7029r');
  await ui.click(submit);
  await page.waitForTimeout(7000);

  // Attendance page
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(7000);

  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')]
    .map((t) => ({ label: t.textContent.trim(), selected: t.getAttribute('aria-selected') })));

  return {
    url: page.url(),
    tabs,
    tabCount: tabs.length,
    hasHeading: await page.evaluate(() => document.querySelector('.module-header h2')?.textContent || null),
  };
}
