/**
 * ROBIUL GARMENTS ERP — Hourly Production entry: the slot model.
 *
 * The entry form logs the same day two ways:
 *
 *   HOURLY  the clock slots that ran are ticked, and each gets its own output box
 *   DAY     the whole shift is logged once, in a single Full Day Output box
 *
 * Both modes are stored in the SAME shape — `{ selectedHours: [...], qty: { [process]: { [slot]: qty } } }`
 * — with the Day mode standing in a sentinel slot. Keeping one shape is what lets
 * the day total, the stored row, the CSV export and the Daily/Monthly aggregators
 * read a whole-day entry without a single branch.
 *
 * This module is that model, as pure functions, so the mode rules (Day is
 * exclusive, switching clears the other mode's figures) are unit-tested directly
 * rather than through a rendered form that a static render cannot drive.
 */

/** The sentinel slot meaning "the whole day, logged as one figure". */
export const DAY_MODE = '__DAY__';

/**
 * The slot list a mode selection resolves to.
 *
 * The two modes are ALTERNATIVES, never additions: a whole-day figure sitting
 * beside an hourly figure for the same process would be counted twice, so picking
 * one drops the other. The most recent choice wins, which is what a toggle is
 * expected to do.
 *
 * @param {string[]} picked  the slots the control reported
 * @returns {{ slots: string[], mode: 'day'|'hourly' }}
 */
export function resolveSlots(picked = []) {
  const list = Array.isArray(picked) ? picked : [];
  const pickedDay = list.includes(DAY_MODE);
  if (pickedDay) return { slots: [DAY_MODE], mode: 'day' };
  const clockHours = list.filter((h) => h !== DAY_MODE);
  return { slots: clockHours, mode: 'hourly' };
}

/**
 * One slot toggled on or off, with the mode rules applied.
 *
 * Ticking Day clears the clock hours; ticking a clock hour while Day is selected
 * switches to hourly and keeps only that hour. Unticking the last slot leaves the
 * list empty, which is the form's "nothing recorded yet" state.
 */
export function toggleSlot(current = [], slot) {
  const list = Array.isArray(current) ? current : [];
  const has = list.includes(slot);

  if (slot === DAY_MODE) return has ? [] : [DAY_MODE];

  if (list.includes(DAY_MODE)) return [slot];

  return has ? list.filter((h) => h !== slot) : [...list, slot];
}

/** The mode a slot list represents. */
export function modeOf(slots = []) {
  return (Array.isArray(slots) ? slots : []).includes(DAY_MODE) ? 'day' : 'hourly';
}

/**
 * Rebuilds the per-process quantity map so it holds a box for exactly the slots
 * that are selected.
 *
 * A figure typed in the mode being left is DROPPED rather than carried over: an
 * hourly figure is not a day total, and silently reinterpreting it as one would
 * put a number on the floor nobody entered.
 */
export function pruneQty(qty = {}, processes = [], slots = []) {
  const next = {};
  (Array.isArray(processes) ? processes : []).forEach((p) => {
    const kept = { ...((qty || {})[p] || {}) };
    Object.keys(kept).forEach((slot) => {
      if (!slots.includes(slot)) delete kept[slot];
    });
    next[p] = kept;
  });
  return next;
}

/**
 * The day's productive hours for a slot selection.
 *
 * Day mode is the standard productive shift (the ten hours the clock slots add up
 * to, lunch excluded), so both modes produce the same daily target. Overtime is
 * added on top in either mode.
 *
 * @param {string[]} slots          the selected slots
 * @param {number}   shiftHours      the standard productive shift length
 * @param {number}   overtimeHours   OT committed for the day
 * @param {number}   hourlyHours     the productive hours the clock slots give
 */
export function productiveHoursFor({ slots = [], shiftHours, overtimeHours = 0, hourlyHours = 0 } = {}) {
  const day = modeOf(slots) === 'day';
  const base = day ? shiftHours : hourlyHours;
  return Math.round((base + overtimeHours) * 100) / 100;
}

/** The hour label for a slot: a clock key reads '08:00', anything else as typed. */
export function slotLabel(slot) {
  if (slot === DAY_MODE) return 'Day';
  return /^\d{1,2}$/.test(String(slot)) ? `${slot}:00` : String(slot);
}

/** True when a stored row was logged as a whole day. */
export function isDayRow(row = {}) {
  if (row.mode === 'day') return true;
  return Object.keys(row.hours || {}).includes(DAY_MODE);
}// =============================================================================
// THE UNIFIED ENTRY MODES
// =============================================================================
//
// The one entry form logs four different kinds of production fact. Rather than
// four forms — which is how a floor ends up recording the same day twice, in two
// places, and the reports disagree — there is ONE form whose fields change with
// the mode the supervisor picks at the top:
//
//   hourly  Hourly Production   employee + order + process + a box per clock hour
//   daily   Daily Production    employee + order + process + one Full Day Output
//   line    Total Line Output   employee OPTIONAL — the line's total body output
//   qc      QC Product Check    OK / Alter / Defect pcs (+ defect type), no output
//
// THREE OF THE FOUR ARE OUTPUT
// ----------------------------
// `hourly`, `daily` and `line` all record PIECES PRODUCED, and they share one
// storage shape — `{ qty: { [process]: { [slot]: qty } } }` — so the existing
// aggregators (Daily sheet, Monthly matrix, Overall Summary, Operator Performance)
// read them without a single branch. They differ only in how much of the day the
// figure covers and whether an employee is required:
//
//   hourly  a box per chosen clock slot        employee REQUIRED
//   daily   one box under the DAY sentinel     employee REQUIRED
//   line    one box under the DAY sentinel     employee OPTIONAL (whole line)
//
// A LINE entry with no employee is stored with the employee name the brief's
// reports expect ("Total Line Output"), so a line total lands in the daily sheet
// and the summary as one identifiable row rather than a blank name.
//
// `qc` IS NOT OUTPUT
// ------------------
// A QC Product Check records INSPECTION, not production: pieces checked and how
// they were classified. Counting it as output would inflate every figure the
// factory reads, so it is kept out of the output aggregators entirely and written
// to its own collection. Its derived figures are:
//
//   Total Checked = OK Pcs + Alter Pcs + Defect Pcs + Rework Pcs
//   OK Pcs        = Total Checked - (Alter + Defect + Rework)
//
// which is the brief's auto-calculation, stated here once so the form, the stored
// row and the QC report cannot compute it three different ways.

