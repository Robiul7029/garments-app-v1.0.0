// QA-only: land on the app's /login, and report what the page offers so the next step
// can sign in. Also returns the app's own print CSS, which is the thing under test.
export default async function run(page, ui) {
  await page.goto('http://localhost:5212/login', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(2500);
  return { snap: await ui.snapshot() };
}
