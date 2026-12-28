// QA-only: the picture, from the REAL structure fixture.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/qa-real-structure.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(250);
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: 794, height: h + 20 });
  await page.waitForTimeout(200);
  writeFileSync('qa-real-final.png', await page.screenshot({ fullPage: false }));
  return { height: h };
}