/** The four entry modes, in the order the selector offers them. */
export const ENTRY_MODES = [
  { key: 'hourly', label: 'Hourly Production', icon: '⏱️', hint: 'One box per hour worked' },
  { key: 'daily', label: 'Daily Production', icon: '📅', hint: 'One Full Day Output box' },
  { key: 'line', label: 'Total Line Output', icon: '🏭', hint: 'Whole line / body output' },
  { key: 'qc', label: 'QC Product Check', icon: '🔍', hint: 'OK / Alter / Defect pieces' },
];

/** The default mode a fresh form opens on — Hourly Production, as the brief says. */
export const DEFAULT_ENTRY_MODE = 'hourly';

/** True when the mode records pieces produced (as opposed to an inspection). */
export function isOutputMode(mode) {
  return mode === 'hourly' || mode === 'daily' || mode === 'line';
}

/** True when the mode requires an employee to be chosen. */
export function modeNeedsEmployee(mode) {
  // The brief makes the employee OPTIONAL for a Total Line Output entry — the
  // figure belongs to the line, not to one operator — and QC is checked by line.
  return mode === 'hourly' || mode === 'daily';
}

/** True when the mode requires a process/operation. */
export function modeNeedsProcess(mode) {
  return mode === 'hourly' || mode === 'daily';
}

/**
 * True when the mode needs an active-hours selection.
 *
 * Only HOURLY asks the supervisor which clock slots ran; Daily and Line log the
 * whole day as one figure (the DAY sentinel), so their hours are the standard
 * shift and the slot control is hidden.
 */
export function modeNeedsHours(mode) {
  return mode === 'hourly';
}

/** The slot list a mode logs against: the clock slots for hourly, else the sentinel. */
export function slotsForMode(mode) {
  return mode === 'hourly' ? [] : [DAY_MODE];
}

/**
 * The config flag that keeps the "Overtime Start Time" section on screen.
 *
 * Set to `false` to hide the section on every mode at once — the switch the
 * brief asks for — without touching the component that renders it. Flipping it
 * back to `true` brings the section straight back: the input, its state handler
 * (`entry.overtimeStart`) and the Add-OT handler are never removed, so nothing
 * has to be rebuilt.
 */
export const SHOW_OVERTIME_SECTION = true;

/**
 * True when the "Overtime Start Time" section belongs on the form.
 *
 * The brief: the section is shown ONLY for Hourly Production. Daily, Total Line
 * Output and QC Product Check hide it, because those modes log the whole day as
 * one figure and an overtime START time would only restate the shift they already
 * assume — the section is dead weight in those three modes.
 *
 * This is a pure predicate rather than an inline `entryMode === 'hourly'` so the
 * visibility rule is stated once and unit-tested directly, exactly like the other
 * mode rules above. When `SHOW_OVERTIME_SECTION` is false the section is hidden
 * everywhere, which is the future-proof toggle: a single flag, no code removed.
 */
export function showsOvertimeSection(mode) {
  if (!SHOW_OVERTIME_SECTION) return false;
  return mode === 'hourly';
}

/** The employee name stored for a line entry logged with no operator. */
export const LINE_EMPLOYEE_LABEL = 'Total Line Output';

/**
 * The employee a row is stored under, resolved from the mode and what was typed.
 *
 * A line entry with nobody named is NOT stored blank: the brief wants the total
 * to appear in the reports, and a blank employee would be an unlabelled row. It
 * is stored under the recognisable "Total Line Output" label instead.
 */
export function resolveEmployee(mode, employee) {
  const name = String(employee || '').trim();
  if (name) return name;
  return mode === 'line' ? LINE_EMPLOYEE_LABEL : '';
}

// ---- QC Product Check ------------------------------------------------------

/** The defect types a QC check can be tagged with. Free text is also accepted. */
export const DEFECT_TYPES = [
  'Skip Stitch', 'Broken Stitch', 'Open Seam', 'Uneven Hem', 'Measurement Out',
  'Fabric Fault', 'Needle Mark', 'Oil Spot', 'Wrong Label', 'Button Defect',
];

/**
 * The defect types the dropdown OFFERS, including any added by hand before.
 *
 * The preset list is extended with the custom values already in use, in the order they
 * were first seen, de-duplicated case-insensitively — the same shape as the employee
 * directory's designation list, so a reason recorded once is selectable for the next
 * check rather than having to be retyped and mis-spelled.
 *
 * Kept as a thin wrapper over `defectTypeOptions`, which is what the dropdown actually
 * consumes: a caller that needs the plain list of NAMES (a test, an export) gets one
 * from here without having to unwrap `{ value, label, hint }` objects.
 *
 * @param {Array} inUse defect types already recorded on earlier checks
 * @returns {string[]} the presets followed by the custom ones in use
 */
