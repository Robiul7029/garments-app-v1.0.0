import * as XLSX from 'xlsx';
import {
  attendanceOvertimeHours,
  attendanceDayTotals,
  attendanceSlotsForRecord,
  calculateAttendanceSlotHours,
  isInMonth,
} from './attendance';
import { shiftEndTimeForDate } from '../config/workingHours';

// ---------------------------------------------------------------------------
// MONTH MATCHING — one rule, used by every export and every print.
//
// A stored attendance date is a plain "YYYY-MM-DD" string with no time and no zone.
// The export used to parse it with `new Date("2026-11-01T00:00:00")`, which is LOCAL
// midnight: on a machine in a different timezone the first or last day of a month could
// drop out of its own report (or, for an out-of-range value, land in the next month).
// Comparing the stored string's first seven characters to "YYYY-MM" is exact, has no
// timezone, and cannot invent a date — so a report can only ever contain records whose
// own year and month are the ones the user selected.
// ---------------------------------------------------------------------------

/** "2026-11" from any accepted form. Empty string when the value is not a real month. */
export function normalizeMonthKey(monthValue) {
  const raw = String(monthValue ?? '').trim();
  const match = /^(\d{4})-(\d{1,2})/.exec(raw);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isInteger(year) || year < 1900 || month < 1 || month > 12) return '';
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * True only when the record's own date falls inside the given month.
 *
 * A record with no usable date — and a month key that is not a month — both answer
 * false, so an unreadable filter yields an EMPTY report rather than every record.
 */
export function isRecordInMonth(record, monthValue) {
  const key = normalizeMonthKey(monthValue);
  if (!key) return false;
  const date = String(record?.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(date)) return false;
  return date.slice(0, 7) === key;
}

/** Every record whose own date is inside `monthValue`, in one strict pass. */
export function filterRecordsForMonth(records = [], monthValue = '') {
  const key = normalizeMonthKey(monthValue);
  if (!key) return [];
  return (Array.isArray(records) ? records : []).filter((record) => isRecordInMonth(record, key));
}

/** Records for a calendar month given as (year, zero-based monthIndex). */
function recordsForMonthStrict(records = [], year, monthIndex) {
  const key = `${year}-${String(Number(monthIndex) + 1).padStart(2, '0')}`;
  return filterRecordsForMonth(records, key);
}

function recordsForWorker(records, worker, year, monthIndex) {
  const key = `${year}-${String(Number(monthIndex) + 1).padStart(2, '0')}`;
  return (Array.isArray(records) ? records : [])
    .filter((record) => String(record.workerId) === String(worker.workerId))
    .filter((record) => isRecordInMonth(record, key));
}

export function buildMonthlyRegister(workers, records, year, monthIndex) {
  return workers.map((worker) => {
    const workerRecords = recordsForWorker(records, worker, year, monthIndex);
    const days = Object.fromEntries(workerRecords.map((record) => [Number(record.date.slice(-2)), record.status || '']));
    const department = workerRecords.find((record) => record.department)?.department || worker.department || '';
    const presentCount = workerRecords.filter((record) => ['Present', 'Late'].includes(record.status)).length;
    const lateCount = workerRecords.filter((record) => record.status === 'Late').length;
    const absentCount = workerRecords.filter((record) => record.status === 'Absent').length;
    const overtime = workerRecords.reduce((total, record) => total + recordOvertimeHours(record), 0);

    return {
      'Worker ID': worker.workerId,
      'Worker Name': worker.name,
      Department: department,
      ...Object.fromEntries(Array.from({ length: 31 }, (_, index) => [`Day ${index + 1}`, days[index + 1] || '']),),
      'Total Present': presentCount,
      'Total Late': lateCount,
      'Total Absent': absentCount,
      'Total OT Hours': Number(overtime.toFixed(2)),
    };
  });
}

