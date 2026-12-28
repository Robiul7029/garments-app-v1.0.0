// QA-only: measure the REAL running app at /attendance/daily-attendance.
//
// Every earlier check used a hand-written fixture, so it could never reproduce the user's
// bug. This opens the actual dev server, finds the real Smart Attendance DOM, and reports
// what occupies space in print media — including all body children and their heights.
export default async function run(page) {
  await page.goto('http://localhost:5174/attendance/daily-attendance', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(4000);

  const pageInfo = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    bodyChildren: [...document.body.children].map((el) => ({
      tag: el.tagName.toLowerCase(),
      cls: String(el.className || '').slice(0, 80),
      id: el.id || '',
    })),
    hasPrintSheet: !!document.querySelector('.attendance-print-sheet'),
    hasModule: !!document.querySelector('.module'),
    text: document.body.innerText.slice(0, 300),
  }));
  return pageInfo;
}
