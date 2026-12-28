/**
 * ROBIUL GARMENTS ERP — Daily Cutting Production Report.
 *
 * The logic behind the Cutting Department's daily sheet, kept out of the component
 * so the form, the saved record and the printable sheet all agree on the numbers.
 *
 * WHAT THE REPORT IS
 * ------------------
 * One report is one DAY for one cutting floor. It has three parts:
 *
 *   header    the date, how many people worked, and who supervised
 *   results   one row per cut / process stage — what was cut, how much went through
 *             and how much is left
 *   plan      what is planned for TOMORROW, as a summary line plus detail rows
 *
 * WHY THE TOTALS LIVE HERE
 * ------------------------
 * A supervisor adds and deletes rows while filling the sheet, so the summary under
 * the table is recalculated on every keystroke. If that arithmetic lived in the JSX it
 * would be re-derived a second time by the print page and a third time by the report
 * list, and the three could disagree. They are computed once, by `totalsOf`, and
 * stored WITH the record on save so a printed past report still shows the figure that
 * was true that day.
 */

// ---- Stages -----------------------------------------------------------------

/**
 * The stages a cutting floor reports against, in the order the work moves.
 *
 * Free text is still accepted (a factory names its own steps), so this is a set of
 * suggestions for the dropdown rather than a closed list. The four after "Cut" are the
 * brief's own examples.
 */
export const CUTTING_STAGES = [
  'Cut',
  'Pres',
  'Number',
  'Separate',
  'Ready for Production',
];

// ---- Blank shapes -----------------------------------------------------------

/** One production-results row. Numbers stay STRINGS while editing, so a box can be empty. */
export function blankResultRow() {
  return {
    stage: '',
    client_style: '',
    order_no: '',
    color: '',
    output_qty: '',
    rest_qty: '',
  };
}

/** One planning row for tomorrow. */
export function blankPlanRow() {
  return {
    style: '',
    model: '',
    color: '',
    target_pcs: '',
  };
}

/** A brand-new report, dated today. */
export function blankReport(today = new Date().toISOString().slice(0, 10)) {
  return {
    date: today,
    total_persons: '',
    supervisor: '',
    results: [blankResultRow()],
    plan_summary: '',
    plan_total: '',
    plan: [blankPlanRow()],
    signature: '',
  };
}

// ---- Numbers ----------------------------------------------------------------