export function buildDetailedTimeLogs(records, year, monthIndex) {
  return recordsForMonthStrict(records, year, monthIndex)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((record) => ({
      'Worker ID': record.workerId,
      'Worker Name': record.userName,
      Date: record.date,
      'Entry Time': record.inTime || '',
      'Exit Time': record.outTime || '',
      Status: record.status || '',
      'Late (Mins)': recordLateMinutes(record),
      'Total Duty Hours': attendanceDayTotals(record).netHours,
      'Overtime Hours': recordOvertimeHours(record),
    }));
}

export function downloadMonthlyAttendanceWorkbook(workers, records, selectedMonth) {
  // The month selector is the ONLY source of the month, and an unusable value exports
  // nothing rather than silently falling back to "all records".
  const key = normalizeMonthKey(selectedMonth);
  if (!key) return false;
  const [year, month] = key.split('-').map(Number);
  const monthRecords = filterRecordsForMonth(records, key);
  const workbook = XLSX.utils.book_new();
  const registerRows = buildMonthlyRegister(workers, monthRecords, year, month - 1);
  const detailedRows = buildDetailedTimeLogs(monthRecords, year, month - 1);
  const registerSheet = XLSX.utils.json_to_sheet(registerRows);
  const detailedSheet = XLSX.utils.json_to_sheet(detailedRows);
  registerSheet['!cols'] = Object.keys(registerRows[0] || {}).map((key) => ({ wch: key.startsWith('Day ') ? 10 : 20 }));
  detailedSheet['!cols'] = Object.keys(detailedRows[0] || {}).map(() => ({ wch: 18 }));
  XLSX.utils.book_append_sheet(workbook, registerSheet, 'Monthly Register');
  XLSX.utils.book_append_sheet(workbook, detailedSheet, 'Detailed Time Logs');
  XLSX.writeFile(workbook, `attendance-monthly-register-${key}.xlsx`);
  return true;
}

function inDateRange(date, startDate, endDate) {
  return Boolean(date && (!startDate || date >= startDate) && (!endDate || date <= endDate));
}

export function buildDateRangeReport(workers, records, startDate, endDate) {
  const selectedRecords = records.filter((record) => inDateRange(record.date, startDate, endDate));
  const detailedRows = selectedRecords.map((record) => ({
    'Worker ID': record.workerId,
    'Worker Name': record.userName,
    Department: record.department || '',
    Date: record.date,
    'In-Time': record.inTime || '',
    'Out-Time': record.outTime || '',
    Status: record.status || '',
    'Late Minutes': recordLateMinutes(record),
    'OT Hours': recordOvertimeHours(record),
  }));
  const summaryRows = workers.map((worker) => {
    const workerRecords = selectedRecords.filter((record) => String(record.workerId) === String(worker.workerId));
    return {
      'Worker ID': worker.workerId,
      'Worker Name': worker.name,
      // Falls back to the worker's profile when no record in range names a department.
      Department: workerRecords.find((record) => record.department)?.department || worker.department || '-',
      'Total Present': workerRecords.filter((record) => ['Present', 'Late'].includes(record.status)).length,
      'Total Late': workerRecords.filter((record) => record.status === 'Late').length,
      'Total Absent': workerRecords.filter((record) => record.status === 'Absent').length,
      Leave: workerRecords.filter((record) => record.status === 'Leave').length,
      'Total OT Hours': Number(workerRecords.reduce((total, record) => total + recordOvertimeHours(record), 0).toFixed(2)),
    };
  });
  return { detailedRows, summaryRows };
}

export function downloadDateRangeAttendanceReport(workers, records, startDate, endDate) {
  const { detailedRows, summaryRows } = buildDateRangeReport(workers, records, startDate, endDate);
  const workbook = XLSX.utils.book_new();
  const detailedSheet = XLSX.utils.json_to_sheet(detailedRows);
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  detailedSheet['!cols'] = Object.keys(detailedRows[0] || {}).map(() => ({ wch: 18 }));
  summarySheet['!cols'] = Object.keys(summaryRows[0] || {}).map(() => ({ wch: 20 }));
  XLSX.utils.book_append_sheet(workbook, detailedSheet, 'Detailed Daily Logs');
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Worker Summary');
  XLSX.writeFile(workbook, `attendance-report-${startDate}-to-${endDate}.xlsx`);
}

