import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  isInMonth,
  subscribeToAttendance,
  subscribeToWorkers,
} from '../utils/attendance';
import AttendanceMatrixGrid, { bucketForStatus } from './AttendanceMatrixGrid';
import {
  downloadAttendanceMatrixWorkbook,
  formatLateMinutes,
  formatOtHours,
  monthTitle,
  TOTAL_LATE_LABEL,
  TOTAL_OT_LABEL,
  workerMonthSummary,
} from '../utils/attendanceExport';
import { runPrintJob } from '../utils/printPageSize';

/** The two total headings that fit a portrait sheet, where "Total Late" would wrap. */
const PORTRAIT_TOTAL_LATE = 'Late';

/**
 * Which orientation the print job is being laid out for.
 *
 * Read from the PRINT page media query, which is what the browser reports for the paper in
 * the print dialog: it is the only signal available to the page, and it changes when the
 * reader switches Portrait / Landscape in that dialog. Screen preview (no print media) falls
 * back to landscape, the wider sheet. Listening is attached while this screen is mounted, so
 * a switch in the dialog re-lays the sheet out before it is captured.
 */
function usePrintOrientation() {
  const [orientation, setOrientation] = useState('landscape');

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const query = window.matchMedia('print and (orientation: portrait)');
    const read = () => setOrientation(query.matches ? 'portrait' : 'landscape');
    read();
    if (query.addEventListener) query.addEventListener('change', read);
    else if (query.addListener) query.addListener(read);
    return () => {
      if (query.removeEventListener) query.removeEventListener('change', read);
      else if (query.removeListener) query.removeListener(read);
    };
  }, []);

  return orientation;
}

