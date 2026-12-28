// QA-only: sign in with the user's real account, then open Smart Attendance → View Days.
export default async function run(page, ui) {
  await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);

  const snap = await ui.snapshot();
  const id = snap.match(/@(e\d+) textbox "your@email\.com or User ID"/)?.[1];
  const pw = snap.match(/@(e\d+) textbox "Password"/)?.[1];
  const submit = [...snap.matchAll(/@(e\d+) button "Sign In"/g)].map((m) => m[1]).pop();
  if (!id || !pw || !submit) return { error: 'login fields not found', snap };

  await ui.fill(id, 'robiulislam7029r');
  await ui.fill(pw, 'robiulislam7029r');
  await ui.click(submit);
  await page.waitForTimeout(6000);

  return { url: page.url(), text: (await page.evaluate(() => document.body.innerText)).slice(0, 400) };
}
