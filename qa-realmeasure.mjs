// QA-only: on the real, logged-in Smart Attendance page open one worker's View Days dialog
// and measure the print layout — with print emulation ON, so the CSS that ships is what runs.
export default async function run(page, ui) {
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(6000);

  // Find the Monthly Summary accordion and open it, then a View Days button.
  const snap = await ui.snapshot();
  const viewDays = snap.match(/@(e\d+) button "View Days"/)?.[1];
  if (!viewDays) {
    return { error: 'no View Days button', url: page.url(), snap: snap.slice(0, 2500) };
  }
  await ui.click(viewDays);
  await page.waitForTimeout(1200);

  // Apply the same print scoping the Print button applies.
  await page.evaluate(() => {
    const sheet = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (sheet) sheet.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(500);

  return page.evaluate(() => {
    const active = document.querySelector('[data-print-active="true"]');
    const rows = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || r.height <= 0) continue;
      if (active && active.contains(el)) continue;
      rows.push({
        sel: `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`,
        top: Math.round(r.top + window.scrollY),
        h: Math.round(r.height),
        pos: cs.position,
      });
    }
    const sheet = active?.getBoundingClientRect();
    return {
      docHeight: document.documentElement.scrollHeight,
      paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length,
      sheetTop: sheet ? Math.round(sheet.top + window.scrollY) : null,
      sheetHeight: sheet ? Math.round(sheet.height) : null,
      outsideTheReport: rows.slice(0, 30),
    };
  });
}