export function defectTypesInUse(inUse = []) {
  return defectTypeOptions(inUse, []).map((o) => o.value);
}


/**
 * The QC check's own collection of designations, kept in step with the multi-selects.
 *
 * A QC check may name SEVERAL processes, colours and defect types in one entry — a
 * line running three colours can produce a skip stitch on two of them at once — so
 * each of those fields is a LIST. They are stored as the comma-separated string every
 * existing reader already prints (`row.process`, a CSV cell, a dropdown label), which
 * is the same contract the order form's colour and size fields keep: widening the
 * INPUT must not widen the column's TYPE.
 *
 * `splitValues`/`joinValues` are reused rather than reimplemented, so a value typed
 * with any separator the rest of the app accepts reads back here identically.
 */
export function asList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (value === undefined || value === null) return [];
  return String(value)
    .split(/[,;/|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Joins a list back into the stored string, de-duplicated case-insensitively.
 *
 * The FIRST spelling wins, so a value that matches an existing option keeps that
 * option's casing rather than the casing it happened to be typed in.
 *
 * A plain STRING is accepted as well as an array, and is split on the same separators
 * `asList` accepts before being re-joined. That matters because the single-value key on
 * a stored row (`defect_type`, `process`, `color`) is a string, and a caller that passes
 * one straight through — the record builder, or a re-opened row — must not have its
 * value dropped. `asList` and `joinList` are therefore symmetric: anything one accepts,
 * the other reads.
 */
export function joinList(values) {
  const seen = new Set();
  const out = [];
  asList(values).forEach((value) => {
    const key = value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(value);
  });
  return out.join(', ');
}

/**
 * The QC form's multi-select values, resolved from a stored record.
 *
 * A row written before these fields were multi-value carries a plain string, which
 * reads back as a one-item list — so an old check re-opens with its single process or
 * defect type still selected instead of coming up blank.
 */
export function qcMultiValues(form = {}) {
  return {
    processes: asList(form.processes ?? form.process),
    colors: asList(form.colors ?? form.color),
    defectTypes: asList(form.defect_types ?? form.defect_type),
  };
}

/**
 * The process options a QC check offers: the order's uploaded sheet, plus anything
 * already chosen so a chip is never orphaned by switching orders mid-entry.
 *
 * Unlike the output modes the sheet is a CONVENIENCE here, not a requirement: a QC
 * check is recorded by line, and the process that caused a defect may not be on the
 * sheet at all. A check with no process is therefore valid.
 */
export function qcProcessOptions(sheetProcesses = [], chosen = []) {
  const seen = new Set();
  const out = [];
  const add = (name, hint) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value: clean, label: clean, hint });
  };
  (Array.isArray(sheetProcesses) ? sheetProcesses : []).forEach((p) => add(p, 'On this sheet'));
  (Array.isArray(chosen) ? chosen : []).forEach((p) => add(p, 'Selected'));
  return out;
}

/**
 * The operations a QC check may name as the FAULTY process, for one order.
 *
 * The brief is specific: the Process dropdown is populated with the order's
 * INPUT and OUTPUT processes from its Process Sheet — not the whole operation list.
 * Those two are the operations the sheet itself designates as the line's boundaries
 * (`lineInputProcess` / `lineOutputProcess`, with the older `inputProcess` /
 * `outputProcess` spellings still read), and they are the ones a defect is reported
 * against: a fault is found at the point the line takes work in or hands it out.
 *
 * Falls back to the sheet's whole operation list when the sheet designates NEITHER —
 * a sheet uploaded before those fields existed, or one whose columns were never set.
 * Offering the full list is better than offering nothing, because a QC check must not
 * be blocked by a gap in the sheet's own metadata.
 *
 * @param {object} sheet  the order's latest process sheet, or null
 * @param {Array}  chosen anything already selected, so a chip is never orphaned
 * @returns {Array<{ value, label, hint }>}
 */
export function qcFaultProcessOptions(sheet, chosen = []) {
  const designated = [
    { name: sheet?.lineInputProcess ?? sheet?.inputProcess, hint: 'Input process' },
    { name: sheet?.lineOutputProcess ?? sheet?.outputProcess, hint: 'Output process' },
  ];

  const seen = new Set();
  const out = [];
  const add = (name, hint) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value: clean, label: clean, hint });
  };

  designated.forEach(({ name, hint }) => add(name, hint));

  // Neither designated: fall back to every operation the sheet carries, so the field
  // is still usable rather than empty through no fault of the supervisor's.
  if (out.length === 0) {
    (Array.isArray(sheet?.operations) ? sheet.operations : [])
      .forEach((op) => add(op?.operation, 'On this sheet'));
  }

  (Array.isArray(chosen) ? chosen : []).forEach((p) => add(p, 'Selected'));
  return out;
}

/**
 * The colour options a QC check offers for one order.
 *
 * Strictly the colours ASSIGNED to that order in Order Management, per the brief —
 * `colorsOf` reads the order's own `color` field. Anything already chosen rides along
 * so switching orders mid-check cannot orphan a chip.
 *
 * Unlike the Total Line Output field there is NO standard suggestion list here: the
 * brief asks for the order's colours, and padding the list with colours the order does
 * not carry is what made a check name a colour the garment was never made in. A colour
 * the order lacks is added by hand through the dropdown's own "+ Add" row.
 */
