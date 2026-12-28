/**
 * ROBIUL GARMENTS ERP — Daily Production Form definition.
 *
 * This file is the single description of the paper form the factory fills in every
 * day ("ART BOUTIQUE SRL ERP Daily Production Form"). The entry modal, the
 * read-only full-sheet modal and the Excel export are all generated from it, so a
 * time slot can never appear on screen but be missing from the downloaded sheet.
 *
 * The three sections mirror the template exactly:
 *   1. Order & Production Details  — one header block
 *   2. Hourly Production Tracking  — one row per hour slot
 *   3. End-of-Day Summary          — derived totals and percentages
 *
 * IMPORTANT — nothing here changes the stored shape of a `daily-production`
 * record: section 1 keeps the original field names (date, employee, style,
 * department, process, quantity), the new header fields are simply additive keys,
 * and section 2 lives on the same document under `hourly`. An existing Firestore /
 * localStorage row that knows nothing about hours still reads and writes fine.
 */

import { splitValues } from './orderWorkflow';
import { dailyTargetFrom, PRODUCTIVE_SHIFT_HOURS } from './workingHours';

// ---- Section 2: the hourly grid -------------------------------------------
// Ten one-hour slots, 08:00 → 18:00, exactly as the template prints them.
export const HOUR_SLOTS = [
  '08:00-09:00', '09:00-10:00', '10:00-11:00', '11:00-12:00', '12:00-13:00',
  '13:00-14:00', '14:00-15:00', '15:00-16:00', '16:00-17:00', '17:00-18:00',
];

/** Columns of the hourly grid, in the template's order. */
export const HOURLY_COLUMNS = [
  { key: 'target', label: 'Hourly Target', type: 'number' },
  { key: 'actual', label: 'Actual Output', type: 'number' },
  { key: 'good', label: 'Good Output', type: 'number', computed: true },
  { key: 'defect', label: 'Defect Qty', type: 'number' },
  { key: 'total', label: 'Total Quantity', type: 'number', computed: true },
  { key: 'cumulative', label: 'Cumulative Output', type: 'number', computed: true },
  { key: 'variance', label: 'Variance (+/-)', type: 'number', computed: true },
  { key: 'remarks', label: 'Remarks', type: 'text' },
];

// ---- Section 1: header / order details ------------------------------------
export const SHIFT_OPTIONS = ['Morning', 'Evening', 'Night', 'General'];
export const FLOOR_OPTIONS = ['Floor-1', 'Floor-2', 'Floor-3', 'Floor-4'];

/**
 * Section 1: PRODUCTION DETAILS.
 *
 * The order's own attributes (Buyer, Order No, Style, Item, Color, Size Range,
 * PO Qty, Floor, Line, Shift, Supervisor) are NOT re-typed here any more. They
 * are registered once in Order Management and pulled in by the style picker, so
 * the floor never retypes what merchandising already entered — and the two can
 * never disagree about a PO quantity.
 *
 * What remains is the field set that genuinely belongs to a day's production:
 * the order reference (`style`, `order_no`, `buyer` — read-only once picked),
 * and the day's own facts (date, department, operation, employee, hours,
 * manpower, target).
 *
 * `readOnlyFromOrder: true` marks a field that is filled by the picker and
 * displayed but not typed. The value is still written to the row, so every
 * existing reader of `row.buyer` / `row.po_qty` / `row.line_no` is unaffected.
 *
 * `legacy: true` marks the keys the original form already wrote, so the export
 * and the read-only sheet can group them as "the fields we always had".
 */
