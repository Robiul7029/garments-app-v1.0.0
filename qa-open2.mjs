// QA-only: log in and open one worker's monthly print sheet.
export default async function run(page, ui) {
  await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);

  const snap = await ui.snapshot();
  const id = snap.match(/@(e\d+) textbox "your@email\.com or User ID"/)?.[1];
  const pw = snap.match(/@(e\d+) textbox "Password"/)?.[1];
  const submit = [...snap.matchAll(/@(e\d+) button "Sign In"/g)].map((m) => m[1]).pop();
  if (!id || !pw || !submit) return { error: 'login fields not found', snap: snap.slice(0, 1200) };

  await ui.fill(id, 'robiulislam7029r');
  await ui.fill(pw, 'robiulislam7029r');
  await ui.click(submit);
  await page.waitForTimeout(7000);

  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);

  const snap2 = await ui.snapshot();
  const summary = snap2.match(/@(e\d+) button "Monthly Summary — /)?.[1];
  if (summary) { await ui.click(summary); await page.waitForTimeout(1500); }

  await page.evaluate(() => [...document.querySelectorAll('.attendance-view-btn')][0]?.click());
  await page.waitForTimeout(1500);

  return {
    url: page.url(),
    worker: await page.evaluate(() => document.querySelector('.attendance-modal-header h2')?.textContent || null),
    rows: await page.evaluate(() => document.querySelectorAll('.attendance-print-sheet:not(.attendance-print-bulk) tbody tr').length),
  };
}
