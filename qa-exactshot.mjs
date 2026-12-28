// QA-only: screenshot the EXACT fixture at its true document height. This is the picture to
// compare against the user's print dialog screenshot: one page, report at the top, no blank.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/qa-exact.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);

  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: 794, height: h + 30 });
  await page.waitForTimeout(200);
  writeFileSync('qa-exact-shot.png', await page.screenshot({ fullPage: false }));

  return {
    height: h,
    titles: await page.evaluate(() => [...document.querySelectorAll('.attendance-print-title')].length),
  };
}