export function qcOrderColorOptions(order, chosen = []) {
  const seen = new Set();
  const out = [];
  const add = (name, hint) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value: clean, label: clean, hint });
  };
  asList(order?.color ?? order?.colors).forEach((c) => add(c, 'On this order'));
  (Array.isArray(chosen) ? chosen : []).forEach((c) => add(c, 'Selected'));
  return out;
}

/**
 * The defect-type options a QC check offers, plus any added by hand.
 *
 * `added` carries the types a supervisor created on an earlier check, so a fault the
 * standard list does not name is selectable next time rather than retyped.
 */
export function defectTypeOptions(added = [], chosen = []) {
  const seen = new Set();
  const out = [];
  const add = (name, hint) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ value: clean, label: clean, hint });
  };
  DEFECT_TYPES.forEach((d) => add(d, ''));
  (Array.isArray(added) ? added : []).forEach((d) => add(d, 'Added by you'));
  (Array.isArray(chosen) ? chosen : []).forEach((d) => add(d, 'Selected'));
  return out;
}

/**
 * One blank row of the "Defects Found" table.
 *
 * The QC records each fault it found as its own row — the defect type, its
 * category, its severity and how many pieces carried it — so a check that found a
 * skip stitch on three pieces and an oil spot on one records both, rather than one
 * lumped count. The same row shape is used by the Daily Production QC form and the
 * Quality Control inspection form, so a row written by one opens in the other.
 */
export function blankDefectRow() {
  return { name: '', category: '', severity: 'Major', qty: '' };
}

/**
 * The defect rows of a stored record, normalised for the form.
 *
 * Accepts the list the form keeps (`defects`), a JSON string of it, or the older
 * single `defect_type` string — so a check written before the rows existed still
 * re-opens with its defect named instead of coming up blank.
 */
export function defectRowsOf(form = {}) {
  let raw = form.defects;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  if (Array.isArray(raw) && raw.length > 0) {
    return raw.map((row) => ({
      name: String(row?.name ?? row?.defect ?? row?.type ?? '').trim(),
      // The STANDARD row: Defect Type, Category, Severity, Qty — the same four
      // fields the Quality Inspection form records.
      category: String(row?.category ?? '').trim(),
      severity: String(row?.severity ?? '').trim() || 'Major',
      qty: row?.qty === undefined || row?.qty === null ? '' : String(row.qty),
    }));
  }
  return asList(form.defect_types ?? form.defect_type)
    .map((name) => ({ name, category: '', severity: 'Major', qty: '' }));
}

/**
 * The defect rows as they are stored: blank rows dropped, quantities numeric.
 *
 * A row with a quantity but no type is kept — the count is real even when the
 * reason was not named — and a row with neither is dropped, so an untouched
 * "+ Add defect row" never lands in the record.
 */
export function cleanDefectRows(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      name: String(row?.name || '').trim(),
      category: String(row?.category || '').trim(),
      severity: String(row?.severity || 'Major').trim() || 'Major',
      qty: Math.max(0, qcNum(row?.qty)),
    }))
    .filter((row) => row.name || row.qty > 0);
}

/**
 * A list with `value` added, or `null` when there is nothing to add.
 *
 * `null` — rather than an unchanged array — for a blank value or one already carried
 * in any casing, so the caller can tell "this was new" from "this was already there"
 * and skip a redundant write.
 */
export function addToList(list = [], value) {
  const clean = String(value || '').trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const key = clean.toLowerCase();
  if (asList(list).some((v) => v.toLowerCase() === key)) return null;
  return [...asList(list), clean];
}

/**
 * The spelling to SELECT for a typed value: the list's own casing when the value is
 * already carried, otherwise the cleaned value as typed.
 *
 * Keeps a multi-select on one canonical spelling, so adding "skip stitch" selects the
 * existing "Skip Stitch" instead of creating a second, differently-cased chip.
 */