// ---------------------------------------------------------------------------
// One worker's month — the Export Excel / Print pair in the attendance detail modal.
// ---------------------------------------------------------------------------

/** The months of the year, in English, for the report title and the file name. */
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2026-11" → "November 2026". Falls back to the raw key if it is not a month. */
export function monthTitle(monthValue) {
  const key = normalizeMonthKey(monthValue);
  if (!key) return '';
  const [year, month] = key.split('-').map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

/**
 * The rows the detail modal shows, as data rather than as JSX.
 *
 * The modal renders one row per calendar day or per saved department slot. An unfilled
 * day reads "No Entry". The same rows feed the table, workbook and print sheet.
 */
export function buildWorkerMonthRows(records, monthValue) {
  // Only THIS worker's records for THIS month — the caller passes the worker's own list,
  // and the month is normalised first, so "2026-1" and "2026-01" are the same month and
  // anything unreadable yields an empty report instead of a full one.
  const key = normalizeMonthKey(monthValue);
  if (!key) return [];
  const [year, month] = key.split('-').map(Number);
  const dayCount = new Date(year, month, 0).getDate();

  // FILTER FIRST, then index by day.
  //
  // The map is keyed on the DAY OF MONTH, so an unfiltered list let an August 5th answer
  // for a November 5th: printing an empty November showed another month's entries under
  // November dates. Only records whose own Y-M matches the requested month may reach the
  // map, so a month with no data yields "No Entry" on every day — never foreign rows.
  const byDay = {};
  filterRecordsForMonth(records, key).forEach((record) => {
    byDay[Number(String(record.date).slice(-2))] = record;
  });

  return Array.from({ length: dayCount }, (_, index) => {
    const record = byDay[index + 1];
    const date = `${key}-${String(index + 1).padStart(2, '0')}`;
    if (!record) {
      return {
        Date: date,
        DateGroupSize: 1,
        Department: '-',
        'In-Time': '-',
        'Out-Time': '-',
        Status: 'No Entry',
        'Late Minutes': '',
        'Hours (hrs)': '',
        'Exit Status': '-',
        'OT Hours': '',
      };
    }
    const savedSlots = attendanceSlotsForRecord(record);
    const slots = savedSlots.length
      ? [...savedSlots].sort((left, right) => left.inTime.localeCompare(right.inTime))
      : [{ department: record.department || '', inTime: record.inTime || '', outTime: record.outTime || '' }];
    const dayOvertime = recordOvertimeHours(record);
    // The day's own shift close: 18:30 on a weekday, 16:30 on Saturday / Sunday.
    const closingMinutes = shiftEndTimeForDate(date)
      .split(':')
      .reduce((total, part) => total * 60 + Number(part), 0);
    return slots.map((slot, slotIndex) => {
      const lastSlot = slotIndex === slots.length - 1;
      const outMinutes = slot.outTime
        ? Number(slot.outTime.slice(0, 2)) * 60 + Number(slot.outTime.slice(3, 5))
        : null;
      const inMinutes = slot.inTime
        ? Number(slot.inTime.slice(0, 2)) * 60 + Number(slot.inTime.slice(3, 5))
        : null;
      // An overnight slot closes the next day — compare its exit on the next-day clock.
      const exitMinutes = outMinutes !== null && inMinutes !== null && outMinutes < inMinutes
        ? outMinutes + 24 * 60
        : outMinutes;
      return {
        Date: date,
        DateGroupSize: slotIndex === 0 ? slots.length : 0,
        Department: slot.department || record.department || '-',
        'In-Time': slot.inTime || '-',
        'Out-Time': slot.outTime || '-',
        Status: record.status || 'No Entry',
        'Late Minutes': slotIndex === 0
          ? recordLateMinutes(record)
          : '',
        'Hours (hrs)': calculateAttendanceSlotHours(slot.inTime, slot.outTime),
        'Exit Status': lastSlot && exitMinutes !== null
          ? (exitMinutes > closingMinutes ? 'Late Exit' : exitMinutes < closingMinutes ? 'Early Exit' : 'On Time')
          : '-',
        'OT Hours': lastSlot ? dayOvertime : 0,
      };
    });
  }).flat();
}

/** The totals strip printed under a worker's month, so the sheet carries its own summary. */
export function workerMonthTotals(rows) {
  const firstRowByDate = new Map();
  rows.forEach((row) => {
    if (row.Date && !firstRowByDate.has(row.Date)) firstRowByDate.set(row.Date, row);
  });
  const dayRows = [...firstRowByDate.values()];
  const present = dayRows.filter((row) => ['Present', 'Late'].includes(row.Status)).length;
  const late = dayRows.filter((row) => row.Status === 'Late').length;
  const absent = dayRows.filter((row) => row.Status === 'Absent').length;
  const leave = dayRows.filter((row) => row.Status === 'Leave').length;
  const unmarked = dayRows.filter((row) => row.Status === 'No Entry').length;
  const ot = rows.reduce((total, row) => total + (Number(row['OT Hours']) || 0), 0);
  return { present, late, absent, leave, unmarked, overtime: Number(ot.toFixed(2)) };
}

/**
 * Download ONE worker's month as a single-sheet .xlsx.
 *
 * A dedicated workbook rather than the two-sheet monthly register: the modal is about
 * one person's month, so the file is the same table on screen — including the days that
 * carry no entry, which are what makes the month read as a month.
 *
 * Answers `false` (and writes nothing) when there is no row to export, so the caller can
 * say so instead of downloading an empty file.
 */
export function downloadWorkerMonthWorkbook({ worker, records, month, filename } = {}) {
  const rows = buildWorkerMonthRows(records, month);
  if (!rows.length) return false;

  const name = worker?.name || 'Worker';
  const id = worker?.employeeId || worker?.workerId || '';
  const totals = workerMonthTotals(rows);

  // The header band, then the table. Two blank columns keep the title off the date column.
  const sheetRows = [
    ['Smart Attendance — Monthly Report'],
    [name, id ? `Employee ID: ${id}` : ''],
    [monthTitle(month)],
    [],
    ['Date', 'Department', 'In-Time', 'Out-Time', 'Status', 'Hours (hrs)', 'Late Minutes', 'Exit Status', 'OT Hours'],
    ...rows.map((row, index) => [
      index > 0 && rows[index - 1].Date === row.Date ? '' : row.Date,
      row.Department, row['In-Time'], row['Out-Time'],
      row.Status, row['Hours (hrs)'], row['Late Minutes'], row['Exit Status'], row['OT Hours'],
    ]),
    [],
    ['Present', 'Late', 'Absent', 'Leave', 'No Entry', 'Total OT Hours'],
    [totals.present, totals.late, totals.absent, totals.leave, totals.unmarked, totals.overtime],
  ];

  const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
  sheet['!cols'] = [{ wch: 14 }, { wch: 16 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 11 }];
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 8 } },
  ];

  const workbook = XLSX.utils.book_new();
  const sheetName = `${name} ${month}`
    .replace(/[\\/?*[\]:]/g, '-')
    .slice(0, 31);
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName || 'Attendance');
  XLSX.writeFile(workbook, filename || `attendance-${String(name).replace(/\s+/g, '-')}-${month}.xlsx`);
  return true;
}
// ---------------------------------------------------------------------------
// BULK — the whole factory's month, from the Monthly Summary table.
//
// The single worker's sheet above answers "show me Salma's month". This answers
// "give me the month", which is what payroll and the production meeting ask for:
// one file, every worker, summary first and the day-by-day detail behind it.
// ---------------------------------------------------------------------------

