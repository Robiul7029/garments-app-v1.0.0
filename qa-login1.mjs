// QA-only: log in and open the real page.
export default async function run(page, ui) {
  await page.goto('http://localhost:5174/login', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(3000);

  const snap = await ui.snapshot();
  return { url: page.url(), snap };
}