export function matchingInList(options = [], value) {
  const clean = String(value || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const key = clean.toLowerCase();
  const hit = (Array.isArray(options) ? options : []).find(
    (o) => String(typeof o === 'string' ? o : o?.value || '').trim().toLowerCase() === key,
  );
  return hit ? String(typeof hit === 'string' ? hit : hit.value) : clean;
}

/** A number from anything a QC box may hold. */
function qcNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * The QC figures, with the brief's auto-calculation applied.
 *
 *   totalChecked = okPcs + alterPcs + defectPcs + reworkPcs
 *
 * Rework / re-check is a separate count of pieces that have to be worked again; it
 * is part of what was checked, so it is added into the total exactly once (it is
 * never also part of the OK count a caller passes).
 *
 * `passRate` is the OK share of everything checked — the figure a QC report
 * ranks lines by — and `defectRate` is the reject share, both zero-safe so a
 * half-filled check never shows "NaN%".
 */
export function computeQcTotals({ okPcs = 0, alterPcs = 0, defectPcs = 0, reworkPcs = 0 } = {}) {
  const ok = qcNum(okPcs);
  const alter = qcNum(alterPcs);
  const defect = qcNum(defectPcs);
  const rework = qcNum(reworkPcs);
  const totalChecked = ok + alter + defect + rework;
  const round1 = (n) => Math.round(n * 10) / 10;
  return {
    okPcs: ok,
    alterPcs: alter,
    defectPcs: defect,
    reworkPcs: rework,
    totalChecked,
    passRate: totalChecked > 0 ? round1((ok / totalChecked) * 100) : 0,
    alterRate: totalChecked > 0 ? round1((alter / totalChecked) * 100) : 0,
    defectRate: totalChecked > 0 ? round1((defect / totalChecked) * 100) : 0,
    reworkRate: totalChecked > 0 ? round1((rework / totalChecked) * 100) : 0,
  };
}

/**
 * The QC figures for the FIVE-BOX table / Final QC layout.
 *
 * TOTAL CHECK QUANTITY IS TYPED; "OK PCS / CHECK COMPLETE" IS CALCULATED.
 *
 * The QC types how many pieces went through the check (``500``), and counts what
 * came out of those pieces as work — Alter, Defect / Reject and Rework. Everything
 * left is the body that passed:
 *
 *   totalChecked ("Total Check Quantity")     = typed (500)
 *   okPcs        ("OK Pcs / Check Complete")  = typed - alter - defect
 *
 * REWORK / RE-CHECK IS NOT SUBTRACTED. A reworked piece is a piece that was already
 * counted as a fault and then mended, so it is back in the pool — taking it off the
 * OK figure a second time would understate the pieces the line can ship. It is
 * recorded and reported (its own rate included), but it does not change OK Pcs.
 *
 * Never negative: a check whose faults exceed the quantity it claims reports 0, so
 * a mis-keyed figure cannot produce "-40 pcs OK". The rates are each bucket's share
 * of the typed quantity.
 *
 * When no quantity is typed (an empty box), the faults are summed instead, so the
 * row still says something sensible before the QC fills the first box in.
 *
 * Zero-safe: an empty check reports 0% rather than "NaN%".
 */
export function computeQcFive({ totalChecked = 0, alterPcs = 0, defectPcs = 0, reworkPcs = 0 } = {}) {
  const alter = Math.max(0, qcNum(alterPcs));
  const defect = Math.max(0, qcNum(defectPcs));
  const rework = Math.max(0, qcNum(reworkPcs));
  // Only Alter and Defect / Reject come off the quantity; Rework is reported, not
  // subtracted (see above).
  const faultTotal = alter + defect;
  const typed = Math.max(0, qcNum(totalChecked));
  // The typed quantity is the truth; only an EMPTY box falls back to the faults.
  const total = totalChecked === '' || totalChecked === null || totalChecked === undefined
    ? faultTotal
    : Math.max(typed, faultTotal);
  const round1 = (n) => Math.round(n * 10) / 10;
  const okPcs = Math.max(0, total - faultTotal);
  return {
    alterPcs: alter,
    defectPcs: defect,
    reworkPcs: rework,
    totalChecked: total,
    // What is left of the quantity checked once Alter and Defect / Reject are taken
    // out — the body that is OK / complete. Never below zero.
    okPcs,
    passRate: total > 0 ? round1((okPcs / total) * 100) : 0,
    alterRate: total > 0 ? round1((alter / total) * 100) : 0,
    defectRate: total > 0 ? round1((defect / total) * 100) : 0,
    reworkRate: total > 0 ? round1((rework / total) * 100) : 0,
  };
}

/**
 * The QC figures for the TWO-BOX layout: Total Checked and Alter / Defect.
 *
 * The brief asks the body-check form to collect only two figures — everything
 * that went through the check, and everything that came out of it needing work or
 * being rejected. Pass and defect percentages are then derived against the total.
 *
 * `totalChecked` is the figure TYPED (the first box).
 *
 * Pass rate is what the check actually passed: the OK pieces over the pieces
 * checked — `(total − alterDefect) / total`. A failed piece that ALSO needed
 * altering would otherwise be counted as both OK and faulty, which is why this
 * is NOT `100 − alterRate`. Alter / defect exceeding the total reads as 0%.
 *
 * Zero-safe: an empty check reports 0% rather than "NaN%".
 */
export function computeQcSummary({ totalChecked = 0, alterDefect = 0 } = {}) {
  const typed = Math.max(0, qcNum(totalChecked));
  const alter = Math.max(0, qcNum(alterDefect));
  const total = Math.max(typed, alter);
  const round1 = (n) => Math.round(n * 10) / 10;
  const okPcs = Math.max(0, total - alter);
  return {
    totalChecked: total,
    alterDefect: alter,
    okPcs,
    alterRate: total > 0 ? round1((alter / total) * 100) : 0,
    passRate: total > 0 ? round1((okPcs / total) * 100) : 0,
  };
}

/**
 * The destinations OK pieces may be routed to when a check is saved.
 *
 * A passing piece still has to go SOMEWHERE, and the two places are different
 * departments with their own ledgers:
 *
 *   wash      -> the Washing Plan / Send to Washing ledger
 *   delivery  -> the Ready for Delivery ledger
 *
 * `collection` is the key the destination module already reads, so routing writes
 * into the screen the department already looks at rather than inventing a third
 * list nobody watches.
 */
export const QC_DESTINATIONS = [
  { value: 'wash', label: 'Ready for Wash', collection: 'send-to-washing', hint: 'Sends the OK pieces to the Washing Plan' },
  { value: 'delivery', label: 'Ready for Delivery', collection: 'ready-for-delivery', hint: 'Sends the OK pieces to Ready for Delivery' },
  // The FINAL check is the last inspection before packing, so its OK pieces go to
  // packing or to the warehouse — not back to wash / delivery.
  { value: 'packing', label: 'Ready to Packing', collection: 'ready-for-packing', hint: 'Sends the OK pieces to Packing' },
  { value: 'warehouse', label: 'Ready to Warehouse', collection: 'ready-for-warehouse', hint: 'Sends the OK pieces to the Warehouse' },
];

/**
 * The destinations a given CHECK TYPE offers.
 *
 *   Final QC Check -> Ready to Packing / Ready to Warehouse
 *   every other    -> Ready for Wash / Ready for Delivery
 *
 * The check type decides where a passing piece can go, so the form never offers a
 * destination that does not apply to the inspection point.
 */
export function qcDestinationsForCheckType(checkType) {
  const final = checkType === QC_CHECK_TYPE_FINAL;
  return QC_DESTINATIONS.filter((d) => (final
    ? d.value === 'packing' || d.value === 'warehouse'
    : d.value === 'wash' || d.value === 'delivery'));
}

/** The destination keys a stored row carries, defaults included. */
export function qcDestinationsOf(form = {}) {
  const stored = form.destinations ?? form.qc_destinations;
  return asList(stored).filter((key) => QC_DESTINATIONS.some((d) => d.value === key));
}

/**
 * The destination an ORDER routes its OK pieces to, by default.
 *
 * The order master carries `wash_type` ("Wash" / "Non-Wash" — see ORDER_FIELDS in
 * orderWorkflow), so a washed garment belongs in the Washing Plan and a garment
 * that never touches water goes straight to Ready for Delivery. The default is
 * applied the moment an Order No is chosen on the QC Product Check form, so the
 * person checking does not have to remember which kind of order this is.
 *
 * Returns `null` when the order is unknown or carries no value: an order this
 * form cannot answer for gets NO default tick rather than a guess. The value is
 * only ever a starting point — the checkboxes stay editable, so the user can
 * override it for a single entry without changing the order.
 *
 * Both spellings an order row may use are accepted (`wash_type` from the Order
 * Input form, `washType` from the ERP shape). "Non-Wash" is tested FIRST, so the
 * substring "wash" inside it can never be read as a wash order.
 */
export function qcDestinationForOrder(order) {
  if (!order) return null;
  const raw = String(order?.wash_type ?? order?.washType ?? '').trim().toLowerCase();
  if (!raw) return null;
  // "non-wash", "non wash", "no wash", "without wash" all mean the same thing.
  if (/non[\s_-]*wash|no[\s_-]*wash/.test(raw)) return 'delivery';
  if (/wash/.test(raw)) return 'wash';
  return null;
}

/**
 * The order's running totals for one destination, up to a date.
 *
 *   routed   the pieces ALREADY in that ledger for this order (plus the quantity this
 *            check is about to add, when `include` is passed) — the achievement figure
 *   pending  what the order still owes that department: PO qty − routed
 *
 * The ledger rows come from the destination module itself (`send-to-washing` carries
 * `qty_sent`, `ready-for-delivery` carries `qty`), so the numbers here are the same
 * ones those screens show. Rows dated after the check date are ignored: "up to today"
 * means what has happened by then, not the whole future plan.
 *
 * Order No is the key. A row without one is skipped rather than guessed at, and a
 * missing PO qty reports 0 pending instead of a negative balance.
 */
export function qcDestinationTotals({ rows = [], order_no = '', poQty = 0, date = '', include = 0 } = {}) {
  const order = String(order_no || '').trim().toLowerCase();
  let routed = 0;
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (!row) return;
    if (String(row.order_no || '').trim().toLowerCase() !== order) return;
    if (!order) return;
    const day = String(row.date || row.date_ready || '').slice(0, 10);
    if (date && day && day > date) return;
    routed += qcNum(row.qty_sent ?? row.qty);
  });
  const achievement = routed + Math.max(0, qcNum(include));
  const orderQty = Math.max(0, qcNum(poQty));
  return {
    routed,
    achievement,
    orderQty,
    pending: orderQty > 0 ? Math.max(0, orderQty - achievement) : 0,
  };
}