/** Short human description shown next to a record in the filtered list. */
function describeRecord(record) {
  const status = String(record?.status || '').toLowerCase();
  if (status === 'leave') return record?.reason || 'Approved leave';
  if (status === 'absent') return 'Marked absent';
  if (status === 'late') return 'Late arrival';
  return `In ${record?.inTime || 'N/A'} · Out ${record?.outTime || 'N/A'}`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Month portion of today as YYYY-MM, which is the format <input type="month"> needs. */
function currentMonth() {
  return today().slice(0, 7);
}

function emptyBuckets() {
  return { present: [], absent: [], leave: [], late: [] };
}

/**
 * Normalises whatever the attendance query returned into a flat array of records.
 * Tolerates a single object, an array, or a `{ items }` / `{ docs }` style envelope so a
 * shape change upstream can never crash the dashboard.
 */
function attendanceLogs(payload) {
  if (Array.isArray(payload)) return payload.filter(Boolean);
  if (payload && Array.isArray(payload.items)) return payload.items.filter(Boolean);
  if (payload && Array.isArray(payload.docs)) return payload.docs.filter(Boolean);
  if (payload && typeof payload === 'object') return [payload];
  return [];
}

const CATEGORY_TONES = [
  ['present', '\u{1F7E2} Present', 'att-card-green'],
  ['absent', '\u{1F534} Absent', 'att-card-red'],
  ['leave', '\u{1F7E1} Leave', 'att-card-amber'],
  ['late', '\u{1F7E0} Late / Other', 'att-card-orange'],
];

/**
 * Attendance Summary Dashboard — single source of truth for the PRESENT / ABSENT / LEAVE /
 * LATE cards and the Monthly Attendance Matrix below them.
 *
 * Every count comes from records actually saved in the Smart Attendance form (daily
 * attendance). Nothing is derived automatically: a day with no saved entry is not counted
 * and shows N/A in the grid.
 *
 * viewMode is 'all' | 'daily' | 'monthly'. 'all' is the default: no toggle is highlighted
 * and the whole current month is aggregated, so the cards and the matrix show full-month
 * data straight after page load. Clicking the active toggle returns to 'all'.
 *
 * Clicking a card filters the matrix (and the list) to that single status within the
 * currently selected period; clicking the same card again clears the filter.
 */
export default function AttendanceSummaryDashboard() {
  const [workers, setWorkers] = useState([]);
  const [records, setRecords] = useState([]);
  // 'all' = no toggle selected, so the full current month is shown.
  const [viewMode, setViewMode] = useState('all');
  const [date, setDate] = useState(today);
  const [month, setMonth] = useState(currentMonth);
  const [search, setSearch] = useState('');
  // null = no status filter, the full matrix is shown.
  const [statusFilter, setStatusFilter] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // LIVE, not a one-shot read.
  //
  // This used to fetch the roster and the attendance log with `getDoc`s on mount, so a
  // punch recorded on the floor only appeared here after a reload — and on a second
  // machine it never did. Both collections are now followed with `onSnapshot`, so the
  // summary recalculates the moment any device clocks somebody in or out. The two
  // listeners are detached together in the cleanup below, which is what prevents an
  // orphaned listener (and its reads) surviving a navigation away from this screen.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    const onError = (listenError) => {
      if (!active) return;
      setError(listenError?.message || 'Unable to load attendance data.');
      setLoading(false);
    };

    const offWorkers = subscribeToWorkers((rows) => {
      if (!active) return;
      // Defensive: a null/undefined payload must never reach the helpers below.
      setWorkers(Array.isArray(rows) ? rows : []);
      setLoading(false);
    }, onError);

    const offAttendance = subscribeToAttendance((rows) => {
      if (!active) return;
      setRecords(attendanceLogs(Array.isArray(rows) ? rows : []));
      setLoading(false);
    }, onError);

    return () => {
      active = false;
      try { offWorkers(); } catch { /* already detached */ }
      try { offAttendance(); } catch { /* already detached */ }
    };
  }, []);

  // Only registered, non-inactive workers are listed.
  const activeWorkers = useMemo(() => {
    const source = Array.isArray(workers) ? workers : [];
    return source.filter((worker) => worker && worker.active !== false && worker.status !== 'inactive');
  }, [workers]);

  // One pass over the records builds workerId -> rows. Without this index every bucket
  // below would rescan the whole collection per worker, which is what froze the UI.
  const recordsByWorker = useMemo(() => {
    const map = new Map();
    const source = Array.isArray(records) ? records : [];
    source.forEach((record) => {
      if (!record) return;
      const key = String(record.workerId);
      const existing = map.get(key);
      if (existing) existing.push(record);
      else map.set(key, [record]);
    });
    return map;
  }, [records]);

  // Normalised lowercase search term, computed once instead of per worker.
  const searchTerm = useMemo(() => String(search || '').trim().toLowerCase(), [search]);

  const matchesSearch = useCallback((worker) => {
    if (!searchTerm) return true;
    if (!worker) return false;
    return String(worker.workerId || '').toLowerCase().includes(searchTerm)
      || String(worker.name || '').toLowerCase().includes(searchTerm)
      || String(worker.department || '').toLowerCase().includes(searchTerm);
  }, [searchTerm]);

  // Workers that survive the search box, computed once for both bucket sets.
  const filteredWorkers = useMemo(
    () => activeWorkers.filter(matchesSearch),
    [activeWorkers, matchesSearch]
  );

  // Single day: one entry per saved record for that date, bucketed by the status the user
  // chose. No record means no entry at all — nobody is counted as Absent automatically.
  const dayBuckets = useMemo(() => {
    const buckets = emptyBuckets();
    filteredWorkers.forEach((worker) => {
      const rows = (recordsByWorker.get(String(worker.workerId)) || [])
        .filter((row) => row && String(row.date || '').slice(0, 10) === date);
      rows.forEach((row) => {
        const bucket = bucketForStatus(row.status);
        if (!bucket) return;
        buckets[bucket].push({
          ...worker,
          record: row,
          checkIn: row.inTime || 'N/A',
          department: row.department || worker.department || 'N/A',
          detail: describeRecord(row),
        });
      });
    });
    return buckets;
  }, [filteredWorkers, recordsByWorker, date]);

  // Monthly view: one bucket entry per saved record. No auto-absent — only days the user
  // actually saved in Smart Attendance appear anywhere.
  const monthBuckets = useMemo(() => {
    const [year, monthIndex] = String(month || '').split('-').map(Number);
    const buckets = emptyBuckets();
    filteredWorkers.forEach((worker) => {
      const rows = (recordsByWorker.get(String(worker.workerId)) || [])
        .filter((row) => row && isInMonth(row.date, year, monthIndex - 1));
      const base = {
        ...worker,
        department: worker.department || rows.find((row) => row.department)?.department || 'N/A',
      };
      rows.forEach((row) => {
        const bucket = bucketForStatus(row.status);
        if (!bucket) return;
        buckets[bucket].push({
          ...base,
          record: row,
          checkIn: `${row.date}`,
          department: row.department || base.department,
          detail: describeRecord(row),
        });
      });
    });
    return buckets;
  }, [filteredWorkers, recordsByWorker, month]);

  // Workers that survive the active status card. The filter is applied globally so the
  // upper list AND the lower matrix show the same people, and it is a worker-level filter
  // (a worker is kept when they have at least one matching record in the current scope).
  const statusFilteredWorkers = useMemo(() => {
    if (!statusFilter) return filteredWorkers;
    const [year, monthIndex] = viewMode === 'daily'
      ? String(date || '').split('-').map(Number)
      : String(month || '').split('-').map(Number);
    return filteredWorkers.filter((worker) => {
      const rows = recordsByWorker.get(String(worker.workerId)) || [];
      return rows.some((row) => {
        if (!row) return false;
        const inScope = viewMode === 'daily'
          ? String(row.date || '').slice(0, 10) === date
          : isInMonth(row.date, year, monthIndex - 1);
        return inScope && bucketForStatus(row.status) === statusFilter;
      });
    });
  }, [filteredWorkers, recordsByWorker, statusFilter, viewMode, date, month]);

  // Only one bucket set is ever read by the render, so a view switch cannot cascade.
  const buckets = viewMode === 'daily' ? dayBuckets : monthBuckets;
  const activeEntries = statusFilter ? buckets[statusFilter] || [] : [];
  const scopeLabel = viewMode === 'daily' ? date : month;

  // Toggling the active view returns to 'all' (full current month).
  const toggleView = useCallback((next) => {
    setViewMode((current) => (current === next ? 'all' : next));
  }, []);

  // Toggling the active card clears the status filter.
  const toggleFilter = useCallback((key) => {
    setStatusFilter((current) => (current === key ? null : key));
  }, []);

  const handleSearchChange = useCallback((event) => setSearch(event.target.value), []);
  const handleDateChange = useCallback((event) => setDate(event.target.value), []);
  const handleMonthChange = useCallback((event) => setMonth(event.target.value), []);

  // Layout of the printed sheet, following the print dialog's Portrait / Landscape choice.
  const printOrientation = usePrintOrientation();

  // A one-line confirmation under the header after a download, so a click that produces
  // a file in the Downloads folder never looks like a click that did nothing.
  const [note, setNote] = useState('');

  /** The month the exports cover: the picker's month, or the day's own month in day mode. */
  const exportMonth = viewMode === 'daily' ? String(date || '').slice(0, 7) : month;

  // Whole month, day 1..length, for the printed sheet below.
  const printDays = useMemo(() => {
    const [year, monthNumber] = String(exportMonth || '').split('-').map(Number);
    if (!year || !monthNumber) return [];
    const count = new Date(year, monthNumber, 0).getDate();
    return Array.from({ length: count }, (_, index) => index + 1);
  }, [exportMonth]);

  // PRINTABLE ROWS.
  //
  // The print sheet is the SAME matrix, on paper: every worker shown (so an active search
  // or card filter is respected — what is printed is what is on screen), the same day
  // cells, and the same Total Late / Total OT beside them. The figures come from
  // `workerMonthSummary`, the function the on-screen row reads, so the sheet and the
  // screen cannot disagree.
  const printRows = useMemo(() => statusFilteredWorkers.map((worker) => ({
    worker,
    summary: workerMonthSummary(worker, records, exportMonth),
    department: worker.department || 'N/A',
  })), [statusFilteredWorkers, records, exportMonth]);

  /** Download the whole month as .xlsx — days plus the two totals, with a totals row. */
  const handleExportExcel = useCallback(() => {
    const result = downloadAttendanceMatrixWorkbook({ workers: statusFilteredWorkers, records, month: exportMonth });
    setNote(result.written
      ? `Monthly attendance matrix downloaded for ${monthTitle(exportMonth)} (${result.workers} workers).`
      : 'Nothing to export for this month yet.');
  }, [statusFilteredWorkers, records, exportMonth]);

  /** Print / Save as PDF: the whole month, laid out for the orientation the dialog chose. */
  const handlePrint = useCallback(() => {
    runPrintJob({ bodyClass: 'print-att-matrix', scope: 'matrix' });
  }, []);

  return (
    <section className="att-dash">
      <div className="att-dash-head">
        <div className="att-dash-filters">
          <div className="attendance-detail-tabs">
            <button type="button" aria-pressed={viewMode === 'daily'} className={`attendance-tab ${viewMode === 'daily' ? ' active' : ''}`} onClick={() => toggleView('daily')}>Single Day</button>
            <button type="button" aria-pressed={viewMode === 'monthly'} className={`attendance-tab ${viewMode === 'monthly' ? ' active' : ''}`} onClick={() => toggleView('monthly')}>Monthly View</button>
          </div>
          {viewMode === 'daily' ? (
            <label className="form-field"><span>📅 Single Day</span><input type="date" value={date} onChange={handleDateChange} /></label>
          ) : (
            <label className="form-field"><span>🗓 Monthly View</span><input type="month" value={month} onChange={handleMonthChange} /></label>
          )}
          <label className="form-field att-search-field"><span>🔎 Search Worker</span><input type="search" value={search} placeholder="Name, ID or Department" onChange={handleSearchChange} /></label>
        </div>

        <div className="att-dash-cards">
          {CATEGORY_TONES.map(([key, label, tone]) => (
            <button key={key} type="button" className={`att-card ${tone} ${statusFilter === key ? 'active' : ''}`} onClick={() => toggleFilter(key)}>
              <span className="att-card-count">{(buckets[key] || []).length}</span>
              <span className="att-card-label">{label}</span>
            </button>
          ))}
        </div>
      </div>
      {statusFilter && (
        <div className="att-card-body">
          {loading && <p className="empty-row">Loading attendance…</p>}
          {!loading && error && <p className="auth-error">{error}</p>}
          {!loading && !error && (activeEntries.length === 0
            ? <p className="empty-row">No workers in this category for {scopeLabel}.</p>
            // Each row is keyed by status, worker, period and record id, so a re-sort or
            // a second record for the same day can never collide in React.
            : <ul className="att-list">{activeEntries.map((entry) => <li key={`${statusFilter}-${entry.workerId}-${entry.checkIn}-${entry.record?.id ?? ''}`} className="att-list-row"><span className="att-id">{entry.workerId}</span><span className="att-name">{entry.name}</span><span className="att-dept">{entry.department}</span><span className="att-time">{entry.checkIn}</span>{entry.detail && <span className="att-reason">{entry.detail}</span>}</li>)}</ul>)}
        </div>
      )}

      {/* The matrix sits directly under the global header controls (tabs, date/month
          picker, search) and follows the same month + search + card filter. */}

      {/* THE SHEET'S OWN TOOLBAR — directly above the table, spanning it.

          Print / PDF and Excel act on THIS sheet: the month in the picker and the rows on
          screen (search and card filter included), so what is printed or exported is the
          report the manager is looking at. Sitting immediately above the table — rather
          than up among the view tabs and summary cards — they read as the table's own
          actions, and their right-hand end lines up with the sheet's right edge.

          The month label on the left says which sheet these buttons act on. The buttons
          never print: the print stylesheet reveals only the report itself. */}
      <div className="att-sheet-toolbar">
        <span className="att-sheet-toolbar-label">
          Monthly Attendance Sheet · {monthTitle(exportMonth) || exportMonth}
        </span>
        <div className="att-export-actions">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handlePrint}
            disabled={loading || Boolean(error)}
            title="Print the monthly attendance sheet, or save it as PDF"
          >
            🖨 Print / PDF
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleExportExcel}
            disabled={loading || Boolean(error) || printRows.length === 0}
            title="Download the monthly attendance sheet as an .xlsx file"
          >
            ⬇ Excel
          </button>
        </div>
      </div>

      {note && (
        <p className="att-export-note" role="status">{note}</p>
      )}
      <AttendanceMatrixGrid
        workers={statusFilteredWorkers}
        records={records}
        month={month}
        date={viewMode === 'daily' ? date : null}
        search={search}
        statusFilter={statusFilter}
        loading={loading}
        error={error}
      />

      {/* ============================ THE PRINTED SHEET ============================
          Hidden on screen and revealed ONLY by the print stylesheet, which hides
          everything else on the page — so a print job can never capture the app shell,
          the tabs, the cards or the export buttons.

          It is a full copy of the month rather than "print the grid as it scrolls": a
          screen table inside a scroll box prints only the part that happens to be
          visible, and the frozen name column would be drawn over the day cells. This is
          the whole report — every worker, every day, and the two summary columns — laid
          out for whichever orientation the print dialog is set to. */}
      <section className="att-matrix-print-sheet" aria-hidden="true">
        <h1 className="att-matrix-print-title">Monthly Attendance Sheet</h1>
        <p className="att-matrix-print-meta">
          {monthTitle(exportMonth) || exportMonth} · {printRows.length} worker{printRows.length === 1 ? '' : 's'}
          {statusFilter ? ` · filtered: ${statusFilter}` : ''}
          {printOrientation === 'portrait' ? ' · Portrait' : printOrientation === 'landscape' ? ' · Landscape' : ''}
        </p>
        <table className={`att-matrix-print-table att-print-${printOrientation}`}>
          <thead>
            <tr>
              <th className="att-print-name">Name / Emp ID</th>
              {printDays.map((day) => (
                <th key={day}>{day}</th>
              ))}
              {/* The heading changes with the sheet: the full words on landscape, short
                  ones on the narrower portrait page (see `.att-print-full/-short`). */}
              <th className="att-print-total">
                <span className="att-print-full">{TOTAL_LATE_LABEL}</span>
                <span className="att-print-short" title={TOTAL_LATE_LABEL}>{PORTRAIT_TOTAL_LATE}</span>
              </th>
              <th className="att-print-total">
                <span className="att-print-full">{TOTAL_OT_LABEL}</span>
                <span className="att-print-short" title={TOTAL_OT_LABEL}>{TOTAL_OT_LABEL}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {printRows.map(({ worker, summary, department }) => (
              <tr key={worker.workerId}>
                <th className="att-print-name">
                  {worker.name}
                  <span className="att-print-id">{worker.workerId}</span>
                </th>
                {printDays.map((day) => {
                  const cell = summary.days[day];
                  return (
                    <td key={day}>
                      {!cell || cell.kind === 'empty' ? '' : cell.kind === 'absent' ? (
                        <span className="att-print-absent">Absent</span>
                      ) : (
                        <>
                          <span className="att-print-dept">{cell.department || department}</span>
                          <span className="att-print-time">{cell.inTime || 'N/A'}–{cell.outTime || 'N/A'}</span>
                          {cell.lateMinutes > 0 && <span className="att-print-late">Late {formatLateMinutes(cell.lateMinutes)}</span>}
                          {cell.otHours > 0 && <span className="att-print-ot">OT {formatOtHours(cell.otHours)}</span>}
                        </>
                      )}
                    </td>
                  );
                })}
                <td className="att-print-total">{summary.totalLate || '—'}</td>
                <td className="att-print-total">{summary.totalOt || '—'}</td>
              </tr>
            ))}
            {printRows.length === 0 && (
              <tr><td colSpan={printDays.length + 3} className="att-print-empty">No workers to print.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </section>
  );
}