/**
 * The Monthly Summary table, as rows for a spreadsheet.
 *
 * Built from the SAME summary objects the table renders (`summaries` in the page), not
 * from a second calculation over the records. That is deliberate: a report that
 * recomputes its own totals eventually disagrees with the table it was exported from,
 * and then nobody knows which of the two is right.
 *
 * `summaries` is whatever the table is showing, so a search filter is respected — the
 * file contains what the user is looking at.
 */
export function buildMonthlySummaryRows(summaries = []) {
  return summaries.map((summary, index) => ({
    'Sl No': index + 1,
    'Employee ID': summary.worker?.employeeId || summary.workerId || summary.worker?.workerId || '',
    'Worker Name': summary.name || summary.worker?.name || '',
    Department: summary.department || '-',
    'Total Working Days': Number(summary.workingDays) || 0,
    'Total Present': Number(summary.present) || 0,
    'Total Absent': Number(summary.absent) || 0,
    'Total Late': Number(summary.late) || 0,
    'Total Leave': Number(summary.leave) || 0,
    'Total Overtime (Hours)': Number((Number(summary.overtime) || 0).toFixed(2)),
  }));
}

/** The one-line totals under the summary table, so the sheet carries its own footer. */
export function monthlySummaryTotals(rows = []) {
  return rows.reduce(
    (totals, row) => ({
      workers: totals.workers + 1,
      workingDays: totals.workingDays + (row['Total Working Days'] || 0),
      present: totals.present + (row['Total Present'] || 0),
      absent: totals.absent + (row['Total Absent'] || 0),
      late: totals.late + (row['Total Late'] || 0),
      leave: totals.leave + (row['Total Leave'] || 0),
      overtime: Number((totals.overtime + (row['Total Overtime (Hours)'] || 0)).toFixed(2)),
    }),
    { workers: 0, workingDays: 0, present: 0, absent: 0, late: 0, leave: 0, overtime: 0 },
  );
}

