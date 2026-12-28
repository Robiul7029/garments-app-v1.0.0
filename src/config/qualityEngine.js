/**
 * ROBIUL GARMENTS ERP — Garments Quality Management engine.
 *
 * One pure, testable module behind the whole Quality Management module:
 *
 *   - the shared vocabulary (inspection types, defect categories, severities,
 *     rework statuses, roles and their permissions),
 *   - the metric arithmetic (Defect Rate, DHU, First Pass Yield, Pass Rate),
 *     kept SEPARATE on purpose: one garment can carry several defects, so
 *     "how many pieces failed" and "how many defects were found" are two
 *     different questions and must never collapse into one figure,
 *   - the AQL inspection-plan lookup (ISO 2859-1 single sampling, normal,
 *     general inspection levels I / II / III),
 *   - the smart-alert rules, each a pure predicate over the inspection rows,
 *   - the report builders used by the Excel / CSV / PDF exports.
 *
 * The collections this module reads are the ones `config/erpSchema.js`
 * already declares for quality (`inlineQc`, `endLineQc`, `finalInspections`,
 * `defectCategories`) plus the two the module adds (`reworkJobs`,
 * `qualitySettings`). The legacy `quality-control` collection written by the
 * Unified Entry Modal is still read — see `qualityAnalytics.js` — so no
 * historical record is lost.
 */

import { toNumber, toDateKey, parseDate } from '../utils/erpCalculations';
// The QC roster rule is the SAME one Manpower Management uses, so the two screens
// cannot disagree about who is a QC. `isQcStaff` matches "QC", "QC Inspector",
// "Sr. QC", "Quality Controller" … and `isSelectable` drops inactive / archived
// records. Imported rather than re-implemented: a second copy of the rule is how
// the dropdown and the roster drift apart.
import { isQcStaff, isSelectable } from './employeeDirectory';

// =============================================================================
// 1. VOCABULARY
// =============================================================================

/** The three inspection points the brief asks for, plus the legacy body check. */
export const INSPECTION_TYPES = [
  {
    key: 'inline',
    label: 'Inline Inspection',
    shortLabel: 'Inline',
    collection: 'inlineQc',
    icon: '🔎',
    description: 'Checks taken ON the sewing line, operation by operation, while the garment is being built.',
  },
  {
    key: 'endline',
    label: 'End-Line Inspection',
    shortLabel: 'End-Line',
    collection: 'endLineQc',
    icon: '🧵',
    description: 'A check on the finished body as it leaves the line — pass / rework / reject per line.',
  },
  {
    key: 'final',
    label: 'Final Inspection',
    shortLabel: 'Final',
    collection: 'finalInspections',
    icon: '✅',
    description: 'AQL sampling inspection before shipment — critical, major and minor defects against the acceptance number.',
  },
];

export const INSPECTION_COLLECTIONS = INSPECTION_TYPES.map((t) => t.collection);

export function inspectionTypeOf(key) {
  const clean = String(key || '').toLowerCase();
  return INSPECTION_TYPES.find((t) => t.key === clean) || null;
}

export function inspectionCollectionOf(row = {}) {
  return String(row.sourceCollection || inspectionTypeOf(row.type)?.collection || 'quality-control');
}

/** Inspection result values, used by the end-line and final forms. */
export const INSPECTION_RESULT = {
  PASS: 'Passed',
  FAIL: 'Failed',
  PENDING: 'Pending',
  REWORK: 'Rework',
  REVIEW: 'Under Review',
};

export const INSPECTION_RESULTS = Object.values(INSPECTION_RESULT);

/** Defect severities, worst first. The order drives the severity ranking. */
export const SEVERITIES = ['Critical', 'Major', 'Minor'];
export const SEVERITY_RANK = { Critical: 0, Major: 1, Minor: 2 };

export const SHIFTS = ['Day', 'Morning', 'Evening', 'Night'];

export const DEPARTMENTS = ['Sewing', 'Cutting', 'Finishing', 'Washing', 'Packing', 'Store'];

/**
 * The defect categories the central defect library is filed under. Each carries
 * the prefix its generated defect codes use, so a code reads at a glance.
 */
export const DEFECT_CATEGORIES = [
  { key: 'stitching', label: 'Stitching Defects', prefix: 'ST', icon: '🪡' },
  { key: 'fabric', label: 'Fabric Defects', prefix: 'FB', icon: '🧶' },
  { key: 'measurement', label: 'Measurement Defects', prefix: 'MS', icon: '📏' },
  { key: 'trimming', label: 'Trimming Defects', prefix: 'TR', icon: '✂️' },
  { key: 'printing', label: 'Printing Defects', prefix: 'PR', icon: '🖨️' },
  { key: 'embroidery', label: 'Embroidery Defects', prefix: 'EM', icon: '🧵' },
  { key: 'finishing', label: 'Finishing Defects', prefix: 'FN', icon: '🧷' },
  { key: 'packing', label: 'Packing Defects', prefix: 'PK', icon: '📦' },
];

export const DEFECT_CATEGORY_KEYS = DEFECT_CATEGORIES.map((c) => c.key);

export function defectCategoryOf(key) {
  const clean = String(key || '').toLowerCase();
  const byKey = DEFECT_CATEGORIES.find((c) => c.key === clean);
  if (byKey) return byKey;
  const byLabel = DEFECT_CATEGORIES.find((c) => c.label.toLowerCase() === clean);
  return byLabel || null;
}

/**
 * A readable defect code: the category prefix + the initials of the name.
 * "Open Seam" in Stitching becomes "ST-OPSE". Two defects that collide keep
 * whatever the form lets the user type over it — the code is editable.
 */
export function defectCode(prefix, name) {
  const initials = String(name || '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 4);
  return `${prefix || 'DF'}-${initials || 'GEN'}`;
}

/** Rework workflow statuses and the forward order they move in. */
export const REWORK_STATUS = {
  PENDING: 'Pending',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
};

export const REWORK_STATUSES = Object.values(REWORK_STATUS);

/** The badge tone a rework status (or inspection result) carries. */
export function statusTone(label) {
  const text = String(label || '').toLowerCase();
  if (/(reject|fail|cancel|critical|overdue)/.test(text)) return 'danger';
  if (/(pending|progress|rework|watch|review|under review|hold|partial)/.test(text)) return 'warning';
  if (/(pass|complete|approv|done|active)/.test(text)) return 'success';
  return 'neutral';
}

// =============================================================================
// 2. METRICS — one definition each, used everywhere
// =============================================================================

/** Absolute zero-guard: a rate over nothing is 0, never NaN or Infinity. */
export function rate(numerator, denominator, decimals = 1) {
  const n = toNumber(numerator);
  const d = toNumber(denominator);
  if (!(d > 0)) return 0;
  const factor = 10 ** decimals;
  return Math.round((n / d) * 100 * factor) / factor;
}

/**
 * The Defect Rate — the share of CHECKED PIECES that carried at least one
 * defect. A piece with three defects still counts once here.
 */
export function defectRate(defectivePieces, checkedPieces) {
  return rate(defectivePieces, checkedPieces);
}

/**
 * DHU — Defects per Hundred Units. The count of DEFECT OCCURRENCES (a piece
 * with three faults contributes three) per hundred pieces checked.
 */
export function dhu(defectOccurrences, checkedPieces) {
  return rate(defectOccurrences, checkedPieces);
}

/**
 * First Pass Yield — the share of inspected pieces that passed the FIRST time,
 * with no rework and no rejection.
 */
export function firstPassYield(firstTimePassed, inspectedPieces) {
  return rate(firstTimePassed, inspectedPieces);
}

/**
 * Normalises one stored inspection row of ANY of the three types into the same
 * reporting shape. This is the only place the field names of the three
 * collections are known; every aggregator above it works on this shape.
 *
 * The fallback order is deliberate: a hand-entered legacy row may carry only
 * `checked` / `defect_qty`, so the checked figure falls back through the
 * split total, then `total_checked`, then `checked`.
 *
 * @returns {{
 *   id, type, date, buyer, style, po, line, department, operation, inspector,
 *   shift, checked, passed, defective, defectOccurrences, rework, rejected,
 *   firstPass, criticalDefects, defects, result
 * }}
 */
export function normaliseInspection(row = {}, type) {
  const kind = type || row.inspectionType || row.inspection_type || row.entry_type || 'inline';
  const checked = toNumber(row.checkedQty ?? row.checked ?? row.totalChecked ?? row.inspectionQty);
  const passed = toNumber(row.passedQty ?? row.passed ?? row.ok_pcs);
  const rework = toNumber(row.reworkQty ?? row.rework ?? row.alter_pcs);
  const rejected = toNumber(row.rejectQty ?? row.rejected ?? row.reject_pcs);
  // A legacy QC row carries `defect_qty` as the DEFECT OCCURRENCES, while the
  // module's own rows carry `defectQty` as the defective PIECES. Both are kept
  // apart here so the two metrics stay honest however the row was written.
  const occurrences_field = row.defectOccurrences ?? row.defect_occurrences;
  const declared = row.defectQty !== undefined ? toNumber(row.defectQty)
    : row.defectiveQty !== undefined ? toNumber(row.defectiveQty)
      : row.defectPcs !== undefined ? toNumber(row.defectPcs)
        : row.defect_pcs !== undefined ? toNumber(row.defect_pcs)
          : (occurrences_field !== undefined ? 0 : toNumber(row.defect_qty));
  const defective = declared || Math.max(0, checked - passed);
  const defectList = Array.isArray(row.defects)
    ? row.defects
    : (Array.isArray(row.defect_rows) ? row.defect_rows : []);
  const occurrences = toNumber(occurrences_field)
    || defectList.reduce((sum, d) => sum + toNumber(d.qty ?? d.count ?? d.occurrences), 0)
    || (row.defect_qty !== undefined && row.defectQty === undefined ? toNumber(row.defect_qty) : 0)
    || defective;
  const critical = toNumber(row.criticalDefects ?? row.critical_defects)
    || defectList
      .filter((d) => String(d.severity || '').toLowerCase() === 'critical')
      .reduce((sum, d) => sum + toNumber(d.qty ?? d.count), 0);
  // First pass = what passed WITHOUT rework. Never negative.
  const firstPass = row.firstPass !== undefined
    ? toNumber(row.firstPass)
    : Math.max(0, passed);

  return {
    id: row.id ?? '',
    type: kind,
    date: row.date ? toDateKey(row.date) : '',
    time: row.createdAt || row.created_at || row.inspectedAt || row.updatedAt || '',
    buyer: String(row.buyer ?? row.buyer_name ?? '').trim(),
    orderId: String(row.orderId ?? row.order_id ?? '').trim(),
    style: String(row.style ?? row.styleNo ?? row.style_no ?? '').trim(),
    orderNo: String(row.orderNo ?? row.order_no ?? '').trim(),
    poNo: String(row.poNo ?? row.po_no ?? row.po ?? '').trim(),
    poQty: toNumber(row.poQty || row.po_qty || row.orderQty || row.order_qty),
    modelNo: String(row.modelNo ?? row.model_no ?? row.modelNumber ?? row.model_number ?? '').trim(),
    modelName: String(row.modelName ?? row.model_name ?? '').trim(),
    workType: String(row.workType ?? row.work_type ?? '').trim(),
    productType: String(row.productType ?? row.product_type ?? '').trim(),
    // Keep `po` as the legacy filter / alert key, preferring the actual PO while
    // allowing older rows that stored only an order number to remain searchable.
    po: String(row.poNo ?? row.po_no ?? row.po ?? row.orderNo ?? row.order_no ?? '').trim(),
    line: String(row.line ?? row.lineNo ?? row.line_no ?? '').trim(),
    department: String(row.department ?? '').trim(),
    operation: String(row.operation ?? row.process ?? row.operationName ?? '').trim(),
    inspector: String(row.inspector ?? row.qc_name ?? row.qcName ?? row.supervisor ?? '').trim(),
    shift: String(row.shift ?? '').trim(),
    color: String(row.color ?? '').trim(),
    size: String(row.size ?? '').trim(),
    checked,
    passed,
    defective: Math.min(defective, checked),
    defectOccurrences: Math.max(occurrences, 0),
    rework: Math.max(rework, 0),
    rejected: Math.max(rejected, 0),
    firstPass,
    criticalDefects: critical,
    defects: defectList,
    result: String(row.result ?? row.inspectionResult ?? row.status ?? '').trim(),
    remarks: String(row.remarks ?? row.comments ?? '').trim(),
    raw: row,
  };
}

/**
 * The KPI headline for a set of inspection rows.
 *
 * `rows` may already be normalised or raw; normalisation is idempotent and
 * cheap. Every derived figure is zero-safe.
 */
export function summariseInspections(rows = []) {
  const list = (Array.isArray(rows) ? rows : [])
    .map((row) => (row && row.checked !== undefined && row.raw ? row : normaliseInspection(row)));
  const totals = list.reduce((acc, r) => {
    acc.checked += r.checked;
    acc.passed += r.passed;
    acc.defective += r.defective;
    acc.occurrences += r.defectOccurrences;
    acc.rework += r.rework;
    acc.rejected += r.rejected;
    acc.firstPass += r.firstPass;
    acc.critical += r.criticalDefects;
    return acc;
  }, {
    checked: 0, passed: 0, defective: 0, occurrences: 0,
    rework: 0, rejected: 0, firstPass: 0, critical: 0,
  });

  return {
    ...totals,
    entries: list.length,
    defectRate: defectRate(totals.defective, totals.checked),
    dhu: dhu(totals.occurrences, totals.checked),
    fpy: firstPassYield(totals.firstPass, totals.checked),
    passRate: rate(totals.passed, totals.checked),
    reworkRate: rate(totals.rework, totals.checked),
    rejectionRate: rate(totals.rejected, totals.checked),
  };
}

/**
 * Folds several inspection types into ONE row set. Used by the dashboard, which
 * reports the factory as a whole; the module screens report one type at a time.
 */
export function flattenInspections(sources = {}) {
  const out = [];
  INSPECTION_TYPES.forEach(({ key }) => {
    const rows = sources[key];
    if (!Array.isArray(rows)) return;
    rows.forEach((row) => out.push({ ...normaliseInspection(row, key), type: key }));
  });
  return out;
}

/**
 * A date-key comparison that tolerates a missing date. A dateless row is only
 * kept when no date filter is active: it cannot be placed on a calendar, so a
 * date filter must not silently include it.
 */
function inDateRange(dayKey, { date = '', from = '', to = '' } = {}) {
  if (date) return dayKey === date;
  if (from && (!dayKey || dayKey < from)) return false;
  if (to && (!dayKey || dayKey > to)) return false;
  return true;
}

/** Lower-cased, trimmed needle for a "contains" match. */
function includes(haystack, needle) {
  const n = String(needle || '').trim().toLowerCase();
  if (!n) return true;
  return String(haystack || '').toLowerCase().includes(n);
}

/**
 * Applies the dashboard / table filters to normalised inspection rows.
 *
 * All filters are optional and an empty one is ignored. `search` is the global
 * search of the data table and matches order and PO numbers, buyer, style,
 * line, operation and inspector.
 */
export function filterInspections(rows = [], filters = {}) {
  const {
    date, from, to, buyer = '', style = '', po = '', line = '', department = '',
    type = '', inspector = '', status = '', search = '', orderId = '', orderNo = '', orderStyle = '',
  } = filters;
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (!inDateRange(r.date, { date, from, to })) return false;
    if (buyer && r.buyer.toLowerCase() !== String(buyer).toLowerCase()) return false;
    if (style && r.style.toLowerCase() !== String(style).toLowerCase()) return false;
    if (orderId || orderNo || orderStyle) {
      if (orderId && r.orderId && String(r.orderId) !== String(orderId)) return false;
      if (orderNo && r.orderNo.toLowerCase() !== String(orderNo).toLowerCase()) return false;
      if (orderStyle && r.style.toLowerCase() !== String(orderStyle).toLowerCase()) return false;
    }
    if (po && ![r.orderNo, r.poNo, r.po].some((value) => String(value || '').toLowerCase() === String(po).toLowerCase())) return false;
    if (line && r.line.toLowerCase() !== String(line).toLowerCase()) return false;
    if (department && r.department.toLowerCase() !== String(department).toLowerCase()) return false;
    if (type && r.type !== type) return false;
    if (inspector && r.inspector.toLowerCase() !== String(inspector).toLowerCase()) return false;
    if (status && String(r.result || r.raw?.status || '').toLowerCase() !== String(status).toLowerCase()) return false;
    if (search) {
      const hay = [r.id, r.buyer, r.style, r.orderNo, r.poNo, r.po, r.line, r.operation, r.inspector, r.result].join(' ');
      if (!includes(hay, search)) return false;
    }
    return true;
  });
}

