import { readFileSync, writeFileSync } from 'node:fs';

export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await page.waitForSelector('form.hourly-form', { timeout: 30000 });
  await page.locator('.hourly-check-type select').selectOption({ label: 'Table Body Check' });
  await page.waitForTimeout(1200);

  await page.locator('.qc-color-block button.ss-control').first().click();
  await page.waitForTimeout(400);
  const boxes = page.locator('.qc-color-block .ss-option input[type=checkbox]');
  const n = await boxes.count();
  if (n > 0) await boxes.nth(0).click();
  if (n > 1) await boxes.nth(1).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);

  const css = readFileSync('src/index.css', 'utf8');
  // REACT DOES NOT WRITE `selected` ONTO <option>: the live select shows its chosen
  // check type through the DOM property, which outerHTML drops. Without this the
  // saved snapshot would re-open on "Select check type" — looking, wrongly, as if
  // the Color box showed before a check was picked. Stamp the attribute on.
  const markup = await page.evaluate(() => {
    document.querySelectorAll('select').forEach((sel) => {
      [...sel.options].forEach((opt) => {
        if (opt.value === sel.value) opt.setAttribute('selected', 'selected');
        else opt.removeAttribute('selected');
      });
    });
    return document.querySelector('.module').outerHTML;
  });

  const doc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hourly Production — QC Product Check</title>
<style>
body { margin: 0; background: #0b0f14; padding: 20px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; }
${css}
</style>
</head>
<body>
${markup}
</body>
</html>
`;
  writeFileSync('ok.html', doc, 'utf8');
  return { written: doc.length, colors: await page.evaluate(() => [...document.querySelectorAll('.qc-color-data-name')].map((n) => n.innerText.trim())) };
}
