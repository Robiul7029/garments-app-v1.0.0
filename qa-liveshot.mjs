// QA-only: screenshot the live page in print media, viewport at full document height.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(300);
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: 794, height: h + 20 });
  await page.waitForTimeout(200);
  writeFileSync('qa-live-print.png', await page.screenshot({ fullPage: false }));
  return { height: h };
}
