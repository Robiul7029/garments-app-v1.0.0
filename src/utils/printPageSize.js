/**
 * The printed page for the Smart Attendance reports.
 *
 * WHY THIS IS A FUNCTION AND NOT A STATIC STRING
 *
 * `@page { size: … }` cannot be scoped to a class or an attribute — it is a per-JOB rule and
 * the last declaration wins, whatever the page is showing. The stylesheet used to declare
 * portrait and then landscape unconditionally, so every attendance job came out LANDSCAPE,
 * including a single worker's month. On landscape A4 a 31-row report no longer fits one sheet
 * and spilled onto a second — read by the user as "the same month printed twice".
 *
 * The page size is therefore injected for the length of ONE print job, from the same helper
 * that marks the sheet:
 *   - a worker's month   -> A4 PORTRAIT  (a single column of dates)
 *   - the batch summary  -> A4 LANDSCAPE (ten columns of numbers)
 *   - the attendance register -> A3 LANDSCAPE (up to 31 day columns plus worker details)
 *   - the monthly matrix -> NO SIZE: the print dialog's Portrait / Landscape decides, and
 *     the sheet's own layout adapts to whichever is chosen
 *
 * The hint is appended to <head> so it out-orders the stylesheet, and removed on `afterprint`
 * with the rest of the print state — so the page returns to normal the moment the dialog
 * closes.
 */
const STYLE_ID = 'attendance-print-page-size';

/**
 * The `@page` rule for a job. Landscape for the batch summary and the register,
 * portrait for one worker's month.
 */
export function pageSizeRule(scope) {
  if (scope === 'bulk') return '@page { size: A4 landscape; margin: 10mm; }';
  // The attendance register is printed on the sheet the user picked in its preview.
  if (scope === 'register' || scope === 'landscape') return '@page { size: A3 landscape; margin: 10mm; }';
  // THE MONTHLY MATRIX DECLARES NO SIZE.
  //
  // It used to force `A4 landscape`, which is wrong for this report in both directions: a
  // forced `size` also fixes the ORIENTATION, so the print dialog opened on Landscape and
  // silently ignored a reader who chose Portrait — the sheet stayed rotated, and because the
  // dialog's page count had already been laid out for the other orientation it spilled onto
  // a second, blank sheet. With no size declared, Portrait prints as Portrait and Landscape
  // as Landscape, and the stylesheet lays the grid out to fit whichever is chosen.
  if (scope === 'matrix') return null;
  if (scope === 'portrait') return '@page { size: A4 portrait; margin: 10mm; }';
  return '@page { size: A4 portrait; margin: 14mm; }';
}

/**
 * Applies the page size for this job and returns the function that undoes it.
 *
 * Called before `window.print()` and undone on `afterprint`, so the two never disagree about
 * which orientation the dialog is printing.
 */
/**
 * Applies the page size for this job and returns the function that undoes it.
 *
 * Called before `window.print()` and undone on `afterprint`, so the two never disagree about
 * which orientation the dialog is printing. A scope whose rule is `null` (the monthly matrix)
 * declares NOTHING and leaves the choice entirely to the print dialog — the injected node is
 * removed rather than left empty, so a size from an earlier job can never linger.
 */
export function applyPrintPageSize(scope) {
  if (typeof document === 'undefined') return () => {};
  const removeNode = () => {
    const current = document.getElementById(STYLE_ID);
    if (current) current.remove();
  };
  const rule = pageSizeRule(scope);
  if (!rule) {
    removeNode();
    return removeNode;
  }
  let node = document.getElementById(STYLE_ID);
  if (!node) {
    node = document.createElement('style');
    node.id = STYLE_ID;
    node.setAttribute('media', 'print');
    document.head.appendChild(node);
  }
  node.textContent = rule;
  return removeNode;
}

/**
 * Runs a print job with a class on <body> and a page size of its own, and only lifts them
 * once the browser says the job is over.
 *
 * `window.print()` returns immediately in most browsers — the dialog is still on screen and
 * the snapshot is taken afterwards — so the job state is cleared on `afterprint`, never on
 * the line after the call. The timeout is the fallback for a browser that never fires the
 * event, so a stuck flag can never follow the user back to the screen.
 *
 * The print rules in the stylesheet read the body class (which block to show, and how wide
 * the table is allowed to grow). The page size is injected ONLY when a job asks for one by
 * passing `scope`: a default of 'worker' meant every job that did not name a size silently got
 * A4 portrait, and a report laid out for landscape then printed on two papers — the second
 * one blank. With no `scope`, the dialog's own Portrait / Landscape choice decides.
 */
export function runPrintJob({ bodyClass, scope = null } = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const body = document.body;
  const clearPageSize = scope ? applyPrintPageSize(scope) : () => {};
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (bodyClass) body.classList.remove(bodyClass);
    clearPageSize();
    window.removeEventListener('afterprint', cleanup);
  };
  if (bodyClass) body.classList.add(bodyClass);
  window.addEventListener('afterprint', cleanup);
  try {
    window.print();
  } finally {
    window.setTimeout(cleanup, 1000);
  }
}
