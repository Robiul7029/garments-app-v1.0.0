export default async function run(page, ui) {
  await page.waitForTimeout(1500);
  return await page.evaluate(() => {
    const wrap = document.querySelector('.oi-list-table') || document.querySelector('.table-wrap');
    const table = document.querySelector('.oi-table');
    const td = document.querySelector('.oi-table tbody td');
    const s = (el) => {
      if (!el) return null;
      const c = getComputedStyle(el);
      return { bg: c.backgroundColor, bgImage: c.backgroundImage.slice(0, 30) };
    };
    const chain = [];
    let n = wrap;
    while (n && chain.length < 7) {
      chain.push(`${n.tagName}.${(n.className || '').toString().slice(0, 28)} bg=${getComputedStyle(n).backgroundColor}`);
      n = n.parentElement;
    }
    return { wrap: s(wrap), table: s(table), td: s(td), chain };
  });
}
