/**
 * PASTE THIS IN THE BROWSER CONSOLE while the Smart Attendance print is open,
 * then copy the output back. It prints what actually occupies the paper.
 *
 * Run it AFTER opening the print preview once (so the print flag has been applied),
 * while the View Days dialog is open on screen.
 */
(() => {
  // Apply the same print scoping the Print button applies, so the measurement is real.
  if (!document.querySelector('[data-print-active="true"]')) {
    const sheet = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (sheet) sheet.setAttribute('data-print-active', 'true');
  }
  document.body.classList.add('print-single-worker');

  const rows = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (cs.display === 'none' || cs.visibility === 'hidden' || r.height <= 0) continue;
    rows.push({
      sel: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/).slice(0, 2).join('.') : ''),
      top: Math.round(r.top), height: Math.round(r.height),
      display: cs.display, position: cs.position,
    });
  }

  // The elements that are NOT inside the report — these are what fill the first page.
  const active = document.querySelector('[data-print-active="true"]');
  const outside = rows.filter((r) => {
    const el = [...document.querySelectorAll('*')].find(
      (n) => (n.tagName.toLowerCase() + (n.className ? '.' + String(n.className).trim().split(/\s+/).slice(0, 2).join('.') : '')) === r.sel && !active?.contains(n),
    );
    return !!el && r.height > 0;
  });

  console.table(rows.slice(0, 40));
  console.log('--- OUTSIDE THE REPORT (fills page 1) ---');
  console.table(outside.slice(0, 25));
  console.log('painted titles:', [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length);
  console.log('document height:', document.documentElement.scrollHeight);
  return 'copied — paste the tables back';
})();
