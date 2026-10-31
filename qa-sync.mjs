/**
 * Verifies the Smart Attendance sync and the two delete behaviours.
 *
 *   1. The directory is populated from Smart Attendance's roster (real names,
 *      no dummies), with Employee IDs whose numeric tail is the workerId.
 *   2. Adding a person writes a matching Smart Attendance worker.
 *   3. Unchecked "Yes, delete" -> Inactive: hidden from dropdowns, kept.
 *   4. Checked "Yes, archive" -> Archived: removed from every active list.
 */
export default async function run(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));

  await page.goto('http://localhost:5299/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const out = {};

  // ---- 1. Seeded from Smart Attendance, not from dummy names --------------
  out.seeded = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.dp-table tbody tr')];
    const state = window.__SYNC_STATE__ || {};
    const dir = state['employee-directory'] || [];
    return {
      count: rows.length,
      heading: document.querySelector('.dp-recent-title')?.textContent.replace(/\s+/g, ' ').trim(),
      firstThree: rows.slice(0, 3).map((r) => [...r.querySelectorAll('td')].map((t) => t.textContent.trim()).slice(0, 2)),
      hasDummyNames: dir.some((e) => ['Salma Khatun', 'Rina Akter', 'Karim Hossain', 'Robiul Awal'].includes(e.name)),
      hasRealNames: dir.some((e) => e.name === 'Md Robiul Islam'),
      // EMP-NNN aligned with workerId is what lets attendance find the person.
      idWorkerAligned: dir.slice(0, 5).every((e) => Number(String(e.employeeId).replace(/\D/g, '')) === e.workerId),
    };
  });

  // ---- 2. Adding a person writes a Smart Attendance worker ----------------
  await page.locator('.dp-entry-card input').first().fill('Test Worker');
  await page.locator('.dp-entry-card button', { hasText: 'Submit' }).first().click();
  await page.waitForTimeout(900);

  out.added = await page.evaluate(() => {
    const state = window.__SYNC_STATE__ || {};
    const dir = state['employee-directory'] || [];
    const created = dir.find((e) => e.name === 'Test Worker');
    const workers = state.workers || [];
    const worker = workers.find((w) => w.name === 'Test Worker');
    return {
      employeeId: created?.employeeId,
      workerId: created?.workerId,
      mirroredToAttendance: Boolean(worker),
      attendanceWorkerId: worker?.workerId,
      attendanceActive: worker?.active,
      notice: document.querySelector('.dp-notice')?.textContent.replace(/\s+/g, ' ').trim(),
    };
  });

  // ---- 3. Unchecked "Yes, delete" -> Inactive -----------------------------
  const dormantRow = page.locator('.dp-table tbody tr').first();
  await dormantRow.locator('button[title^="Remove"]').click();
  await page.waitForTimeout(600);

  out.modalUnchecked = await page.evaluate(() => {
    const dialog = document.querySelector('[role="alertdialog"]');
    const box = dialog?.querySelector('input[type="checkbox"]');
    return {
      opened: Boolean(dialog),
      title: dialog?.querySelector('h3')?.textContent.trim(),
      hasCheckbox: Boolean(box),
      checkboxChecked: box?.checked,
      checkboxLabel: dialog?.querySelector('.dp-confirm-check span')?.textContent.trim(),
      outcome: dialog?.querySelector('.dp-confirm-outcome')?.textContent.replace(/\s+/g, ' ').trim(),
      confirmLabel: dialog?.querySelector('.dp-modal-actions .btn-danger')?.textContent.trim(),
    };
  });
  await page.screenshot({ path: 'qa-delete-unchecked.png', fullPage: false });

  // Capture the name being removed before confirming.
  const removedName = await page.evaluate(() =>
    document.querySelector('.dp-confirm-question strong')?.textContent.trim());

  await page.locator('.dp-modal-actions button', { hasText: 'Yes, delete' }).click();
  await page.waitForTimeout(900);

  out.afterInactive = await page.evaluate((name) => {
    const state = window.__SYNC_STATE__ || {};
    const record = (state['employee-directory'] || []).find((e) => e.name === name);
    const worker = (state.workers || []).find((w) => w.name === name);
    return {
      notice: document.querySelector('.dp-notice')?.textContent.replace(/\s+/g, ' ').trim(),
      stillInDirectory: Boolean(record),
      status: record?.status,
      active: record?.active,
      attendanceStillClockable: worker?.active,
      // Hidden from the active list by default.
      visibleRows: [...document.querySelectorAll('.dp-table tbody tr')]
        .filter((r) => r.textContent.includes(name)).length,
      showInactiveButton: [...document.querySelectorAll('button')]
        .some((b) => /Show inactive/.test(b.textContent)),
    };
  }, removedName);

  // ---- 4. Checked "Yes, archive" -> Archived ------------------------------
  await page.locator('button', { hasText: 'Show inactive' }).first().click();
  await page.waitForTimeout(600);

  const archivedName = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.dp-table tbody tr')];
    return rows[0] ? rows[0].querySelectorAll('td')[1]?.textContent.trim() : null;
  });

  await page.locator('.dp-table tbody tr').first().locator('button[title^="Remove"]').click().catch(() => { });
  await page.waitForTimeout(500);

  // A dormant row shows Reactivate instead of Remove, so archive an ACTIVE one:
  // go back to the active list and pick the next person.
  await page.locator('button', { hasText: 'Back to active' }).first().click().catch(() => { });
  await page.waitForTimeout(500);
  await page.locator('.dp-table tbody tr').first().locator('button[title^="Remove"]').click();
  await page.waitForTimeout(600);

  const archiveName = await page.evaluate(() =>
    document.querySelector('.dp-confirm-question strong')?.textContent.trim());

  await page.locator('.dp-confirm-check input[type="checkbox"]').check();
  await page.waitForTimeout(400);

  out.modalChecked = await page.evaluate(() => {
    const dialog = document.querySelector('[role="alertdialog"]');
    return {
      checkboxChecked: dialog?.querySelector('input[type="checkbox"]')?.checked,
      outcome: dialog?.querySelector('.dp-confirm-outcome')?.textContent.replace(/\s+/g, ' ').trim(),
      confirmLabel: dialog?.querySelector('.dp-modal-actions .btn-danger')?.textContent.trim(),
    };
  });
  await page.screenshot({ path: 'qa-delete-checked.png', fullPage: false });

  await page.locator('.dp-modal-actions button', { hasText: 'Yes, archive' }).click();
  await page.waitForTimeout(900);

  out.afterArchive = await page.evaluate((name) => {
    const state = window.__SYNC_STATE__ || {};
    const record = (state['employee-directory'] || []).find((e) => e.name === name);
    return {
      notice: document.querySelector('.dp-notice')?.textContent.replace(/\s+/g, ' ').trim(),
      status: record?.status,
      archived: record?.archived,
      active: record?.active,
      presentInDirectory: Boolean(record),
    };
  }, archiveName);

  // The shared dropdown list must not offer either removed person.
  out.sharedList = await page.evaluate((names) => {
    const list = window.__SYNC_STATE__?.employees || [];
    return {
      offersInactive: list.includes(names.inactive),
      offersArchived: list.includes(names.archived),
      total: list.length,
    };
  }, { inactive: removedName, archived: archiveName });

  void archivedName;
  return { ...out, errors };
}
