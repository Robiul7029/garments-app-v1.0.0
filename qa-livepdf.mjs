// QA-only: generate the PDF from the LIVE page (Chrome's own pagination) and report the real
// page count and paper size — the numbers the print dialog shows the user.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.waitForTimeout(1000);

  await page.evaluate(() => {
    document.querySelectorAll('[data-print-active]').forEach((e) => e.removeAttribute('data-print-active'));
    const s = document.querySelector('.attendance-print-sheet:not(.attendance-print-bulk)');
    if (s) s.setAttribute('data-print-active', 'true');
    document.body.classList.add('print-single-worker');
  });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(400);

  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  writeFileSync('qa-live.pdf', pdf);
  const raw = pdf.toString('latin1');

  return {
    pdfPages: Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]),
    mediaBox: /\/MediaBox\s*\[([^\]]+)\]/.exec(raw)?.[1],
    docHeight: await page.evaluate(() => document.documentElement.scrollHeight),
  };
}
