export default async function run(page) {
  return page.evaluate(() => ({
    bodyStart: document.body.innerText.slice(0, 300),
    hasPlanHeading: document.body.innerText.includes('Finishing Plan'),
    hasOldSub: document.body.innerText.includes('Sorted by delivery urgency'),
  }));
}
