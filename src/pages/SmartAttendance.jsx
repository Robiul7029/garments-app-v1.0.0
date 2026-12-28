import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRole } from '../context/RoleContext';
import AttendancePeriodFilter from '../components/AttendancePeriodFilter';
import {
  calculateLateMinutes,
  attendanceStatusForInTime,
  calculateDailyAttendanceTotals,
  attendanceDayTotals,
  isInMonth,
  subscribeToAttendance,
  subscribeToWorkers,
  saveAttendanceRecord,
  saveAttendanceSlots,
  findAttendanceForWorkerDate,
  calculateAttendanceSlotHours,
  resolveSlotDuration,
  isValidSlotTimeRange,
  attendanceSlotsForRecord,
  attendanceSlotRowsForRecords,
  attendanceSlotOverlaps,
  seedWorkersToFirestore,
  deleteAttendanceRecord,
  deleteAttendanceSlot,
  updateAttendanceRecord,
  updateAttendanceSlot,
} from '../utils/attendance';
import { SHIFT_START_TIME, SHIFT_END_TIME, shiftEndTimeForDate } from '../config/workingHours';
import {
  downloadWorkerMonthWorkbook,
  buildWorkerMonthRows,
  workerMonthTotals,
  monthTitle,
  downloadMonthlySummaryWorkbook,
  buildMonthlySummaryRows,
  monthlySummaryTotals,
  normalizeMonthKey,
  filterRecordsForMonth,
} from '../utils/attendanceExport';
import { applyPrintPageSize } from '../utils/printPageSize';

/**
 * Runs a print job with a flag on <body>, and only lifts the flag once the browser says the
 * job is over.
 *
 * `window.print()` RETURNS IMMEDIATELY in most browsers — the dialog is still on screen, and
 * the print snapshot is taken after that. Removing the flag on the next line therefore undid
 * the scoping before anything was printed, and every sheet the page had mounted (the worker's
 * sheet AND the batch summary) went out in one job. `afterprint` fires when the job really
 * finishes, which is the only safe moment. The timeout is the fallback: a browser that never
 * fires the event must not leave the flag stuck on the page.
 */
function printWithScope(scopeClass, sheet = null) {
  if (typeof document === 'undefined') return;
  const body = document.body;
  // The page size is part of the job, not of the stylesheet: `@page` cannot be scoped to a
  // class, and two unconditional declarations made EVERY attendance job landscape — a single
  // worker's month included. Portrait for one worker, landscape for the batch summary.
  const clearPageSize = applyPrintPageSize(scopeClass === 'print-bulk-report' ? 'bulk' : 'worker');
  // The one sheet this job is allowed to print. The class alone was not enough: a class
  // selector matches EVERY mounted sheet of that kind, so a second copy of the same
  // worker's dialog printed a second identical monthly report — the same month, twice.
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    body.classList.remove('print-bulk-report', 'print-single-worker');
    document.querySelectorAll('[data-print-active]').forEach((el) => el.removeAttribute('data-print-active'));
    clearPageSize();
    window.removeEventListener('afterprint', cleanup);
  };
  body.classList.remove('print-bulk-report', 'print-single-worker');
  body.classList.add(scopeClass);
  if (sheet && sheet.classList.contains('attendance-print-sheet')) {
    sheet.setAttribute('data-print-active', 'true');
  }
  window.addEventListener('afterprint', cleanup);
  try {
    window.print();
  } finally {
    // Fires after the browser has taken its snapshot in engines that print synchronously.
    window.setTimeout(cleanup, 1000);
  }
}

/**
 * A blank entry for the entry form.
 *
 * The shift starts at 08:00 and the End Time opens on the shift's own close (18:30), so
 * neither time box is ever empty. They are ordinary values in an ordinary
 * <input type="time"> — clicking or typing replaces them, and an early arrival or a
 * late finish is entered exactly as before. `date` is kept by the caller where it must
 * survive a save; the times are always re-seeded, because the NEXT worker starts on the
 * standard shift again.
 *
 * Everything else stays blank: the worker, department and status are per-worker facts
 * that a default must never guess.
 */
function blankEntry(date = today()) {
  return {
    date,
    workerId: '',
    department: '',
    inTime: SHIFT_START_TIME,
    outTime: shiftEndTimeForDate(date),
    status: '',
    lateMinutes: 0,
  };
}

/**
 * The default End Time / Out-Time for a Start Time: two hours later (the default OT
 * window).
 *
 * A worker who closed a slot at 06:30 PM continues from 06:30 PM, and their default exit
 * is 08:30 PM — a two-hour overtime window. It is a STARTING VALUE like the times it
 * follows: the box stays a normal <input type="time">, so an earlier or later exit is
 * typed or picked exactly as before. Past midnight the clock wraps (23:30 → 01:30), so
 * the default is never an impossible empty or earlier-than-start value.
 *
 * @param {string} inTime  'HH:MM'
 * @returns {string}       'HH:MM', two hours later
 */
export function defaultOtOutTime(inTime) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(inTime ?? '').trim());
  if (!match) return SHIFT_END_TIME;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return SHIFT_END_TIME;
  const total = (hours * 60 + minutes + 120) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** 'HH:MM' → minutes since midnight, or null when it is not a valid clock time. */
