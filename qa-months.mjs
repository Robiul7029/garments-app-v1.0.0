// QA-only: does the sheet adapt per month, and does it stay ONE page?
// Switches the dialog's month picker to February (28 days) and December (31 days) and compares
// the row height and the resulting PDF page count.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  const measure = async () => page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
    const rows = [...s.querySelectorAll('tbody tr')];
    return {
      rows: rows.length,
      rowH: Math.round(rows[0]?.getBoundingClientRect().height || 0),
      contentH: Math.round(s.querySelector('.attendance-print-block').getBoundingClientRect().height),
      month: document.querySelector('.attendance-modal input[type="month"]')?.value,
    };
  });

  const pdfPages = async () => {
    await page.emulateMedia({ media: 'print' });
    await page.waitForTimeout(300);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    const raw = pdf.toString('latin1');
    writeFileSync(`qa-month-${Date.now()}.pdf`, pdf);
    await page.emulateMedia({ media: 'screen' });
    return Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]);
  };

  const out = {};

  // current month (the dialog opens on the selected month)
  out.current = await measure();
  out.current.pages = await pdfPages();

  // February 2026 — 28 days
  await page.evaluate(() => {
    const input = document.querySelector('.attendance-modal input[type="month"]');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '2026-02');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1200);
  out.february = await measure();
  out.february.pages = await pdfPages();

  // December 2026 — 31 days
  await page.evaluate(() => {
    const input = document.querySelector('.attendance-modal input[type="month"]');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, '2026-12');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(1200);
  out.december = await measure();
  out.december.pages = await pdfPages();

  return out;
}