/**
 * Every worker's day-by-day record for the month — the detail behind the summary.
 *
 * A to Z by worker name, then by date, so the sheet reads like the paper register.
 * Each row carries the worker's name and ID because a detail sheet is read on its own,
 * away from the summary that would otherwise identify the worker.
 */
export function buildMonthDailyBreakdown(records = [], monthValue = '') {
  return filterRecordsForMonth(records, monthValue)
    .sort((a, b) => String(a.userName || '').localeCompare(String(b.userName || ''))
      || String(a.date).localeCompare(String(b.date)))
    .map((record) => ({
      'Worker Name': record.userName || '',
      'Worker ID': record.workerId ?? '',
      Date: record.date,
      Department: record.department || '',
      'In-Time': record.inTime || '',
      'Out-Time': record.outTime || '',
      Status: record.status || '',
      'Late Minutes': recordLateMinutes(record),
      'Duty Hours': attendanceDayTotals(record).netHours,
      'OT Hours': recordOvertimeHours(record),
    }));
}

/**
 * "Export All Excel" — ONE workbook, two sheets.
 *
 *   Monthly Summary   — the table above (one row per worker)
 *   Daily Breakdown   — every entry for every worker, A to Z by name
 *
 * Both sheets are titled with the month, so a downloaded file that turns up in someone's
 * folder in three weeks still says which month it is. Answers `{ written: false, reason }`
 * when there is nothing to write, so the caller can say "no data" rather than hand the
 * user an empty workbook.
 */
