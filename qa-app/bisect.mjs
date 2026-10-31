export default async function run(page) {
  const logs = [];
  page.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 200)));
  page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 200)));

  await page.goto('http://localhost:5196/qa-app/', { waitUntil: 'domcontentloaded', timeout: 90000 });

  // Import the chain one link at a time, in the page, and record which one never settles.
  const result = await page.evaluate(async () => {
    const out = {};
    const attempt = async (name, fn) => {
      try {
        const value = await Promise.race([
          fn(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 12000)),
        ]);
        out[name] = value === undefined ? 'ok' : value;
      } catch (e) {
        out[name] = 'FAIL: ' + String(e).slice(0, 160);
      }
    };
    await attempt('appDataStore', async () => Object.keys(await import('/src/services/appDataStore.js')).length);
    await attempt('DataContext', async () => Object.keys(await import('/src/context/DataContext.jsx')).length);
    return out;
  });

  return { result, logs };
}
