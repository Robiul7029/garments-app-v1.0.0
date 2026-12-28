/**
 * Verifies the nested sidebar entry and the Daily Production Entry page.
 *
 * Uses the production preview build (no HMR client) with a stubbed session, the
 * same way the earlier check did.
 */
export default async function run(page, ui) {
  const out = {};
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${String(e).slice(0, 240)}`));

  // Stub the session so AppShell mounts without a real Firebase sign-in.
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
    const seed = {
      employees: ['Salma', 'Rina', 'Karim'],
      'order-model': [
        { id: 1, buyer: 'H&M', order_no: 'PO-105', style: 'STY-1001', qty: 5000 },
        { id: 2, buyer: 'Zara', order_no: 'PO-106', style: 'STY-1002', qty: 1500 },
      ],
      'daily-production': [
        {
          id: 1, date: '2026-08-19', buyer: 'H&M', order_no: 'PO-105', style: 'STY-1001',
          line_no: 'Line-03', department: 'Sewing', process: 'Collar Attach', employee: 'Rina',
          daily_target: 1000, quantity: 477,
          hourly: { '08:00-09:00': { target: 125, actual: 120, defect: 2, remarks: 'start' } }
        },
      ],
    };
    window.localStorage.setItem('garments_app_data', JSON.stringify(seed));
    window.sessionStorage.setItem('accessMode', 'manager');
  });

  // ---- 1. The nested route renders the page directly ----
  await page.goto('http://localhost:5299/production/hourly-production/daily-production-entry', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  out.directRoute = await page.evaluate(() => ({
    url: location.pathname,
    heading: document.querySelector('.module-header h2')?.textContent.trim(),
    breadcrumb: document.querySelector('.breadcrumb')?.textContent.trim(),
    activeNav: [...document.querySelectorAll('.sidebar-item.active')].map((b) => b.textContent.trim()),
  }));

  out.pageForm = await page.evaluate(() => ({
    sections: [...document.querySelectorAll('.dp-section-title')].map((n) => n.textContent.replace(/\s+/g, ' ').trim()),
    hourRows: document.querySelectorAll('.dp-hourly-table tbody tr').length,
    hourlyHeaders: [...document.querySelectorAll('.dp-hourly-table thead th')].map((h) => h.textContent.trim()),
    detailFields: document.querySelectorAll('.dp-detail-grid .form-field').length,
    submitLabel: document.querySelector('.form-actions .btn-primary')?.textContent.trim(),
    isModal: Boolean(document.querySelector('.dp-modal')),
    metrics: [...document.querySelectorAll('.dp-metric')].map((m) => `${m.querySelector('.dp-metric-label').textContent.trim()}=${m.querySelector('.dp-metric-value').textContent.trim()}`),
    savedRows: document.querySelectorAll('.dp-recent .dp-table tbody tr').length,
  }));

  // ---- 2. Auto-calculation still works on the page ----
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.dp-hourly-table tbody tr')];
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const set = (row, idx, v) => {
      const i = row.querySelectorAll('input')[idx];
      setter.call(i, String(v));
      i.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set(rows[0], 0, 100); set(rows[0], 1, 90); set(rows[0], 2, 3);
    set(rows[1], 0, 100); set(rows[1], 1, 120); set(rows[1], 2, 0);
  });
  await page.waitForTimeout(800);
  out.autoCalc = await page.evaluate(() => ({
    hours: [...document.querySelectorAll('.dp-hourly-table tbody tr')].slice(0, 2).map((r) => {
      const c = r.querySelectorAll('td');
      return { slot: c[0].textContent.trim(), cumulative: c[3].textContent.trim(), variance: c[4].textContent.trim() };
    }),
    totals: [...document.querySelectorAll('.dp-hourly-total td')].map((t) => t.textContent.trim()),
    summary: [...document.querySelectorAll('.dp-summary-table tr')].map((r) => `${r.querySelector('th').textContent.trim()}=${r.querySelector('td').textContent.trim()}`),
    metrics: [...document.querySelectorAll('.dp-metric')].map((m) => `${m.querySelector('.dp-metric-label').textContent.trim()}=${m.querySelector('.dp-metric-value').textContent.trim()}`),
  }));

  await page.screenshot({ path: 'qa-entry-page.png', fullPage: true });

  // ---- 3. The sidebar nests the link under Hourly Production ----
  await page.locator('.dots-btn').click();
  await page.waitForTimeout(500);
  await page.locator('.sidebar-cat', { hasText: 'Sewing Department' }).first().click();
  await page.waitForTimeout(500);

  const parent = page.locator('.sidebar-item-parent', { hasText: 'Hourly Production' }).first();
  const exists = await parent.count();
  if (exists) {
    out.nestedBeforeExpand = await page.locator('.sidebar-subitem').count();
    await parent.click();
    await page.waitForTimeout(500);
    out.nestedItems = await page.evaluate(() => [...document.querySelectorAll('.sidebar-subitem')].map((b) => ({
      label: b.textContent.trim(), active: b.classList.contains('active'),
    })));
    await page.screenshot({ path: 'qa-sidebar-nested.png', fullPage: false });
  } else {
    out.nested = 'no Hourly Production parent found';
  }

  // ---- 4. Clicking the nested link navigates to the page ----
  const child = page.locator('.sidebar-subitem', { hasText: 'Daily Production Entry' }).first();
  if (await child.count()) {
    await child.click();
    await page.waitForTimeout(1800);
    out.afterClick = await page.evaluate(() => ({
      url: location.pathname,
      heading: document.querySelector('.module-header h2')?.textContent.trim(),
      hasHourlyGrid: Boolean(document.querySelector('.dp-hourly-table')),
      hourRows: document.querySelectorAll('.dp-hourly-table tbody tr').length,
    }));
  }

  void ui;
  return { ...out, consoleErrors };
}
