// QA-only: picture of the filled sheet, 31-day December (the tallest case).
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.evaluate(() => {
    const input = document.querySelector('.attendance-modal input[type="month"]');
    if (input && input.value !== '2026-12') {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '2026-12');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(1200);

  await page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(400);

  const info = await page.evaluate(() => {
    const s = document.querySelector('[data-print-active="true"]');
    const rows = [...s.querySelectorAll('tbody tr')];
    return {
      rows: rows.length,
      rowH: Math.round(rows[0]?.getBoundingClientRect().height || 0),
      contentH: Math.round(s.querySelector('.attendance-print-block').getBoundingClientRect().height),
      first: rows[0]?.querySelector('td')?.textContent,
      last: rows.at(-1)?.querySelector('td')?.textContent,
    };
  });

  await page.setViewportSize({ width: 794, height: 1100 });
  await page.waitForTimeout(200);
  writeFileSync('qa-filled.png', await page.screenshot({ fullPage: false }));
  return info;
}
