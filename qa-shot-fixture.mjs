// QA-only: screenshot the print layout at the document's true height, no stitching.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);
  const h = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, 900));
  await page.setViewportSize({ width: 800, height: h + 40 });
  await page.waitForTimeout(200);
  writeFileSync('qa-final-shot.png', await page.screenshot({ fullPage: false }));
  return {
    ok: true,
    height: h,
    titles: await page.evaluate(() => [...document.querySelectorAll('.attendance-print-title')].filter((e) => e.getBoundingClientRect().height > 0).length),
  };
}
