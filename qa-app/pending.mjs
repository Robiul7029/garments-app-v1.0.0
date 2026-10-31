export default async function run(page) {
  const log = [];
  page.on('request', (r) => log.push('REQ ' + r.url()));
  page.on('requestfinished', (r) => log.push('DONE ' + r.url()));
  page.on('requestfailed', (r) => log.push('FAIL ' + r.url()));
  page.on('console', (m) => log.push('CONSOLE ' + m.type() + ' ' + m.text().slice(0, 160)));
  page.on('pageerror', (e) => log.push('PAGEERR ' + String(e).slice(0, 200)));

  await page.goto('http://localhost:5196/qa-app/', { waitUntil: 'commit', timeout: 60000 });
  await page.waitForTimeout(12000);

  const started = new Set(log.filter((l) => l.startsWith('REQ ')).map((l) => l.slice(4)));
  const done = new Set(log.filter((l) => l.startsWith('DONE ')).map((l) => l.slice(5)));
  const unfinished = [...started].filter((u) => !done.has(u));

  return {
    total: started.size,
    unfinished: unfinished.slice(0, 12),
    console: log.filter((l) => l.startsWith('CONSOLE') || l.startsWith('PAGEERR')).slice(0, 10),
  };
}