export const ORDER_DETAIL_FIELDS = [
  // The picker fills these. Kept in the list so they render in the sheet and
  // export; marked read-only so they cannot drift from the order master.
  { name: 'buyer', label: 'Buyer', type: 'text', readOnlyFromOrder: true, legacy: true },
  { name: 'order_no', label: 'Order No', type: 'text', readOnlyFromOrder: true, legacy: true },
  { name: 'style', label: 'Style No', type: 'text', required: true, legacy: true },
  { name: 'item', label: 'Product / Item', type: 'text', readOnlyFromOrder: true },
  { name: 'color', label: 'Color', type: 'text', readOnlyFromOrder: true },
  { name: 'size_range', label: 'Size Range', type: 'text', readOnlyFromOrder: true },
  { name: 'po_qty', label: 'PO Qty', type: 'number', readOnlyFromOrder: true, autoNote: true },
  { name: 'floor', label: 'Floor', type: 'text', readOnlyFromOrder: true },
  { name: 'line_no', label: 'Line No', type: 'text', readOnlyFromOrder: true },
  { name: 'shift', label: 'Shift', type: 'text', readOnlyFromOrder: true },
  { name: 'supervisor', label: 'Supervisor', type: 'text', readOnlyFromOrder: true },

  // The day's own production facts — still typed on the floor.
  { name: 'date', label: 'Production Date', type: 'date', required: true, legacy: true, autoNote: true },
  { name: 'department', label: 'Department', type: 'department-select', legacy: true },
  { name: 'process', label: 'Operation / Process', type: 'process-select', legacy: true },
  { name: 'employee', label: 'Employee', type: 'employee-select', legacy: true },
  { name: 'working_hours', label: 'Working Hours', type: 'number', autoNote: true },
  { name: 'manpower', label: 'Manpower', type: 'number' },
  // Daily Target is DERIVED — with several processes it is the sum of their own
  // targets, which are set in the per-process boxes. Marked `computed` so it is
  // not `required`: an empty box here is a normal state mid-entry, and making it
  // required would block the save on a field the supervisor is not meant to type.
  { name: 'daily_target', label: 'Daily Target', type: 'number', autoNote: true, computed: true },
];

/**
 * The one label the unselected Operation field shows, everywhere it is rendered.
 * A single constant so the form, the modal and the printed sheet cannot drift into
 * "Select process…" / "Operation…" spellings of the same empty state.
 */
export const SELECT_PROCESS_LABEL = 'Select Process';

/** Common colours, offered as one-tap suggestions on the Daily Production form. */
export const COLOR_SUGGESTIONS = [
  '01', '16', '33', '40', '42', '44', '70', '72', '76', '83',
];

/** The standard size ladder, offered as one-tap suggestions. */
export const SIZE_PRESETS = [
  '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33', '34',
  '35', '36', '37', '38', '40', '42', '44', '46', '48', '50', '52', '54',
  '56', '58', '60', '62', '64', '90', '92', '94', '96', '98', '100', '102',
  '104', '106', '110', '114', '118',
];

/** Section 1's heading on the form and in the export. */
export const PRODUCTION_DETAILS_TITLE = 'Production Details';

/** Smooth-computing labels for the modal legend and the export header. */
export const FORM_TITLE = 'ART BOUTIQUE SRL ERP Daily Production Form';
export const FORM_SUBTITLE = 'Daily Production';

// ---- Helper accessors ------------------------------------------------------

/** The stored hourly object for a row, always an object (never undefined). */
export function hoursOf(row) {
  return (row && typeof row === 'object' && typeof row.hourly === 'object' && row.hourly) || {};
}

/** The values recorded for one slot, coerced to a plain object. */
export function slotOf(row, slot) {
  const value = hoursOf(row)[slot];
  return (value && typeof value === 'object' && value) || {};
}

