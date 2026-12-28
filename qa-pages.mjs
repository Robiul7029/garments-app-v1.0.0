// QA-only: find WHICH rule adds the extra pages, by printing the same fixture with one rule
// neutralised at a time. `display: contents` on a fixed/auto-height ancestor is the prime
// suspect — it is the only declaration in the print block that changes the box tree rather
// than a single box.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/qa-print-fixture.html', { waitUntil: 'load', timeout: 45000 });
  await page.emulateMedia({ media: 'print' });

  async function pagesWith(extraCss) {
    await page.evaluate((c) => {
      document.querySelectorAll('style[data-qa]').forEach((n) => n.remove());
      if (c) { const s = document.createElement('style'); s.dataset.qa = '1'; s.textContent = c; document.head.appendChild(s); }
    }, extraCss);
    await page.waitForTimeout(150);
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: true });
    const raw = pdf.toString('latin1');
    return Number(/\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(raw)?.[1]);
  }

  const results = {};
  results.asIs = await pagesWith('');
  results.noDisplayContents = await pagesWith(`
    body > div, body > header, .app-shell, .app-layout, .app-main, .sidebar, .app-header, .attendance-modal-backdrop { display: revert !important; }
  `);
  results.noModalUnclip = await pagesWith(`
    body > div, body > header, .app-shell, .app-layout, .app-main, .sidebar, .app-header, .attendance-modal-backdrop { display: contents !important; }
    .attendance-modal { overflow: visible !important; height: auto !important; position: static !important; padding: 0 !important; margin: 0 !important; }
    .attendance-modal > .attendance-print-sheet, .attendance-modal > .attendance-print-sheet * { overflow: visible !important; max-height: none !important; }
    .attendance-modal .table-wrap { display: none !important; }
    .attendance-modal-header { display: none !important; }
  `);
  results.bodyHeightAuto = await pagesWith(`
    body > div, body > header, .app-shell, .app-layout, .app-main, .sidebar, .app-header, .attendance-modal-backdrop { display: contents !important; }
    html, body { height: auto !important; margin: 0 !important; padding: 0 !important; }
    .attendance-modal { overflow: visible !important; height: auto !important; position: static !important; padding: 0 !important; margin: 0 !important; }
    .attendance-modal .table-wrap, .attendance-modal-header { display: none !important; }
    .attendance-print-sheet:not([data-print-active='true']) { display: none !important; }
  `);

  writeFileSync('qa-pages.json', JSON.stringify(results, null, 2));
  return results;
}
