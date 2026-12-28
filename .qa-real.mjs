export default async function run(page, ui) {
  await page.waitForTimeout(2000);

  // Every stacking / fill property on the chain around a chip cell, plus what
  // paints at the cell's own centre.
  return await page.evaluate(() => {
    const cell = document.querySelector('.oi-table .mv-compact');
    if (!cell) return { error: 'no chip cell' };
    const r = cell.getBoundingClientRect();
    const chain = [];
    let n = cell;
    while (n && chain.length < 8) {
      const c = getComputedStyle(n);
      chain.push({
        el: `${n.tagName}.${(n.className || '').toString().slice(0, 30)}`,
        bg: c.backgroundColor,
        pos: c.position,
        z: c.zIndex,
        overflow: c.overflow,
        transform: c.transform,
        opacity: c.opacity,
      });
      n = n.parentElement;
    }
    const cx = Math.round(r.x + r.width / 2);
    const cy = Math.round(r.y + r.height / 2);
    const hits = document.elementsFromPoint(cx, cy).slice(0, 6).map((e) =>
      `${e.tagName}.${(e.className || '').toString().slice(0, 32)}`);
    return {
      cell: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      chain,
      hits,
      text: cell.innerText.replace(/\n/g, ' | '),
    };
  });
}