export function numeric(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Section 3: End-of-Day Summary.
 *
 * Everything is derived from section 1 + section 2 — the only figures typed by
 * hand are the hourly ones. Percentages are clamped to 0 when their base is 0 so
 * a half-filled form never shows "NaN%".
 *
 * - Cumulative Output    running total of Actual Output across the slots
 * - Variance (+/-)       cumulative actual minus cumulative target
 * - Daily Target vs Actual  target and good output side by side
 * - Good Output          total actual minus total defects (never negative)
 * - Efficiency %         good output against the day's standard target
 * - Target Achievement %  good output against the daily target
 * - Defect Rate %        defects against total actual (DHU-style)
 * - Output to Finishing  the good pieces handed on
 */
export function computeDailySummary(row) {
  const hours = hoursOf(row);

  let totalTarget = 0;
  let totalActual = 0;
  let totalDefect = 0;
  const perHour = [];
  const cumulative = [];

  HOUR_SLOTS.forEach((slot) => {
    const cell = hours[slot] || {};
    const target = numeric(cell.target);
    const actual = numeric(cell.actual);
    const defect = numeric(cell.defect);
    totalTarget += target;
    totalActual += actual;
    totalDefect += defect;
    cumulative.push(totalActual);
    perHour.push({
      slot,
      target,
      actual,
      defect,
      cumulative: totalActual,
      variance: totalActual - totalTarget,
      remarks: cell.remarks || '',
    });
  });

  // `quantity` is the historical "pieces produced" key; when a row predates the
  // hourly grid (or a supervisor only fills the header) it is the good output.
  const headerQuantity = numeric(row && row.quantity);
  const dailyTarget = numeric(row && row.daily_target) || numeric(row && row.target);
  const actual = totalActual || headerQuantity;
  const goodOutput = Math.max(0, actual - totalDefect);

  // Efficiency is measured against the plan the day was given: the daily target
  // when one is set, otherwise the standard target for the operation.
  const efficiencyBase = dailyTarget || totalTarget;
  const efficiency = efficiencyBase > 0 ? (goodOutput / efficiencyBase) * 100 : 0;
  const targetAchievement = dailyTarget > 0 ? (goodOutput / dailyTarget) * 100 : 0;
  const defectRate = actual > 0 ? (totalDefect / actual) * 100 : 0;

  return {
    dailyTarget,
    hourlyTargetTotal: totalTarget,
    actualOutput: actual,
    targetVsActual: { target: dailyTarget, actual: goodOutput },
    cumulativeOutput: totalActual,
    variance: totalActual - totalTarget,
    goodOutput,
    defectQty: totalDefect,
    efficiency: round1(efficiency),
    targetAchievement: round1(targetAchievement),
    defectRate: round1(defectRate),
    outputToFinishing: goodOutput,
    perHour,
    cumulative,
  };
}

/** One decimal, matching how the paper form prints its percentages. */
function round1(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

/**
 * The full stored row for a form submission: section 1 values as typed, plus the
 * hourly grid and a small derived summary. `quantity` is deliberately kept in
 * step with the good output so every existing screen (Production Report, Line
 * Status, Target vs Actual) keeps working without a single change.
 */
export function buildDailyProductionRecord(form) {
  const summary = computeDailySummary(form);
  // `quantity` is mirrored from the good output (total actual minus defects) so
  // every screen that reads the legacy field reports the same figure the new
  // summary shows. When the hourly grid is empty the header quantity is kept.
  const quantity = summary.actualOutput
    ? summary.goodOutput
    : numeric(form && form.quantity);

  // The chosen processes and their own targets. `process` keeps the FIRST one so
  // every existing reader (the grouped table, the export, Line Status) still finds
  // a single operation on the row, while `processes` / `process_targets` carry the
  // full multi-process picture for the screens that want it.
  const processes = splitValues(form && (form.processes ?? form.process));
  const processTargets = (form && form.process_targets) || {};
  // The day's target is the SUM of the per-process targets when they are set — the
  // entry covers several operations, so measuring it against only the first would
  // understate what the line was asked to make.
  const targetSum = processes.reduce(
    (sum, name) => sum + numeric(processTargets[name]),
    0,
  );

  // The per-process sum IS the day's target, so it is written to BOTH the legacy
  // `daily_target` and `target` keys rather than being left empty. `daily_target`
  // is displayed as a derived read-out on the form, so it arrives here blank; a
  // caller that set it explicitly still wins.
  //
  // A MANUAL hourly target overrides all of that: the brief's rule is that the
  // day's target is the hourly target multiplied by the active working hours
  // (lunch excluded), so the Hourly and Daily modules are showing the same figure
  // derived the same way.
  const hourlyTarget = numeric(form && form.hourly_target);
  const workingHours = numeric(form && form.working_hours) || PRODUCTIVE_SHIFT_HOURS;
  const manualDailyTarget = hourlyTarget > 0 ? dailyTargetFrom(hourlyTarget, workingHours) : 0;

  const dailyTarget = manualDailyTarget > 0
    ? manualDailyTarget
    : (targetSum > 0
      ? (numeric(form.daily_target) || targetSum)
      : numeric(form.daily_target) || numeric(form.target));

  return {
    ...form,
    process: processes[0] || form.process || '',
    processes,
    process_targets: processTargets,
    hourly_target: hourlyTarget,
    working_hours: workingHours,
    daily_target: dailyTarget,
    target: dailyTarget,
    quantity,
    hourly: form.hourly || {},
    summary: {
      efficiency: summary.efficiency,
      targetAchievement: summary.targetAchievement,
      defectRate: summary.defectRate,
      goodOutput: summary.goodOutput,
      outputToFinishing: summary.outputToFinishing,
      variance: summary.variance,
      dailyTarget,
      actual: summary.actualOutput,
    },
  };
}

/** A blank hourly grid for a new entry. */
export function emptyHourly() {
  const hourly = {};
  HOUR_SLOTS.forEach((slot) => {
    hourly[slot] = { target: '', actual: '', defect: '', remarks: '' };
  });
  return hourly;
}

// ---- Employee roster -------------------------------------------------------

/**
 * The COMPLETE employee list a production form offers, as picker options.
 *
 * The roster lives in two collections and neither is guaranteed to be filled on
 * its own: `employee-directory` is the ID'd master maintained in Manpower
 * Management, `employees` is the plain name list the rest of the app reads. A
 * deployment write seeds the second from the first, but a cloud round-trip or a
 * repair can leave them out of step — and reading only one of them is what made
 * the Employee box show an empty or partial list.
 *
 * So both are merged, de-duplicated case-insensitively, dormant people (archived
 * or inactive) are left out, and the result is sorted A→Z so the list is
 * predictable to scan. A value already saved on the entry is always included, so
 * opening an old row never silently blanks a name that has since left the roster.
 *
 * Returns `[{ value, label, hint }]` — the shape SearchableSelect consumes.
 */
export function employeeOptions(directory = [], nameList = [], currentValue = '') {
  const seen = new Set();
  const people = [];

  /** Adds one person, remembering their Employee ID and department when known. */
  function add(entry, extra = {}) {
    // A directory row is an object; the legacy name list holds plain strings.
    const clean = String(
      entry && typeof entry === 'object' ? (entry.name || '') : (entry || ''),
    ).trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    people.push({
      name: clean,
      employeeId: String(extra.employeeId || '').trim(),
      department: String(extra.department || '').trim(),
    });
  }

  (Array.isArray(directory) ? directory : []).forEach((record) => {
    if (!record || typeof record !== 'object') return add(record);
    if (record.archived) return;
    if (String(record.status || '').toLowerCase() === 'inactive') return;
    if (record.active === false) return;
    add(record, { employeeId: record.employeeId || record.employee_id, department: record.department });
  });

  (Array.isArray(nameList) ? nameList : []).forEach((entry) => add(entry));
  if (currentValue) add(currentValue);

  people.sort((a, b) => a.name.localeCompare(b.name));

  // The hint is what the search box filters against as well as the name, so typing
  // an Employee ID ("EMP-007") or a department finds the person too — and it reads
  // as useful context under the name in the list.
  return people.map((person) => ({
    value: person.name,
    label: person.name,
    hint: [person.employeeId, person.department].filter(Boolean).join(' · '),
  }));
}