/** Distinct, sorted values of one field across a row set — for a dropdown. */
export function distinctValues(rows = [], field) {
  const seen = new Set();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    const value = String(r[field] ?? '').trim();
    if (value) seen.add(value);
  });
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/**
 * The inspection status badge.
 *
 *   Failed / Rejected  - the check failed outright
 *   Rework             - passed only after repair
 *   Pending            - recorded but not yet verified
 *   Under Review       - a supervisor is looking at it
 *   Passed             - everything else
 */
export function inspectionStatus(row = {}) {
  const r = row.raw ? row : normaliseInspection(row);
  const label = String(r.result || '').toLowerCase();
  const status = String(r.raw?.status || '').toLowerCase();
  if (/(fail|reject)/.test(label) || /(fail|reject)/.test(status)) return { key: 'fail', label: 'Failed', tone: 'danger' };
  if (/(under review|review)/.test(label) || /review/.test(status)) return { key: 'review', label: 'Under Review', tone: 'info' };
  if (/(pending)/.test(label) || /pending/.test(status)) return { key: 'pending', label: 'Pending', tone: 'warning' };
  if (r.rework > 0 || /rework/.test(label)) return { key: 'rework', label: 'Rework', tone: 'warning' };
  return { key: 'pass', label: 'Passed', tone: 'success' };
}

// =============================================================================
// 3. AQL INSPECTION PLAN (ISO 2859-1, single sampling, NORMAL inspection)
// =============================================================================
//
// General inspection level II is the level the garment industry runs by default;
// level I and III are offered because a buyer's manual may specify either.
// The table below is the AQL 2.5 / 4.0 reading in common use; the arrows of the
// standard are resolved into the actual sample-size letter, so the form never
// has to follow an arrow.

/** Lot-size bands: [min, max, code letter for levels I / II / III]. */
export const AQL_LOT_BANDS = [
  { min: 2, max: 8, letters: ['A', 'A', 'B'] },
  { min: 9, max: 15, letters: ['A', 'B', 'C'] },
  { min: 16, max: 25, letters: ['B', 'C', 'D'] },
  { min: 26, max: 50, letters: ['C', 'D', 'E'] },
  { min: 51, max: 90, letters: ['C', 'E', 'F'] },
  { min: 91, max: 150, letters: ['D', 'F', 'G'] },
  { min: 151, max: 280, letters: ['E', 'G', 'H'] },
  { min: 281, max: 500, letters: ['F', 'H', 'J'] },
  { min: 501, max: 1200, letters: ['G', 'J', 'K'] },
  { min: 1201, max: 3200, letters: ['H', 'K', 'L'] },
  { min: 3201, max: 10000, letters: ['J', 'L', 'M'] },
  { min: 10001, max: 35000, letters: ['K', 'M', 'N'] },
  { min: 35001, max: 150000, letters: ['L', 'N', 'P'] },
  { min: 150001, max: Infinity, letters: ['M', 'P', 'Q'] },
];

/** Sample-size code letter -> sample size. */
export const AQL_SAMPLE_SIZES = {
  A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80,
  K: 125, L: 200, M: 315, N: 500, P: 800, Q: 1250, R: 2000,
};

/** AQL levels the form offers, with the default 2.5 and 4.0 in the middle. */
export const AQL_LEVELS = ['0.65', '1.0', '1.5', '2.5', '4.0', '6.5'];

/**
 * Acceptance (Ac) / rejection (Re) numbers per sample-size letter, per AQL.
 *
 * Ac is the largest number of defects that still passes the lot; the lot is
 * rejected at Ac + 1. `null` means the standard requires 100% inspection at
 * that point — the form then says so instead of inventing a number.
 */
const AQL_TABLE = {
  '0.65': { A: [0, 1], B: [0, 1], C: [0, 1], D: [0, 1], E: [0, 1], F: [0, 1], G: [1, 2], H: [1, 2], J: [2, 3], K: [3, 4], L: [5, 6], M: [7, 8], N: [10, 11], P: [14, 15], Q: [21, 22] },
  '1.0': { A: [0, 1], B: [0, 1], C: [0, 1], D: [0, 1], E: [0, 1], F: [1, 2], G: [1, 2], H: [2, 3], J: [3, 4], K: [5, 6], L: [7, 8], M: [10, 11], N: [14, 15], P: [21, 22], Q: [21, 22] },
  '1.5': { A: [0, 1], B: [0, 1], C: [0, 1], D: [0, 1], E: [1, 2], F: [1, 2], G: [2, 3], H: [3, 4], J: [5, 6], K: [7, 8], L: [10, 11], M: [14, 15], N: [21, 22], P: [21, 22], Q: [21, 22] },
  '2.5': { A: [0, 1], B: [0, 1], C: [0, 1], D: [0, 1], E: [1, 2], F: [2, 3], G: [3, 4], H: [5, 6], J: [7, 8], K: [10, 11], L: [14, 15], M: [21, 22], N: [21, 22], P: [21, 22], Q: [21, 22] },
  '4.0': { A: [0, 1], B: [0, 1], C: [0, 1], D: [1, 2], E: [1, 2], F: [3, 4], G: [5, 6], H: [7, 8], J: [10, 11], K: [14, 15], L: [21, 22], M: [21, 22], N: [21, 22], P: [21, 22], Q: [21, 22] },
  '6.5': { A: [0, 1], B: [1, 2], C: [1, 2], D: [2, 3], E: [3, 4], F: [5, 6], G: [7, 8], H: [10, 11], J: [14, 15], K: [21, 22], L: [21, 22], M: [21, 22], N: [21, 22], P: [21, 22], Q: [21, 22] },
};

export const INSPECTION_LEVELS = [
  { key: 'I', label: 'General Level I', index: 0 },
  { key: 'II', label: 'General Level II (default)', index: 1 },
  { key: 'III', label: 'General Level III (tightened)', index: 2 },
];

/**
 * The code letter for a lot size at an inspection level.
 *
 * @param {number} lotQty       the order quantity (pieces) in the lot
 * @param {string} level        'I' | 'II' | 'III'
 */
export function aqlCodeLetter(lotQty, level = 'II') {
  const qty = toNumber(lotQty);
  if (!(qty > 0)) return '';
  const band = AQL_LOT_BANDS.find((b) => qty >= b.min && qty <= b.max);
  if (!band) return '';
  const levelIndex = (INSPECTION_LEVELS.find((l) => l.key === String(level).toUpperCase()) || INSPECTION_LEVELS[1]).index;
  return band.letters[levelIndex];
}

/**
 * The full inspection plan for a lot: sample size and the acceptance and
 * rejection numbers at the chosen AQL level.
 *
 * The plan is what the form fills in automatically when the AQL level changes,
 * and it is what the final inspection is judged against - never a hard-coded
 * zero-tolerance rule.
 *
 * @param {{ lotQty:number, aql?:string, level?:string }} input
 */
export function aqlPlan({ lotQty = 0, aql = '2.5', level = 'II' } = {}) {
  const qty = toNumber(lotQty);
  const aqlKey = String(aql || '2.5').trim();
  const letter = aqlCodeLetter(qty, level);
  const sampleSize = letter ? AQL_SAMPLE_SIZES[letter] : 0;
  const row = AQL_TABLE[aqlKey]?.[letter];
  // A lot smaller than the table sample is inspected in full — the size is the
  // table value, capped at the lot quantity.
  const cappedSample = qty > 0 ? Math.min(sampleSize, qty) : sampleSize;
  if (!letter || !row) {
    return {
      lotQty: qty, aql: aqlKey, level: String(level || 'II').toUpperCase(),
      codeLetter: letter, sampleSize: cappedSample, accept: 0, reject: 1, valid: Boolean(letter && row),
    };
  }
  const [accept, reject] = row;
  return {
    lotQty: qty,
    aql: aqlKey,
    level: String(level || 'II').toUpperCase(),
    codeLetter: letter,
    sampleSize: cappedSample,
    accept,
    reject,
    valid: true,
  };
}

