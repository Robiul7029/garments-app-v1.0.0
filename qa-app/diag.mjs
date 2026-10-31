export default async function run(page) {
  const logs = [];
  page.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 250)));
  page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 250)));
  page.on('requestfailed', (r) => logs.push('REQFAIL ' + r.url().slice(0, 120)));
  page.on('response', (r) => { if (r.status() >= 400) logs.push('HTTP' + r.status() + ' ' + r.url().slice(0, 120)); });

  await page.goto('http://localhost:5196/qa-app/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(8000);

  return {
    logs,
    ready: await page.evaluate(() => Boolean(window.__QA_DATA__)),
    scripts: await page.evaluate(() => [...document.scripts].map((s) => s.src || 'inline')),
  };
}
