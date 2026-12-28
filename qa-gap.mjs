// QA-only: where exactly does the 20px gap come from? Walk the chain box by box and show the
// computed padding/margin at each level.
export default async function run(page) {
  await page.goto('http://localhost:5214/qa-real-structure.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  return page.evaluate(() => {
    const out = [];
    const sheet = document.querySelector('[data-print-active="true"]');
    for (let n = sheet; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      const r = n.getBoundingClientRect();
      out.push({
        sel: n.tagName.toLowerCase() + (n.className ? '.' + String(n.className).trim().split(/\s+/).slice(0, 2).join('.') : ''),
        top: Math.round(r.top),
        pad: `${s.paddingTop}/${s.paddingLeft}`,
        margin: `${s.marginTop}/${s.marginLeft}`,
        display: s.display,
        gap: s.gap,
        alignItems: s.alignItems,
        width: Math.round(r.width),
      });
    }
    return out;
  });
}
