// QA-only: open the Monthly Summary accordion, then one worker's View Days dialog.
export default async function run(page, ui) {
  const snap = await ui.snapshot();
  const summary = snap.match(/@(e\d+) button "Monthly Summary — /)?.[1];
  if (!summary) return { error: 'no Monthly Summary header', snap };

  await ui.click(summary);
  await page.waitForTimeout(1500);

  const snap2 = await ui.snapshot();
  const viewDays = snap2.match(/@(e\d+) button "View Days"/)?.[1];
  if (!viewDays) return { error: 'no View Days button', snap: snap2.slice(0, 2000) };

  await ui.click(viewDays);
  await page.waitForTimeout(1500);
  return { ok: true, snap: (await ui.snapshot()).slice(0, 1200) };
}
