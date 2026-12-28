// QA-only: list every element still contributing height to the printed document, with its
// own box. If the total is under one page yet two pages print, the culprit is an element the
// print engine still reserves space for (a break, a page box, or a hidden-but-present box).
export default async function run(page) {
  await page.goto('http://localhost:5214/qa-print-fixture.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  return page.evaluate(() => {
    const contrib = [];
    for (const el of document.querySelectorAll('body *')) {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (s.display === 'none') continue;
      if (r.height <= 0 && r.width <= 0) continue;
      // Only leaf-ish boxes that actually take space at the top level of the flow.
      contrib.push({
        sel: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''),
        top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height),
        display: s.display, position: s.position,
        breakAfter: s.breakAfter, breakBefore: s.breakBefore, breakInside: s.breakInside,
      });
    }
    const breaks = contrib.filter((c) => c.breakAfter && c.breakAfter !== 'auto' || (c.breakBefore && c.breakBefore !== 'auto'));
    return {
      docHeight: document.documentElement.scrollHeight,
      topLevel: contrib.filter((c) => c.top < 1200 && c.h > 0).slice(0, 25),
      forcedBreaks: breaks,
    };
  });
}