/**
 * Judges a final inspection against its AQL plan.
 *
 * A lot FAILS if any critical defect is found — a critical defect is not
 * sampled away, it is a stop — or if the defect count reaches the rejection
 * number. Otherwise it passes.
 *
 * @returns {{ result:string, reason:string, passed:boolean, defects:number }}
 */
export function evaluateAql({ plan = {}, critical = 0, major = 0, minor = 0 } = {}) {
  const defects = toNumber(major) + toNumber(minor);
  const criticalCount = toNumber(critical);
  if (criticalCount > 0) {
    return {
      result: INSPECTION_RESULT.FAIL,
      passed: false,
      defects,
      reason: `${criticalCount} critical defect(s) found — a critical defect fails the lot regardless of the AQL acceptance number.`,
    };
  }
  if (!plan || plan.valid === false) {
    return {
      result: INSPECTION_RESULT.PENDING,
      passed: false,
      defects,
      reason: 'No AQL plan could be resolved for this quantity — set the AQL level and inspection level.',
    };
  }
  const rejected = defects >= toNumber(plan.reject);
  return {
    result: rejected ? INSPECTION_RESULT.FAIL : INSPECTION_RESULT.PASS,
    passed: !rejected,
    defects,
    reason: rejected
      ? `${defects} defect(s) found — the rejection number is ${plan.reject} (accept ${plan.accept}).`
      : `${defects} defect(s) found — within the acceptance number of ${plan.accept}.`,
  };
}

// =============================================================================
// 4. ANALYTICS — the charts
// =============================================================================

/** Sorts date keys ascending, so a trend reads left-to-right in time order. */
function sortedDates(dates) {
  return [...new Set(dates.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/**
 * Daily quality trend: one point per day with the checked, defect and rework
 * quantities plus that day's defect rate and DHU.
 */
export function dailyQualityTrend(rows = []) {
  const byDate = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (!r.date) return;
    const entry = byDate.get(r.date) || {
      date: r.date, checked: 0, passed: 0, defective: 0, occurrences: 0, rework: 0, rejected: 0, firstPass: 0,
    };
    entry.checked += r.checked;
    entry.passed += r.passed;
    entry.defective += r.defective;
    entry.occurrences += r.defectOccurrences;
    entry.rework += r.rework;
    entry.rejected += r.rejected;
    entry.firstPass += r.firstPass;
    byDate.set(r.date, entry);
  });
  return sortedDates([...byDate.keys()]).map((date) => {
    const e = byDate.get(date);
    return {
      ...e,
      defectRate: defectRate(e.defective, e.checked),
      dhu: dhu(e.occurrences, e.checked),
      fpy: firstPassYield(e.firstPass, e.checked),
    };
  });
}

/**
 * Line-wise comparison, best first.
 *
 * The best-performing line is the one with the highest First Pass Yield; the
 * worst is the lowest. `tone` is what the chart colours the bar with.
 */
export function lineComparison(rows = []) {
  const byLine = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    const key = r.line || 'Unassigned';
    const entry = byLine.get(key) || { line: key, checked: 0, defective: 0, rework: 0, rejected: 0, firstPass: 0, occurrences: 0 };
    entry.checked += r.checked;
    entry.defective += r.defective;
    entry.rework += r.rework;
    entry.rejected += r.rejected;
    entry.firstPass += r.firstPass;
    entry.occurrences += r.defectOccurrences;
    byLine.set(key, entry);
  });
  const list = [...byLine.values()].map((e) => ({
    ...e,
    // First Pass Yield counts the pieces that passed on the first attempt, so a
    // line whose pieces were reworked does not borrow the rework's credit.
    fpy: firstPassYield(e.checked - e.defective, e.checked),
    defectRate: defectRate(e.defective, e.checked),
    dhu: dhu(e.occurrences, e.checked),
  }));
  list.sort((a, b) => b.fpy - a.fpy || a.line.localeCompare(b.line));
  return list;
}

/**
 * The defect Pareto: every defect type ranked by how often it occurred, with
 * its share of all occurrences and its cumulative share.
 *
 * Rows may carry a `defects` array (the inline form's multiple defect rows) or
 * only a `defect_type` string (the legacy shape). Both are read.
 */
export function defectPareto(rows = []) {
  const byName = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (r.defects.length > 0) {
      r.defects.forEach((d) => {
        const name = String(d.name ?? d.defect ?? d.type ?? '').trim() || 'Unspecified';
        const qty = Math.max(0, toNumber(d.qty ?? d.count ?? d.occurrences));
        if (qty <= 0) return;
        const entry = byName.get(name) || { name, qty: 0, occurrences: 0, severity: '' };
        entry.qty += qty;
        entry.occurrences += qty;
        if (!entry.severity && d.severity) entry.severity = d.severity;
        byName.set(name, entry);
      });
      return;
    }
    const name = String(r.raw?.defect_type ?? r.raw?.defectType ?? '').trim();
    const qty = r.defective;
    if (!name || qty <= 0) return;
    const entry = byName.get(name) || { name, qty: 0, occurrences: 0, severity: '' };
    entry.qty += qty;
    entry.occurrences += qty;
    byName.set(name, entry);
  });

  const list = [...byName.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  const total = list.reduce((sum, d) => sum + d.qty, 0);
  let running = 0;
  return list.map((d, index) => {
    running += d.qty;
    return {
      ...d,
      rank: index + 1,
      share: rate(d.qty, total),
      cumulative: rate(running, total),
    };
  });
}

/**
 * Performance by inspection point — how each of the three checks performs on
 * the same filters. Used by the "Inspection Performance" chart.
 */
export function inspectionPerformance(rows = []) {
  const byType = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    const entry = byType.get(r.type) || { type: r.type, checked: 0, defective: 0, rework: 0, firstPass: 0, occurrences: 0, entries: 0 };
    entry.checked += r.checked;
    entry.defective += r.defective;
    entry.rework += r.rework;
    entry.firstPass += r.firstPass;
    entry.occurrences += r.defectOccurrences;
    entry.entries += 1;
    byType.set(r.type, entry);
  });
  return INSPECTION_TYPES.map((t) => {
    const e = byType.get(t.key) || { type: t.key, checked: 0, defective: 0, rework: 0, firstPass: 0, occurrences: 0, entries: 0 };
    return {
      ...e,
      key: t.key,
      label: t.label,
      shortLabel: t.shortLabel,
      icon: t.icon,
      fpy: firstPassYield(e.firstPass, e.checked),
      defectRate: defectRate(e.defective, e.checked),
      dhu: dhu(e.occurrences, e.checked),
    };
  });
}

/**
 * Inspector performance, ranked by First Pass Yield. The rows come from
 * inspection records, so an inspector who never checked anything does not
 * appear - performance is only claimed where there is evidence.
 */
export function inspectorPerformance(rows = []) {
  const byName = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (!r.inspector) return;
    const entry = byName.get(r.inspector) || { inspector: r.inspector, checked: 0, defective: 0, firstPass: 0, entries: 0, critical: 0 };
    entry.checked += r.checked;
    entry.defective += r.defective;
    entry.firstPass += r.firstPass;
    entry.critical += r.criticalDefects;
    entry.entries += 1;
    byName.set(r.inspector, entry);
  });
  return [...byName.values()]
    .map((e) => ({
      ...e,
      fpy: firstPassYield(e.firstPass, e.checked),
      defectRate: defectRate(e.defective, e.checked),
    }))
    .sort((a, b) => b.fpy - a.fpy || a.inspector.localeCompare(b.inspector));
}

/** The date-key set present in a row set — used to gauge "pending" work. */
export function latestDate(rows = []) {
  const dates = (Array.isArray(rows) ? rows : [])
    .map((row) => (row.raw ? row : normaliseInspection(row)).date)
    .filter(Boolean);
  return dates.length ? dates.sort((a, b) => b.localeCompare(a))[0] : '';
}

// =============================================================================
// 5. SMART ALERTS
// =============================================================================
//
// Each rule is a pure function of the rows it cares about, so the engine is
// testable and the same rule runs in the dashboard, in the notification panel
// and (if a scheduled job is added) server-side. The thresholds are data
// (`DEFAULT_QUALITY_THRESHOLDS`) and can be overridden per factory from the
// Quality Settings tab.

export const DEFAULT_QUALITY_THRESHOLDS = {
  /** A line-day whose defect rate exceeds this is an alert. */
  defectRateLimit: 5,
  /** A line-day whose DHU exceeds this is an alert. */
  dhuLimit: 8,
  /** First Pass Yield below this is a "declining" flag. */
  fpyFloor: 90,
  /** A rework job open this many days is overdue. */
  reworkOverdueDays: 3,
  /** The same defect at the same operation this many times is "repeated". */
  repeatedDefectCount: 3,
  /** Critical defects at or above this count in one check is an alert. */
  criticalDefectLimit: 1,
};

export const ALERT_QUALITY = {
  CRITICAL_DEFECT: 'quality_critical_defect',
  DEFECT_RATE: 'quality_defect_rate_above_limit',
  LINE_DECLINING: 'quality_line_declining',
  REWORK_OVERDUE: 'quality_rework_overdue',
  FINAL_FAILED: 'quality_final_inspection_failed',
  REPEATED_DEFECT: 'quality_repeated_defect',
};

