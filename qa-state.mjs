// QA-only: how many modals are open, where are they, and what does the print show right now?
export default async function run(page) {
  await page.waitForTimeout(1000);

  const before = await page.evaluate(() => {
    const mods = [...document.querySelectorAll('.attendance-modal')];
    return {
      modalCount: mods.length,
      sheets: document.querySelectorAll('.attendance-print-sheet').length,
      modals: mods.map((m) => {
        const r = m.getBoundingClientRect();
        const cs = getComputedStyle(m);
        return {
          top: Math.round(r.top), h: Math.round(r.height),
          position: cs.position, display: cs.display, opacity: cs.opacity,
          header: m.querySelector('.attendance-modal-header h2')?.textContent,
        };
      }),
    };
  });

  // Print media + the same scoping the Print button uses.
  await page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(400);

  const after = await page.evaluate(() => {
    const active = document.querySelector('[data-print-active="true"]');
    const A4 = 1123 - 2 * (14 * 96) / 25.4;
    const outside = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || r.height <= 0) continue;
      if (active && active.contains(el)) continue;
      outside.push({
        sel: `${el.tagName.toLowerCase()}.${String(el.className || '').trim().split(/\s+/).slice(0, 2).join('.') || '-'}`,
        top: Math.round(r.top + window.scrollY), h: Math.round(r.height), pos: cs.position,
      });
    }
    const s = active?.getBoundingClientRect();
    return {
      printableA4: Math.round(A4),
      docHeight: document.documentElement.scrollHeight,
      paintedTitles: [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length,
      sheetTop: s ? Math.round(s.top + window.scrollY) : null,
      sheetHeight: s ? Math.round(s.height) : null,
      rows: active ? active.querySelectorAll('tbody tr').length : 0,
      first: active?.querySelector('tbody td')?.textContent,
      last: active?.querySelector('tbody tr:last-child td')?.textContent,
      outside: outside.slice(0, 15),
    };
  });

  return { before, after };
}
