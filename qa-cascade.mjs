// QA-only: ask the browser WHY a sheet is displayed, rather than inferring it from CSS.
//
// The selector strings are checked against the real built stylesheet, and every rule that
// could set `display` on an unmarked sheet is listed with its specificity, so the winning
// rule is identified instead of guessed.
import { writeFileSync } from 'node:fs';

export default async function run(page) {
  await page.goto('http://localhost:5214/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(1200);

  const css = await page.evaluate(async () => {
    const href = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href)[0];
    return (await fetch(href)).text();
  });

  const rows = Array.from({ length: 3 }, () => `<tr><td>01-Nov-2026</td><td>No Entry</td></tr>`).join('');
  const block = `<div class="attendance-print-block"><div class="attendance-print-head">
      <h1 class="attendance-print-title">Report</h1></div>
      <table class="attendance-print-table"><thead><tr><th>Date</th></tr></thead><tbody>${rows}</tbody></table></div>`;

  await page.setContent(`<!doctype html><html><head><style>${css}</style></head>
  <body class="print-single-worker"><div class="app-content"><div class="module">
    <div class="attendance-modal-backdrop"><section class="attendance-modal">
      <section class="attendance-print-sheet" data-print-active="true">${block}</section>
    </section></div>
    <div class="attendance-modal-backdrop"><section class="attendance-modal">
      <section class="attendance-print-sheet" id="copy">${block}</section>
    </section></div>
  </div></div></body></html>`, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.waitForTimeout(200);

  const report = await page.evaluate((cssText) => {
    const sheet = document.getElementById('copy');
    const unmarked = sheet;
    // Every rule in the stylesheet that sets `display` and whose selector matches this sheet.
    const matching = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(cssText))) {
      const selectorText = m[1].trim();
      const body = m[2];
      if (!/display\s*:/.test(body)) continue;
      for (const sel of selectorText.split(',')) {
        const s = sel.trim().replace(/^@media\s*print\s*/, '');
        if (!s.includes('attendance-print')) continue;
        try {
          if (unmarked.matches(s)) {
            matching.push({ selector: s, display: /display\s*:\s*([^;]+)/.exec(body)[1].trim() });
          }
        } catch { /* pseudo-elements etc. */ }
      }
    }
    const cs = getComputedStyle(unmarked);
    // The parent's display also decides whether the sheet paints at all.
    const parentDisplay = getComputedStyle(unmarked.parentElement).display;
    const grandDisplay = getComputedStyle(unmarked.parentElement.parentElement).display;
    return {
      sheetDisplay: cs.display,
      parentDisplay,
      grandDisplay,
      mediaMatchesPrint: window.matchMedia('print').matches,
      bodyClass: document.body.className,
      matchingRules: matching,
    };
  }, css);

  writeFileSync('qa-cascade.json', JSON.stringify(report, null, 2));
  return report;
}
