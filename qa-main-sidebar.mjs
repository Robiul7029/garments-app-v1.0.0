/**
 * Opens the real drawer and reads what the main sidebar actually shows.
 *
 * Signs in through the app's own login is not possible headlessly, so this
 * navigates to the app and, if the drawer button is reachable, opens it and
 * reports every category and item. If the app is gated behind auth (as it is),
 * it reports that honestly rather than pretending.
 */
export default async function run(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

  await page.goto('http://localhost:5299/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const url = page.url();
  const onLogin = /\/login/.test(url);

  // Reach the drawer button if the shell mounted.
  const dot = page.locator('.dots-btn').first();
  const hasDot = await dot.count();
  let open = false;
  if (hasDot) {
    await dot.click({ timeout: 5000 }).catch(() => { });
    await page.waitForTimeout(600);
    open = await page.evaluate(() => Boolean(document.querySelector('.drawer-panel')));
  }

  const cats = open ? await page.evaluate(() =>
    [...document.querySelectorAll('.sidebar-cat, .sidebar-cat-link')].map((b) => b.textContent.replace(/\s+/g, ' ').trim())) : [];

  return { url, onLogin, hasDotsButton: Boolean(hasDot), drawerOpened: open, categories: cats, errors };
}