/**
 * The repair figures for a Body Reject / Repair Check.
 *
 *   pending   what is STILL un-repaired — fetched by the form from earlier QC data
 *   repaired  typed by the QC, the pieces actually mended
 *   balance   pending − repaired, floored at 0 so an over-claim never shows negative
 *
 * Zero-safe for a half-filled form.
 */
export function qcRepairState({ pending = 0, repaired = 0 } = {}) {
  const open = Math.max(0, qcNum(pending));
  const done = Math.max(0, qcNum(repaired));
  return {
    pending: open,
    repaired: done,
    balance: Math.max(0, open - done),
  };
}

/**
 * How many pieces an earlier line / table check left for repair.
 *
 * A reject that has not been mended is the alter + defect share of the checks
 * recorded BEFORE this one, minus whatever a repair check has already fixed. The
 * form supplies the rows; the arithmetic lives here so it is tested.
 *
 * A row is counted when it belongs to the same order (and style, when both name
 * one), is not itself a repair check, and was taken on or before the repair date.
 * Order No is the key the floor works against, so a check against another order is
 * never folded in — that would offer a QC pieces they never inspected.
 */
export function qcPendingRepairPcs(rows = [], { order_no = '', style = '', date = '' } = {}) {
  const order = String(order_no || '').trim().toLowerCase();
  const wantedStyle = String(style || '').trim().toLowerCase();
  let rejects = 0;
  let repaired = 0;

  (Array.isArray(rows) ? rows : []).forEach((row) => {
    if (!row) return;
    const rowOrder = String(row.order_no || '').trim().toLowerCase();
    const rowStyle = String(row.style || '').trim().toLowerCase();
    if (order && rowOrder && rowOrder !== order) return;
    if (!order && wantedStyle && rowStyle && rowStyle !== wantedStyle) return;
    if (!order && !wantedStyle) return;
    const day = String(row.date || '').slice(0, 10);
    if (date && day && day > date) return;

    if (row.check_type === QC_CHECK_TYPE_REPAIR) {
      repaired += qcNum(row.repaired_pcs ?? row.repaired);
      return;
    }
    // The reject share of an earlier check, in the two shapes a row can carry.
    if (row.alter_pcs !== undefined || row.defect_pcs !== undefined) {
      rejects += qcNum(row.alter_pcs) + qcNum(row.defect_pcs);
      return;
    }
    rejects += qcNum(row.alter_defect_pcs ?? row.defect_qty);
  });

  return Math.max(0, rejects - repaired);
}

