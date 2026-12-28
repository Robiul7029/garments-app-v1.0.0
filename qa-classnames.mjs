// QA-only: list the REAL class names of every direct child of .module and of the app shell,
// straight from the live page. These are the names the print CSS has to target — no guessing.
export default async function run(page) {
  await page.waitForTimeout(2000);
  return page.evaluate(() => {
    const mod = document.querySelector('.module.smart-attendance-page');
    const shell = document.querySelector('.app-shell');
    const content = document.querySelector('main.app-content');
    const names = (el) => (el ? [...el.children].map((c) => `${c.tagName.toLowerCase()}.${String(c.className || '').trim().replace(/\s+/g, '.')}`) : []);
    return {
      appShellChildren: names(shell),
      appContentChildren: names(content),
      moduleChildren: names(mod),
      moduleGrandchildren: mod ? [...mod.children].flatMap((c) => [...c.children].map((g) => `${c.tagName.toLowerCase()} > ${g.tagName.toLowerCase()}.${String(g.className || '').trim().replace(/\s+/g, '.')}`)).slice(0, 20) : [],
    };
  });
}