/** Today's date key, in the same YYYY-MM-DD shape the rows store. */
export function todayKey(now = new Date()) {
  const d = parseDate(now) || new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Whole days between a date key and today (0 when the key is missing). */
export function daysSince(dateKey, today = todayKey()) {
  if (!dateKey) return 0;
  const from = Date.parse(`${String(dateKey).slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${String(today).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.round((to - from) / 86400000));
}

/** Alert descriptor — the shape every rule returns. */
function makeAlert({ fingerprint, severity, title, message, meta = {}, target = '#quality' }) {
  return { fingerprint, severity, title, message, meta, target, module: 'quality', rule: String(fingerprint).split('|')[0] };
}

/**
 * Rule 1 — a check that recorded critical defects.
 * Severity is critical, because a critical defect stops shipment.
 */
export function ruleCriticalDefects(rows = [], thresholds = DEFAULT_QUALITY_THRESHOLDS) {
  const limit = Math.max(1, toNumber(thresholds.criticalDefectLimit) || 1);
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (row.raw ? row : normaliseInspection(row)))
    .filter((r) => r.criticalDefects >= limit)
    .map((r) => makeAlert({
      fingerprint: `${ALERT_QUALITY.CRITICAL_DEFECT}|${r.type}|${r.id || `${r.date}|${r.line}`}`,
      severity: 'critical',
      title: `🔴 ${r.criticalDefects} critical defect(s) — ${r.po || r.style || r.line || 'inspection'}`,
      message: `${r.criticalDefects} critical defect(s) found on ${r.date || 'an undated check'} at ${r.operation || r.type}${r.inspector ? ` by ${r.inspector}` : ''}.`,
      meta: { id: r.id, type: r.type, date: r.date, line: r.line, po: r.po },
    }));
}

/**
 * Rule 2 — a line-day whose defect rate exceeds the configured threshold.
 * Grouped by line and date, so one bad hour is not repeated twelve times.
 */
export function ruleDefectRateAboveLimit(rows = [], thresholds = DEFAULT_QUALITY_THRESHOLDS) {
  const limit = toNumber(thresholds.defectRateLimit) || 5;
  const byKey = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (!r.date) return;
    const key = `${r.line || 'Unassigned'}|${r.date}`;
    const entry = byKey.get(key) || { line: r.line || 'Unassigned', date: r.date, checked: 0, defective: 0 };
    entry.checked += r.checked;
    entry.defective += r.defective;
    byKey.set(key, entry);
  });
  return [...byKey.values()]
    .map((e) => ({ ...e, rate: defectRate(e.defective, e.checked) }))
    .filter((e) => e.checked > 0 && e.rate > limit)
    .map((e) => makeAlert({
      fingerprint: `${ALERT_QUALITY.DEFECT_RATE}|${e.line}|${e.date}`,
      severity: e.rate >= limit * 2 ? 'critical' : 'warning',
      title: `🟠 ${e.line} — Defect Rate ${e.rate}%`,
      message: `${e.defective} defective piece(s) in ${e.checked} checked on ${e.date} exceeds the ${limit}% limit.`,
      meta: { line: e.line, date: e.date, defectRate: e.rate, checked: e.checked, defective: e.defective },
    }));
}

/**
 * Rule 3 — a line whose First Pass Yield has fallen below the floor, measured
 * across the whole filtered window (so a single bad day is not called a
 * declining line).
 */
export function ruleLineDeclining(rows = [], thresholds = DEFAULT_QUALITY_THRESHOLDS) {
  const floor = toNumber(thresholds.fpyFloor) || 90;
  return lineComparison(rows)
    .filter((l) => l.checked >= 50 && l.fpy < floor)
    .map((l) => makeAlert({
      fingerprint: `${ALERT_QUALITY.LINE_DECLINING}|${l.line}`,
      severity: l.fpy < floor - 10 ? 'critical' : 'warning',
      title: `🟠 ${l.line} — Quality Declining (FPY ${l.fpy}%)`,
      message: `First Pass Yield on ${l.line} is ${l.fpy}% over ${l.checked} checked pieces, below the ${floor}% floor.`,
      meta: { line: l.line, fpy: l.fpy, checked: l.checked, defective: l.defective },
    }));
}

/**
 * Rule 4 — a rework job that has been open too long.
 * @param {Array} jobs      rework rows
 * @param {object} thresholds
 * @param {string} today    a YYYY-MM-DD key (injectable so the rule is testable)
 */
export function ruleReworkOverdue(jobs = [], thresholds = DEFAULT_QUALITY_THRESHOLDS, today = todayKey()) {
  const limit = toNumber(thresholds.reworkOverdueDays) || 3;
  return (Array.isArray(jobs) ? jobs : [])
    .filter((job) => {
      const status = String(job.status || '').toLowerCase();
      return status !== 'completed' && status !== 'rejected';
    })
    .map((job) => ({ job, age: daysSince(job.assigned_date || job.created_date || job.date, today) }))
    .filter(({ age }) => age >= limit)
    .map(({ job, age }) => makeAlert({
      fingerprint: `${ALERT_QUALITY.REWORK_OVERDUE}|${job.id || job.rework_id}`,
      severity: age >= limit * 2 ? 'critical' : 'warning',
      title: `🟠 Rework ${job.rework_id || job.id} — Open ${age} day(s)`,
      message: `${job.rework_qty ?? job.qty ?? 0} piece(s) pending rework for ${job.style || job.po || 'an order'} (${job.department || 'unassigned'}) for ${age} day(s).`,
      meta: { id: job.id, reworkId: job.rework_id, age, status: job.status },
    }));
}

/** Rule 5 — a final inspection that failed its AQL plan. */
export function ruleFinalInspectionFailed(rows = []) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (row.raw ? row : normaliseInspection(row)))
    .filter((r) => r.type === 'final' && /fail|reject/i.test(String(r.result)))
    .map((r) => makeAlert({
      fingerprint: `${ALERT_QUALITY.FINAL_FAILED}|${r.id || `${r.date}|${r.po}`}`,
      severity: 'critical',
      title: `🔴 Final Inspection Failed — ${r.po || r.style || 'PO'}`,
      message: `${r.po ? `PO ${r.po}` : 'A lot'} failed final inspection on ${r.date || 'an undated check'} (${r.defective} defect(s) in a sample of ${r.checked}).`,
      meta: { id: r.id, po: r.po, date: r.date, checked: r.checked, defective: r.defective },
    }));
}

/**
 * Rule 6 — the same defect at the same operation, repeatedly. This is the
 * signal that a machine or an operator is at fault, not a batch.
 */
export function ruleRepeatedDefects(rows = [], thresholds = DEFAULT_QUALITY_THRESHOLDS) {
  const limit = Math.max(2, toNumber(thresholds.repeatedDefectCount) || 3);
  const counts = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    const names = r.defects.length > 0
      ? r.defects.map((d) => String(d.name ?? d.defect ?? d.type ?? '').trim()).filter(Boolean)
      : [String(r.raw?.defect_type ?? '').trim()].filter(Boolean);
    names.forEach((name) => {
      const key = `${r.operation || '—'}|${name}`;
      const entry = counts.get(key) || { operation: r.operation || '—', name, count: 0, line: r.line };
      entry.count += 1;
      entry.line = r.line || entry.line;
      counts.set(key, entry);
    });
  });
  return [...counts.values()]
    .filter((e) => e.count >= limit)
    .map((e) => makeAlert({
      fingerprint: `${ALERT_QUALITY.REPEATED_DEFECT}|${e.operation}|${e.name}`,
      severity: 'warning',
      title: `🟠 Repeated Defect — ${e.name} at ${e.operation}`,
      message: `${e.name} has been recorded ${e.count} time(s) at ${e.operation}${e.line ? ` on ${e.line}` : ''}. Check the machine and the operation method.`,
      meta: { operation: e.operation, defect: e.name, count: e.count, line: e.line },
    }));
}

/**
 * Runs every quality rule over the snapshot and returns the alert descriptors.
 * The caller decides what to do with them (show, or persist via alertService).
 */
export function evaluateQualityAlerts({
  rows = [], rework = [], thresholds = DEFAULT_QUALITY_THRESHOLDS, today = todayKey(),
} = {}) {
  const t = { ...DEFAULT_QUALITY_THRESHOLDS, ...(thresholds || {}) };
  return [
    ...ruleCriticalDefects(rows, t),
    ...ruleDefectRateAboveLimit(rows, t),
    ...ruleLineDeclining(rows, t),
    ...ruleReworkOverdue(rework, t, today),
    ...ruleFinalInspectionFailed(rows),
    ...ruleRepeatedDefects(rows, t),
  ].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.title.localeCompare(b.title));
}

/** Counts by severity, for the notification bell. */
export function alertSummary(alerts = []) {
  const list = Array.isArray(alerts) ? alerts : [];
  return {
    total: list.length,
    critical: list.filter((a) => a.severity === 'critical').length,
    warning: list.filter((a) => a.severity === 'warning').length,
  };
}

// =============================================================================
// 6. REWORK
// =============================================================================

/**
 * The figures of one rework job, all derived from the quantities it stores.
 *
 *   pending  = rework qty − re-inspected qty   (never negative)
 *   balance  = re-inspected qty − passed qty   (what the re-check sent back)
 */
export function reworkFigures(job = {}) {
  const qty = Math.max(0, toNumber(job.rework_qty ?? job.qty));
  const inspected = Math.min(qty, Math.max(0, toNumber(job.reinspected_qty ?? job.reinspectedQty)));
  const passed = Math.min(inspected, Math.max(0, toNumber(job.passed_qty ?? job.pass_qty)));
  return {
    qty,
    inspected,
    passed,
    failed: Math.max(0, inspected - passed),
    pending: Math.max(0, qty - inspected),
    progress: rate(inspected, qty),
    passRate: rate(passed, inspected),
  };
}

/**
 * The rework status a job resolves to from its own figures, when the stored
 * status is missing or stale.
 */
export function reworkStatusOf(job = {}) {
  const stored = String(job.status || '').trim();
  const f = reworkFigures(job);
  if (stored) return stored;
  if (f.qty > 0 && f.inspected >= f.qty) return f.failed > 0 ? REWORK_STATUS.COMPLETED : REWORK_STATUS.COMPLETED;
  if (f.inspected > 0) return REWORK_STATUS.IN_PROGRESS;
  return REWORK_STATUS.PENDING;
}

/** The rework KPI headline. */
export function summariseRework(jobs = []) {
  const list = Array.isArray(jobs) ? jobs : [];
  const totals = list.reduce((acc, job) => {
    const f = reworkFigures(job);
    acc.qty += f.qty;
    acc.inspected += f.inspected;
    acc.passed += f.passed;
    acc.pending += f.pending;
    if (reworkStatusOf(job) !== REWORK_STATUS.COMPLETED) acc.open += 1;
    return acc;
  }, { qty: 0, inspected: 0, passed: 0, pending: 0, open: 0 });
  return {
    ...totals,
    jobs: list.length,
    passRate: rate(totals.passed, totals.inspected),
    completionRate: rate(totals.inspected, totals.qty),
  };
}

// =============================================================================
// 7. ROLES AND PERMISSIONS
// =============================================================================
//
// The module's own six quality roles map onto the ERP's role matrix for the
// data permissions (create / edit / delete / export), and add the quality-only
// capabilities the brief asks for (review, approve, configure).

export const QUALITY_ROLE = {
  INSPECTOR: 'qc_inspector',
  SUPERVISOR: 'qc_supervisor',
  MANAGER: 'qc_manager',
  PRODUCTION_MANAGER: 'production_manager',
  FACTORY_MANAGER: 'factory_manager',
  ADMIN: 'administrator',
};

export const QUALITY_ROLE_LABELS = {
  qc_inspector: 'QC Inspector',
  qc_supervisor: 'QC Supervisor',
  qc_manager: 'QC Manager',
  production_manager: 'Production Manager',
  factory_manager: 'Factory Manager',
  administrator: 'Administrator',
};

/** Quality-only capability flags, granted per role. */
export const QUALITY_CAPABILITY = {
  REVIEW: 'review',
  APPROVE: 'approve',
  CONFIGURE: 'configure',
};

const ALL_CAPS = new Set(Object.values(QUALITY_CAPABILITY));

export const QUALITY_ROLE_CAPS = {
  qc_inspector: new Set([]),
  qc_supervisor: new Set([QUALITY_CAPABILITY.REVIEW]),
  qc_manager: new Set([QUALITY_CAPABILITY.REVIEW, QUALITY_CAPABILITY.APPROVE, QUALITY_CAPABILITY.CONFIGURE]),
  production_manager: new Set([QUALITY_CAPABILITY.REVIEW, QUALITY_CAPABILITY.APPROVE]),
  factory_manager: new Set([QUALITY_CAPABILITY.REVIEW, QUALITY_CAPABILITY.APPROVE]),
  administrator: ALL_CAPS,
};

/**
 * The quality role of a signed-in account.
 *
 * The ERP records the modular roles in `erpRoles`; this maps the ones that own
 * quality work onto the module's six roles. A super admin is the Administrator,
 * a QC-role holder is the Inspector unless they also hold a supervisory role.
 */
export function qualityRoleOf(permissions = {}, erpRoleOverride = '') {
  if (erpRoleOverride && QUALITY_ROLE_LABELS[erpRoleOverride]) return erpRoleOverride;
  const roles = [
    ...(Array.isArray(permissions?.roles) ? permissions.roles : []),
    ...(Array.isArray(permissions?.record?.erpRoles) ? permissions.record.erpRoles : []),
  ].map((r) => String(r || '').toLowerCase());
  if (permissions?.isSuperAdmin) return QUALITY_ROLE.ADMIN;
  if (roles.includes('super_admin')) return QUALITY_ROLE.ADMIN;
  if (roles.includes('qc_manager')) return QUALITY_ROLE.MANAGER;
  if (roles.includes('qc_supervisor')) return QUALITY_ROLE.SUPERVISOR;
  if (roles.includes('qc')) return QUALITY_ROLE.INSPECTOR;
  if (roles.includes('management') || roles.includes('gm')) return QUALITY_ROLE.FACTORY_MANAGER;
  // A MANAGER owns this module. The legacy Manager Access record (`role: 'manager'`,
  // approved) and the ERP `production_manager` role are the same person here, and
  // both are reported as the Quality Manager so the screen says who they are.
  if (roles.includes('production_manager') || roles.includes('manager')) return QUALITY_ROLE.MANAGER;
  if (roles.includes('supervisor')) return QUALITY_ROLE.PRODUCTION_MANAGER;
  return '';
}

/**
 * The roles that hold EVERY action on the Quality module.
 *
 * Mirrors `MODULE_FULL_ACCESS` in config/erpRoles.js (which is what actually
 * widens the permission matrix) and `isQualityWriter()` in firestore.rules. It
 * is repeated here so the module can answer "is this a manager?" without
 * importing the whole role matrix, and so the answer is unit-tested.
 */
export const QUALITY_FULL_ACCESS_ROLES = [
  QUALITY_ROLE.MANAGER,
  QUALITY_ROLE.PRODUCTION_MANAGER,
  QUALITY_ROLE.FACTORY_MANAGER,
  QUALITY_ROLE.ADMIN,
];

/**
 * The ERP roles that own the Quality Control module outright.
 *
 * Mirrors `MODULE_FULL_ACCESS[MODULE.QUALITY]` in config/erpRoles.js and
 * `isQualityWriter()` in firestore.rules. The Quality screen ORs this with the
 * matrix, so a manager keeps every action (view, create, edit, delete, approve,
 * export, upload) even when the stored permission record has not been re-seeded
 * after a role change — the page they are responsible for can never lock them out.
 */
export const QUALITY_FULL_ACCESS_ERP_ROLES = [
  'production_manager',
  'management',
  'gm',
  'super_admin',
  // The legacy Manager Access portal's approved manager (see `collectRoles` in
  // config/erpRoles.js, which maps that record to `production_manager`).
  'manager',
];

/** True when one of the account's ERP roles owns the Quality module. */
export function qualityHoldsErpFullAccess(permissions = {}) {
  if (permissions?.isSuperAdmin) return true;
  const roles = [
    ...(Array.isArray(permissions?.roles) ? permissions.roles : []),
    ...(Array.isArray(permissions?.record?.erpRoles) ? permissions.record.erpRoles : []),
    permissions?.record?.erpRole,
  ]
    .map((r) => String(r || '').trim().toLowerCase())
    .filter(Boolean);
  return roles.some((role) => QUALITY_FULL_ACCESS_ERP_ROLES.includes(role));
}

/** True when this quality role holds every action on the module. */
export function qualityHasFullAccess(role) {
  return QUALITY_FULL_ACCESS_ROLES.includes(role);
}

/** True when the role may use a quality-only capability. */
export function qualityCan(role, capability) {
  return Boolean(QUALITY_ROLE_CAPS[role]?.has(capability));
}

/**
 * Everything the UI needs to know about what this account may do in the
 * module. The data permissions themselves still come from the ERP matrix
 * (`permissions.can(MODULE.QUALITY, …)`), so the module cannot grant a right
 * the rest of the ERP has refused.
 */
export function qualityAccess(permissions = {}, { erpRoleOverride = '' } = {}) {
  const role = qualityRoleOf(permissions, erpRoleOverride);
  const can = (action) => (typeof permissions.can === 'function' ? Boolean(permissions.can('quality', action)) : false);
  // A manager holds every action on THIS module, whatever the matrix says. The
  // matrix already grants it (MODULE_FULL_ACCESS in config/erpRoles.js); this is
  // the second, explicit statement of the same rule, so a stale permission
  // record can never leave a manager staring at "You do not have permission" on
  // the page they are responsible for. It widens nothing outside this module.
  const full = qualityHasFullAccess(role) || qualityHoldsErpFullAccess(permissions);
  const canCreate = full || can('create');
  const canEdit = full || can('edit');
  const canDelete = full || can('delete');
  return {
    role,
    roleLabel: QUALITY_ROLE_LABELS[role] || 'View Only',
    fullAccess: full,
    canView: true,
    canCreate,
    canEdit,
    canDelete,
    canExport: full || can('export'),
    canUpload: full || can('upload'),
    canReview: full || qualityCan(role, QUALITY_CAPABILITY.REVIEW) || can('approve'),
    canApprove: full || qualityCan(role, QUALITY_CAPABILITY.APPROVE) || can('approve'),
    canConfigure: full || qualityCan(role, QUALITY_CAPABILITY.CONFIGURE),
    canSeeAlerts: Boolean(role) && role !== QUALITY_ROLE.INSPECTOR,
  };
}

// =============================================================================
// 8. REPORTS
// =============================================================================

/** The ten reports the brief lists, as data the Reports tab renders. */
export const QUALITY_REPORTS = [
  { key: 'daily', label: 'Daily Quality Report', icon: '📅', description: 'Every inspection taken on one day, with the day total and its defect rate.' },
  { key: 'weekly', label: 'Weekly Quality Report', icon: '🗓️', description: 'Seven days of inspection grouped by day — the week trend.' },
  { key: 'monthly', label: 'Monthly Quality Report', icon: '📆', description: 'A month of inspection grouped by day, with the month total.' },
  { key: 'buyer', label: 'Buyer-wise Report', icon: '🏬', description: 'Checked, defective and FPY per buyer — where the quality cost sits.' },
  { key: 'style', label: 'Style-wise Report', icon: '👕', description: 'FPY and defect rate per style, worst first.' },
  { key: 'line', label: 'Line-wise Report', icon: '🏭', description: 'Every line ranked by First Pass Yield.' },
  { key: 'inspector', label: 'Inspector Performance Report', icon: '🧑‍💼', description: 'Pieces checked and FPY per QC inspector.' },
  { key: 'defect', label: 'Defect Analysis Report', icon: '🐞', description: 'The defect Pareto with each type\u2019s share and cumulative share.' },
  { key: 'rework', label: 'Rework Report', icon: '🛠️', description: 'Every rework job with its pending, passed and progress figures.' },
  { key: 'final', label: 'Final Inspection Report', icon: '✅', description: 'AQL result per PO lot with the acceptance and rejection numbers.' },
];

/**
 * Buckets normalised inspection rows by an arbitrary key, and summarises each
 * bucket. This one helper builds most of the grouped reports.
 */
export function groupBy(rows = [], keyOf) {
  const groups = new Map();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const key = String(keyOf(row) || '—').trim() || '—';
    const bucket = groups.get(key) || [];
    bucket.push(row);
    groups.set(key, bucket);
  });
  return [...groups.entries()]
    .map(([key, list]) => ({ key, rows: list, summary: summariseInspections(list) }))
    .sort((a, b) => b.summary.checked - a.summary.checked || a.key.localeCompare(b.key));
}

/**
 * Builds the table a report prints: a title, the columns, the rows and a total.
 *
 * The Reports tab and the three exporters all read THIS structure, which is
 * what makes "the PDF shows what the screen shows" true by construction.
 *
 * @param {string} key     one of QUALITY_REPORTS
 * @param {object} data    { rows, rework, dateKey, today }
 */
export function buildReport(key, { rows = [], rework = [], today = todayKey() } = {}) {
  const list = (Array.isArray(rows) ? rows : []).map((r) => (r.raw ? r : normaliseInspection(r)));
  const meta = QUALITY_REPORTS.find((r) => r.key === key) || QUALITY_REPORTS[0];
  const summary = summariseInspections(list);

  const columns = [
    { key: 'checked', label: 'Checked Qty', align: 'right' },
    { key: 'passed', label: 'Passed Qty', align: 'right' },
    { key: 'defective', label: 'Defect Qty', align: 'right' },
    { key: 'defectRate', label: 'Defect Rate %', align: 'right' },
    { key: 'dhu', label: 'DHU', align: 'right' },
    { key: 'rework', label: 'Rework Qty', align: 'right' },
    { key: 'rejected', label: 'Reject Qty', align: 'right' },
    { key: 'fpy', label: 'FPY %', align: 'right' },
  ];
  const groupColumns = [{ key: 'key', label: 'Group', align: 'left' }, ...columns];

  const group = (keyOf, label) => ({
    label,
    columns: [{ ...groupColumns[0], label }].concat(columns),
    rows: groupBy(list, keyOf).map((g) => ({
      key: g.key,
      checked: g.summary.checked,
      passed: g.summary.passed,
      defective: g.summary.defective,
      defectRate: g.summary.defectRate,
      dhu: g.summary.dhu,
      rework: g.summary.rework,
      rejected: g.summary.rejected,
      fpy: g.summary.fpy,
    })),
  });

  const detail = {
    label: 'Inspections',
    columns: [
      { key: 'date', label: 'Date', align: 'left' },
      { key: 'type', label: 'Inspection Type', align: 'left' },
      { key: 'buyer', label: 'Buyer', align: 'left' },
      { key: 'style', label: 'Style', align: 'left' },
      { key: 'orderNo', label: 'Order No', align: 'left' },
      { key: 'poNo', label: 'PO Number', align: 'left' },
      { key: 'line', label: 'Line', align: 'left' },
      { key: 'operation', label: 'Operation', align: 'left' },
      { key: 'inspector', label: 'Inspector', align: 'left' },
      ...columns,
      { key: 'result', label: 'Status', align: 'left' },
    ],
    rows: [...list].sort((a, b) => b.date.localeCompare(a.date)).map((r) => ({
      ...r,
      type: (inspectionTypeOf(r.type)?.shortLabel) || r.type,
      result: inspectionStatus(r).label,
    })),
  };

  switch (key) {
    case 'daily':
      return { ...meta, summary, group: group((r) => r.line, 'Line'), detail };
    case 'weekly':
    case 'monthly':
      return { ...meta, summary, group: group((r) => r.date, 'Date'), detail };
    case 'buyer':
      return { ...meta, summary, group: group((r) => r.buyer, 'Buyer'), detail };
    case 'style':
      return {
        ...meta,
        summary,
        group: group((r) => r.style, 'Style'),
        detail,
      };
    case 'line':
      return { ...meta, summary, group: group((r) => r.line, 'Line'), detail };
    case 'inspector':
      return { ...meta, summary, group: group((r) => r.inspector, 'Inspector'), detail };
    case 'defect': {
      const pareto = defectPareto(list);
      return {
        ...meta,
        summary,
        group: {
          label: 'Defect Pareto',
          columns: [
            { key: 'rank', label: '#', align: 'right' },
            { key: 'name', label: 'Defect Type', align: 'left' },
            { key: 'qty', label: 'Occurrences', align: 'right' },
            { key: 'share', label: 'Share %', align: 'right' },
            { key: 'cumulative', label: 'Cumulative %', align: 'right' },
          ],
          rows: pareto,
        },
        detail,
      };
    }
    case 'rework': {
      const jobs = Array.isArray(rework) ? rework : [];
      const sum = summariseRework(jobs);
      return {
        ...meta,
        summary,
        group: {
          label: 'Rework Jobs',
          columns: [
            { key: 'rework_id', label: 'Rework ID', align: 'left' },
            { key: 'date', label: 'Date', align: 'left' },
            { key: 'style', label: 'Style', align: 'left' },
            { key: 'po', label: 'PO No', align: 'left' },
            { key: 'defect_type', label: 'Defect Type', align: 'left' },
            { key: 'department', label: 'Department', align: 'left' },
            { key: 'operator', label: 'Operator', align: 'left' },
            { key: 'rework_qty', label: 'Rework Qty', align: 'right' },
            { key: 'reinspected_qty', label: 'Re-inspected', align: 'right' },
            { key: 'passed_qty', label: 'Passed', align: 'right' },
            { key: 'pending', label: 'Pending', align: 'right' },
            { key: 'status', label: 'Status', align: 'left' },
          ],
          rows: jobs.map((job) => ({ ...job, ...reworkFigures(job), status: reworkStatusOf(job) })),
        },
        summaryExtra: { rework: sum },
        detail,
      };
    }
    case 'final': {
      const finals = list.filter((r) => r.type === 'final');
      return {
        ...meta,
        summary,
        group: {
          label: 'Final Inspection Lots',
          columns: [
            { key: 'date', label: 'Date', align: 'left' },
            { key: 'buyer', label: 'Buyer', align: 'left' },
            { key: 'po', label: 'PO No', align: 'left' },
            { key: 'style', label: 'Style', align: 'left' },
            { key: 'color', label: 'Color', align: 'left' },
            { key: 'size', label: 'Size', align: 'left' },
            { key: 'poQty', label: 'PO Qty', align: 'right' },
            { key: 'checked', label: 'Insp. Qty', align: 'right' },
            { key: 'aql', label: 'AQL', align: 'right' },
            { key: 'accept', label: 'Accept', align: 'right' },
            { key: 'reject', label: 'Reject', align: 'right' },
            { key: 'critical', label: 'Critical', align: 'right' },
            { key: 'major', label: 'Major', align: 'right' },
            { key: 'minor', label: 'Minor', align: 'right' },
            { key: 'result', label: 'Result', align: 'left' },
          ],
          rows: finals.map((r) => ({
            ...r,
            poQty: r.raw?.po_qty ?? r.raw?.poQty ?? r.raw?.order_qty ?? r.raw?.orderQty ?? 0,
            aql: r.raw?.aql ?? '',
            accept: r.raw?.accept_number ?? r.raw?.acceptNumber ?? '',
            reject: r.raw?.reject_number ?? r.raw?.rejectNumber ?? '',
            critical: r.raw?.critical_defects ?? r.raw?.criticalDefects ?? 0,
            major: r.raw?.major_defects ?? r.raw?.majorDefects ?? 0,
            minor: r.raw?.minor_defects ?? r.raw?.minorDefects ?? 0,
            result: r.result || '—',
          })),
        },
        detail,
      };
    }
    default:
      return { ...meta, summary, group: group((r) => r.line, 'Line'), detail };
  }
}

// =============================================================================
// 9. DATE PRESETS AND FORM HELPERS
// =============================================================================

/** Adds `days` to a YYYY-MM-DD key, in UTC so no timezone shifts the day. */
export function shiftDate(dateKey, days) {
  const base = Date.parse(`${String(dateKey).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(base)) return dateKey;
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}

export const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 Days' },
  { key: '30d', label: 'Last 30 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'custom', label: 'Custom Range' },
];

/**
 * Resolves a preset to an inclusive { from, to } range.
 * `custom` keeps whatever the user has typed.
 */
export function resolveDatePreset(preset, today = todayKey(), custom = {}) {
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = shiftDate(today, -1);
      return { from: y, to: y };
    }
    case '7d':
      return { from: shiftDate(today, -6), to: today };
    case '30d':
      return { from: shiftDate(today, -29), to: today };
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'custom':
      return { from: custom.from || '', to: custom.to || '' };
    default:
      return { from: '', to: '' };
  }
}