/**
 * The collection a QC Product Check is written to.
 *
 * It is the SAME `quality-control` collection the Quality Control screen already
 * reads, in that screen's own shape (`checked`, `defect_qty`, `process`, `line`),
 * so a check logged here appears in the existing QC report immediately and the
 * defect-rate flagging keeps working — no second QC list to reconcile.
 */
export const QC_COLLECTION = 'quality-control';

/**
 * The kinds of body a QC Product Check can inspect.
 *
 * A check is taken either on the line (garments still on the sewing line) or on
 * the finishing table (garments that have left the line) — the same figures, but a
 * different inspection point, and the QC reports need to tell the two apart.
 */
export const QC_CHECK_TYPES = [
  { value: 'Inline Check', label: 'Inline Check' },
  { value: 'End Line Check', label: 'End Line Check' },
  // The FINAL check: the last inspection before the garment is packed. It is
  // taken on a finished body, so it uses the same four figures as an End Line
  // Check (OK / Alter / Defect / Total) — the difference is the inspection POINT,
  // which the QC reports need to tell apart.
  { value: 'Final QC Check', label: 'Final QC Check' },
];

/**
 * The REWORK pass — pieces that failed an earlier check come back here to be
 * repaired. It asks different questions (how much is still un-repaired, how much
 * has been mended, and what is left), so it has its own layout. See `qcRepairState`.
 *
 * It is NOT one of the three inspection points the Check Type dropdown offers: the
 * brief fixes that list to Inline / End Line / Final QC. The value is kept so a
 * repair row written before the list was narrowed still re-opens on its own layout
 * instead of being read as a blank check.
 */
export const QC_CHECK_TYPE_REPAIR = 'Body Reject / Repair Check';

/** The check type a form starts on, so the field is never blank. */
export const DEFAULT_QC_CHECK_TYPE = QC_CHECK_TYPES[0].value;

/**
 * The check types by name.
 *
 * They no longer drive different QC layouts: every inspection point (Inline /
 * End Line / Final QC) opens the SAME entry block — the colour cards plus the
 * five figures (Total Check Quantity, Alter, Defect / Reject, Rework, OK Pcs).
 * The names are kept so the form and the reports compare against a constant
 * rather than a string literal, and so the inspection point still travels with
 * the record.
 */
export const QC_CHECK_TYPE_LINE = 'Inline Check';
export const QC_CHECK_TYPE_TABLE = 'End Line Check';
export const QC_CHECK_TYPE_FINAL = 'Final QC Check';

/**
 * Normalises a stored `check_type` into one of the known values.
 *
 * A repair row keeps its own value (it has its own layout), and anything else
 * unknown or missing falls back to the default, so an older row still renders a
 * sensible dropdown selection.
 */
export function normaliseQcCheckType(value) {
  if (value === QC_CHECK_TYPE_REPAIR) return QC_CHECK_TYPE_REPAIR;
  const match = QC_CHECK_TYPES.find((t) => t.value === value);
  return match ? match.value : DEFAULT_QC_CHECK_TYPE;
}

/**
 * Builds the QC record from a form's values, in the Quality Control screen's
 * stored shape.
 *
 * `checked` is the brief's Total Checked, `defect_qty` is the rejects, and the
 * OK / Alter split rides along on additive keys so the fuller picture is not lost
 * while every existing reader still finds the fields it knows.
 */
