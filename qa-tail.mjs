// QA-only: what is left that still crosses the page boundary?
// scrollHeight 796 < 1017 printable, yet the print makes 2 pages. Measure every ancestor and
// the document's own margins/padding — a body margin is added to the printable area and can
// push content just over.
export default async function run(page) {
  await page.goto('http://localhost:5214/qa-print-fixture.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);

  return page.evaluate(() => {
    const cs = (el) => getComputedStyle(el);
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom) };
    };
    const sheet = document.querySelector('[data-print-active="true"]');
    const chain = [];
    for (let n = sheet; n && n !== document.documentElement; n = n.parentElement) {
      const s = cs(n);
      chain.push({
        sel: n.tagName.toLowerCase() + (n.className ? '.' + String(n.className).trim().split(/\s+/)[0] : ''),
        ...box(n),
        display: s.display, position: s.position, overflow: s.overflow,
        margin: `${s.marginTop}/${s.marginBottom}`, padding: `${s.paddingTop}/${s.paddingBottom}`,
      });
    }
    const html = cs(document.documentElement);
    const body = cs(document.body);
    return {
      html: { height: html.height, margin: `${html.marginTop}/${html.marginBottom}`, padding: `${html.paddingTop}/${html.paddingBottom}` },
      body: { height: body.height, margin: `${body.marginTop}/${body.marginBottom}`, padding: `${body.paddingTop}/${body.paddingBottom}`, ...box(document.body) },
      chain,
      // The very last painted element — if it ends close to the boundary, that is the spill.
      lastText: (() => {
        const els = [...document.querySelectorAll('[data-print-active="true"] *')].filter((e) => e.getBoundingClientRect().height > 0);
        const last = els[els.length - 1];
        return last ? { sel: last.tagName + '.' + last.className, ...box(last) } : null;
      })(),
    };
  });
}