export function downloadMonthlySummaryWorkbook({ summaries = [], records = [], month = '' } = {}) {
  // The month selector is the only source of the month. An unreadable value writes
  // nothing, rather than a file with an empty title and every record in it.
  if (!normalizeMonthKey(month)) return { written: false, workers: 0, records: 0 };
  const summaryRows = buildMonthlySummaryRows(summaries);
  // The daily sheet is filtered by the month itself, not trusted from the caller, so a
  // record from another month cannot reach the file even if it is handed in.
  const detailRows = buildMonthDailyBreakdown(records, month);
  if (!summaryRows.length && !detailRows.length) return { written: false, reason: 'empty' };

  const workbook = XLSX.utils.book_new();
  const totals = monthlySummaryTotals(summaryRows);

  // ---- Sheet 1: the summary, with a titled header and a totals footer ----
  const summarySheet = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.sheet_add_aoa(summarySheet, [
    [],
    ['Total', `${totals.workers} workers`, '', '',
      totals.workingDays, totals.present, totals.absent, totals.late, totals.leave, totals.overtime],
  ], { origin: -1 });
  summarySheet['!cols'] = [
    { wch: 7 }, { wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 18 },
    { wch: 14 }, { wch: 13 }, { wch: 12 }, { wch: 13 }, { wch: 22 },
  ];

  // ---- Sheet 2: the daily detail ----
  const detailSheet = XLSX.utils.json_to_sheet(detailRows.length ? detailRows : [{ Note: 'No attendance entries for this month.' }]);
  detailSheet['!cols'] = [
    { wch: 22 }, { wch: 12 }, { wch: 13 }, { wch: 16 }, { wch: 11 },
    { wch: 11 }, { wch: 11 }, { wch: 13 }, { wch: 12 }, { wch: 11 },
  ];

  // Sheet names carry the month (Excel caps a sheet name at 31 characters).
  XLSX.utils.book_append_sheet(workbook, summarySheet, `Summary ${month}`.slice(0, 31));
  XLSX.utils.book_append_sheet(workbook, detailSheet, `Daily ${month}`.slice(0, 31));
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Smart Attendance — Monthly Report'],
      [monthTitle(month)],
      [],
      ['Workers', totals.workers],
      ['Total Working Days', totals.workingDays],
      ['Total Present', totals.present],
      ['Total Absent', totals.absent],
      ['Total Late', totals.late],
      ['Total Leave', totals.leave],
      ['Total Overtime (Hours)', totals.overtime],
      [],
      ['Summary sheet', 'One row per worker for the month'],
      ['Daily sheet', 'Every attendance entry for every worker, A to Z by name'],
    ]),
    'Read Me',
  );

  XLSX.writeFile(workbook, `attendance-monthly-summary-${month || 'month'}.xlsx`);
  return { written: true, workers: summaryRows.length, records: detailRows.length, totals };
}

// ---------------------------------------------------------------------------
// THE MONTHLY MATRIX — the day-grid on the attendance dashboard.
//
// One row per worker, one column per day of the month. This is the table the user
// reads on screen, so the totals beside it and the two exports (Excel and print) are
// built from THESE functions — not from a second, private calculation. A sheet that
// recomputes its own figures eventually disagrees with the table it came from.
// ---------------------------------------------------------------------------

/** True for a day recorded as Absent — the one status that fills the whole cell. */
export function isAbsentStatus(status) {
  return String(status || '').trim().toLowerCase() === 'absent';
}

/** How many minutes past the shift start counts as late, when the record carries no figure. */
const SCHEDULED_MINUTES = 8 * 60;