/** True when any filter is set — used to show the "Clear filters" control. */
export function hasActiveFilters(filters = {}) {
  return Object.entries(filters).some(([key, value]) => (
    key !== 'preset' && key !== 'search' && String(value || '').trim() !== ''
  ));
}

/** A short, human label for the filters in use — for a report header. */
export function describeFilters(filters = {}) {
  const bits = [];
  if (filters.date) bits.push(`Date ${filters.date}`);
  else if (filters.from || filters.to) bits.push(`${filters.from || 'start'} → ${filters.to || 'today'}`);
  const named = [
    ['buyer', 'Buyer'], ['style', 'Style'], ['po', 'PO'], ['line', 'Line'],
    ['department', 'Dept'], ['inspector', 'Inspector'], ['type', 'Type'],
  ];
  named.forEach(([key, label]) => {
    if (String(filters[key] || '').trim()) bits.push(`${label}: ${filters[key]}`);
  });
  return bits.length ? bits.join(' · ') : 'All inspections';
}

/**
 * Validates one inspection form value-set, before it is written.
 *
 * The rules mirror the server-side checks in `services/validationService.js`
 * (which run again on save), so a user sees the problem on the field rather
 * than after a round trip.
 */
export function validateInspectionForm(type, values = {}) {
  const errors = {};
  const num = (v) => toNumber(v);
  const need = (field, message) => { if (!errors[field]) errors[field] = message; };

  if (!values.date) need('date', 'Inspection date is required.');
  // The order is the record's anchor: it is what fills the buyer, style, PO, line
  // and the process-sheet operations, so a check that names no order cannot be
  // traced back to the work it inspected.
  if (type !== 'final' && !String(values.orderNo || '').trim()) {
    need('orderNo', 'Select the Order No this check belongs to.');
  }
  // The line is required only when the ORDER names one. An order that carries no
  // line (a style-level order, or one entered before the line was assigned) must
  // still be inspectable — demanding a line there blocked the save on a field the
  // user had no correct value for. `orderHasLine` is set by the form from the
  // selected order; when it is not supplied the line stays required, so an older
  // caller keeps the stricter rule.
  const lineRequired = type !== 'final' && values.orderHasLine !== false;
  if (lineRequired && !String(values.line || '').trim()) {
    need('line', 'Production line is required.');
  }
  if (!String(values.inspector || '').trim()) need('inspector', 'QC inspector is required.');
  if (type === 'inline') {
    const checked = num(values.checkedQty);
    if (checked <= 0) need('checkedQty', 'Checked quantity must be greater than zero.');
    if (num(values.defectQty) > checked) need('defectQty', 'Defect quantity cannot exceed the checked quantity.');
    // Alter, Rework and Reject are all pieces that did not pass, so together they
    // must fit inside what was checked — otherwise OK Pcs would be a negative.
    if (num(values.alterQty) + num(values.reworkQty) + num(values.rejectQty) > checked) {
      need('reworkQty', 'Alter + rework + reject cannot exceed the checked quantity.');
    }
    (Array.isArray(values.defects) ? values.defects : []).forEach((d, i) => {
      if (!String(d.name || '').trim() && num(d.qty) > 0) need(`defect_${i}`, 'Choose the defect type for this row.');
    });
  }

  if (type === 'endline') {
    const checked = num(values.checkedQty);
    if (checked <= 0) need('checkedQty', 'Checked quantity must be greater than zero.');
    if (num(values.passedQty) + num(values.reworkQty) + num(values.rejectQty) > checked) {
      need('passedQty', 'Passed + rework + reject cannot exceed the checked quantity.');
    }
    if (num(values.totalOutput) > 0 && checked > num(values.totalOutput)) {
      need('checkedQty', 'Checked quantity cannot exceed the line\u2019s total output.');
    }
  }

  if (type === 'final') {
    // The lot is identified by its order; the PO is the number printed on it. A
    // record that names only one of the two is accepted — the other is filled from
    // the order master — but a lot with neither cannot be traced.
    if (!String(values.orderNo || '').trim() && !String(values.poNo || '').trim()) {
      need('orderNo', 'Select the Order Number for this lot.');
    }
    const orderQty = num(values.orderQty);
    if (orderQty <= 0) need('orderQty', 'Order quantity is required to resolve the AQL plan.');
    const inspected = num(values.inspectionQty);
    const plan = aqlPlan({ lotQty: orderQty, aql: values.aql, level: values.inspectionLevel });
    if (inspected <= 0) need('inspectionQty', 'Inspection quantity must be greater than zero.');
    if (plan.sampleSize > 0 && inspected < plan.sampleSize && values.sampleSizeOverride !== true) {
      need('inspectionQty', `The AQL plan requires a sample of ${plan.sampleSize} pieces.`);
    }
    const found = num(values.criticalDefects) + num(values.majorDefects) + num(values.minorDefects);
    if (found > inspected) need('majorDefects', 'Defects found cannot exceed the pieces inspected.');
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

/** The summed colour-wise figures of one inspection's cards. */
function colorCardTotals(values = {}) {
  const rows = values.colorQty && typeof values.colorQty === 'object' ? values.colorQty : {};
  return asOperationList(values.colors, values.color).reduce((totals, name) => {
    const row = rows[name] || {};
    return {
      checked: totals.checked + Math.max(0, toNumber(row.checked)),
      alter: totals.alter + Math.max(0, toNumber(row.alter)),
      defect: totals.defect + Math.max(0, toNumber(row.defect)),
      rework: totals.rework + Math.max(0, toNumber(row.rework)),
      passed: totals.passed + Math.max(0, toNumber(row.passed)),
    };
  }, { checked: 0, alter: 0, defect: 0, rework: 0, passed: 0 });
}

/**
 * The sums of the COLOR-WISE quantity rows of one check.
 *
 * The inspection form turns every selected colour into its own row of figures
 * (checked / alter / defect / rework / passed) and makes the main quantity boxes
 * read-only, so the main boxes must agree with what the colour rows say. This is
 * the one place that decides those sums, so the form's display and the stored
 * record cannot disagree. Only colours still selected are counted: a deselected
 * colour's leftover values are ignored.
 */
export function inspectionColorFigures(values = {}) {
  const totals = colorCardTotals(values);
  return { checked: totals.checked, defect: totals.defect, passed: totals.passed };
}

/**
 * The OK / Alter / Defect / Rework split and the derived OK figure of a check —
 * the brief's ONE auto-calculation, exported so the form, the record and every
 * report compute it the same way:
 *
 *   OK Pcs = Total Checked - (Alter Pcs + Defect / Reject Pcs + Rework Pcs)
 *
 * Never negative, zero-safe, rounded to one decimal like the rest of the module.
 */
export function inspectionOkFigures({ checked = 0, alter = 0, defect = 0, rework = 0 } = {}) {
  const total = Math.max(0, toNumber(checked));
  const alterPcs = Math.max(0, toNumber(alter));
  const defectPcs = Math.max(0, toNumber(defect));
  const reworkPcs = Math.max(0, toNumber(rework));
  const okPcs = Math.max(0, total - alterPcs - defectPcs - reworkPcs);
  const round1 = (n) => Math.round(n * 10) / 10;
  return {
    checked: total,
    alterPcs,
    defectPcs,
    reworkPcs,
    okPcs,
    passRate: total > 0 ? round1((okPcs / total) * 100) : 0,
    faultRate: total > 0 ? round1(((alterPcs + defectPcs + reworkPcs) / total) * 100) : 0,
  };
}

/** A per-type record builder — the single shape each collection stores. */
export function buildInspectionRecord(type, values = {}, extra = {}) {
  const stamp = new Date().toISOString();
  const base = {
    date: values.date || '',
    shift: values.shift || '',
    // Order Number and PO Number are separate values. Keep an unentered PO blank
    // instead of copying the order key into it.
    orderId: values.orderId || values.order_id || '',
    order_id: values.orderId || values.order_id || '',
    orderNo: values.orderNo || '',
    buyer: values.buyer || '',
    style: values.style || '',
    styleNo: values.styleNo || values.style || '',
    poNo: values.poNo || '',
    poQty: Math.max(0, toNumber(values.poQty || values.orderQty)),
    modelNo: values.modelNo || '',
    modelName: values.modelName || '',
    workType: values.workType || '',
    productType: values.productType || '',
    line: values.line || '',
    department: values.department || 'Sewing',
    inspector: values.inspector || '',
    // The Employee ID of the QC who took the check, filled from the roster when
    // the inspector was chosen. Kept on every type, not only the inline form.
    operatorId: values.operatorId || '',
    remarks: values.remarks || '',
    // WHICH INSPECTION POINT this check is — Inline Check / End Line Check / Final
    // QC Check. The same three names the Daily Production QC form offers, so one
    // check type means the same thing on both screens.
    checkType: values.checkType || values.check_type || '',
    status: values.status || 'Pending',
    updated_at: stamp,
    ...extra,
  };

  if (type === 'inline') {
    const defects = (Array.isArray(values.defects) ? values.defects : [])
      .map((d) => ({
        name: String(d.name || '').trim(),
        category: d.category || '',
        severity: d.severity || 'Minor',
        qty: Math.max(0, toNumber(d.qty)),
        code: d.code || '',
      }))
      .filter((d) => d.name && d.qty > 0);
    const occurrences = defects.reduce((sum, d) => sum + d.qty, 0);
    // The colours this check covered, each with its own quantities. Stored as a
    // LIST plus the comma-separated string readers already print.
    const colorQty = values.colorQty && typeof values.colorQty === 'object' ? values.colorQty : {};
    const colors = asOperationList(values.colors, values.color)
      .map((name) => {
        const row = colorQty[name] || {};
        const checked = Math.max(0, toNumber(row.checked));
        const alter = Math.max(0, toNumber(row.alter));
        const defect = Math.max(0, toNumber(row.defect));
        const rework = Math.max(0, toNumber(row.rework));
        return {
          name,
          checked,
          // Alter is the repairable share of the faults; it is stored beside the
          // defect and rework counts so a colour's own OK figure can be re-derived.
          alter,
          defect,
          // Rework Pcs — the pieces this colour sent back for rework.
          rework,
          // OK Pcs = checked - (alter + defect + rework), never negative.
          ok_pcs: inspectionOkFigures({ checked, alter, defect, rework }).okPcs,
        };
      });
    // WITH COLOURS SELECTED, THE COLOR-WISE ROWS ARE THE INPUT: Checked Qty and
    // Defect Qty are the sums of those rows. A figure the QC typed on its own
    // (no colour) is still respected, so the old one-box entry keeps working.
    const colorFigures = inspectionColorFigures(values);
    const colorCards = colorCardTotals(values);
    const checked = colorFigures.checked > 0
      ? colorFigures.checked
      : Math.max(0, toNumber(values.checkedQty));
    // The long-standing contract: `defectQty` is "defect + alter", so a reader that
    // already adds alter back keeps working. The typed box is the reject count on its
    // own, so it is converted here rather than added as a string.
    const typedDefect = defects.length > 0
      ? toNumber(values.defectQty) || Math.min(checked, occurrences)
      : toNumber(values.defectQty);
    // The colour rows' ALTER pieces are faults too, so they join the defective
    // figure the record stores — the same rule the card's OK Pcs applies.
    const alterTotal = colorCards.alter;
    const alterPcs = alterTotal > 0
      ? alterTotal
      : Math.max(0, toNumber(values.alterQty));
    // While the colour cards own the figures, `defectQty` is ALREADY "defect + alter"
    // (that is the shape every existing reader expects), so OK Pcs must not take the
    // alter count off it a second time: the cards' own OK figures are summed instead.
    const usingColorCards = colorCards.checked > 0;
    // `defectQty` sums the defect CARDS' counts, not the alter ones, because the alter
    // count already joins it at the end.
    const defective = colors.length > 0
      ? colorFigures.defect + alterTotal
      : Math.max(typedDefect + alterTotal, 0);
    // Rework Pcs: the colour cards' sum once they carry figures, otherwise the box.
    const reworkPcs = colorCards.rework > 0
      ? colorCards.rework
      : Math.max(0, toNumber(values.reworkQty));
    const colorOkTotal = colors.reduce((sum, c) => sum + c.ok_pcs, 0);
    // OK Pcs / Check Complete — Total Checked - (Alter + Defect / Reject + Rework).
    // With the colour cards in charge, each card's own OK figure (already
    // checked - alter - defect - rework) is summed, so the record agrees with the
    // cards; otherwise the four figures typed in the boxes are used.
    const okFigures = inspectionOkFigures({
      checked,
      alter: usingColorCards ? 0 : alterPcs,
      defect: usingColorCards
        ? Math.max(0, checked - colorOkTotal)
        : defective + reworkPcs,
    });
    return {
      ...base,
      // The operations are a LIST on the form (one check can cover several), and
      // are stored as the comma-separated string every existing reader prints —
      // the same contract the order form's colour and size fields keep.
      operation: joinOperations(values.operations, values.operation),
      operations: asOperationList(values.operations, values.operation),
      colors: colors.map((c) => c.name),
      color: colors.map((c) => c.name).join(', '),
      colorQty: colors,
      checkedQty: checked,
      defectQty: Math.min(defective, checked),
      defectOccurrences: occurrences,
      alterQty: alterPcs,
      reworkQty: reworkPcs,
      rejectQty: Math.max(0, toNumber(values.rejectQty)),
      // OK Pcs / Check Complete — Total Checked - (Alter + Defect / Reject + Rework).
      okQty: okFigures.okPcs,
      passedQty: okFigures.okPcs,
      passed: okFigures.okPcs,
      okRate: okFigures.passRate,
      faultsTotal: alterPcs + Math.min(defective, checked) + reworkPcs,
      defects,
      defectType: defects.map((d) => d.name).join(', '),
      photos: Array.isArray(values.photos) ? values.photos : [],
      defectRate: defectRate(Math.min(defective, checked), checked),
      dhu: dhu(occurrences || defective, checked),
      inspectionType: 'inline',
    };
  }

  if (type === 'endline') {
    // The colour rows are the same rule as inline: once a finding is entered per
    // colour, the figure it rolls up to is the sum, not whatever is typed above.
    const colorFigures = inspectionColorFigures(values);
    const checked = colorFigures.checked > 0
      ? colorFigures.checked
      : Math.max(0, toNumber(values.checkedQty));
    const passed = colorFigures.passed > 0
      ? colorFigures.passed
      : Math.max(0, toNumber(values.passedQty));
    const rework = Math.max(0, toNumber(values.reworkQty));
    const rejected = Math.max(0, toNumber(values.rejectQty));
    const defective = Math.max(0, checked - passed);
    const result = passed + rework + rejected <= checked
      ? (rejected > 0 ? INSPECTION_RESULT.FAIL : rework > 0 ? INSPECTION_RESULT.REWORK : INSPECTION_RESULT.PASS)
      : (values.result || INSPECTION_RESULT.PENDING);
    return {
      ...base,
      totalOutput: Math.max(0, toNumber(values.totalOutput)),
      checkedQty: checked,
      passedQty: passed,
      defectQty: defective,
      defectOccurrences: defective,
      firstPass: passed,
      reworkQty: rework,
      rejectQty: rejected,
      result,
      inspectionType: 'endline',
      defectRate: defectRate(defective, checked),
      dhu: dhu(defective, checked),
      fpy: firstPassYield(passed, checked),
    };
  }

  // final
  const orderQty = Math.max(0, toNumber(values.orderQty));
  const plan = aqlPlan({ lotQty: orderQty, aql: values.aql, level: values.inspectionLevel });
  const critical = Math.max(0, toNumber(values.criticalDefects));
  const major = Math.max(0, toNumber(values.majorDefects));
  const minor = Math.max(0, toNumber(values.minorDefects));
  const judge = evaluateAql({ plan, critical, major, minor });
  const inspected = Math.max(0, toNumber(values.inspectionQty)) || plan.sampleSize;
  return {
    ...base,
    department: base.department || 'Finishing',
    color: values.color || '',
    size: values.size || '',
    orderQty,
    inspectionQty: inspected,
    checkedQty: inspected,
    aql: plan.aql,
    inspectionLevel: plan.level,
    codeLetter: plan.codeLetter,
    sampleSize: Math.max(0, toNumber(values.sampleSize)) || plan.sampleSize,
    criticalDefects: critical,
    majorDefects: major,
    minorDefects: minor,
    defectQty: judge.defects,
    defectOccurrences: critical + judge.defects,
    passedQty: Math.max(0, inspected - judge.defects),
    firstPass: Math.max(0, inspected - judge.defects),
    acceptNumber: plan.accept,
    rejectNumber: plan.reject,
    result: values.result || judge.result,
    aqlReason: judge.reason,
    inspectionType: 'final',
    defectRate: defectRate(judge.defects, inspected),
    dhu: dhu(critical + judge.defects, inspected),
  };
}

/**
 * The next human-readable rework id: RW-YYYYMMDD-nn.
 * `existing` is the rework rows already loaded, so the sequence never repeats.
 */
export function nextReworkId(existing = [], dateKey = todayKey()) {
  const stamp = String(dateKey).replace(/-/g, '');
  const prefix = `RW-${stamp}-`;
  const used = (Array.isArray(existing) ? existing : [])
    .map((job) => String(job.rework_id || ''))
    .filter((id) => id.startsWith(prefix))
    .map((id) => Number(id.slice(prefix.length)) || 0);
  const next = (used.length ? Math.max(...used) : 0) + 1;
  return `${prefix}${String(next).padStart(2, '0')}`;
}
// =============================================================================
// 10. SEVERITY SPLIT
// =============================================================================

/**
 * Counts defect occurrences by severity across a row set.
 *
 * A row with no defect rows (the legacy shape) contributes its defective qty to
 * the Major bucket, because a defect with no recorded severity is not minor by
 * default — it is unclassified, and Major is the safe reporting bucket.
 */
export function summarizeSeverity(rows = []) {
  const out = { critical: 0, major: 0, minor: 0 };
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const r = row.raw ? row : normaliseInspection(row);
    if (r.defects.length > 0) {
      r.defects.forEach((d) => {
        const qty = Math.max(0, toNumber(d.qty ?? d.count ?? 0));
        const severity = String(d.severity || 'Major').toLowerCase();
        if (severity === 'critical') out.critical += qty;
        else if (severity === 'minor') out.minor += qty;
        else out.major += qty;
      });
      return;
    }
    out.major += r.defective;
  });
  return out;
}

