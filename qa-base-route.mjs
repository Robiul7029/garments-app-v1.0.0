/**
 * Verifies that the base URL `/` opens the ERP Dashboard and NOT the admin area.
 *
 * Two cases:
 *   1. Signed-out visitor at `/`  -> must stay on `/` (public Home / sign-in view),
 *      never redirected to /login or /admin/login.
 *   2. Signed-in manager at `/`   -> must render the ERP Dashboard (ErpHome) with the
 *      standard navigation sidebar; the admin panels must not mount.
 */
export default async function run(page, ui) {
  const out = {};
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 240)}`));

  const read = () => page.evaluate(() => ({
    url: location.pathname,
    title: document.title,
    hasSidebar: Boolean(document.querySelector('.sidebar')),
    sidebarItems: [...document.querySelectorAll('.sidebar-item, .sidebar-item-parent')]
      .map((b) => b.textContent.trim()).slice(0, 40),
    heading: document.querySelector('.module-header h2')?.textContent.trim()
      || document.querySelector('h1')?.textContent.trim(),
    adminPanelMounted: Boolean(document.querySelector('.admin-shell, .admin-dashboard, .employee-management')),
    text: document.body.innerText.slice(0, 300).replace(/\s+/g, ' '),
  }));

  // ---- 1. Signed-OUT visitor at `/` ----
  await page.goto('http://localhost:5299/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  out.signedOut = await read();

  // ---- 2. Signed-IN manager at `/` ----
  await page.route('**/firestore.googleapis.com/**', async (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      name: 'projects/x/databases/(default)/documents/users/qa',
      fields: {
        email: { stringValue: 'qa@example.com' },
        role: { stringValue: 'manager' },
        status: { stringValue: 'approved' },
        customVerified: { booleanValue: true },
        managerStatus: { stringValue: 'approved' },
      },
    }),
  }));
  await page.route('**/identitytoolkit.googleapis.com/**', async (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ users: [{ localId: 'qa', email: 'qa@example.com', emailVerified: true }] }),
  }));

  await page.addInitScript(() => {
    window.sessionStorage.setItem('accessMode', 'manager');
  });

  await page.goto('http://localhost:5299/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  out.signedIn = await read();
  await page.screenshot({ path: 'qa-base-route.png', fullPage: false });

  void ui;
  return { ...out, consoleErrors };
}
