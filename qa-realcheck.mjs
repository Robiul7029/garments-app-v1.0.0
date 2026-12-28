export default async function run(page, ui) {
  await page.setViewportSize({ width: 1500, height: 1400 });
  await page.goto('http://localhost:5174/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);
  return page.evaluate(() => ({
    url: location.href,
    title: document.title,
    text: document.body.innerText.slice(0, 300),
    hasLogin: !!document.querySelector('input[type=password]'),
  }));
}