/** A stored figure as a number. Anything unreadable counts as 0, never NaN. */
export function qty(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * The column totals shown under the production table and on the printed sheet.
 *
 * `total_plan` is the day's plan figure at the top of the planning section, OR the sum
 * of the planning rows when that box is left empty — whichever the supervisor actually
 * filled in. The two are shown separately so a report where they disagree is visible
 * rather than silently reconciled.
 */
export function totalsOf(report = {}) {
  const results = Array.isArray(report.results) ? report.results : [];
  const plan = Array.isArray(report.plan) ? report.plan : [];

  const output = results.reduce((sum, row) => sum + qty(row?.output_qty), 0);
  const rest = results.reduce((sum, row) => sum + qty(row?.rest_qty), 0);
  const planRowsTotal = plan.reduce((sum, row) => sum + qty(row?.target_pcs), 0);
  const planTotalDeclared = qty(report.plan_total);

  return {
    output,
    rest,
    planRows: plan.length,
    planRowsTotal,
    // What the header should show: the declared plan figure when there is one,
    // otherwise the detail rows added up.
    totalPlan: planTotalDeclared > 0 ? planTotalDeclared : planRowsTotal,
    // A declared total that disagrees with its own rows is worth flagging.
    planMismatch: planTotalDeclared > 0 && planRowsTotal > 0 && planTotalDeclared !== planRowsTotal,
    resultRows: results.length,
  };
}

// ---- Validation -------------------------------------------------------------

/**
 * What must be filled in before the report can be saved.
 *
 * Only the header is mandatory. A supervisor may save a day with no cut rows (the floor
 * was idle, or the sheet is being started), but a report with NO date or NO supervisor
 * cannot be filed or signed, so those two are enforced. Rows that are entirely empty are
 * ignored rather than reported as incomplete — a freshly added, untouched row is not an
 * error.
 */
export function validateReport(report = {}) {
  const errors = [];
  if (!String(report.date || '').trim()) errors.push('Please choose the report date.');
  if (!String(report.supervisor || '').trim()) errors.push('Please enter the supervisor name.');

  const persons = String(report.total_persons ?? '').trim();
  if (persons !== '' && qty(persons) < 0) errors.push('Total persons cannot be negative.');

  // A results row with a quantity but no stage cannot be read back meaningfully.
  (report.results || []).forEach((row, i) => {
    const hasData = ['order_no', 'client_style', 'color', 'output_qty', 'rest_qty']
      .some((key) => String(row?.[key] ?? '').trim() !== '');
    if (hasData && !String(row?.stage || '').trim()) {
      errors.push(`Row ${i + 1} in Production Results needs a Cut / Process Stage.`);
    }
  });

  return errors;
}

// ---- Saving -----------------------------------------------------------------

/**
 * The record written to Firestore.
 *
 * Numbers are converted here, once, so every reader — the list, the print sheet, an
 * export — gets a real number rather than a string that happened to be numeric. Blank
 * rows are dropped: an untouched row left at the bottom of the form must not become a
 * row of zeros in the saved report.
 */
export function toRecord(report = {}) {
  const isBlank = (row, keys) => keys.every((key) => String(row?.[key] ?? '').trim() === '');

  const results = (report.results || [])
    .filter((row) => !isBlank(row, ['stage', 'client_style', 'order_no', 'color', 'output_qty', 'rest_qty']))
    .map((row) => ({
      stage: String(row.stage || '').trim(),
      client_style: String(row.client_style || '').trim(),
      order_no: String(row.order_no || '').trim(),
      color: String(row.color || '').trim(),
      output_qty: qty(row.output_qty),
      rest_qty: qty(row.rest_qty),
    }));

  const plan = (report.plan || [])
    .filter((row) => !isBlank(row, ['style', 'model', 'color', 'target_pcs']))
    .map((row) => ({
      style: String(row.style || '').trim(),
      model: String(row.model || '').trim(),
      color: String(row.color || '').trim(),
      target_pcs: qty(row.target_pcs),
    }));

  const cleaned = {
    date: String(report.date || '').slice(0, 10),
    total_persons: qty(report.total_persons),
    supervisor: String(report.supervisor || '').trim(),
    results,
    plan_summary: String(report.plan_summary || '').trim(),
    plan_total: qty(report.plan_total),
    plan,
    signature: String(report.signature || '').trim(),
  };

  // The totals are stored WITH the record, so a past report prints the figures that
  // were true when it was filed, even if the rows are edited later.
  return { ...cleaned, totals: totalsOf(cleaned) };
}

// ---- Reading a stored record back into the form -----------------------------

/**
 * A saved report as form state.
 *
 * Every box is a STRING again while editing (a number input cannot hold `null`), and a
 * stored report with no rows still opens with one empty row so the table is editable
 * rather than absent.
 */
export function toForm(report = {}) {
  const str = (v) => (v === undefined || v === null ? '' : String(v));
  const results = (report.results || []).map((row) => ({
    stage: str(row.stage),
    client_style: str(row.client_style),
    order_no: str(row.order_no),
    color: str(row.color),
    output_qty: str(row.output_qty),
    rest_qty: str(row.rest_qty),
  }));
  const plan = (report.plan || []).map((row) => ({
    style: str(row.style),
    model: str(row.model),
    color: str(row.color),
    target_pcs: str(row.target_pcs),
  }));

  return {
    date: str(report.date).slice(0, 10) || new Date().toISOString().slice(0, 10),
    total_persons: str(report.total_persons),
    supervisor: str(report.supervisor),
    results: results.length > 0 ? results : [blankResultRow()],
    plan_summary: str(report.plan_summary),
    plan_total: str(report.plan_total),
    plan: plan.length > 0 ? plan : [blankPlanRow()],
    signature: str(report.signature),
  };
}
