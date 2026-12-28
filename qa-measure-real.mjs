// QA-only: open the dialog AND measure the print layout in a single run, on the real page.
export default async function run(page, ui) {
  await page.waitForTimeout(2500);

  const snap = await ui.snapshot();
  const summary = snap.match(/@(e\d+) button "Monthly Summary — ([^"]*)"/);
  if (!summary) return { error: 'no Monthly Summary header' };
  // Only click if it is CLOSED — clicking an open accordion collapses it, and the previous
  // run may have left it open.
  const expanded = await page.evaluate((ref) => {
    const el = document.querySelector(`[data-ab-ref="${ref}"]`);
    return el?.getAttribute('aria-expanded');
  }, summary[1]);
  if (expanded !== 'true') {
    await ui.click(summary[1]);
    await page.waitForTimeout(1200);
  }

  const snap2 = await ui.snapshot();
  const viewDays = snap2.match(/@(e\d+) button "View Days"/)?.[1];
  if (!viewDays) return { error: 'no View Days button' };
  await ui.click(viewDays);
  await page.waitForTimeout(1500);

  const before = await page.evaluate(() => ({
    sheets: document.querySelectorAll('.attendance-print-sheet').length,
    workerName: document.querySelector('.attendance-modal-header h2')?.textContent,
    month: document.querySelector('.attendance-modal input[type="month"]')?.value,
  }));

  // Apply exactly what the Print button applies, then look in print media.
  await page.evaluate(() => {
    const sheet = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (sheet) sheet.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(400);

  const after = await page.evaluate(() => {
    const active = document.querySelector('[data-print-active="true"]');
    const A4 = 1123 - 2 * (14 * 96) / 25.4;
    const seen = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || r.height <= 0) continue;
      if (active && active.contains(el)) continue;
      seen.push({
        sel: `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.') || '-'}`,
        top: Math.round(r.top + window.scrollY),
        h: Math.round(r.height),
        pos: cs.position,
      });
    }
    const s = active?.getBoundingClientRect();
    return {
      docHeight: document.documentElement.scrollHeight,
      printableA4: Math.round(A4),
      paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length,
      sheetTop: s ? Math.round(s.top + window.scrollY) : null,
      sheetHeight: s ? Math.round(s.height) : null,
      blockCount: active ? active.querySelectorAll('.attendance-print-block').length : 0,
      rowsInSheet: active ? active.querySelectorAll('tbody tr').length : 0,
      firstDate: active?.querySelector('tbody td')?.textContent,
      lastDate: [...(active?.querySelectorAll('tbody tr:last-child td') || [])][0]?.textContent,
      outsideTheReport: seen.slice(0, 20),
    };
  });

  return { before, after };
}