export function buildQcRecord(form = {}) {
  // TWO figures (Total Checked + Alter / Defect) are the form's own input. When they
  // are present the OK / alter / defect split is derived from them, so the record can
  // never show a total that disagrees with the boxes. A caller that still passes the
  // old triple (`ok_pcs` / `alter_pcs` / `defect_pcs`) is unchanged.
  const summary = (form.total_checked === undefined && form.alter_defect_pcs === undefined)
    ? null
    : computeQcSummary({ totalChecked: form.total_checked, alterDefect: form.alter_defect_pcs });
  const totals = summary
    ? {
      ...summary,
      // The whole second box is the alter + defect count. It is recorded as ALTER
      // because that is the bucket the floor works from; a reader that needs the
      // rejects alone still finds them on `defect_pcs`, which is 0 in this layout.
      alterPcs: summary.alterDefect,
      defectPcs: 0,
      defectRate: summary.alterRate,
    }
    : computeQcTotals({
      okPcs: form.ok_pcs,
      alterPcs: form.alter_pcs,
      defectPcs: form.defect_pcs,
      reworkPcs: form.rework_pcs ?? form.reworkPcs ?? form.recheck_pcs,
    });
  // The FIFTH box of the table layout. Typed like Alter and Defect / Reject, and
  // carried on the record so a rework / re-check count is never lost.
  const reworkPcs = Math.max(0, qcNum(form.rework_pcs ?? form.reworkPcs ?? form.recheck_pcs));
  // Each of the three multi-value fields is stored as the comma-separated string every
  // existing reader prints. A plain string is accepted too (an older caller, or a
  // re-opened row), which is what `joinList` normalises.
  const processes = joinList(form.processes ?? form.process);
  // The colour boxes are the source when the form supplies them; `colors` is the
  // derived list the form keeps in step. Reading the boxes first means a colour
  // typed into a box is saved even if the derived list has not caught up.
  const colors = joinList(
    Array.isArray(form.qc_color_rows) && form.qc_color_rows.some((r) => String(r || '').trim())
      ? form.qc_color_rows
      : (form.colors ?? form.color),
  );
  // The defect rows are the detailed log; the joined string is derived from them
  // when they carry names, so the two can never disagree.
  const defectRows = cleanDefectRows(form.defects);
  const defectTypes = joinList(
    defectRows.length > 0
      ? defectRows.map((row) => row.name).filter(Boolean)
      : (form.defect_types ?? form.defect_type),
  );
  // The repair pass, when this is a Body Reject / Repair Check.
  const checkType = normaliseQcCheckType(form.check_type ?? form.checkType);
  const isRepair = checkType === QC_CHECK_TYPE_REPAIR;
  const repair = isRepair
    ? qcRepairState({ pending: form.pending_repair_pcs, repaired: form.repaired_pcs })
    : null;
  // Where the OK pieces were routed. An empty list means "not routed yet", which is
  // a valid state — the check is still a record of inspection.
  const destinations = qcDestinationsOf(form);
  return {
    date: form.date,
    order_no: form.order_no || '',
    // WHICH KIND OF CHECK this is — Inline Check or End Line Check. Stored on
    // every QC record so the inspection point travels with the figures.
    check_type: checkType,
    // The repair pass's own three figures. Written only for that check type, so a
    // line or table check never carries a stale repair count.
    ...(repair
      ? { pending_repair_pcs: repair.pending, repaired_pcs: repair.repaired, repair_balance_pcs: repair.balance }
      : {}),
    // Destination routing for the OK pieces, and the OK count those destinations
    // will receive (the form writes that quantity into each chosen ledger).
    destinations,
    destination_ok_pcs: form.ok_pcs_for_destination !== undefined && form.ok_pcs_for_destination !== ''
      ? qcNum(form.ok_pcs_for_destination)
      : totals.okPcs,
    // WHO took the check — a Manpower Management staff member designated QC.
    qc_name: String(form.qc_name ?? form.qcName ?? '').trim(),
    style: form.style || '',
    line: form.line_no || form.line || '',
    // `process` keeps its single-string shape for the QC screen's own readers; the
    // list rides alongside so nothing that already reads `process` has to change.
    process: processes,
    processes: asList(processes),
    color: colors,
    colors: asList(colors),
    // A QC check is recorded BY LINE, so the employee field was removed from the form.
    // The key is still written (empty) so a reader expecting it finds a value rather
    // than undefined — and the supervisor, who does run the check, is carried instead.
    employee: '',
    // The QC who signed the check is the person it happened under, so the same name
    // is carried on `supervisor` too — every existing reader that asks "who checked
    // this" keeps working without knowing about the new field.
    supervisor: form.qc_name || form.supervisor || '',
    // The Quality Control screen's own field names. `defect_qty` is the whole
    // alter + defect figure the second box collected, so the ERP screen's defect
    // rate reads the same number this form showed.
    checked: totals.totalChecked,
    defect_qty: summary ? summary.alterDefect : totals.defectPcs,
    // The two-box layout's own figure, kept by name so a reader never has to add
    // `alter_pcs` and `defect_pcs` back together.
    alter_defect_pcs: summary ? summary.alterDefect : totals.alterPcs + totals.defectPcs,
    // The full QC breakdown, additively.
    ok_pcs: totals.okPcs,
    alter_pcs: totals.alterPcs,
    defect_pcs: totals.defectPcs,
    total_checked: totals.totalChecked,
    // The quantity the QC TYPED as having gone through the table ("Total Check
    // Quantity"). `total_checked` stays the same figure for every existing reader.
    check_qty: totals.totalChecked,
    pass_rate: totals.passRate,
    alter_rate: totals.alterRate,
    defect_rate: totals.defectRate,
    // The single field keeps the string (as the existing QC report reads it) and the
    // list rides alongside for the multi-select to re-open from.
    defect_type: defectTypes,
    defect_types: asList(defectTypes),
    // The colour-wise figures: one entry per colour ticked in the Color
    // multi-select, `{ color, ok_pcs, alter_pcs, defect_pcs, total_checked,
    // alter_defect_pcs, repaired_pcs }`. Kept as data so each colour's own check
    // can be reported separately; the totals above are their sum.
    color_data: Array.isArray(form.color_data) ? form.color_data : [],
    // Rework / Re-check — the table layout's fifth box.
    rework_pcs: reworkPcs,
    // ---- Defects found, inspection proof and the supervisor's notes ----
    // The defect rows are the detailed log of WHAT was found, alongside the counts
    // above: one row per fault, with its own quantity and note. `defect_type` stays
    // the joined string every existing reader prints, so nothing downstream changes.
    defects: defectRows,
    defect_occurrences: defectRows.reduce((sum, row) => sum + row.qty, 0),
    // The attached proof images (name + data URL) and the free-text remarks.
    photos: Array.isArray(form.photos) ? form.photos : [],
    remarks: form.remarks || '',
    comments: form.remarks || '',
    entry_type: 'qc',
  };
}