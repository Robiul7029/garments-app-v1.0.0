// QA-only: the View Days button exists but is not clickable. Ask the DOM what is on top of it,
// then click it with a plain DOM call so the measurement can proceed.
export default async function run(page, ui) {
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.attendance-view-btn')][0];
    if (!btn) return { error: 'button gone' };
    const r = btn.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    return {
      rect: { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) },
      topmostElementAtButton: top ? `${top.tagName.toLowerCase()}.${String(top.className || '').trim().split(/\s+/)[0]}` : null,
      isTheButton: top === btn || btn.contains(top),
      docHeight: document.documentElement.scrollHeight,
      viewport: { w: innerWidth, h: innerHeight },
    };
  });

  // Click via the DOM, bypassing hit-testing, then measure.
  await page.evaluate(() => [...document.querySelectorAll('.attendance-view-btn')][0]?.click());
  await page.waitForTimeout(1500);

  return {
    ...info,
    dialogOpen: await page.evaluate(() => !!document.querySelector('.attendance-modal .attendance-print-sheet')),
    worker: await page.evaluate(() => document.querySelector('.attendance-modal-header h2')?.textContent || null),
  };
}