function clockMinute(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * The default End Time for a Start Time on a given date.
 *
 *   before the shift close → the shift close itself (weekday 18:30, weekend 16:30)
 *   at / after the close    → two hours of OT (+2h; 18:30 → 20:30, 16:30 → 18:30)
 *
 * The close comes from `shiftEndTimeForDate(date)`, so Saturday / Sunday use 16:30 and
 * Monday–Friday use 18:30 — the same weekday / weekend rule everywhere.
 */
export function defaultOutTimeFor(inTime, date = '') {
  const from = clockMinute(inTime);
  const close = shiftEndTimeForDate(date);
  const closeMinute = clockMinute(close) ?? 0;
  if (from === null) return close;
  if (from < closeMinute) return close;
  return defaultOtOutTime(inTime);
}

export function attendanceEntryDefaults(workerId, date, records = [], queuedSlots = [], extraSlots = []) {
  if (!workerId || !date) {
    return { inTime: SHIFT_START_TIME, outTime: shiftEndTimeForDate(date), status: '', lateMinutes: 0 };
  }

  const dayRecords = (Array.isArray(records) ? records : []).filter((record) => (
    record
    && String(record.workerId) === String(workerId)
    && String(record.date || '').slice(0, 10) === date
  ));
  const slots = [
    ...dayRecords.flatMap(attendanceSlotsForRecord),
    ...(Array.isArray(queuedSlots) ? queuedSlots : []),
    // Slots that were just saved this render — the store's own copy may not have
    // arrived yet, so they are passed in explicitly to keep the next-slot defaults
    // immediately correct (and overnight-aware).
    ...(Array.isArray(extraSlots) ? extraSlots : []),
  ]
    // A slot is usable when both times are valid and they differ (so it has a positive
    // duration). An end BEFORE the start is an OVERNIGHT slot (next-day close), so it
    // is kept rather than dropped by a plain string comparison.
    .filter((slot) => slot?.inTime && slot?.outTime
      && /^\d{1,2}:\d{2}$/.test(slot.inTime) && /^\d{1,2}:\d{2}$/.test(slot.outTime)
      && slot.inTime !== slot.outTime)
    .sort((left, right) => left.inTime.localeCompare(right.inTime));

  // The day's true LAST end, read with the overnight rule: a slot that ends BEFORE it
  // starts (an overnight 08:00 → 01:00) closes on the NEXT day, so its end minute is
  // 01:00 + 24h and it is the latest end — never treated as an early-morning close.
  // Same-day slots use their own clock minute, exactly as before.
  const minuteOf = (value) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const endMinuteOf = (slot) => {
    const start = minuteOf(slot?.inTime);
    const end = minuteOf(slot?.outTime);
    if (start === null || end === null) return null;
    return end < start ? end + 24 * 60 : end;
  };
  let inTime = SHIFT_START_TIME;
  // True when the next start comes from an OVERNIGHT close (after midnight), so the
  // next window is a +2h continuation rather than "up to the shift close".
  let overnightNext = false;
  if (slots.length) {
    const latestSlot = slots.reduce((best, slot) => (
      (endMinuteOf(slot) ?? -1) > (endMinuteOf(best) ?? -1) ? slot : best
    ));
    const latestEnd = latestSlot.outTime;
    const latestEndMinute = endMinuteOf(latestSlot) ?? 0;
    // The day's OWN shift close: 18:30 Monday–Friday, 16:30 Saturday / Sunday.
    const shiftCloseMinute = minuteOf(shiftEndTimeForDate(date)) ?? 0;
    if (latestEndMinute < shiftCloseMinute) {
      inTime = latestEnd;
    } else {
      let availableFrom = SHIFT_START_TIME;
      let availableMinute = minuteOf(availableFrom) ?? 0;
      let foundGap = false;
      for (const slot of slots) {
        const slotStartMinute = minuteOf(slot.inTime) ?? 0;
        const slotEndMinute = endMinuteOf(slot) ?? slotStartMinute;
        if (slotStartMinute > availableMinute) {
          inTime = availableFrom;
          foundGap = true;
          break;
        }
        if (slotEndMinute > availableMinute) {
          availableFrom = slot.outTime;
          availableMinute = slotEndMinute;
        }
      }
      if (!foundGap && availableMinute < shiftCloseMinute) {
        inTime = availableFrom;
        foundGap = true;
      }
      if (!foundGap) {
        inTime = latestEnd;
      }
    }
    overnightNext = latestEndMinute >= 24 * 60;
  }

  // No prior slot on this date: the worker starts on that day's standard shift —
  // 08:00 → 18:30 Monday–Friday, 08:00 → 16:30 Saturday / Sunday. With a prior slot:
  //   • ending BEFORE the shift close → next runs from that end UP TO the close
  //     (weekday 10:00 → 18:30, weekend 10:00 → 16:30);
  //   • ending AT/AFTER the close (or an overnight close) → +2h OT (18:30 → 20:30,
  //     weekend 16:30 → 18:30, overnight 01:00 → 03:00).
  const outTime = !slots.length
    ? shiftEndTimeForDate(date)
    : overnightNext
      ? defaultOtOutTime(inTime)
      : defaultOutTimeFor(inTime, date);

  const specialStatus = dayRecords.find((record) => ['Leave', 'Absent'].includes(record.status))?.status;
  const earliestInTime = slots[0]?.inTime
    || dayRecords.map((record) => record.inTime).filter(Boolean).sort()[0]
    || '';
  const savedLateRecord = dayRecords.find((record) => record.status === 'Late');
  const status = specialStatus
    || (earliestInTime
      ? attendanceStatusForInTime(earliestInTime)
      : savedLateRecord ? 'Late' : 'Present');

  return {
    inTime: status === 'Absent' ? '' : inTime,
    outTime: status === 'Absent' ? '' : outTime,
    status,
    lateMinutes: status === 'Absent' || status === 'Leave'
      ? 0
      : earliestInTime
        ? calculateLateMinutes(earliestInTime)
        : Number(savedLateRecord?.lateMinutes) || 0,
  };
}

export function attendanceStatusForStartTime(inTime, currentStatus = '') {
  if (currentStatus === 'Leave' || currentStatus === 'Absent') {
    return { status: currentStatus, lateMinutes: 0 };
  }
  return {
    status: inTime ? attendanceStatusForInTime(inTime) : '',
    lateMinutes: inTime ? calculateLateMinutes(inTime) : 0,
  };
}

export function formatLateDuration(value) {
  const numericMinutes = Number(value);
  const minutes = Number.isFinite(numericMinutes) ? Math.max(0, Math.round(numericMinutes)) : 0;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function currentMonth() {
  return today().slice(0, 7);
}

/**
 * A date as it prints: "31-Dec-2026".
 *
 * The stored value is "YYYY-MM-DD" and that is what the screen table keeps showing, but a
 * signed report is read by people, not parsed — and an ISO string on paper was being
 * mistaken for a day number ("59-Sept-2026") when the row wrapped. Fixed-width day and
 * month names make the date unmistakable at a glance.
 */
const PRINT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatPrintDate(value) {
  const raw = String(value ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return raw || '-';
  const [, year, month, day] = match;
  const label = PRINT_MONTHS[Number(month) - 1];
  if (!label) return raw;
  return `${day}-${label}-${year}`;
}

/** The same format for an actual Date (the "printed on" line). */
function printDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  return `${day}-${PRINT_MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

function monthDays(monthValue) {
  const [year, month] = monthValue.split('-').map(Number);
  return new Date(year, month, 0).getDate();
}

function statusClass(status) {
  return String(status || '').toLowerCase().replace(/\s+/g, '-');
}

// Worker names are stored as a single full-name string, so a query is tested against
// every space-separated token: first, middle and last name all match independently.
function workerNameTokens(worker = {}) {
  return String(worker.name || worker.fullName || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

// Search Worker matches by name, ID (workerId / id / employeeId) OR department, all as a
// case-insensitive substring. Name tokens still allow a whole-name phrase match.
export function workerMatchesQuery(worker, query) {
  const term = String(query || '').trim().toLowerCase();
  if (!term) return true;
  if (!worker) return false;
  if (String(worker.workerId ?? '').toLowerCase().includes(term)) return true;
  if (String(worker.id ?? '').toLowerCase().includes(term)) return true;
  // The shared Employee ID (EMP-007) is searchable too, so a supervisor can find a
  // person by the same identifier the directory shows them.
  if (String(worker.employeeId ?? '').toLowerCase().includes(term)) return true;
  if (String(worker.department ?? worker.dept ?? worker.section ?? '').toLowerCase().includes(term)) return true;
  const tokens = workerNameTokens(worker);
  if (tokens.join(' ').includes(term)) return true;
  return tokens.some((token) => token.startsWith(term));
}

/** The text the top Worker picker writes into Search Worker when a worker is chosen. */
export function workerSearchLabel(worker) {
  if (!worker) return '';
  return String(worker.name ?? worker.fullName ?? worker.workerId ?? worker.employeeId ?? '');
}

/**
 * The single department resolution rule used by the Daily Attendance and Monthly View
 * filters: the record's own department first, then the worker master (department / dept /
 * section). An attendance record can be saved without a department (e.g. an Absent entry),
 * and the worker map is what still makes that row findable by its department.
 */
export function resolveRecordDepartment(record, workerMap) {
  const direct = String(record?.department ?? '').trim();
  if (direct) return direct;
  const worker = workerMap?.get?.(String(record?.workerId ?? '')) || workerMap?.[String(record?.workerId ?? '')];
  return String(worker?.department ?? worker?.dept ?? worker?.section ?? '').trim();
}

/** workerId -> worker lookup for the department fallback. */
export function buildWorkerMap(workers = []) {
  const map = new Map();
  (Array.isArray(workers) ? workers : []).forEach((worker) => {
    if (worker && worker.workerId !== undefined && worker.workerId !== null) map.set(String(worker.workerId), worker);
  });
  return map;
}

/**
 * workerId -> department, resolved the same way the Monthly Summary Department column reads:
 * the worker master's own department / dept / section when it is filled, otherwise the
 * department the worker's attendance records carry (the most frequent one).
 *
 * In the live data the `workers` collection often has `department: ""` while the attendance
 * records hold `Cutting` / `Sewing` / … — without this fallback a department search matched
 * nothing and the dropdown offered no departments at all.
 */
export function buildWorkerDepartmentMap(workers = [], records = []) {
  // Each worker gets the set of departments their attendance records carry: record
  // departments win when the master is blank. A record like "Sewing, Cutting" contributes
  // BOTH departments, so a worker who ever worked in Finishing is found by "finishing" even
  // if their most frequent department is Sewing.
  const map = new Map();
  const fromMaster = new Set();
  (Array.isArray(workers) ? workers : []).forEach((worker) => {
    if (!worker || worker.workerId === undefined || worker.workerId === null) return;
    const dept = String(worker.department ?? worker.dept ?? worker.section ?? '').trim();
    if (!dept) return;
    const key = String(worker.workerId);
    map.set(key, new Set(dept.split(',').map((part) => part.trim()).filter(Boolean)));
    fromMaster.add(key);
  });
  const add = (key, dept) => {
    if (!key) return;
    const clean = String(dept || '').trim();
    if (!clean || /^n\/?a$/i.test(clean)) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(clean);
  };
  (Array.isArray(records) ? records : []).forEach((record) => {
    if (!record) return;
    const key = String(record.workerId ?? '');
    if (!key || fromMaster.has(key)) return;
    const raw = String(record.department ?? record.dept ?? record.section ?? '').trim();
    if (!raw) return;
    raw.split(',').map((part) => part.trim()).filter(Boolean).forEach((part) => add(key, part));
  });
  return map;
}

/** The department set for a worker row (from the map, else its own field). */
export function workerDepartmentSet(worker, deptMap) {
  if (!worker) return [];
  const own = String(worker.department ?? worker.dept ?? worker.section ?? '').trim();
  const set = new Set(deptMap?.get?.(String(worker.workerId ?? '')) || []);
  if (own) set.add(own);
  return [...set];
}

/**
 * Split the worker roster into the unified Search Worker hint lists: the departments the
 * roster actually has (derived from the workers, so only real departments are offered) and
 * the workers whose name or ID contains the typed text. All partial, case-insensitive.
 */
export function searchWorkerOptions(workers = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  const list = Array.isArray(workers) ? workers : [];
  const departmentNames = [];
  const seen = new Set();
  list.forEach((worker) => {
    const name = String(worker?.department ?? worker?.dept ?? worker?.section ?? '').trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    departmentNames.push(name);
  });
  const departments = (term
    ? departmentNames.filter((name) => name.toLowerCase().includes(term))
    : departmentNames
  ).sort((a, b) => a.localeCompare(b));
  const matches = (term
    ? list.filter((worker) => {
      const tokens = workerNameTokens(worker);
      return String(worker?.workerId ?? '').toLowerCase().includes(term)
        || String(worker?.id ?? '').toLowerCase().includes(term)
        || String(worker?.employeeId ?? '').toLowerCase().includes(term)
        || tokens.join(' ').includes(term)
        || tokens.some((token) => token.startsWith(term));
    })
    : list
  ).slice(0, 50);
  return { departments, workers: matches };
}

/**
 * Unique worker count per date for a set of attendance records: a Set of workerIds per
 * date, so a day saved with several slots for the same worker is still ONE worker.
 */
export function uniqueWorkersByDate(records = [], workerMap = new Map()) {
  const map = new Map();
  (Array.isArray(records) ? records : []).forEach((record) => {
    if (!record) return;
    const date = String(record.date ?? '').slice(0, 10);
    if (!date) return;
    const key = String(record.workerId ?? '').trim()
      || String(record.userName ?? '').trim().toLowerCase()
      || resolveRecordDepartment(record, workerMap);
    if (!key) return;
    if (!map.has(date)) map.set(date, new Set());
    map.get(date).add(key);
  });
  return map;
}

export default function SmartAttendance() {
  const { isAdmin } = useRole();
  const [workers, setWorkers] = useState([]);
  const [records, setRecords] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  // Single-day drill-down. Empty means "whole month", which is the default view.
  const [selectedDate, setSelectedDate] = useState('');
  // Live worker search: filters all 3 sheets instantly by name/ID/department. ONE plain
  // text query — a department picked from the dropdown simply fills the box with the
  // department name, and the same partial-match filter then matches it against the
  // Department column (record.department, else the worker map).
  const [workerSearch, setWorkerSearch] = useState('');
  // Sync / override flag for the Search Worker box: picking a worker in the top Worker
  // dropdown sets it to 'sync', typing in Search Worker sets it to 'manual'. The effect
  // below only re-writes the box while it is in 'sync', so manual typing is never wiped
  // on re-render, and the next Worker pick syncs the new name in again.
  const [searchSyncMode, setSearchSyncMode] = useState('sync');
  // status starts empty so the manager must either pick a status explicitly (Leave /
  // Absent) or let the In-Time derive one. A page refresh therefore always returns here.
  const [form, setForm] = useState(() => blankEntry());
  // Controls the existing auto-status lock after a slot is queued.
  const [autoStatus, setAutoStatus] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [slotToast, setSlotToast] = useState('');
  const [pendingSlots, setPendingSlots] = useState({});
  const [touchedSlotDrafts, setTouchedSlotDrafts] = useState({});
  const slotToastTimer = useRef(null);
  // Sequential field validation. `fieldError` holds { name, message } for the
  // ONE field the save check stopped on, and nothing else — so the tooltip and
  // the red border belong to a single box, shown directly under it, instead of
  // a red line of text at the top of the page. It is cleared the moment that
  // field is given a value, ready for the next save to check the next field.
  const [fieldError, setFieldError] = useState(null);
  // Re-fires the tooltip animation when Save is pressed again on the same
  // still-empty field (the value has not changed, so React keeps the node).
  const [errorNonce, setErrorNonce] = useState(0);
  const [seeded, setSeeded] = useState(false);
  // Exclusive accordion: exactly one section may be open at a time, or none.
  // 'daily' is open on page load / refresh. Clicking the open section closes it.
  const [activeSection, setActiveSection] = useState('daily');
  function toggleSection(section) {
    setActiveSection((current) => (current === section ? null : section));
  }
  const [activeTab, setActiveTab] = useState('all');
  // Zoom level for the Daily Attendance Grid. Held as a percentage and applied
  // as the `--grid-zoom` CSS variable on the grid shell, so the cell size,
  // spacing and chip scale together and more (or fewer) columns fit on screen.
  // Clamped to a sensible band so the grid can never collapse or explode.
  const [gridZoom, setGridZoom] = useState(100);
  const zoomOut = () => setGridZoom((z) => Math.max(60, z - 10));
  const zoomIn = () => setGridZoom((z) => Math.min(160, z + 10));
  const resetZoom = () => setGridZoom(100);
  const [selectedWorker, setSelectedWorker] = useState(null);
  const [detailMode, setDetailMode] = useState('monthly');
  const [detailDate, setDetailDate] = useState(today);
  const [detailMonth, setDetailMonth] = useState(currentMonth);
  const [deletingId, setDeletingId] = useState(null);
  const [inlineDeleteTarget, setInlineDeleteTarget] = useState(null);
  const [editWorker, setEditWorker] = useState(null);
  const [year, month] = selectedMonth.split('-').map(Number);
  const daysInSelectedMonth = monthDays(selectedMonth);
  // Day columns for the daily grid: the whole month, or only the picked single day.
  const visibleDayColumns = useMemo(() => {
    if (!selectedDate) return Array.from({ length: daysInSelectedMonth }, (_, index) => index + 1);
    const day = Number(selectedDate.slice(-2));
    return day ? [day] : [];
  }, [selectedDate, daysInSelectedMonth]);
  // In/Out times stay permanently editable. Absent only freezes the fields that are
  // meaningless for a non-attending worker, and the submit handler falls back to the
  // worker's profile department.
  const isAbsent = form.status === 'Absent';
  const selectedWorkerProfile = workers.find((worker) => String(worker.workerId) === String(form.workerId));
  // Auto-derived Present / Late remain editable so Leave / Absent can still be selected.
  const statusLocked = autoStatus && Boolean(form.status);
  const lockDepartment = isAbsent;
  const slotDraftKey = `${form.workerId || ''}:${form.date || ''}`;
  const currentSlotTouched = Boolean(touchedSlotDrafts?.[slotDraftKey]);
  const rawQueuedSlots = pendingSlots?.[slotDraftKey];
  const queuedSlots = Array.isArray(rawQueuedSlots)
    ? rawQueuedSlots.filter((slot) => slot && typeof slot === 'object').map((slot) => {
      const inTime = String(slot.inTime || slot.startTime || '');
      const outTime = String(slot.outTime || slot.endTime || '');
      const hours = Number(slot.hours);
      return {
        department: String(slot.department || ''),
        inTime,
        outTime,
        hours: Number.isFinite(hours) && hours > 0 ? hours : calculateAttendanceSlotHours(inTime, outTime),
      };
    })
    : [];
  const savedSlots = useMemo(() => records
    .filter((record) => record && String(record.workerId) === String(form.workerId)
      && String(record.date).slice(0, 10) === form.date)
    .flatMap(attendanceSlotsForRecord), [records, form.workerId, form.date]);
  const unifiedSlots = [
    ...savedSlots.map((slot) => ({ ...slot, isSaved: true })),
    ...queuedSlots.map((slot, queuedIndex) => ({ ...slot, isSaved: false, queuedIndex })),
  ].sort((left, right) => left.inTime.localeCompare(right.inTime));
  const currentDraftSlot = !isAbsent && form.department && form.inTime && form.outTime
    ? [{ department: form.department, inTime: form.inTime, outTime: form.outTime }]
    : [];
  const slotsForCalculation = [...unifiedSlots, ...currentDraftSlot]
    .sort((left, right) => left.inTime.localeCompare(right.inTime));
  const dayInTime = slotsForCalculation[0]?.inTime || form.inTime;
  const dailyTotals = calculateDailyAttendanceTotals(
    slotsForCalculation.length
      ? slotsForCalculation
      : (!isAbsent && form.inTime && form.outTime ? [{ inTime: form.inTime, outTime: form.outTime }] : []),
    form.date,
  );
  const savedAndQueuedTotals = calculateDailyAttendanceTotals(unifiedSlots, form.date);
  const lateMinutes = isAbsent ? 0 : calculateLateMinutes(dayInTime);
  const slotDepartmentTotals = unifiedSlots.reduce((totals, slot) => {
    totals[slot.department] = (totals[slot.department] || 0) + slot.hours;
    return totals;
  }, {});

  useEffect(() => {
    if (!form.workerId || !form.date || touchedSlotDrafts[slotDraftKey]) return;
    const defaults = attendanceEntryDefaults(form.workerId, form.date, records, pendingSlots[slotDraftKey]);
    setForm((current) => (
      current.workerId === form.workerId && current.date === form.date
        ? { ...current, ...defaults }
        : current
    ));
    setAutoStatus(false);
  }, [records, form.workerId, form.date, slotDraftKey, pendingSlots, touchedSlotDrafts]);

  function showSlotToast(text) {
    if (slotToastTimer.current) window.clearTimeout(slotToastTimer.current);
    setSlotToast(text);
    slotToastTimer.current = window.setTimeout(() => setSlotToast(''), 4000);
  }

  useEffect(() => () => {
    if (slotToastTimer.current) window.clearTimeout(slotToastTimer.current);
  }, []);

  /**
   * Flag ONE field and put the tooltip under it.
   *
   * The prompt is a standard, browser-style bubble anchored to the field itself
   * (`getElementById(field)` → the wrapping <label class="form-field">), not a
   * red line at the top of the page. Focusing the control makes the prompt
   * actionable — the user is standing in the box they were asked about.
   */
  function flagField(name, message) {
    setFieldError({ name, message });
    setErrorNonce((n) => n + 1);
    window.setTimeout(() => {
      const wrap = document.getElementById(`sa-field-${name}`);
      if (!wrap) return;
      wrap.scrollIntoView({ behavior: 'smooth', block: 'center' });
      try { wrap.querySelector('input, select, [tabindex]')?.focus({ preventScroll: true }); } catch { /* older browsers */ }
    }, 0);
  }

  /** The active flag clears the moment ITS field is given a value. */
  function clearErrorIf(name) {
    setFieldError((current) => (current && current.name === name ? null : current));
  }

  function changeEntryDate(date) {
    clearErrorIf('date');
    const key = `${form.workerId || ''}:${date || ''}`;
    const defaults = attendanceEntryDefaults(form.workerId, date, records, pendingSlots[key]);
    setTouchedSlotDrafts((current) => ({ ...current, [key]: false }));
    setAutoStatus(false);
    setForm((current) => ({ ...current, date, ...defaults }));
  }

  function changeEntryWorker(workerId) {
    clearErrorIf('workerId');
    // Picking a worker from the top Worker dropdown always re-syncs Search Worker,
    // even after the user had manually overridden the search box or picked a department.
    setSearchSyncMode('sync');
    const key = `${workerId || ''}:${form.date || ''}`;
    const defaults = attendanceEntryDefaults(workerId, form.date, records, pendingSlots[key]);
    setTouchedSlotDrafts((current) => ({ ...current, [key]: false }));
    setAutoStatus(false);
    setForm((current) => ({ ...current, workerId, department: '', ...defaults }));
  }

  // Time edits derive Present / Late, but explicitly chosen Leave / Absent stays intact.
  function onInTimeChange(inTime) {
    clearErrorIf('inTime');
    setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: true }));
    setForm((current) => ({
      ...current,
      inTime,
      // Keep the End Time on the day's default close / OT window (before the close →
      // the shift close; at/after it → +2h), unless the user has already chosen an
      // exit time of their own for this draft.
      outTime: currentSlotTouched && current.outTime ? current.outTime : defaultOutTimeFor(inTime, current.date),
      ...attendanceStatusForStartTime(inTime, current.status),
    }));
    setAutoStatus(false);
  }

  function onOutTimeChange(outTime) {
    clearErrorIf('outTime');
    setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: true }));
    setForm((current) => ({ ...current, outTime }));
  }

  // Preserve explicit Leave / Absent choices; Present and Late follow the start time.
  function onStatusChange(status) {
    clearErrorIf('status');
    setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: true }));
    if (status === 'Absent' && unifiedSlots.length) {
      showSlotToast('Remove pending time slots before changing this attendance to Absent.');
      return;
    }
    if (!status) {
      // Back to auto mode — the clock decides again.
      setAutoStatus(true);
      setForm((current) => ({ ...current, status: '', lateMinutes: 0 }));
      return;
    }
    setAutoStatus(false);
    if (status === 'Absent') {
      // No times may survive under an Absent record, so clear and disable them.
      setForm({ ...form, status, department: '', inTime: '', outTime: '', lateMinutes: 0 });
      return;
    }
    // Coming back from Absent (or switching to Leave / Present) restores the shift's
    // default times, which the Absent branch above had emptied. Without this the two
    // time boxes would stay blank after an Absent was undone and the save check would
    // demand them again — the defaults are the resting state of the form, not a one-off
    // value typed at load. Anything the user had already entered is left untouched.
    setForm({
      ...form,
      status,
      inTime: form.inTime || SHIFT_START_TIME,
      outTime: form.outTime || (form.inTime ? defaultOutTimeFor(form.inTime, form.date) : shiftEndTimeForDate(form.date)),
      lateMinutes: status === 'Late' ? lateMinutes : 0,
    });
  }

  // Only active workers are offered in the entry dropdown. Inactive/deactivated
  // workers are filtered out of the picker only — no worker document is ever
  // deleted, so all of their historic attendance stays intact and searchable.
  const activeWorkers = useMemo(
    () => (workers || []).filter((worker) => worker && (worker.active !== false && worker.status !== 'inactive')),
    [workers]
  );
  // Monthly view: Present / Leave / Late are counted from real records, Absent is derived
  // for every elapsed calendar day of the month that has no entry for the worker.
  const monthlySummary = useMemo(() => {
    const list = activeWorkers;
    return list.map((worker) => {
      const key = String(worker.workerId);
      const rows = (records || []).filter((record) => String(record.workerId) === key && isInMonth(record.date, year, month - 1));
      const markedDays = new Set(rows.map((record) => Number(String(record.date).slice(-2))));
      const present = rows.filter((record) => record.status === 'Present').length;
      const late = rows.filter((record) => record.status === 'Late').length;
      const leave = rows.filter((record) => record.status === 'Leave').length;
      const explicitAbsent = rows.filter((record) => record.status === 'Absent').length;
      const elapsedDays = (today() === today().slice(0, 7) + today().slice(7)) && String(selectedMonth) === currentMonth()
        ? Number(today().slice(-2))
        : daysInSelectedMonth;
      const autoAbsent = Math.max(0, elapsedDays - markedDays.size);
      return {
        worker,
        workerId: worker.workerId,
        name: worker.name,
        department: worker.department || rows.find((record) => record.department)?.department || '-',
        present,
        late,
        leave,
        absent: explicitAbsent + autoAbsent,
        overtime: rows.reduce((total, record) => total + attendanceDayTotals(record).overtimeHours, 0),
      };
    });
  }, [activeWorkers, records, year, month, selectedMonth, daysInSelectedMonth]);

  function exitStatus(record) {
    if (!record.outTime) return '-';
    const closing = shiftEndTimeForDate(record.date);
    const [endHours, endMinutes] = closing.split(':').map(Number);
    const closingMinutes = endHours * 60 + endMinutes;
    const [hours, minutes] = String(record.outTime).split(':').map(Number);
    let exitMinutes = hours * 60 + minutes;
    // An overnight slot (end BEFORE its own start, e.g. 08:00 → 01:00) closes the next
    // day, so its exit minute is past midnight — a late exit, never an early one.
    const inTime = String(record.inTime || '').split(':').map(Number);
    if (inTime.length === 2 && Number.isFinite(inTime[0]) && Number.isFinite(inTime[1])) {
      const inMinutes = inTime[0] * 60 + inTime[1];
      if (exitMinutes < inMinutes) exitMinutes += 24 * 60;
    }
    if (exitMinutes > closingMinutes) return 'Late Exit';
    if (exitMinutes < closingMinutes) return 'Early Exit';
    return 'On Time';
  }

  function recordDetails(record) {
    const daySlots = attendanceSlotsForRecord(record)
      .sort((left, right) => left.inTime.localeCompare(right.inTime));
    const dayInTime = daySlots[0]?.inTime || record.inTime;
    const totals = attendanceDayTotals(record);
    return {
      lateMinutes: record.status === 'Absent'
        ? 0
        : daySlots.length
          ? calculateLateMinutes(dayInTime)
          : Number(record.lateMinutes ?? calculateLateMinutes(dayInTime)),
      dutyHours: totals.netHours,
      overtimeHours: totals.overtimeHours,
      exitStatus: exitStatus(record),
    };
  }

  // The attendance LOG is followed live as well as the roster.
  //
  // This screen used to `getDoc`s the log once on mount, so a punch recorded on another
  // device — or in another tab of this same device — did not appear until a reload, and
  // two supervisors could both believe they had the current state. Now the same
  // `onSnapshot` that feeds the roster feeds the records, so every session shows the
  // same log the moment it changes.
  useEffect(() => {
    let active = true;
    setLoading(true);

    const onLoadError = (subscribeError) => {
      if (!active) return;
      console.error('[SmartAttendance] attendance subscription failed', subscribeError);
      setError(subscribeError?.message || 'Unable to load attendance data.');
      setLoading(false);
    };

    // Live roster: Manpower Management → Line Deployment is the single place a worker
    // is created or renamed, and it mirrors every change into the `workers` collection.
    // Subscribing here means a new hire appears in this screen's picker and grids
    // without a manual refresh — the two modules share one master list.
    const offWorkers = subscribeToWorkers(
      (rows) => {
        if (!active) return;
        setWorkers(rows);
        setLoading(false);
      },
      (subscribeError) => console.error('[SmartAttendance] worker subscription failed', subscribeError),
    );

    const offAttendance = subscribeToAttendance(
      (rows) => {
        if (!active) return;
        setRecords(rows);
        setLoading(false);
      },
      onLoadError,
    );

    return () => {
      active = false;
      if (typeof offWorkers === 'function') offWorkers();
      if (typeof offAttendance === 'function') offAttendance();
    };
  }, []);

  // A single day narrows every grid/list below to that date; an empty date shows the whole
  // selected month. The month always follows the picked date so the day columns stay valid.
  const handleDateChange = (value) => {
    setSelectedDate(value);
    if (value) setSelectedMonth(value.slice(0, 7));
  };
  const handleMonthChange = (value) => {
    setSelectedMonth(value);
    // Dropping a stale single-day filter keeps the grid valid when the month moves away
    // from the day that was pinned.
    if (selectedDate && selectedDate.slice(0, 7) !== value) setSelectedDate('');
  };
  // Auto-sync the chosen Worker into Search Worker whenever a (new) worker is picked in the
  // top dropdown. Only re-syncs while the box is not under manual override.
  useEffect(() => {
    if (!form.workerId || searchSyncMode !== 'sync') return;
    const picked = workers.find((worker) => String(worker.workerId) === String(form.workerId));
    if (!picked) return;
    setWorkerSearch(workerSearchLabel(picked));
  }, [form.workerId, workers, searchSyncMode]);
  // Manual typing in Search Worker takes over until another worker is picked above.
  const handleWorkerSearchChange = (value) => {
    setSearchSyncMode('manual');
    setWorkerSearch(value);
  };
  const handleSearchWorkerSelect = (worker) => {
    setSearchSyncMode('sync');
    setWorkerSearch(workerSearchLabel(worker));
  };
  // A department picked from the dropdown simply fills the box with the department name;
  // the shared partial-match filter below then narrows all 3 sheets to that department.
  const handleSearchDepartmentSelect = (department) => {
    const name = String(department || '').trim();
    if (!name) return;
    setSearchSyncMode('manual');
    setWorkerSearch(name);
  };
  // workerId -> worker map: the department fallback for records saved without one.
  const workerMap = useMemo(() => buildWorkerMap(workers), [workers]);
  // workerId -> set of departments (master department when filled, else every department on
  // the worker's attendance records).
  const workerDeptMap = useMemo(() => buildWorkerDepartmentMap(workers, records), [workers, records]);
  // The department(s) a worker belongs to: the master's own department / dept / section when
  // filled, otherwise every department their attendance records carry (the live workers
  // collection stores department as "" while the records hold Cutting / Sewing / …).
  const workerDepts = useCallback((worker) => {
    if (!worker) return [];
    const id = String(worker.workerId ?? '');
    const profile = workerMap.get(id) || worker;
    const own = String(profile?.department ?? profile?.dept ?? profile?.section ?? worker?.department ?? worker?.dept ?? worker?.section ?? '').trim();
    if (own) return [own];
    return workerDepartmentSet(worker, workerDeptMap);
  }, [workerMap, workerDeptMap]);
  // The ONE primary department value shown in the Monthly Summary column and the suggestion
  // dropdown label:
  // the master's department when filled, otherwise the most-used department on the worker's
  // records (the same value the Monthly Summary Department column shows).
  const workerDeptTally = useMemo(() => {
    const tallies = new Map();
    (records || []).forEach((record) => {
      if (!record) return;
      const id = String(record.workerId ?? '');
      if (!id) return;
      const raw = String(record.department ?? record.dept ?? record.section ?? '').trim();
      if (!raw) return;
      if (!tallies.has(id)) tallies.set(id, new Map());
      const tally = tallies.get(id);
      raw.split(',').map((p) => p.trim()).filter(Boolean).forEach((p) => tally.set(p, (tally.get(p) || 0) + 1));
    });
    return tallies;
  }, [records]);
  const workerDept = useCallback((worker) => {
    const depts = workerDepts(worker);
    if (!depts.length) return '';
    if (depts.length === 1) return depts[0];
    const tally = workerDeptTally.get(String(worker.workerId ?? ''));
    let best = depts[0];
    let bestCount = -1;
    depts.forEach((dept) => {
      const count = tally?.get(dept) || 0;
      if (count > bestCount) { best = dept; bestCount = count; }
    });
    return best;
  }, [workerDepts, workerDeptTally]);
  // The single partial-match filter shared by Daily Attendance Grid, Filtered Status
  // Records and Monthly Summary: query.trim().toLowerCase() against employeeId / id / workerId,
  // workerName / name, and department (any department the worker belongs to, plus the record's
  // own department value).
  const matchesWorkerSearch = useCallback((worker, record) => {
    const term = String(workerSearch || '').trim().toLowerCase();
    if (!term) return true;
    const departments = [...workerDepts(worker), resolveRecordDepartment(record, workerMap)];
    const candidates = [
      worker?.employeeId,
      worker?.workerId,
      worker?.id,
      worker?.workerName,
      worker?.name,
      worker?.fullName,
      record?.employeeId,
      record?.workerId,
      record?.userName,
      record?.workerName,
      ...departments,
      record?.department,
      record?.dept,
      record?.section,
    ];
    return candidates.some((value) => String(value ?? '').toLowerCase().includes(term));
  }, [workerSearch, workerDepts, workerMap]);

  // Roster rows for the Search Worker suggestion dropdown: active workers plus any worker
  // that only exists on an attendance record (so a department is never missed).
  const searchableWorkers = useMemo(() => {
    const seen = new Set();
    const list = [];
    const add = (worker) => {
      if (!worker) return;
      const key = String(worker.workerId ?? worker.employeeId ?? worker.id ?? worker.name ?? '');
      if (!key || seen.has(key)) return;
      seen.add(key);
      // Carry the resolved primary department (label) AND the full department list (search),
      // so the dropdown shows `(Cutting)` etc. even when the worker master is blank.
      list.push({ ...worker, department: workerDept(worker), departmentList: workerDepts(worker) });
    };
    activeWorkers.forEach(add);
    records.forEach((record) => {
      if (!record) return;
      const profile = workerMap.get(String(record.workerId ?? ''));
      add(profile || {
        workerId: record.workerId,
        employeeId: record.employeeId,
        name: record.userName || record.workerName,
        department: record.department,
      });
    });
    return list;
  }, [activeWorkers, records, workerMap, workerDept, workerDepts]);
  // The department filter currently in force (for the count pill): the typed text when it
  // names one of the roster's departments (full or a unique partial).
  const activeSearchDept = useMemo(() => {
    const term = String(workerSearch || '').trim().toLowerCase();
    if (!term) return '';
    const names = [];
    const seen = new Set();
    searchableWorkers.forEach((worker) => {
      workerDepts(worker).forEach((dept) => {
        const key = dept.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        names.push(dept);
      });
    });
    const exact = names.find((name) => name.toLowerCase() === term);
    if (exact) return exact;
    const partial = names.filter((name) => name.toLowerCase().includes(term));
    return partial.length === 1 ? partial[0] : '';
  }, [workerSearch, searchableWorkers, workerDepts]);

  const monthlyRecords = useMemo(() => {
    const base = records.filter((record) => isInMonth(record.date, year, month - 1));
    if (!selectedDate) return base;
    return base.filter((record) => String(record.date).slice(0, 10) === selectedDate);
  }, [records, year, month, selectedDate]);
  // Filtered Status Records always scopes to the selected single date (Single Day when
  // picked, otherwise the entry date) and applies the same shared Search Worker filter.
  const dailyRecords = useMemo(() => {
    const targetDate = selectedDate || form.date;
    const base = records.filter((record) => String(record.date ?? '').slice(0, 10) === targetDate);
    if (!String(workerSearch || '').trim()) return base;
    return base.filter((record) => {
      const worker = workerMap.get(String(record.workerId ?? ''));
      return matchesWorkerSearch(worker, record);
    });
  }, [records, selectedDate, form.date, workerSearch, workerMap, matchesWorkerSearch]);
  const filteredDailyRecords = useMemo(() => {
    if (activeTab === 'present') return dailyRecords.filter((record) => record.status === 'Present');
    if (activeTab === 'late') return dailyRecords.filter((record) => record.status === 'Late');
    if (activeTab === 'overtime') return dailyRecords.filter((record) => attendanceDayTotals(record).overtimeHours > 0);
    if (activeTab === 'absent') return dailyRecords.filter((record) => record.status === 'Absent');
    return dailyRecords;
  }, [activeTab, dailyRecords]);
  const summaries = useMemo(() => workers.filter((worker) => matchesWorkerSearch(worker)).map((worker) => {
    const workerRows = monthlyRecords.filter((record) => String(record.workerId) === String(worker.workerId));
    const present = workerRows.filter((record) => record.status === 'Present').length;
    const late = workerRows.filter((record) => record.status === 'Late').length;
    const leave = workerRows.filter((record) => record.status === 'Leave').length;
    return {
      worker,
      // The export helper reads summary.workerId / summary.name for the sheet rows.
      workerId: worker.workerId,
      name: worker.name,
      present,
      late,
      leave,
      // A working day is any day the worker was on the floor: present, late or on leave.
      workingDays: present + late + leave,
      absent: workerRows.filter((record) => record.status === 'Absent').length,
      overtime: workerRows.reduce((total, record) => total + attendanceDayTotals(record).overtimeHours, 0),
      department: workerDept(worker) || workerRows.find((record) => record.department)?.department || '-',
      rows: workerRows,
    };
  }), [workers, monthlyRecords, workerSearch, workerMap, workerDept, matchesWorkerSearch]);

  // ---- Count summary + date-wise unique worker badges ----
  //
  // Total Workers: the unique workers the active Search Worker filter leaves in the roster
  // (the same list the grid and Monthly Summary show). For the selected Single Day: the
  // per-status counts and the unique workers on that date, scoped to the same filter.
  const summaryWorkerIds = useMemo(
    () => new Set(summaries.map((summary) => String(summary.worker.workerId))),
    [summaries],
  );
  const singleDayCounts = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, leave: 0, workers: 0 };
    if (!selectedDate) return counts;
    const ids = new Set();
    dailyRecords.forEach((record) => {
      const status = String(record.status || '').toLowerCase();
      if (status === 'present') counts.present += 1;
      else if (status === 'absent') counts.absent += 1;
      else if (status === 'late') counts.late += 1;
      else if (status === 'leave') counts.leave += 1;
      const key = String(record.workerId ?? '').trim() || String(record.userName ?? '').trim().toLowerCase();
      if (key) ids.add(key);
    });
    counts.workers = ids.size;
    return counts;
  }, [selectedDate, dailyRecords]);

  // ---- Bulk actions: the whole month, every worker ----
  //
  // These sit above the Monthly Summary table and act on WHAT THE TABLE SHOWS, so a
  // search that narrowed it to one department produces a one-department report. The
  // totals footer and the read-me sheet are built from the same rows.
  const monthlySummaryRows = useMemo(() => buildMonthlySummaryRows(summaries), [summaries]);
  const monthlyTotals = useMemo(() => monthlySummaryTotals(monthlySummaryRows), [monthlySummaryRows]);
  // The exact sheet element each Print button hands to the print job. Marking the element
  // (rather than only a class on <body>) is what guarantees ONE sheet per job: the
  // stylesheet hides every sheet and reveals the marked one, so a second mounted copy of
  // the same report cannot ride along into the printout.
  const bulkSheetRef = useRef(null);

  /**
   * Every record belonging to the month in the MONTH SELECTOR, and nothing else.
   *
   * `monthlyRecords` is NOT used here on purpose: a single day picked in the toolbar narrows
   * it to that one date, and "Export All" / "Print All" are month actions — they must carry
   * the whole selected month whatever the grid is filtered to. Re-filtering from the full
   * record list also means a stray record from another month can never reach the file, even
   * if the subscription hands one over.
   */
  const selectedMonthRecords = useMemo(
    () => filterRecordsForMonth(records, selectedMonth),
    [records, selectedMonth],
  );

  /**
   * Export All Excel — one workbook for the month: the summary sheet (one row per
   * worker), a day-by-day sheet for every worker A to Z, and a read-me carrying the
   * totals. Writes nothing (and says so) when the month is empty.
   */
  function exportAllExcel() {
    if (!normalizeMonthKey(selectedMonth)) {
      setMessage('');
      setError('Select a month before exporting.');
      return;
    }
    const result = downloadMonthlySummaryWorkbook({
      summaries,
      records: selectedMonthRecords,
      month: selectedMonth,
    });
    if (!result.written) {
      setMessage('');
      setError('There is no attendance data for this month to export yet.');
      return;
    }
    setError('');
    setMessage(`Exported ${result.workers} workers and ${result.records} attendance entries for ${monthTitle(selectedMonth)}.`);
  }

  /**
   * Print All Report — the browser's print dialog over the bulk sheet below. The sheet
   * is always the FULL current month for every worker in the table, whatever the tab
   * or search is showing, because "Print All" is asked for as a batch document.
   *
   * The PRINT-ONLY body flag marks the job as the batch summary, so the stylesheet prints
   * that one sheet and nothing else. Without it the browser prints the whole document —
   * every sheet the page has mounted — and the summary comes out buried between other
   * reports.
   */
  function printAllReport() {
    if (!monthlySummaryRows.length) {
      setMessage('');
      setError('There is no attendance summary for this month to print yet.');
      return;
    }
    setError('');
    printWithScope('print-bulk-report', bulkSheetRef.current);
  }

  async function handleSeed() {
    setError('');
    setMessage('');
    try {
      const result = await seedWorkersToFirestore();
      setMessage(result.seeded ? `${result.count} workers added to Firestore.` : 'Workers collection already contains data.');
      // No reload: the roster listener above delivers the new workers on its own.
    } catch (seedError) {
      setError(seedError.message);
    }
  }

  function queueAttendanceSlot() {
    if (!form.date) {
      flagField('date', 'Please select an item in the list.');
      return;
    }
    if (!form.workerId) {
      flagField('workerId', 'Please select an item in the list.');
      return;
    }
    if (!activeWorkers.some((worker) => String(worker.workerId) === String(form.workerId))) {
      flagField('workerId', 'Please select an active worker.');
      return;
    }
    if (!form.department) {
      flagField('department', 'Please select an item in the list.');
      return;
    }
    if (!form.status) {
      flagField('status', 'Please select an item in the list.');
      return;
    }
    if (!form.inTime) {
      flagField('inTime', 'Please select a time for Start Time.');
      return;
    }
    if (!form.outTime) {
      flagField('outTime', 'Please select a time for End Time.');
      return;
    }
    if (isAbsent) {
      showSlotToast('Time slots cannot be added to an Absent record.');
      return;
    }
    const slot = {
      department: form.department,
      inTime: form.inTime,
      outTime: form.outTime,
      hours: calculateAttendanceSlotHours(form.inTime, form.outTime),
    };
    if (!isValidSlotTimeRange(form.inTime, form.outTime) || slot.hours <= 0) {
      showSlotToast('End Time must be later than Start Time.');
      return;
    }
    const daySlots = [...savedSlots, ...queuedSlots];
    if (attendanceSlotOverlaps(slot, daySlots)) {
      showSlotToast('This time overlaps an existing slot for this worker on this date.');
      return;
    }
    const slotsForDay = [...daySlots, slot];
    const earliestInTime = slotsForDay
      .map((item) => item.inTime)
      .filter(Boolean)
      .sort()[0];
    const dailyLateMinutes = calculateLateMinutes(earliestInTime);
    setPendingSlots((current) => ({
      ...current,
      [slotDraftKey]: [
        ...(Array.isArray(current?.[slotDraftKey]) ? current[slotDraftKey] : []),
        slot,
      ],
    }));
    setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: false }));
    setFieldError(null);
    setError('');
    setForm((current) => ({
      ...current,
      department: '',
      inTime: slot.outTime,
      // The next slot carries on from this close: up to the day's shift close when
      // before it, otherwise the +2h OT window — never blank.
      outTime: defaultOutTimeFor(slot.outTime, form.date),
      status: attendanceStatusForInTime(earliestInTime, form.status),
      lateMinutes: dailyLateMinutes,
    }));
    setAutoStatus(true);
  }

  function removeQueuedSlot(queuedIndex) {
    const remainingQueued = queuedSlots.filter((_, index) => index !== queuedIndex);
    const remainingSlots = [...savedSlots, ...remainingQueued]
      .sort((left, right) => left.inTime.localeCompare(right.inTime));
    const earliestInTime = remainingSlots[0]?.inTime || '';
    setPendingSlots((current) => ({ ...current, [slotDraftKey]: remainingQueued }));
    setForm((current) => ({
      ...current,
      status: earliestInTime ? attendanceStatusForInTime(earliestInTime, current.status) : '',
      lateMinutes: earliestInTime ? calculateLateMinutes(earliestInTime) : 0,
    }));
    setAutoStatus(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    setFieldError(null);

    if (!form.date) {
      flagField('date', 'Please select an item in the list.');
      return;
    }
    if (!form.workerId) {
      flagField('workerId', 'Please select an item in the list.');
      return;
    }
    if (!form.status) {
      flagField('status', 'Please select an item in the list.');
      return;
    }
    const worker = activeWorkers.find((item) => String(item.workerId) === String(form.workerId));
    if (!worker) {
      flagField('workerId', 'Please select an active worker.');
      return;
    }
    if (isAbsent && unifiedSlots.length) {
      showSlotToast('Time slots cannot be saved for an Absent record.');
      return;
    }

    const queuedForDay = queuedSlots;
    const currentDraft = !isAbsent && form.department && form.inTime && form.outTime
      ? {
        department: form.department,
        inTime: form.inTime,
        outTime: form.outTime,
        hours: calculateAttendanceSlotHours(form.inTime, form.outTime),
      }
      : null;
    if ((currentSlotTouched || form.department) && !currentDraft) {
      if (!form.department) {
        flagField('department', 'Please select an item in the list.');
        return;
      }
      if (!form.inTime) {
        flagField('inTime', 'Please select a time for Start Time.');
        return;
      }
      if (!form.outTime) {
        flagField('outTime', 'Please select a time for End Time.');
        return;
      }
    }
    if (['Present', 'Late'].includes(form.status) && !queuedForDay.length && !currentDraft) {
      if (!form.department) {
        flagField('department', 'Please select an item in the list.');
        return;
      }
      if (!form.inTime) {
        flagField('inTime', 'Please select a time for Start Time.');
        return;
      }
      if (!form.outTime) {
        flagField('outTime', 'Please select a time for End Time.');
        return;
      }
    }
    if (currentDraft && (!isValidSlotTimeRange(currentDraft.inTime, currentDraft.outTime) || currentDraft.hours <= 0)) {
      showSlotToast('End Time must be later than Start Time.');
      return;
    }
    const slotsToSave = [...queuedForDay, ...(currentDraft ? [currentDraft] : [])];
    if (slotsToSave.length) {
      const allKnownSlots = [...savedSlots];
      for (const slot of slotsToSave) {
        if (attendanceSlotOverlaps(slot, allKnownSlots)) {
          showSlotToast('This time overlaps an existing slot for this worker on this date.');
          return;
        }
        allKnownSlots.push(slot);
      }
    } else if (savedSlots.length) {
      showSlotToast('This worker already has saved slots for this date. Add a non-overlapping slot to continue.');
      return;
    }

    setSaving(true);
    try {
      if (slotsToSave.length) {
        const savedRecord = await saveAttendanceSlots({
          worker,
          date: form.date,
          status: form.status,
          slots: slotsToSave,
        });
        setRecords((current) => {
          const index = current.findIndex((record) => record.id === savedRecord.id);
          if (index < 0) return [...current, savedRecord];
          return current.map((record, rowIndex) => (rowIndex === index ? savedRecord : record));
        });
        setPendingSlots((current) => {
          const next = { ...current };
          delete next[slotDraftKey];
          return next;
        });
        setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: false }));
        setMessage(`Attendance slots saved for ${worker.name}.`);
        setFieldError(null);
        const lastSlot = slotsToSave[slotsToSave.length - 1];
        const hasUnsubmittedDraft = !currentDraft && (currentSlotTouched || Boolean(form.department));
        if (!hasUnsubmittedDraft) {
          setForm((current) => {
            const currentKey = `${current.workerId || ''}:${current.date || ''}`;
            if (currentKey !== slotDraftKey) return current;
            // A clean NEXT-SLOT state: the draft closes (department blank), and the
            // times follow the day's own defaults (overnight-aware — an 08:00→01:00
            // save continues from the true 01:00 close, never a stale/repeated
            // same-time pair that would read 0.00 hrs). The Start and End are always
            // a real window (never equal), so no duplicate/stuck slot is left behind.
            const nextDefaults = attendanceEntryDefaults(
              current.workerId, current.date, records, [], slotsToSave,
            );
            const inTime = nextDefaults.inTime;
            let outTime = nextDefaults.outTime;
            if (!inTime || outTime === inTime) outTime = inTime ? defaultOutTimeFor(inTime, current.date) : outTime;
            return {
              ...current,
              department: '',
              inTime,
              outTime,
            };
          });
        }
        return;
      }

      const existing = await findAttendanceForWorkerDate(form.workerId, form.date);
      if (existing) {
        showSlotToast(`Attendance is already saved for ${form.date}. Existing records were not changed.`);
        return;
      }
      const department = isAbsent
        ? (worker.department || selectedWorkerProfile?.department || 'N/A')
        : form.department;
      await saveAttendanceRecord({ ...form, department, worker });
      setMessage(`Attendance saved for ${worker.name}.`);
      setFieldError(null);
      setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: false }));
      setForm(blankEntry(form.date));
      setAutoStatus(true);
    } catch (saveError) {
      if (saveError?.code === 'attendance/slot-overlap'
        || saveError?.code === 'attendance/status-conflict') {
        showSlotToast(saveError.message);
      } else {
        setError(saveError.message);
      }
    } finally {
      setSaving(false);
    }
  }

  function handleInlineDelete(record) {
    setInlineDeleteTarget(record);
  }

  async function confirmInlineDelete() {
    const record = inlineDeleteTarget;
    if (!record) return;
    setInlineDeleteTarget(null);
    setDeletingId(record.id);
    setError('');
    setMessage('');
    try {
      await deleteAttendanceRecord(record.id);
      setMessage('Attendance entry deleted successfully.');
      // No reload: the row leaves the log via the live snapshot.
    } catch (deleteError) {
      setError(deleteError.message);
    } finally {
      setDeletingId(null);
    }
  }

  if (!isAdmin) {
    // No repeated "Smart Attendance" heading: the page name is in the top header, and the
    // body only carries the one message that matters here.
    return <div className="module"><div className="restricted-card"><h3 className="section-sub" style={{ marginTop: 0 }}>Manager access required</h3><p className="hint">Only approved managers can enter and export attendance.</p></div></div>;
  }

  return (
    <div className="module smart-attendance-page">
      {/* The screen's title is in the TOP HEADER (see AttendanceTabs / Header); the body
          starts with the status lines so the form is the first thing on the page. */}
      {loading && <p className="hint">Loading attendance...</p>}
      {message && <p className="settings-success">{message}</p>}
      {error && <p className="auth-error">{error}</p>}
      {slotToast && (
        <div className="attendance-slot-toast" role="alert" aria-live="assertive">
          <span>{slotToast}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setSlotToast('')}>×</button>
        </div>
      )}

      <form className="attendance-entry-form" onSubmit={handleSubmit} noValidate>
        <label id="sa-field-date" className={`form-field${fieldError?.name === 'date' ? ' has-error' : ''}`}>
          <span>📅 Date</span>
          <input type="date" value={form.date} aria-invalid={fieldError?.name === 'date' || undefined} aria-describedby={fieldError?.name === 'date' ? 'sa-err-date' : undefined} onChange={(event) => changeEntryDate(event.target.value)} required />
          <FieldTooltip name="date" error={fieldError} nonce={errorNonce} />
        </label>
        <label id="sa-field-workerId" className={`form-field${fieldError?.name === 'workerId' ? ' has-error' : ''}`}>
          <span>Worker</span>
          <WorkerCombobox workers={activeWorkers} value={form.workerId} invalid={fieldError?.name === 'workerId'} onChange={changeEntryWorker} />
          <FieldTooltip name="workerId" error={fieldError} nonce={errorNonce} />
        </label>
        <div className="attendance-slot-entry">
          <div className="attendance-slot-fields">
            <label id="sa-field-department" className={`form-field ${lockDepartment ? 'is-locked' : ''}${fieldError?.name === 'department' ? ' has-error' : ''}`}>
              <span>Department</span>
              <select value={form.department} disabled={lockDepartment} aria-invalid={fieldError?.name === 'department' || undefined} aria-describedby={fieldError?.name === 'department' ? 'sa-err-department' : undefined} onChange={(event) => { clearErrorIf('department'); setTouchedSlotDrafts((current) => ({ ...current, [slotDraftKey]: true })); setForm((current) => ({ ...current, department: event.target.value })); }} required><option value="">Select department</option>{['Cutting', 'Sewing', 'Finishing', 'Washing', 'Delivery', 'Iron', 'Other'].map((department) => <option key={department}>{department}</option>)}</select>
              <FieldTooltip name="department" error={fieldError} nonce={errorNonce} />
            </label>
            <label id="sa-field-inTime" className={`form-field attendance-time-field ${isAbsent ? 'is-locked' : ''}${fieldError?.name === 'inTime' ? ' has-error' : ''}`}>
              <span>Start Time / In-Time</span>
              <input type="time" value={form.inTime} disabled={isAbsent} aria-invalid={fieldError?.name === 'inTime' || undefined} aria-describedby={fieldError?.name === 'inTime' ? 'sa-err-inTime' : undefined} onChange={(event) => onInTimeChange(event.target.value)} />
              <FieldTooltip name="inTime" error={fieldError} nonce={errorNonce} />
            </label>
            <label id="sa-field-outTime" className={`form-field attendance-time-field ${isAbsent ? 'is-locked' : ''}${fieldError?.name === 'outTime' ? ' has-error' : ''}`}>
              <span>End Time / Out-Time</span>
              <input type="time" value={form.outTime} disabled={isAbsent} aria-invalid={fieldError?.name === 'outTime' || undefined} aria-describedby={fieldError?.name === 'outTime' ? 'sa-err-outTime' : undefined} onChange={(event) => onOutTimeChange(event.target.value)} />
              <FieldTooltip name="outTime" error={fieldError} nonce={errorNonce} />
            </label>
          </div>
          <div className="attendance-slot-add-row">
            <span className="hint">Current slot: {calculateAttendanceSlotHours(form.inTime, form.outTime).toFixed(2)} hrs{resolveSlotDuration(form.inTime, form.outTime)?.overnight ? ' (next day)' : ''}</span>
            <button type="button" className="btn btn-outline" onClick={queueAttendanceSlot} disabled={saving || isAbsent}>+ Add Slot</button>
          </div>
          <div className="attendance-slot-summary">
            <strong>Time Slots — {selectedWorkerProfile?.name || 'Select a worker'} · {form.date || 'Select a date'}</strong>
            {unifiedSlots.length ? (
              <>
                <div className="attendance-slot-list">
                  {unifiedSlots.map((slot, index) => {
                    return (
                      <div className="attendance-slot-row" key={`${slot.inTime}-${slot.outTime}-${slot.department}-${index}`}>
                        <span className="attendance-slot-range">{slot.inTime}–{slot.outTime}</span>
                        <span>{slot.department}</span>
                        <strong>{slot.hours.toFixed(2)} hrs</strong>
                        {!slot.isSaved ? (
                          <button
                            type="button"
                            className="attendance-slot-remove"
                            aria-label={`Remove pending ${slot.department} slot`}
                            onClick={() => removeQueuedSlot(slot.queuedIndex)}
                          >×</button>
                        ) : <span className="attendance-slot-saved">Saved</span>}
                      </div>
                    );
                  })}
                </div>
                <div className="attendance-slot-totals">
                  <strong>Net total: {savedAndQueuedTotals.netHours.toFixed(2)} hrs · OT: {savedAndQueuedTotals.overtimeHours.toFixed(2)} hrs</strong>
                  <span>{Object.entries(slotDepartmentTotals).map(([department, hours]) => `${department}: ${hours.toFixed(2)} hrs`).join(' · ')}</span>
                </div>
              </>
            ) : <span className="hint">No time slots added for this worker and date.</span>}
          </div>
        </div>
        <label id="sa-field-status" className={`form-field ${statusLocked ? 'is-locked' : ''}${fieldError?.name === 'status' ? ' has-error' : ''}`}>
          <span>Status{statusLocked ? ' 🔒' : ''}</span>
          <select value={form.status} disabled={statusLocked} aria-invalid={fieldError?.name === 'status' || undefined} aria-describedby={fieldError?.name === 'status' ? 'sa-err-status' : undefined} onChange={(event) => onStatusChange(event.target.value)}><option value="">Select status</option><option>Present</option><option>Absent</option><option>Late</option><option>Leave</option></select>
          <FieldTooltip name="status" error={fieldError} nonce={errorNonce} />
        </label>
        <div className="attendance-entry-actions"><span className="hint">Late: {formatLateDuration(lateMinutes)} · OT: {dailyTotals.overtimeHours.toFixed(2)} hours{statusLocked ? ` · Auto-set from In-Time (${form.status})` : isAbsent ? ' · Absent: times cleared, saved without times' : form.status === 'Leave' ? ' · Manual Leave — auto-calc off' : ' · Pick a status or enter In-Time'}</span><button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Attendance'}</button></div>
      </form>

      {/* The Month / Date / Search filter bar sits UNDER the entry form, so the form
          the supervisor came to fill is the first thing on the page and the search —
          used to look something up afterwards — follows it. */}
      <div className="attendance-toolbar attendance-toolbar-under-form">
        {workers.length === 0 && <button className="btn btn-outline" onClick={handleSeed}>Seed 50 Workers</button>}
        <AttendancePeriodFilter
          month={selectedMonth}
          onMonthChange={handleMonthChange}
          date={selectedDate}
          onDateChange={handleDateChange}
          search={workerSearch}
          onSearchChange={handleWorkerSearchChange}
          workers={searchableWorkers}
          onWorkerSelect={handleSearchWorkerSelect}
          onDepartmentSelect={handleSearchDepartmentSelect}
        />
      </div>

      <div className="attendance-section">
        <button
          type="button"
          className="attendance-accordion-header"
          aria-expanded={activeSection === 'daily'}
          onClick={() => toggleSection('daily')}
        >
          <span className="attendance-accordion-title">Daily Attendance Grid — {selectedMonth}{selectedDate ? ` · ${selectedDate}` : ''}</span>
          <span className={`chevron ${activeSection === 'daily' ? 'chevron-up' : 'chevron-down'}`} aria-hidden="true" />
        </button>
        {activeSection === 'daily' && (
          <div className="attendance-grid-section">
            {/* Zoom controller — sits in the grid's top-right control area. '+'
                scales the cells up, '-' scales them down, so more or fewer
                columns fit on screen. The percentage in the middle doubles as a
                reset to 100%. */}
            <div className="attendance-grid-toolbar">
              <div className="attendance-zoom" role="group" aria-label="Grid zoom">
                <button
                  type="button"
                  className="attendance-zoom-btn"
                  onClick={zoomOut}
                  disabled={gridZoom <= 60}
                  title="Zoom out — fit more columns"
                  aria-label="Zoom out grid"
                >
                  −
                </button>
                <button
                  type="button"
                  className="attendance-zoom-level"
                  onClick={resetZoom}
                  title="Reset zoom to 100%"
                  aria-label={`Grid zoom ${gridZoom} percent. Reset to 100 percent`}
                >
                  {gridZoom}%
                </button>
                <button
                  type="button"
                  className="attendance-zoom-btn"
                  onClick={zoomIn}
                  disabled={gridZoom >= 160}
                  title="Zoom in — larger cells"
                  aria-label="Zoom in grid"
                >
                  +
                </button>
              </div>
            </div>
            <div className="attendance-count-bar" role="status" aria-live="polite">
              <span className="attendance-count-pill">
                <strong>Total Workers: {summaryWorkerIds.size}</strong>
              </span>
              {selectedDate && (
                <span className="attendance-count-pill attendance-count-pill-date">
                  {selectedDate}: <strong>{singleDayCounts.workers} worked</strong>
                </span>
              )}
              {activeSearchDept && (
                <span className="attendance-count-pill attendance-count-pill-dept">
                  Dept: {activeSearchDept}
                </span>
              )}
            </div>
            <div className="table-wrap attendance-grid-wrap attendance-scroll-area" style={{ '--grid-zoom': gridZoom / 100 }}>
              <table><thead><tr><th>Worker</th>{visibleDayColumns.map((day) => <th key={day}>{day}</th>)}</tr></thead><tbody>{summaries.map((summary) => { const byDay = Object.fromEntries(summary.rows.map((row) => [Number(row.date.slice(-2)), row.status])); return <tr key={summary.worker.workerId}><td>{summary.worker.name}</td>{visibleDayColumns.map((day) => <td key={day}><span className={`attendance-status ${statusClass(byDay[day])}`}>{byDay[day]?.slice(0, 1) || '·'}</span></td>)}</tr>; })}</tbody></table>
            </div>
          </div>
        )}
      </div>

      <div className="attendance-section">
        <button
          type="button"
          className="attendance-accordion-header"
          aria-expanded={activeSection === 'filtered'}
          onClick={() => toggleSection('filtered')}
        >
          <span className="attendance-accordion-title">Filtered Status Records — {selectedDate || form.date}</span>
          <span className={`chevron ${activeSection === 'filtered' ? 'chevron-up' : 'chevron-down'}`} aria-hidden="true" />
        </button>
        {activeSection === 'filtered' && <>
        {/* Compact count summary strictly for the selected single date, under the active
            Search Worker / department filter. */}
        <div className="attendance-count-bar" role="status" aria-live="polite">
          <span className="attendance-count-pill attendance-count-pill-date">
            Date: <strong>{selectedDate || form.date}</strong>
          </span>
          <span className="attendance-count-pill">
            Total Workers: <strong>{singleDayCounts.workers}</strong>
          </span>
          <span className="attendance-count-pill">Present: <strong>{singleDayCounts.present}</strong></span>
          <span className="attendance-count-pill">Absent: <strong>{singleDayCounts.absent}</strong></span>
          <span className="attendance-count-pill">Late: <strong>{singleDayCounts.late}</strong></span>
          <span className="attendance-count-pill">Leave: <strong>{singleDayCounts.leave}</strong></span>
        </div>
        <div className="attendance-tabs" role="tablist">
          {[['all', '📂 All Records'], ['present', '🟢 Present'], ['late', '🟡 Late List'], ['overtime', '⏰ Overtime'], ['absent', '🔴 Absent List']].map(([key, label]) => <button key={key} className={`attendance-tab ${activeTab === key ? 'active' : ''}`} onClick={() => setActiveTab(key)}>{label}</button>)}
        </div>
      <div className="table-wrap attendance-daily-table attendance-scroll-area"><table><thead><tr><th>Worker</th><th>Department</th><th>Date</th><th>Entry Time</th><th>Exit Time</th><th>Status</th><th>Late Minutes</th><th>OT Hours</th><th>Action</th></tr></thead><tbody>{filteredDailyRecords.map((record) => <tr key={record.id}><td>{record.userName}</td><td>{record.department || '-'}</td><td>{record.date}</td><td>{record.inTime || '-'}</td><td>{record.outTime || '-'}</td><td><span className={`badge ${record.status === 'Present' ? 'badge-green' : record.status === 'Late' ? 'badge-amber' : record.status === 'Absent' ? 'badge-red' : 'badge-amber'}`}>{record.status}</span></td><td>{formatLateDuration(recordDetails(record).lateMinutes)}</td><td>{attendanceDayTotals(record).overtimeHours.toFixed(2)}</td><td><button className="btn attendance-delete-btn attendance-view-btn" disabled={deletingId === record.id} onClick={() => handleInlineDelete(record)}>{deletingId === record.id ? 'Deleting...' : 'Delete'}</button></td></tr>)}{filteredDailyRecords.length === 0 && <tr><td colSpan="9" className="empty-row">No records for {form.date} in this filter.</td></tr>}</tbody></table></div>
        </>}
      </div>

      <div className="attendance-section">
        <button
          type="button"
          className="attendance-accordion-header"
          aria-expanded={activeSection === 'monthly'}
          onClick={() => toggleSection('monthly')}
        >
          <span className="attendance-accordion-title">Monthly Summary — {selectedMonth}</span>
          <span className={`chevron ${activeSection === 'monthly' ? 'chevron-up' : 'chevron-down'}`} aria-hidden="true" />
        </button>
        {activeSection === 'monthly' && <>
          {/* Master actions for the whole month. Above the table, because they act on
              the table as a whole rather than on any one row — the per-worker copy of
              these lives inside the View Days dialog. */}
          <div className="attendance-summary-actions">
            <div className="attendance-summary-meta">
              <strong>{monthlySummaryRows.length}</strong> worker{monthlySummaryRows.length === 1 ? '' : 's'}
              {' · '}
              <strong>{monthlyTotals.present + monthlyTotals.late + monthlyTotals.leave}</strong> working days
              {' · '}
              <strong>{monthlyTotals.overtime.toFixed(2)}</strong> OT hours
              {' · '}{monthTitle(selectedMonth)}
            </div>
            <div className="attendance-summary-buttons">
              <button type="button" className="btn btn-outline" onClick={exportAllExcel}>
                ⬇ Export All Excel
              </button>
              <button type="button" className="btn btn-primary" onClick={printAllReport}>
                🖨 Print All Report
              </button>
            </div>
          </div>

          <div className="table-wrap attendance-scroll-area"><table><thead><tr><th>Employee ID</th><th>Worker Name</th><th>Department</th><th>Total Working Days</th><th>Total Present</th><th>Total Absent</th><th>Total Late</th><th>Total Leave</th><th>Total Overtime (Hours)</th><th>Actions</th></tr></thead><tbody>{summaries.map((summary) => <tr key={summary.worker.workerId}><td className="mono-cell">{summary.worker.employeeId || summary.worker.workerId}</td><td>{summary.worker.name}</td><td>{summary.department}</td><td>{summary.workingDays}</td><td>{summary.present}</td><td>{summary.absent}</td><td>{summary.late}</td><td>{summary.leave}</td><td>{summary.overtime.toFixed(2)} h</td><td className="attendance-actions"><button className="btn btn-outline attendance-view-btn" onClick={() => { setSelectedWorker(summary.worker); setDetailMonth(selectedMonth); setDetailDate(form.date); setDetailMode('monthly'); }}>View Days</button><button className="btn btn-primary attendance-view-btn" onClick={() => { setEditWorker(summary.worker); setDetailMonth(selectedMonth); }}>Edit</button></td></tr>)}{!summaries.length && <tr><td colSpan="10" className="empty-row">Seed workers to begin attendance entry.</td></tr>}</tbody></table></div>
        </>}
      </div>

      {selectedWorker && <AttendanceDetailModal worker={selectedWorker} records={records} workers={workers} mode={detailMode} date={detailDate} month={detailMonth} onModeChange={setDetailMode} onDateChange={setDetailDate} onMonthChange={setDetailMonth} onClose={() => setSelectedWorker(null)} getDetails={recordDetails} />}
      {editWorker && <AttendanceEditModal worker={editWorker} records={records} month={detailMonth} onMonthChange={setDetailMonth} onClose={() => setEditWorker(null)} />}
      {inlineDeleteTarget && (
        <AttendanceConfirmPopup
          message="Are you sure you want to delete this attendance record?"
          onConfirm={confirmInlineDelete}
          onCancel={() => setInlineDeleteTarget(null)}
          busy={deletingId === inlineDeleteTarget.id}
        />
      )}

      {/* The sheet "Print All Report" produces.

          Hidden on screen and revealed only by the print stylesheet, which hides the
          rest of the app — so the browser prints the report, not the dark page around
          it. Rows come from `monthlySummaryRows`, the very list the table draws, so the
          paper carries the same figures as the screen, with a totals line underneath.

          The table is compact on purpose: a full factory month runs to dozens of rows,
          and the whole point of a batch print is to get it on as few pages as possible. */}
      <section ref={bulkSheetRef} className="attendance-print-sheet attendance-print-bulk" aria-hidden="true">
        {/* The header is the FORM HEADER: it is the first block on the sheet, above the
            table, and the print stylesheet keeps it at the top of the page
            (`.attendance-print-head`). */}
        <div className="attendance-print-head">
          <h1 className="attendance-print-title">Smart Attendance — Monthly Summary Report</h1>
          <p className="attendance-print-meta">{monthTitle(selectedMonth)} · {monthlyTotals.workers} workers</p>
          <p className="attendance-print-summary">
            Working Days: {monthlyTotals.workingDays} · Present: {monthlyTotals.present} ·
            {' '}Absent: {monthlyTotals.absent} · Late: {monthlyTotals.late} ·
            {' '}Leave: {monthlyTotals.leave} · Total Overtime: {monthlyTotals.overtime.toFixed(2)} hours
          </p>
        </div>
        <table className="attendance-print-table attendance-worker-month-table attendance-date-groups-table">
          <thead>
            {/* Repeated on every page the batch spills onto, so sheet 2 is never a bare
                rectangle of numbers with no month on it. */}
            <tr className="attendance-print-caption">
              <th colSpan={10}>Smart Attendance — Monthly Summary · {monthTitle(selectedMonth)}</th>
            </tr>
            <tr>
              <th>Sl No</th><th>Employee ID</th><th>Worker Name</th><th>Department</th>
              <th>Working Days</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Overtime (Hours)</th>
            </tr>
          </thead>
          <tbody>
            {monthlySummaryRows.map((row) => (
              <tr key={row['Sl No']}>
                <td>{row['Sl No']}</td>
                <td>{row['Employee ID']}</td>
                <td>{row['Worker Name']}</td>
                <td>{row.Department}</td>
                <td>{row['Total Working Days']}</td>
                <td>{row['Total Present']}</td>
                <td>{row['Total Absent']}</td>
                <td>{row['Total Late']}</td>
                <td>{row['Total Leave']}</td>
                <td>{row['Total Overtime (Hours)'].toFixed(2)}</td>
              </tr>
            ))}
            {monthlySummaryRows.length === 0 && (
              <tr><td colSpan="10">No attendance summary for this month.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan="4">Total — {monthlyTotals.workers} workers</td>
              <td>{monthlyTotals.workingDays}</td>
              <td>{monthlyTotals.present}</td>
              <td>{monthlyTotals.absent}</td>
              <td>{monthlyTotals.late}</td>
              <td>{monthlyTotals.leave}</td>
              <td>{monthlyTotals.overtime.toFixed(2)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="attendance-print-foot">
          Printed from Smart Attendance on {printDate(new Date())} · Prepared by: ______________________ · Approved by: ______________________
        </p>
      </section>
    </div>
  );
}

function AttendanceConfirmPopup({ message, onConfirm, onCancel, busy = false }) {
  return (
    <div
      className="dp-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="dp-modal dp-confirm"
        role="alertdialog"
        aria-modal="true"
        aria-label="Confirm delete"
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !busy) onCancel();
        }}
      >
        <header className="dp-modal-head"><h3>Confirm Delete</h3></header>
        <div className="dp-modal-body"><p className="dp-confirm-question">{message}</p></div>
        <div className="dp-modal-actions">
          <button type="button" className="btn btn-outline" onClick={onCancel} disabled={busy}>No</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy ? 'Deleting...' : 'Yes'}
          </button>
        </div>
      </div>
    </div>
  );
}

function buildAttendanceEditRows(records, drafts = {}) {
  return attendanceSlotRowsForRecords(records).map((slotRow) => {
    const { record, slotIndex } = slotRow;
    const hasSavedSlots = Array.isArray(record.slots)
      && record.slots.some((slot) => slot && typeof slot === 'object');
    const key = `${record.id}::${hasSavedSlots ? 'slot' : 'record'}::${slotIndex}`;
    const initialDraft = {
      ...record,
      date: record.date || '',
      department: hasSavedSlots ? slotRow.department : (slotRow.department || record.department || ''),
      inTime: slotRow.inTime || '',
      outTime: slotRow.outTime || '',
      status: record.status || 'Present',
    };
    return {
      ...slotRow,
      key,
      isSlot: hasSavedSlots,
      draft: drafts[key] || initialDraft,
    };
  });
}

function groupAttendanceEditRows(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const date = row.draft.date || row.record.date || '';
    if (!groups.has(date)) {
      groups.set(date, { date, rows: [], totalHours: 0, totalOvertime: 0, departments: {} });
    }
    const group = groups.get(date);
    const hours = calculateAttendanceSlotHours(row.draft.inTime, row.draft.outTime);
    group.rows.push(row);
    group.totalHours += hours;
    if (row.draft.department) {
      group.departments[row.draft.department] = (group.departments[row.draft.department] || 0) + hours;
    }
  });
  return [...groups.values()].map((group) => {
    const totals = calculateDailyAttendanceTotals(
      group.rows.map(({ draft }) => ({ inTime: draft.inTime, outTime: draft.outTime })),
      group.date,
    );
    return {
      ...group,
      totalHours: totals.netHours,
      totalOvertime: totals.overtimeHours,
      departmentSummary: Object.entries(group.departments)
        .map(([department, hours]) => `${department}: ${hours.toFixed(2)} hrs`)
        .join(' · '),
    };
  });
}

function attendanceEditRecordsMatch(left, right) {
  return ['date', 'department', 'inTime', 'outTime', 'status', 'lateMinutes', 'overtimeHours']
    .every((field) => left?.[field] === right?.[field])
    && JSON.stringify(left?.slots || []) === JSON.stringify(right?.slots || []);
}

function AttendanceEditModal({ worker, records, month, onMonthChange, onClose, onSaved }) {
  const [year, monthIndex] = month.split('-').map(Number);
  const [savingId, setSavingId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');
  const [deleteTargetKey, setDeleteTargetKey] = useState(null);
  const [recordOverrides, setRecordOverrides] = useState({});
  const saveCloseTimer = useRef(null);
  const mounted = useRef(true);
  useEffect(() => {
    setRecordOverrides((current) => {
      let changed = false;
      const next = { ...current };
      Object.entries(current).forEach(([recordId, override]) => {
        const incoming = records.find((record) => String(record.id) === recordId);
        if ((override === null && !incoming)
          || (override && incoming && attendanceEditRecordsMatch(override, incoming))) {
          delete next[recordId];
          changed = true;
        }
      });
      return changed ? next : current;
    });
  }, [records]);
  const workerRecords = records.flatMap((record) => {
    if (String(record.workerId) !== String(worker.workerId)) return [];
    if (Object.prototype.hasOwnProperty.call(recordOverrides, record.id)) {
      return recordOverrides[record.id] ? [recordOverrides[record.id]] : [];
    }
    return [record];
  }).filter((record) => isInMonth(record.date, year, monthIndex - 1));
  const [drafts, setDrafts] = useState(() => Object.fromEntries(
    buildAttendanceEditRows(workerRecords).map((row) => [row.key, row.draft])
  ));
  const editRows = buildAttendanceEditRows(workerRecords, drafts);
  const editDayGroups = groupAttendanceEditRows(editRows);
  const earliestInTimeByRecord = new Map();
  editRows.forEach((row) => {
    const inTime = row.draft.inTime || '';
    const current = earliestInTimeByRecord.get(row.record.id);
    if (inTime && (!current || inTime < current)) earliestInTimeByRecord.set(row.record.id, inTime);
  });
  // The one cell the row save stopped on, as { rowKey, name, message }.
  const [cellError, setCellError] = useState(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (saveCloseTimer.current) window.clearTimeout(saveCloseTimer.current);
    };
  }, []);

  function changeDraft(row, field, value) {
    const recalculateSlotStatus = field === 'inTime' && row.isSlot;
    const relatedRows = field === 'date' || field === 'status' || recalculateSlotStatus
      ? editRows.filter((item) => item.record.id === row.record.id)
      : [row];
    const earliestInTime = recalculateSlotStatus
      ? relatedRows
        .map((item) => (item.key === row.key ? value : item.draft.inTime || ''))
        .filter(Boolean)
        .sort()[0]
      : '';
    const recalculatedStatus = recalculateSlotStatus
      ? attendanceStatusForInTime(earliestInTime)
      : '';
    setDrafts((current) => {
      const next = { ...current };
      relatedRows.forEach((item) => {
        const draft = { ...(current[item.key] || item.draft) };
        if (field === 'date' || field === 'status' || item.key === row.key) {
          draft[field] = value;
        }
        if (recalculateSlotStatus) draft.status = recalculatedStatus;
        next[item.key] = draft;
      });
      return next;
    });
    setCellError((current) => {
      if (!current || current.name !== field) return current;
      const errorRow = editRows.find((item) => item.key === current.rowKey);
      return current.rowKey === row.key
        || ((field === 'date' || field === 'status') && errorRow?.record.id === row.record.id)
        ? null
        : current;
    });
  }

  async function saveRow(row) {
    const draft = drafts[row.key] || row.draft;
    // Sequential, one cell at a time: Date first, then Status. The prompt is a
    // tooltip under the offending input, not the red text at the top.
    if (!draft?.date) {
      setCellError({ rowKey: row.key, name: 'date', message: 'Please select an item in the list.' });
      return;
    }
    if (!draft.status) {
      setCellError({ rowKey: row.key, name: 'status', message: 'Please select an item in the list.' });
      return;
    }
    setCellError(null);
    if (saveCloseTimer.current) window.clearTimeout(saveCloseTimer.current);
    setSavingId(row.key);
    setError('');
    setMessage('');
    setSaveSuccess('');
    try {
      if (row.isSlot) {
        const updatedRecord = await updateAttendanceSlot(row.record.id, row.slotIndex, draft);
        setRecordOverrides((current) => ({ ...current, [row.record.id]: updatedRecord }));
      } else {
        await updateAttendanceRecord(row.record.id, draft);
      }
      if (!mounted.current) return;
      if (typeof onSaved === 'function') await onSaved();
      if (!mounted.current) return;
      setSaveSuccess('Attendance changes saved successfully');
      setDeleteTargetKey(null);
      saveCloseTimer.current = window.setTimeout(() => {
        setDeleteTargetKey(null);
        setSaveSuccess('');
        onClose();
      }, 1200);
    } catch (saveError) {
      if (!mounted.current) return;
      setSaveSuccess('');
      setError(saveError?.message || 'Unable to save attendance changes.');
    } finally {
      if (mounted.current) setSavingId(null);
    }
  }

  function requestDeleteRow(row) {
    setDeleteTargetKey(row.key);
  }

  async function deleteRow() {
    const row = editRows.find((item) => item.key === deleteTargetKey);
    if (!row) return;
    setDeleteTargetKey(null);
    setSavingId(row.key);
    setError('');
    setMessage('');
    try {
      if (row.isSlot) {
        const updatedRecord = await deleteAttendanceSlot(row.record.id, row.slotIndex);
        setRecordOverrides((current) => ({ ...current, [row.record.id]: updatedRecord }));
        setDrafts((current) => {
          const prefix = `${row.record.id}::`;
          const next = Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(prefix)));
          if (updatedRecord) {
            buildAttendanceEditRows([updatedRecord]).forEach((updatedRow) => {
              next[updatedRow.key] = updatedRow.draft;
            });
          }
          return next;
        });
      } else {
        await deleteAttendanceRecord(row.record.id);
        setRecordOverrides((current) => ({ ...current, [row.record.id]: null }));
        setDrafts((current) => {
          const prefix = `${row.record.id}::`;
          return Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(prefix)));
        });
      }
      setMessage(row.isSlot ? 'Attendance time slot deleted successfully.' : 'Attendance record deleted successfully.');
      if (typeof onSaved === 'function') await onSaved();
    } catch (deleteError) {
      setError(deleteError?.message || 'Unable to delete this attendance record.');
    } finally {
      setSavingId(null);
    }
  }

  const deleteTargetRow = editRows.find((row) => row.key === deleteTargetKey);

  return <div className="attendance-modal-backdrop" onClick={onClose}>
    <>
    <section className="attendance-modal attendance-edit-modal" onClick={(event) => event.stopPropagation()}>
      <div className="attendance-modal-header"><div><h2>Edit Attendance — {worker.name}</h2><p className="hint">Employee ID: {worker.employeeId || worker.workerId}</p></div><button className="btn btn-outline" onClick={onClose}>Close</button></div>
      <div className="attendance-detail-controls"><label className="form-field"><span>Month</span><input type="month" value={month} onChange={(event) => onMonthChange(event.target.value)} /></label></div>
      {message && <p className="settings-success">{message}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="table-wrap attendance-detail-table">
        <table>
          <thead>
            <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Hours (hrs)</th><th>Late Minutes</th><th>OT Hours</th><th className="attendance-edit-actions">Action</th></tr>
          </thead>
          <tbody>
            {editDayGroups.map((group) => (
              <React.Fragment key={`day-${group.date}`}>
                {group.rows.map((row, rowIndex) => {
                  const { record, draft } = row;
                  const cell = (name) => (cellError && cellError.rowKey === row.key && cellError.name === name ? cellError.message : '');
                  const dateError = cellError?.name === 'date'
                    && group.rows.some((item) => item.key === cellError.rowKey)
                    ? cellError.message
                    : '';
                  const hours = calculateAttendanceSlotHours(draft.inTime, draft.outTime);
                  const overtime = rowIndex === group.rows.length - 1 ? group.totalOvertime : 0;
                  const lateMinutes = calculateLateMinutes(earliestInTimeByRecord.get(record.id) || '');
                  const departments = ['Cutting', 'Sewing', 'Finishing', 'Washing', 'Delivery', 'Iron', 'Other'];
                  return (
                    <tr key={row.key}>
                      {rowIndex === 0 && (
                        <td rowSpan={group.rows.length} className={dateError ? 'has-cell-error' : undefined}>
                          <input type="date" value={draft.date || ''} aria-invalid={dateError ? true : undefined} onChange={(event) => changeDraft(row, 'date', event.target.value)} />
                          {dateError && <span className="field-tooltip" role="alert" aria-live="assertive">{dateError}</span>}
                        </td>
                      )}
                      <td>
                        <select value={draft.department || ''} onChange={(event) => changeDraft(row, 'department', event.target.value)}>
                          <option value="">Select department</option>
                          {draft.department && !departments.includes(draft.department) && <option value={draft.department}>{draft.department}</option>}
                          {departments.map((department) => <option key={department}>{department}</option>)}
                        </select>
                      </td>
                      <td><input type="time" value={draft.inTime || ''} onChange={(event) => changeDraft(row, 'inTime', event.target.value)} /></td>
                      <td><input type="time" value={draft.outTime || ''} onChange={(event) => changeDraft(row, 'outTime', event.target.value)} /></td>
                      <td className={cell('status') ? 'has-cell-error' : undefined}>
                        <select value={draft.status || 'Present'} aria-invalid={cell('status') ? true : undefined} onChange={(event) => changeDraft(row, 'status', event.target.value)}>
                          <option>Present</option><option>Absent</option><option>Late</option><option>Leave</option>
                        </select>
                        {cell('status') && <span className="field-tooltip" role="alert" aria-live="assertive">{cell('status')}</span>}
                      </td>
                      <td>{hours.toFixed(2)} hrs</td>
                      <td>{formatLateDuration(lateMinutes)}</td>
                      <td>{overtime.toFixed(2)}</td>
                      <td className="attendance-actions attendance-edit-actions">
                        <button className="btn btn-primary attendance-view-btn" disabled={savingId !== null || Boolean(saveSuccess)} onClick={() => saveRow(row)}>{savingId === row.key ? 'Saving...' : 'Save Changes'}</button>
                        <button className="btn attendance-delete-btn attendance-view-btn" disabled={savingId !== null || Boolean(saveSuccess)} onClick={() => requestDeleteRow(row)}>Delete</button>
                      </td>
                    </tr>
                  );
                })}
                <tr className="attendance-edit-day-summary" key={`summary-${group.date}`}>
                  <td colSpan="5">
                    Daily total
                    {group.departmentSummary ? ` · ${group.departmentSummary}` : ''}
                  </td>
                  <td>{group.totalHours.toFixed(2)} hrs</td>
                  <td>—</td>
                  <td>{group.totalOvertime.toFixed(2)}</td>
                  <td></td>
                </tr>
              </React.Fragment>
            ))}
            {editRows.length === 0 && <tr><td colSpan="9" className="empty-row">No records for this worker in the selected month.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
    {saveSuccess && <div className="attendance-edit-success-toast" role="status" aria-live="polite">{saveSuccess}</div>}
    {deleteTargetKey && (
      <AttendanceConfirmPopup
        message={deleteTargetRow?.isSlot
          ? `Are you sure you want to delete the ${deleteTargetRow.draft.department || 'time'} slot on ${deleteTargetRow.draft.date}?`
          : 'Are you sure you want to delete this attendance record?'}
        onConfirm={deleteRow}
        onCancel={() => setDeleteTargetKey(null)}
        busy={savingId === deleteTargetKey}
      />
    )}
    </>
  </div>;
}

function attendanceDateGroupRowClass(rows, index) {
  const row = rows[index];
  const isStart = row.DateGroupSize > 0;
  const isEnd = row.DateGroupSize === 1
    || index === rows.length - 1
    || rows[index + 1]?.DateGroupSize > 0;
  return `attendance-date-group-row${isStart ? ' attendance-date-group-start' : ''}${isEnd ? ' attendance-date-group-end' : ''}`;
}

function AttendanceDetailModal({ worker, records, workers = [], mode, date, month, onModeChange, onDateChange, onMonthChange, onClose, getDetails }) {
  // One normalised month key for the whole dialog. A value the picker cannot produce
  // ("/", a cleared field) normalises to '', and the fallback below keeps the table
  // drawing the range the picker is showing rather than blanking the whole screen.
  const monthKey = normalizeMonthKey(month);
  const [year, monthIndex] = String(month || '').split('-').map(Number);
  const workerRecords = records.filter((record) => String(record.workerId) === String(worker.workerId));
  const dailyRecords = workerRecords.filter((record) => record.date === date);
  const dailySlotRows = attendanceSlotRowsForRecords(dailyRecords);
  const dailyTotals = calculateDailyAttendanceTotals(
    dailySlotRows.map(({ inTime, outTime }) => ({ inTime, outTime })),
    date,
  );
  const dailyTotalHours = dailyTotals.netHours;
  // ONLY the records whose own date is inside THIS month. The month is whatever the Month
  // selector currently holds, so the table, the Excel file and the print sheet all answer
  // to that one value — a day from the previous or next month can neither appear on screen
  // nor reach the paper.
  const monthlyRecords = monthKey
    ? filterRecordsForMonth(workerRecords, monthKey)
    : workerRecords.filter((record) => isInMonth(record.date, year, monthIndex - 1));
  // The printed / exported sheet is built from the SAME month rows the table draws below,
  // so the paper and the screen can never show different figures.
  // A duplicate guard on the DATA, independent of the DOM: an attendance record can only
  // occupy one day group — its own worker on its own date. `buildWorkerMonthRows` expands
  // each record into slot rows while keeping one date group for the screen and printout.
  const uniqueRecords = useMemo(() => {
    const byKey = new Map();
    for (const record of monthlyRecords) {
      const key = `${record.workerId}|${String(record.date).slice(0, 10)}`;
      byKey.set(key, record);
    }
    return [...byKey.values()];
  }, [monthlyRecords]);
  const monthRows = buildWorkerMonthRows(uniqueRecords, monthKey || month);
  const totals = workerMonthTotals(monthRows);
  // Unique worker count per date across the whole roster (a Set of workerIds per date, so
  // a multi-slot day is never double-counted) — shown as a compact badge beside each date
  // in Monthly View. Uses the same department rule: record.department, else the worker map.
  const workerMap = useMemo(() => buildWorkerMap(workers), [workers]);
  const uniqueByDate = useMemo(() => uniqueWorkersByDate(monthlyRecords, workerMap), [monthlyRecords, workerMap]);
  const sheetRef = useRef(null);
  const reportTitle = `${worker.name} — ${monthTitle(monthKey)}`;

  /**
   * Export Excel. One workbook for this worker's month, quietly doing nothing when the
   * month has no rows to write. `monthlyRecords` — already filtered to the selected month
   * — is handed over, so the file cannot carry a record the table is not showing.
   */
  function exportExcel() {
    if (!monthKey) return;
    downloadWorkerMonthWorkbook({ worker, records: monthlyRecords, month: monthKey });
  }

  /**
   * Print. The sheet is always the FULL MONTH whatever the toggle is showing — a printed
   * monthly report with a single day's row on it would be useless — and the print
   * stylesheet hides everything except this block, so the browser's own Print dialog
   * produces the report rather than the dark app behind it.
   *
   * The PRINT-ONLY body flag marks the job as a per-worker report. The stylesheet keys off
   * it to narrow the page to THIS worker's sheet, which is what stops the other employees'
   * sheets (every other modal that is mounted) from being swept into the same printout —
   * `window.print()` prints the whole document, not the dialog you are looking at. The flag
   * is lifted on `afterprint`, not on the line after the call: the dialog is still open
   * when `window.print()` returns, so clearing it there removed the scoping too early.
   */
  function printReport() {
    if (!monthKey) return;
    printWithScope('print-single-worker', sheetRef.current);
  }

  return <div className="attendance-modal-backdrop" onClick={onClose}>
    <section className="attendance-modal" onClick={(event) => event.stopPropagation()}>
      <div className="attendance-modal-header"><div><h2>{worker.name}</h2><p className="hint">Employee ID: {worker.employeeId || worker.workerId}</p></div><button className="btn btn-outline" onClick={onClose}>Close</button></div>
      <div className="attendance-detail-controls">
        <div className="attendance-detail-tabs"><button className={`attendance-tab ${mode === 'daily' ? 'active' : ''}`} onClick={() => onModeChange('daily')}>Single Day</button><button className={`attendance-tab ${mode === 'monthly' ? 'active' : ''}`} onClick={() => onModeChange('monthly')}>Monthly View</button></div>
        {/* The two actions that leave this dialog: a spreadsheet of the month, and the
            browser's print dialog. Both act on the current month, not on the toggle —
            the month picker beside them is what they export. */}
        <div className="attendance-detail-actions">
          <button type="button" className="btn btn-outline" onClick={exportExcel}>⬇ Export Excel</button>
          <button type="button" className="btn btn-outline" onClick={printReport}>🖨 Print</button>
        </div>
        {mode === 'daily' ? <label className="form-field"><span>Date</span><input type="date" value={date} onChange={(event) => onDateChange(event.target.value)} /></label> : <label className="form-field"><span>Month</span><input type="month" value={month} onChange={(event) => onMonthChange(event.target.value)} /></label>}
      </div>

      {/* The sheet the Print button produces.

          Hidden on screen (`.attendance-print-sheet` is display:none) and revealed ONLY
          by the print stylesheet, which hides everything else — so the browser prints
          this report and nothing of the dark app around it. It is always the FULL
          MONTH, whatever the Single Day / Monthly View toggle is showing: a monthly
          report carrying one day's row would be a broken report.

          The figures come from the same `monthRows` the table draws, so paper and
          screen cannot disagree. */}
      <section ref={sheetRef} className="attendance-print-sheet" aria-hidden="true">
        {/* ONE `attendance-print-block` per employee sheet.

            The block owns the whole report — heading, summary line, table and the
            signature foot — and the print stylesheet gives it `break-after: page`, so
            whatever comes next starts on a fresh page. The block is also
            `break-inside: avoid` for its header parts: the title can never be left
            stranded at the foot of one page with its table overleaf. */}
        <div className="attendance-print-block" data-print-scope={`worker-${worker.workerId}`}>
          {/* Same layout as the batch sheet: the title block is the first thing on the
              page, then the table. */}
          <div className="attendance-print-head">
            <h1 className="attendance-print-title">Smart Attendance — Monthly Report</h1>
            <p className="attendance-print-meta">
              {reportTitle}
              {worker.employeeId || worker.workerId ? ` · Employee ID: ${worker.employeeId || worker.workerId}` : ''}
              {worker.department ? ` · ${worker.department}` : ''}
            </p>
            <p className="attendance-print-summary">
              Present: {totals.present} · Late: {totals.late} · Absent: {totals.absent} ·
              {' '}Leave: {totals.leave} · No Entry: {totals.unmarked} · Total OT Hours: {totals.overtime}
            </p>
          </div>
          <table className="attendance-print-table attendance-worker-month-table">
            <colgroup>
              <col className="attendance-col-date" /><col className="attendance-col-department" />
              <col className="attendance-col-time" /><col className="attendance-col-time" />
              <col className="attendance-col-status" /><col className="attendance-col-hours" />
              <col className="attendance-col-late" /><col className="attendance-col-exit" />
              <col className="attendance-col-overtime" />
            </colgroup>
            {/* The identity, repeated. A 31-day month does not always fit one sheet, and
                the overflow page used to begin straight at the table — a page of dates with
                no name and no month on it, which is exactly how "another month has started"
                is read. `thead` is a header group, so every page carries worker, ID and
                month above the column headings. */}
            <thead>
              <tr className="attendance-print-caption">
                <th colSpan={9}>
                  {worker.name}
                  {worker.employeeId || worker.workerId ? ` · Employee ID: ${worker.employeeId || worker.workerId}` : ''}
                  {` · ${monthTitle(monthKey)}`}
                </th>
              </tr>
              <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Hours (hrs)</th><th>Late Minutes</th><th>Exit Status</th><th>OT Hours</th></tr>
            </thead>
            <tbody>
              {monthRows.map((row, index) => (
                <tr
                  key={`${row.Date}-${index}`}
                  className={attendanceDateGroupRowClass(monthRows, index)}
                >
                  {row.DateGroupSize > 0 && <td className="attendance-date-cell attendance-date-group-date" rowSpan={row.DateGroupSize}>{formatPrintDate(row.Date)}</td>}
                  <td className="attendance-department-cell">{row.Department}</td>
                  <td className="attendance-time-cell">{row['In-Time']}</td>
                  <td className="attendance-time-cell">{row['Out-Time']}</td>
                  <td className="attendance-nowrap-cell">{row.Status}</td>
                  <td className="attendance-nowrap-cell">{row['Hours (hrs)'] === '' ? '' : `${Number(row['Hours (hrs)']).toFixed(2)} hrs`}</td>
                  <td className="attendance-nowrap-cell">{row['Late Minutes'] === '' ? '' : formatLateDuration(row['Late Minutes'])}</td>
                  <td className="attendance-nowrap-cell">{row['Exit Status']}</td>
                  <td className="attendance-nowrap-cell">{row['OT Hours']}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="attendance-print-foot">
            Printed from Smart Attendance on {printDate(new Date())} · Signature: ______________________
          </p>
        </div>
      </section>
      {mode === 'daily' ? (
        <div className="table-wrap attendance-detail-table">
          <table className="attendance-date-groups-table">
            <thead>
              <tr><th>Date</th><th>Department</th><th>In-Time</th><th>Out-Time</th><th>Status</th><th>Hours (hrs)</th><th>Late Minutes</th><th>Exit Status</th><th>OT Hours</th></tr>
            </thead>
            <tbody>
              {dailySlotRows.map(({ record, slotIndex, department, inTime, outTime, hours }, rowIndex) => {
                const details = getDetails(record);
                const isFirstSlot = rowIndex === 0;
                const isLastSlot = rowIndex === dailySlotRows.length - 1;
                return (
                  <tr
                    key={`${record.id}-${slotIndex}`}
                    className={`attendance-date-group-row${isFirstSlot ? ' attendance-date-group-start' : ''}${isLastSlot ? ' attendance-date-group-end' : ''}`}
                  >
                    {isFirstSlot && <td className="attendance-date-group-date" rowSpan={dailySlotRows.length}>{record.date}</td>}
                    <td>{department || '-'}</td>
                    <td>{inTime || '-'}</td>
                    <td>{outTime || '-'}</td>
                    <td>{record.status || '-'}</td>
                    <td>{hours.toFixed(2)} hrs</td>
                    <td>{isFirstSlot ? formatLateDuration(details.lateMinutes) : ''}</td>
                    <td>{isLastSlot ? details.exitStatus : '-'}</td>
                    <td>{isLastSlot ? dailyTotals.overtimeHours.toFixed(2) : '0.00'}</td>
                  </tr>
                );
              })}
              {dailySlotRows.length === 0 && <tr><td colSpan="9" className="empty-row">No log for this day.</td></tr>}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan="5">Daily total hours</td>
                <td>{dailyTotalHours.toFixed(2)} hrs</td>
                <td colSpan="3"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="table-wrap attendance-detail-table">
          <table className="attendance-worker-month-table">
            <colgroup>
              <col className="attendance-col-date" /><col className="attendance-col-department" />
              <col className="attendance-col-time" /><col className="attendance-col-time" />
              <col className="attendance-col-status" /><col className="attendance-col-hours" />
              <col className="attendance-col-late" /><col className="attendance-col-exit" />
              <col className="attendance-col-overtime" />
            </colgroup>
            <thead>
              <tr><th>Date</th><th>Department</th><th>Entry</th><th>Exit</th><th>Status</th><th>Hours (hrs)</th><th>Late Minutes</th><th>Exit Status</th><th>OT Hours</th></tr>
            </thead>
            <tbody>
              {monthRows.map((row, index) => {
                return (
                  <tr
                    key={`${row.Date}-${index}`}
                    className={attendanceDateGroupRowClass(monthRows, index)}
                  >
                    {row.DateGroupSize > 0 && <td className="attendance-date-cell attendance-date-group-date" rowSpan={row.DateGroupSize}>{row.Date}{' '}<span className="attendance-date-badge">[{uniqueByDate.get(String(row.Date).slice(0, 10))?.size ?? 0}]</span></td>}
                    <td className="attendance-department-cell">{row.Department}</td>
                    <td className="attendance-time-cell">{row['In-Time']}</td>
                    <td className="attendance-time-cell">{row['Out-Time']}</td>
                    <td className="attendance-nowrap-cell">{row.Status}</td>
                    <td className="attendance-nowrap-cell">{row['Hours (hrs)'] === '' ? '' : `${Number(row['Hours (hrs)']).toFixed(2)} hrs`}</td>
                    <td className="attendance-nowrap-cell">{row['Late Minutes'] === '' ? '' : formatLateDuration(row['Late Minutes'])}</td>
                    <td className="attendance-nowrap-cell">{row['Exit Status']}</td>
                    <td className="attendance-nowrap-cell">{row['OT Hours']}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  </div>;
}

// Searchable worker picker. Typing filters the active workers by first, middle or last
// name (and by worker ID) as you type; the list is keyboard navigable and falls back to
// the plain "no match" hint when nothing fits. It replaces the old <select> so a name
// can be found by any part of it without scrolling a long option list.
function WorkerCombobox({ workers, value, invalid, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  // Enter must not submit the surrounding attendance form.
  const blurTimer = React.useRef(null);

  const selected = workers.find((worker) => String(worker.workerId) === String(value));
  // While the box is closed the input mirrors the chosen worker; once it is open the raw
  // query is shown so the user can keep refining what they typed.
  const inputValue = open ? query : (selected ? `${selected.workerId} — ${selected.name}` : '');

  const matches = useMemo(
    () => workers.filter((worker) => workerMatchesQuery(worker, query)).slice(0, 50),
    [workers, query]
  );

  // Keep the highlighted row inside the current result set as it narrows.
  useEffect(() => {
    setHighlight((current) => (current >= matches.length ? 0 : current));
  }, [matches.length]);

  function openList() {
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setQuery('');
    setHighlight(0);
    setOpen(true);
  }

  function choose(worker) {
    if (!worker) return;
    onChange(String(worker.workerId));
    setQuery('');
    setOpen(false);
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      if (matches.length === 0) return;
      setHighlight((current) => {
        const next = event.key === 'ArrowDown' ? current + 1 : current - 1;
        return (next + matches.length) % matches.length;
      });
      return;
    }
    if (event.key === 'Enter') {
      // Only swallow Enter when a suggestion is actually being picked.
      if (open && matches[highlight]) {
        event.preventDefault();
        choose(matches[highlight]);
      }
      return;
    }
    if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div
      className="worker-combobox"
      onBlur={() => {
        // A short delay lets a click on a suggestion land before the list closes.
        blurTimer.current = setTimeout(() => setOpen(false), 150);
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-invalid={invalid}
        autoComplete="off"
        placeholder={selected ? `${selected.employeeId || selected.workerId} — ${selected.name}` : 'Search worker by name or ID…'}
        value={inputValue}
        onFocus={openList}
        onClick={openList}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <ul className="worker-combobox-list" role="listbox">
          {matches.length === 0 && (
            <li className="worker-combobox-empty" aria-disabled="true">No worker matches “{query}”.</li>
          )}
          {matches.map((worker, index) => (
            <li
              key={worker.workerId}
              role="option"
              aria-selected={String(worker.workerId) === String(value)}
              className={`worker-combobox-option ${index === highlight ? 'is-highlighted' : ''} ${String(worker.workerId) === String(value) ? 'is-selected' : ''}`}
              onMouseDown={(event) => {
                // Fire before the input's blur closes the list.
                event.preventDefault();
                choose(worker);
              }}
              onMouseEnter={() => setHighlight(index)}
            >
              <span className="worker-combobox-name">{worker.name || worker.fullName || 'Unnamed worker'}</span>
              <span className="worker-combobox-id">{worker.employeeId || worker.workerId}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The standard validation tooltip for one field.
 *
 * Renders ONLY when the shared `error` names THIS field, so at most one prompt
 * is ever on screen — that is what makes the validation sequential. The bubble
 * is anchored under its field by the wrapping `.form-field` (position: relative)
 * and looks like the browser's own validation bubble: a light box with an
 * upward triangle, not a red line of text at the top of the page.
 *
 * `nonce` is keyed on the node so pressing Save again on the same still-empty
 * field replays the little entry animation instead of sitting perfectly still.
 */
function FieldTooltip({ name, error, nonce }) {
  if (!error || error.name !== name) return null;
  return (
    <span
      className="field-tooltip"
      id={`sa-err-${name}`}
      role="alert"
      aria-live="assertive"
      key={`${name}-${nonce}`}
    >
      {error.message}
    </span>
  );
}