/** The display tone for an inspection point's FPY (higher is better). */
export function fpyTone(fpy) {
  const n = toNumber(fpy);
  if (n >= 95) return 'good';
  if (n >= 90) return 'warning';
  return 'danger';
}

/** The display tone for a defect rate (lower is better). */
export function defectRateTone(value) {
  const n = toNumber(value);
  if (n <= 3) return 'good';
  if (n <= 6) return 'warning';
  return 'danger';
}
// =============================================================================
// 11. ORDER MASTER AND QC STAFF — the form's auto-fill sources
// =============================================================================
//
// The inspection form must not ask a QC to retype what the factory already
// knows. These two helpers turn the shared masters into exactly what the form
// needs, and they are pure so the mapping is unit-tested rather than trusted:
//
//   orderChoices()   every order the factory can inspect, with the buyer, style,
//                    PO, line, department and operations that belong to it
//   qcStaffChoices() the QC-designated employees, each with their Employee ID
//
// Both read the SAME collections the rest of the ERP reads (Order Management,
// Manpower Management), so a new order or a new QC appears in the dropdown with
// no second list to maintain.

/** The operations a style's process sheet lists, de-duplicated, in sheet order. */
export function operationsOfSheet(sheet) {
  const rows = Array.isArray(sheet?.operations) ? sheet.operations : [];
  const seen = new Set();
  const out = [];
  rows.forEach((row) => {
    // A sheet row is `{ operation, machine, smv, section }` (see
    // `buildProcessSheet` in config/orderWorkflow.js). A bare string is accepted
    // too, so a sheet written by an older importer still lists its operations.
    const name = String(
      (typeof row === 'string' ? row : (row?.operation ?? row?.name ?? row?.process)) || '',
    ).trim();
    if (!name || seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    out.push(name);
  });
  return out;
}

/** The newest process sheet for a style / order, or null. */
export function latestSheetFor(sheets = [], { style = '', orderNo = '' } = {}) {
  const wantedStyle = String(style || '').trim().toLowerCase();
  const wantedOrder = String(orderNo || '').trim().toLowerCase();
  const matches = (Array.isArray(sheets) ? sheets : []).filter((sheet) => {
    if (!sheet) return false;
    const sheetStyle = String(sheet.style || '').trim().toLowerCase();
    const sheetOrder = String(sheet.order_no || sheet.orderNo || '').trim().toLowerCase();
    // An order number is the strongest match; a sheet that names no order is
    // matched on its style, which is how the Process Sheet Upload screen files it.
    if (wantedOrder && sheetOrder) {
      return sheetOrder === wantedOrder && (!wantedStyle || !sheetStyle || sheetStyle === wantedStyle);
    }
    if (wantedStyle && sheetStyle) return sheetStyle === wantedStyle;
    return false;
  });
  if (matches.length === 0) return null;
  return matches.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')))[0];
}

/**
 * The operations of the process sheet that belongs to ONE order.
 *
 * This is what the inspection form's Operation Name field is loaded from: the
 * sheet the Process Sheet Upload screen saved for that style / order, in the
 * sheet's own order, de-duplicated. An order with no sheet gets an empty list —
 * the form then says so instead of offering another style's operations.
 *
 * @param {Array}  sheets   `process-breakdown` rows
 * @param {{ style?:string, orderNo?:string }} target
 * @returns {string[]}
 */
export function operationsForOrder(sheets = [], { style = '', orderNo = '' } = {}) {
  const sheet = latestSheetFor(sheets, { style, orderNo });
  return sheet ? operationsOfSheet(sheet) : [];
}

function processSheetForChoice(sheets, choice) {
  const keys = [choice.orderNo, ...(choice.poNumbers || [])].filter(Boolean);
  for (const orderNo of keys) {
    const sheet = latestSheetFor(sheets, { style: choice.style, orderNo });
    if (sheet) return sheet;
  }
  return latestSheetFor(sheets, { style: choice.style });
}

/**
 * Every order the inspection form can pick, resolved from the shared masters.
 *
 * The order book is the source of truth; a PO that has no order row behind it is
 * still offered (a factory that has not migrated its POs must not be blocked),
 * and a legacy `order-model` row is offered too. Each choice carries the values
 * the form auto-fills, so selecting one is a single lookup rather than six.
 *
 * @param {object} masters { orders, purchaseOrders, buyers, styles, processSheets, lines }
 * @returns {Array<{ value, label, hint, buyer, style, poNo, line, department, operations, orderQty, color, sizeRange }>}
 */
export function orderChoices(masters = {}) {
  const buyers = new Map((masters.buyers || []).map((b) => [String(b.id), b]));
  const orders = new Map((masters.orders || []).map((o) => [String(o.id), o]));
  const sheets = masters.processSheets || [];

  const out = [];
  const seen = new Set();
  const push = (choice) => {
    const key = String(choice.value || '').trim().toLowerCase();
    if (!key) return;
    if (seen.has(key)) {
      const existing = out.find((item) => String(item.value || '').trim().toLowerCase() === key);
      if (existing) {
        existing.poNumbers = [...new Set([...(existing.poNumbers || []), ...(choice.poNumbers || [])].filter(Boolean))];
        existing.poNo = existing.poNumbers.length === 1 ? existing.poNumbers[0] : '';
        existing.poNoExplicit = existing.poNoExplicit || choice.poNoExplicit || false;
        existing.modelNo ||= choice.modelNo || '';
        existing.modelName ||= choice.modelName || '';
        existing.workType ||= choice.workType || '';
        existing.productType ||= choice.productType || '';
      }
      return;
    }
    seen.add(key);
    choice.poNumbers = [...new Set([...(choice.poNumbers || []), ...(choice.poNo ? [choice.poNo] : [])].filter(Boolean))];
    out.push(choice);
  };

  // 1. The ERP purchase orders — the modern order book.
  (masters.purchaseOrders || []).forEach((po) => {
    const order = orders.get(String(po.orderId)) || {};
    const buyer = buyers.get(String(po.buyerId)) || buyers.get(String(order.buyerId)) || {};
    const style = order.style || order.styleNo || po.style || '';
    const storedOrderNo = order.orderNo || order.order_no || po.orderNo || po.order_no || '';
    const orderNo = storedOrderNo || po.poNo || po.po_no || String(po.id);
    const poNo = po.poNo || po.po_no || '';
    const sheet = processSheetForChoice(sheets, { orderNo, style, poNumbers: [poNo] });
    push({
      value: order.id
        ? `order:${order.id}:${style}`
        : `erp:${po.id || `${orderNo}:${poNo}:${style}`}`,
      orderId: order.id || po.orderId || '',
      orderNo,
      label: style || orderNo,
      hint: [style, buyer.name || buyer.buyerCode].filter(Boolean).join(' · '),
      buyer: buyer.name || buyer.buyerCode || order.buyer || '',
      style,
      poNo,
      poNumbers: poNo ? [poNo] : [],
      poNoExplicit: Boolean(storedOrderNo && poNo),
      line: order.line || order.line_no || order.lineNo || '',
      department: order.department || 'Sewing',
      operations: operationsOfSheet(sheet),
      orderQty: toNumber(po.totalQty ?? po.poQty ?? po.po_qty ?? po.qty ?? order.poQty ?? order.po_qty ?? order.qty),
      modelNo: order.modelNo || order.model_no || order.modelNumber || order.model_number || '',
      modelName: order.modelName || order.model_name || '',
      workType: order.workType || order.work_type || '',
      productType: order.productType || order.product_type || '',
      color: order.color || '',
      sizeRange: order.sizeRange || '',
    });
  });

  // 2. The order book the Order Input screen writes (`order-model`).
  //    Its own field names are `order_no`, `qty`, `color`, `size_range` — read
  //    here as well as the ERP spellings, so one resolver serves both.
  (masters.orders || []).forEach((order, index) => {
    const orderNo = order.order_no || order.orderNo || order.po_no || order.poNo || '';
    if (!orderNo) return;
    const poNo = order.po_no || order.poNo || '';
    const hasOrderNumber = Boolean(order.order_no || order.orderNo);
    const style = order.style || order.styleNo || '';
    const sheet = processSheetForChoice(sheets, { orderNo, style, poNumbers: [poNo] });
    push({
      value: order.id
        ? `order:${order.id}:${style}`
        : `legacy:${orderNo}:${style}:${index}`,
      orderId: order.id || order.orderId || '',
      orderNo,
      label: style || orderNo,
      hint: [style, order.buyer].filter(Boolean).join(' · ') || 'Order master',
      buyer: order.buyer || '',
      style,
      poNo,
      poNumbers: poNo ? [poNo] : [],
      poNoExplicit: Boolean(hasOrderNumber && poNo),
      // The Order Input form stores the line as `line_no` (alias `line`) and the
      // floor separately; the line is what the inspection records, so it is read
      // first and the floor is only a fallback for an order that names no line.
      line: order.line_no || order.line || order.lineNo || order.floor || '',
      department: order.department || 'Sewing',
      operations: operationsOfSheet(sheet),
      orderQty: toNumber(order.po_qty ?? order.poQty ?? order.qty ?? order.totalQty),
      modelNo: order.model_no || order.modelNo || order.modelNumber || order.model_number || '',
      modelName: order.model_name || order.modelName || '',
      workType: order.work_type || order.workType || '',
      productType: order.product_type || order.productType || '',
      color: order.color || '',
      sizeRange: order.size_range || order.sizeRange || '',
    });
  });

  // 3. A style with a process sheet but no order row: still inspectable, and its
  //    operations are the ones the sheet lists. A sheet that names an order the
  //    order book already offered is skipped — that order is already in the list.
  sheets.forEach((sheet) => {
    const style = String(sheet?.style || '').trim();
    const orderNo = String(sheet?.order_no || sheet?.orderNo || '').trim();
    if (!style || orderNo) return;
    push({
      value: `sheet:${sheet.id || `${orderNo}:${style}`}`,
      orderId: '',
      orderNo: style,
      label: style,
      hint: 'Style (process sheet)',
      buyer: '',
      style,
      poNo: '',
      poNumbers: [],
      line: '',
      department: 'Sewing',
      operations: operationsOfSheet(sheet),
      orderQty: 0,
      modelNo: '',
      modelName: '',
      workType: '',
      productType: '',
      color: '',
      sizeRange: '',
    });
  });

  // 4. A process sheet whose style matches an order already listed contributes
  //    its operations to that order, so the Operation Name field is populated
  //    even when the sheet was uploaded without an order number.
  out.forEach((choice) => {
    if (choice.operations.length > 0) return;
    const sheet = processSheetForChoice(sheets, choice);
    if (sheet) choice.operations = operationsOfSheet(sheet);
  });

  const styleCounts = new Map();
  out.forEach((choice) => {
    const key = String(choice.style || '').trim().toLowerCase();
    if (key) styleCounts.set(key, (styleCounts.get(key) || 0) + 1);
  });
  const labelCounts = new Map();
  out.forEach((choice) => {
    const styleKey = String(choice.style || '').trim().toLowerCase();
    if ((styleCounts.get(styleKey) || 0) > 1) {
      const parts = [choice.style, choice.orderNo, choice.poNo].filter(Boolean);
      choice.label = parts.join(' — ');
    } else {
      choice.label = choice.style || choice.orderNo || choice.label;
    }
    const key = choice.label.toLowerCase();
    labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
  });
  const duplicateLabels = new Map();
  out.forEach((choice) => {
    const key = choice.label.toLowerCase();
    if ((labelCounts.get(key) || 0) < 2) return;
    const occurrence = (duplicateLabels.get(key) || 0) + 1;
    duplicateLabels.set(key, occurrence);
    choice.label = `${choice.label} (${occurrence})`;
  });

  // Every choice carries the full colour list (`colors`), so the inspection form
  // can offer the order's colours without reading the order master again.
  out.forEach((choice) => {
    choice.colors = colorsForOrder(masters, choice);
  });

  // A line the order does not name is left blank rather than guessed: the QC
  // picks it, and the dropdown offers the line master.
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The colours an order carries, as a de-duplicated list of names.
 *
 * Colours are stored in several shapes across the app: one string ("Black"),
 * a comma / slash separated string ("Black, Navy"), an array, or the colour
 * breakdown of the order's size matrix (`{ Black: 40, Navy: 20 }`). All of them
 * are folded into the same list here, so the inspection form never has to know
 * which screen wrote the order.
 *
 * @param {object} masters { orders, purchaseOrders }
 * @param {object} choice  an order choice (see `orderChoices`)
 * @returns {string[]}
 */
export function colorsForOrder(masters = {}, choice = {}) {
  const orderNo = String(choice.orderNo || choice.order_no || '').trim().toLowerCase();
  const orderId = String(choice.orderId || '').trim();
  const style = String(choice.style || '').trim().toLowerCase();
  const matches = (row) => {
    const rowOrderId = String(row?.orderId || row?.order_id || '').trim();
    if (orderId && rowOrderId) return rowOrderId === orderId;
    if (orderId && String(row?.id || '').trim() === orderId) return true;
    const keys = [row?.order_no, row?.orderNo, row?.po_no, row?.poNo]
      .map((k) => String(k || '').trim().toLowerCase())
      .filter(Boolean);
    if (orderNo && keys.includes(orderNo)) return true;
    return Boolean(style) && String(row?.style || row?.styleNo || '').trim().toLowerCase() === style;
  };
  const relevant = [
    ...(masters.orders || []),
    ...(masters.purchaseOrders || []),
  ].filter(matches);

  const seen = new Set();
  const out = [];
  const add = (value) => {
    const clean = String(value ?? '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  const addAny = (value) => {
    if (Array.isArray(value)) {
      value.forEach((item) => addAny(item?.name ?? item?.color ?? item?.value ?? item));
      return;
    }
    if (value && typeof value === 'object') {
      Object.keys(value).forEach(add);
      return;
    }
    String(value ?? '').split(/[,/|]/).forEach(add);
  };

  addAny(choice.color);
  addAny(choice.colors);
  relevant.forEach((row) => {
    addAny(row.color);
    addAny(row.colour);
    addAny(row.colors);
    addAny(row.colours);
    addAny(row.colorBreakdown);
    addAny(row.color_breakdown);
    addAny(row.sizeBreakdown);
    addAny(row.size_breakdown);
  });
  return out;
}

/**
 * The QC staff the inspector dropdown offers, each with the Employee ID the
 * Operator / Inspector ID field is filled from.
 *
 * Only ACTIVE records whose designation names QC are offered — the same rule
 * Manpower Management uses (`isQcStaff`), so the two screens cannot disagree
 * about who is a QC. A record with no Employee ID is still offered (the person
 * exists) but carries an empty id, so the form leaves the ID field alone rather
 * than writing a guess.
 *
 * @param {Array} directory  `employee-directory` rows
 * @returns {Array<{ value, label, hint, employeeId, designation }>}
 */
export function qcStaffChoices(directory = []) {
  const seen = new Set();
  const out = [];
  (Array.isArray(directory) ? directory : []).forEach((record) => {
    if (!record) return;
    // A bare string is a legacy name with no record behind it: it carries no
    // designation, so offering it would be guessing that the person is QC.
    if (typeof record === 'string') return;
    const name = String(record.name || record.fullName || '').trim();
    if (!name) return;
    // The SAME two rules Manpower Management applies: the record must be
    // selectable (not inactive / archived) and its designation must name QC.
    if (!isSelectable(record)) return;
    if (!isQcStaff(record)) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    const designation = String(record.designation || record.designationName || record.role || record.jobTitle || '').trim();
    const employeeId = String(record.employeeId || record.employeeCode || record.employee_id || '').trim();
    out.push({
      value: name,
      label: name,
      hint: [employeeId, designation].filter(Boolean).join(' · '),
      employeeId,
      designation,
    });
  });
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** The Employee ID behind a chosen inspector name, or '' when unknown. */
export function employeeIdForInspector(staff = [], name = '') {
  const wanted = String(name || '').trim().toLowerCase();
  if (!wanted) return '';
  const hit = (Array.isArray(staff) ? staff : []).find((s) => String(s.value || s.label || '').trim().toLowerCase() === wanted);
  return hit?.employeeId || '';
}

/**
 * The operations of one check, as a clean list.
 *
 * The form's multi-select is the source of truth; a record written before it
 * existed carries a single `operation` string, which reads back as a one-item
 * list so an old check re-opens with its operation still selected.
 */
export function asOperationList(operations, single = '') {
  const source = Array.isArray(operations) && operations.length > 0 ? operations : [single];
  const seen = new Set();
  const out = [];
  source.forEach((value) => {
    String(value || '')
      .split(/[,;/|]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach((part) => {
        const key = part.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        out.push(part);
      });
  });
  return out;
}

/** The operations as the comma-separated string the stored column holds. */
export function joinOperations(operations, single = '') {
  return asOperationList(operations, single).join(', ');
}