function minutesFromClock(value) {
  if (!value) return null;
  const [hours, minutes] = String(value).split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

/**
 * A day's late minutes, by the SAME rule the grid uses to label a cell "N mins late".
 *
 * The stored `lateMinutes` wins when the attendance form saved one; otherwise it is the
 * minutes past the 08:00 shift start, and never negative. Both the cell text and the
 * monthly "Total Late" come from here, so a cell that reads "25" (minutes) and the
 * column that sums it can never describe the same morning differently.
 */
export function recordLateMinutes(record = {}) {
  if (isAbsentStatus(record?.status)) return 0;
  const slots = attendanceSlotsForRecord(record);
  if (slots.length) {
    const earliest = slots
      .map((slot) => minutesFromClock(slot.inTime))
      .filter((minutes) => minutes !== null)
      .sort((left, right) => left - right)[0];
    return earliest === undefined ? 0 : Math.max(0, earliest - SCHEDULED_MINUTES);
  }
  const stored = Number(record?.lateMinutes);
  if (Number.isFinite(stored) && stored > 0) return Math.round(stored);
  const arrived = minutesFromClock(record?.inTime);
  if (arrived === null) return 0;
  return Math.max(0, arrived - SCHEDULED_MINUTES);
}

/**
 * A day's overtime hours.
 *
 * Recomputes from saved day slots when available so legacy per-slot OT values do not
 * override the daily net-hours threshold. Records without time data retain saved totals.
 */
export function recordOvertimeHours(record = {}) {
  return attendanceOvertimeHours(record);
}

/** "45" → "45m", "75" → "1h 15m". An empty string for zero, so a clean day shows nothing. */
export function formatLateMinutes(minutes) {
  const total = Math.round(Number(minutes) || 0);
  if (total <= 0) return '';
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

/** "1.5" → "1.5h", "2" → "2h". An empty string for zero. */
export function formatOtHours(hours) {
  const total = Number(hours) || 0;
  if (total <= 0) return '';
  return `${Number(total.toFixed(2))}h`;
}

/**
 * What ONE cell of the month shows, as data.
 *
 * `kind` is the decision the grid acts on:
 *   'empty'   — nothing saved for that day (rendered blank, never an invented "Absent")
 *   'absent'  — "Absent" across the whole cell, and no time/late/OT text
 *   'normal'  — department, in/out times, Late and OT alongside them
 *
 * This returns data rather than JSX so the grid, the printed sheet and the workbook all
 * describe a day identically.
 */
export function dayCellSummary(record) {
  if (!record) {
    return { kind: 'empty', department: '', inTime: '', outTime: '', lateMinutes: 0, otHours: 0, status: '' };
  }
  const absent = isAbsentStatus(record.status);
  return {
    kind: absent ? 'absent' : 'normal',
    department: record.department || '',
    inTime: record.inTime || '',
    outTime: record.outTime || '',
    // An absent day carries no late/overtime figure: the whole cell reads "Absent".
    lateMinutes: absent ? 0 : recordLateMinutes(record),
    otHours: absent ? 0 : recordOvertimeHours(record),
    status: record.status || '',
  };
}

/**
 * One worker's month: the day cells plus the two totals the summary columns show.
 *
 * `records` may be the worker's own list or the whole month's log; only rows for this
 * worker AND this month are counted, so a stray record from another month can never
 * inflate the total late minutes or overtime hours at the end of the row.
 */
export function workerMonthSummary(worker = {}, records = [], monthValue = '') {
  const key = normalizeMonthKey(monthValue);
  const [year, month] = key ? key.split('-').map(Number) : [0, 0];
  const own = key
    ? (Array.isArray(records) ? records : []).filter((record) => record
      && String(record.workerId) === String(worker.workerId)
      && isInMonth(record.date, year, month - 1))
    : [];

  const byDay = {};
  own.forEach((record) => {
    byDay[Number(String(record.date).slice(-2))] = record;
  });

  // Totals are summed from the SAME per-day figures the cells print, so the last two
  // columns are exactly the sum of what the row shows above them.
  const days = Object.fromEntries(Object.entries(byDay).map(([day, record]) => [day, dayCellSummary(record)]));
  const totalLateMinutes = Object.values(days).reduce((sum, cell) => sum + cell.lateMinutes, 0);
  const totalOtHours = Object.values(days).reduce((sum, cell) => sum + cell.otHours, 0);

  return {
    days,
    totalLateMinutes,
    totalLate: formatLateMinutes(totalLateMinutes),
    totalOtHours: Number(totalOtHours.toFixed(2)),
    totalOt: formatOtHours(totalOtHours),
  };
}

/** The two summary-heading labels, in one place so the screen, print and Excel agree. */
export const TOTAL_LATE_LABEL = 'Total Late';
export const TOTAL_OT_LABEL = 'Total OT';

/**
 * Download the monthly matrix as an .xlsx — the whole month, one sheet.
 *
 * The columns are the table's own: every day, then Total Late and Total OT. A cell holds
 * what it shows on screen ("Absent", "08:15 / 19:00", "25m late", "1.5h OT"), the day
 * total row is printed at the foot, and the file is titled with the month so it still
 * says which month it is when it turns up in a folder weeks later.
 *
 * Answers `{ written: false, reason }` when the month is unusable or there is nothing to
 * write, so the caller can say so instead of handing over an empty workbook.
 */
export function downloadAttendanceMatrixWorkbook({ workers = [], records = [], month = '' } = {}) {
  const key = normalizeMonthKey(month);
  if (!key) return { written: false, reason: 'month' };
  const [year, monthNumber] = key.split('-').map(Number);
  // DAYS IN THE MONTH. `new Date(Y, M, 0)` is the last day of a 1-BASED month M, so
  // November (11) gives 30 — the day count and the `Day N` columns therefore agree.
  const dayCount = new Date(year, monthNumber, 0).getDate();
  const monthRecords = filterRecordsForMonth(records, key);

  // Only rows the screen would show: active workers, in roster order.
  const activeWorkers = (Array.isArray(workers) ? workers : [])
    .filter((worker) => worker && worker.active !== false && worker.status !== 'inactive');
  if (!activeWorkers.length) return { written: false, reason: 'empty' };

  const header = ['Worker ID', 'Worker Name', 'Department',
    ...Array.from({ length: dayCount }, (_, index) => `Day ${index + 1}`),
    TOTAL_LATE_LABEL, TOTAL_OT_LABEL];

  // ONE summary per worker, computed once. The body rows and the footer totals below both
  // read this list, so the file cannot hold a row figure and a day total that disagree.
  const summaries = activeWorkers.map((worker) => ({
    worker,
    summary: workerMonthSummary(worker, monthRecords, key),
  }));

  const body = summaries.map(({ worker, summary }) => {
    const department = monthRecords.find((record) => String(record.workerId) === String(worker.workerId) && record.department)?.department
      || worker.department || '';
    return [
      worker.workerId ?? '',
      worker.name || '',
      department,
      ...Array.from({ length: dayCount }, (_, index) => {
        const cell = summary.days[index + 1];
        // An empty string, not "N/A": a spreadsheet is summed and filtered, and a day with
        // no entry is absent DATA, not the word "absent".
        if (!cell || cell.kind === 'empty') return '';
        if (cell.kind === 'absent') return 'Absent';
        const parts = [];
        if (cell.inTime) parts.push(`In ${cell.inTime}`);
        if (cell.outTime) parts.push(`Out ${cell.outTime}`);
        if (cell.lateMinutes > 0) parts.push(`Late ${formatLateMinutes(cell.lateMinutes)}`);
        if (cell.otHours > 0) parts.push(`OT ${formatOtHours(cell.otHours)}`);
        return parts.join(' · ');
      }),
      summary.totalLate || '0m',
      summary.totalOt || '0h',
    ];
  });

  // Per-day totals at the foot, so the sheet carries its own summary the way the screen does.
  const dayTotals = Array.from({ length: dayCount }, (_, index) => {
    let late = 0;
    let ot = 0;
    summaries.forEach(({ summary }) => {
      const cell = summary.days[index + 1];
      if (cell && cell.kind === 'normal') { late += cell.lateMinutes; ot += cell.otHours; }
    });
    return cellTextForTotals(late, ot);
  });
  const grandLate = summaries.reduce((sum, entry) => sum + entry.summary.totalLateMinutes, 0);
  const grandOt = summaries.reduce((sum, entry) => sum + entry.summary.totalOtHours, 0);
  const footer = ['TOTAL', `${activeWorkers.length} workers`, '', ...dayTotals,
    formatLateMinutes(grandLate) || '0m', formatOtHours(grandOt) || '0h'];

  const sheetRows = [
    ['Smart Attendance — Monthly Attendance Matrix'],
    [monthTitle(key)],
    [],
    header,
    ...body,
    [],
    footer,
  ];

  const sheet = XLSX.utils.aoa_to_sheet(sheetRows);
  sheet['!cols'] = [
    { wch: 12 }, { wch: 22 }, { wch: 16 },
    ...Array.from({ length: dayCount }, () => ({ wch: 24 })),
    { wch: 12 }, { wch: 10 },
  ];
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 3 } },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, `Attendance ${key}`.slice(0, 31));
  XLSX.writeFile(workbook, `attendance-monthly-matrix-${key}.xlsx`);
  return { written: true, workers: activeWorkers.length, month: key };
}

/** The footer cell for a day: late minutes and OT hours, and nothing when both are zero. */
function cellTextForTotals(lateMinutes, otHours) {
  const parts = [];
  if (lateMinutes > 0) parts.push(`Late ${formatLateMinutes(lateMinutes)}`);
  if (otHours > 0) parts.push(`OT ${formatOtHours(otHours)}`);
  return parts.join(' · ');
}
