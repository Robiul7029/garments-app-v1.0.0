import React, { useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
import { useHourlyErpMirror } from '../hooks/useHourlyErpMirror';
import { ConfirmDialog } from '../components/erp/Primitives';
import HourlyTimesheet from '../components/HourlyTimesheet';
import { downloadCSV } from '../utils/csv';
import {
  aggregateDaily,
  groupDailyByEmployee,
  summariseDay,
} from '../config/productionAggregation';
import { SHIFT_HOURS } from '../config/workingHours';
import { hourLabel, effTone } from '../components/DailyEmployeeSheet';

/**
 * ROBIUL GARMENTS ERP — "Worker Production" report.
 *
 * WHAT THIS SCREEN IS
 * -------------------
 * The comprehensive daily report, per worker: one row per Employee + Process +
 * Style + Date, summed from the hourly entries that produced it (the same
 * `aggregateDaily` the Daily All-Employee sheet uses), grouped by employee so a
 * name is written once with every process they ran underneath it.
 *
 *   Employee            once per person, merged with a rowSpan, carrying the
 *                       day total and the day target
 *   Line                the line the work was booked to
 *   Order / Style       the order number and style, together
 *   Process Name        the operation
 *   Target/hr           the rate the row is measured against
 *   Daily Target (10h)  the hourly rate over a standard ten-hour day
 *   Hourly Breakdown    a column per shift hour, 08:00 → 18:00
 *   Total Produced      the day's pieces
 *   Efficiency %        output against the daily target
 *   Variance / Due      red when short, green when met or beaten
 *   Actions             Edit and Delete, one pair per row
 *
 * NO ENTRY FORM, NO PAGE TITLE
 * ----------------------------
 * The "New Worker Production Entry" form that used to sit at the top of this page
 * is gone: this page is a report. Entries are made in Hourly Production, which is
 * the single source of truth every view aggregates from. The page title and its
 * instruction subtext are gone too — the page's name is already shown inline beside
 * the ☰ button (Sidebar.jsx → pageTitle), so repeating it here was pure duplication.
 *
 * EDIT AND DELETE ACT ON THE HOURLY ENTRIES
 * -----------------------------------------
 * Both actions work on the hourly rows the report row was aggregated from. Edit
 * opens the Hourly Production form on those rows (the same component Hourly
 * Production renders, so there is no second editor to drift) and Save writes them
 * in place. Delete asks first, then removes the hourly rows and reconciles the ERP
 * mirror for the day, so the ERP dashboard stops counting deleted work.
 */
export default function WorkerProductionPage() {
  const { getData, deleteEntry } = useData();
  const { isAdmin } = useRole();

  const rows = getData('hourly-timesheet-rows');
  // Deleting from this report removes hourly entries, so the ERP mirror has to be
  // reconciled for the day too.
  const { mirrorRows } = useHourlyErpMirror();

  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  // The breakdown columns are wide; a supervisor checking totals often wants them
  // out of the way, so the grid can be collapsed to the summary figures.
  const [showBreakdown, setShowBreakdown] = useState(true);
  // The row the delete confirmation is asking about (null = no dialog).
  const [pendingDelete, setPendingDelete] = useState(null);
  // The Hourly Production form is opened through this handle, so its editing state
  // stays inside that component rather than being duplicated here.
  const entryApi = useRef(null);

  const dailyRows = useMemo(() => aggregateDaily(rows, date), [rows, date]);
  const groups = useMemo(() => groupDailyByEmployee(dailyRows), [dailyRows]);
  const summary = useMemo(() => summariseDay(rows, date), [rows, date]);

  /**
   * The hour columns to draw: the standard shift slots, plus any custom slot an
   * entry recorded (a written label like '18:30-19:30' from the "Others Time…"
   * box), appended after the clock hours.
   */
  const hourColumns = useMemo(() => {
    const extra = new Set();
    dailyRows.forEach((r) => {
      Object.keys(r.hours || {}).forEach((slot) => {
        if (!SHIFT_HOURS.includes(slot)) extra.add(slot);
      });
    });
    return [...SHIFT_HOURS, ...[...extra].sort()];
  }, [dailyRows]);

  const colCount = 10 + (showBreakdown ? hourColumns.length : 0) + (isAdmin ? 1 : 0);

  /** Edit a row: open the Hourly Production form on the entries behind it. */
  function editRow(row) {
    const entries = row.entries || [];
    if (entries.length === 0) return;
    // One aggregated row can cover several hourly entries; the form edits one stored
    // row at a time, so the first entry is the one opened — the rest stay listed.
    entryApi.current?.editRow?.(entries[0]);
  }

  /** YES — delete every hourly entry the row was aggregated from. */
  function confirmDeleteRow() {
    const row = pendingDelete;
    setPendingDelete(null);
    if (!row) return;
    const ids = new Set(row.entryIds || []);
    // The day's rows AFTER the deletes, computed from this render's list rather
    // than re-read from the store, whose state has not updated in this tick yet.
    const remaining = rows.filter((r) => !ids.has(r.id));
    (row.entryIds || []).forEach((id) => deleteEntry('hourly-timesheet-rows', id));
    void mirrorRows(date, remaining);
  }

  function download() {
    downloadCSV(
      `worker-production-${date}.csv`,
      dailyRows.map((r) => ({
        date: r.date,
        employee: r.employee,
        line: r.line,
        orderNo: r.order_no,
        style: r.style,
        process: r.process,
        targetPerHour: r.target,
        dailyTarget: r.dailyTarget,
        ...Object.fromEntries(hourColumns.map((h) => [h, r.hours?.[h] ?? ''])),
        totalOutput: r.output,
        defects: r.defects,
        good: r.good,
        efficiency: `${r.efficiency}%`,
        variance: r.variance,
        varianceLabel: r.varianceLabel,
      })),
      [
        { name: 'date', label: 'Date' },
        { name: 'employee', label: 'Employee' },
        { name: 'line', label: 'Line' },
        { name: 'orderNo', label: 'Order No' },
        { name: 'style', label: 'Style' },
        { name: 'process', label: 'Process' },
        { name: 'targetPerHour', label: 'Target/hr' },
        { name: 'dailyTarget', label: 'Daily Target (10h)' },
        ...hourColumns.map((h) => ({ name: h, label: hourLabel(h) })),
        { name: 'totalOutput', label: 'Total Produced' },
        { name: 'defects', label: 'Defects' },
        { name: 'good', label: 'Good' },
        { name: 'efficiency', label: 'Efficiency' },
        { name: 'variance', label: 'Variance' },
        { name: 'varianceLabel', label: 'Variance / Due' },
      ],
    );
  }

  return (
    <div className="module">
      {/* No page title and no subtext here: the page's name is already shown inline
          beside the ☰ button, so a second "Worker Production" heading plus a
          sentence about how to enter data was pure duplication and vertical space.
          The body starts with the working-day row and the report. */}
      {!isAdmin && (
        <div className="dp-view-only-row">
          <span className="badge badge-amber">View Only</span>
        </div>
      )}

      {/* ---- Working day + report actions ---- */}
      <div className="dp-headline-bar dp-headline-bar-top">
        <label className="form-field dp-headline-date">
          <span>Working Day</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>

        <div className="dp-headline-stats">
          <span className="dp-headline-stat"><strong>{summary.completedPieces.toLocaleString()}</strong> pcs</span>
          <span className="dp-headline-stat"><strong>{summary.defects.toLocaleString()}</strong> defects</span>
          <span className="dp-headline-stat"><strong>{summary.activeEmployees}</strong> employees</span>
          <span className="dp-headline-stat"><strong>{summary.activeProcesses}</strong> processes</span>
        </div>

        <div className="dp-headline-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowBreakdown((v) => !v)}
            aria-pressed={showBreakdown}
          >
            {showBreakdown ? 'Hide hourly breakdown' : 'Show hourly breakdown'}
          </button>
          <button type="button" className="btn btn-outline" onClick={download}>
            ⬇ Download Report
          </button>
        </div>
      </div>

      {/* ---- The daily all-employee report ---- */}
      <div className="table-wrap dp-daily-wrap" style={{ marginTop: 18 }}>
        <table className="dp-table dp-daily-sheet">
          <thead>
            <tr>
              <th className="dp-employee-col">Employee</th>
              <th>Line</th>
              <th>Order / Style</th>
              <th>Process Name</th>
              <th className="dp-num">Target/hr</th>
              <th className="dp-num">Daily Target (10h)</th>
              {showBreakdown && hourColumns.map((h) => (
                <th key={h} className="dp-hour-head">{hourLabel(h)}</th>
              ))}
              <th className="dp-num">Total Produced</th>
              <th className="dp-num">Efficiency %</th>
              <th className="dp-num">Variance / Due</th>
              {isAdmin && <th className="dp-actions-col">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && (
              <tr>
                <td colSpan={colCount} className="empty-row">
                  No worker production recorded for {date}. Entries appear here the moment an hourly row is saved.
                </td>
              </tr>
            )}
            {groups.map((group) => group.rows.map((row, i) => (
              <tr key={row.key} className={i === 0 ? 'dp-group-start' : 'dp-group-cont'}>
                {/* The name is written ONCE, with a rowSpan covering every process
                    this person ran, and carries their day total and day target. */}
                {i === 0 && (
                  <td rowSpan={group.rows.length} className="dp-employee-cell">
                    <span className="dp-employee-name">{group.employee}</span>
                    {group.rows.length > 1 && (
                      <span className="dp-employee-sub">{group.rows.length} processes</span>
                    )}
                    <span className="dp-employee-total">
                      {group.totals.output.toLocaleString()} pcs
                    </span>
                    <span className="dp-employee-sub">
                      Target {group.totals.target.toLocaleString()}
                    </span>
                  </td>
                )}
                <td>{row.line || '—'}</td>
                <td>
                  <span className="dp-order-cell">
                    {row.order_no || '—'}
                    {row.style ? <em className="dp-style-note">{row.style}</em> : null}
                  </span>
                </td>
                <td>{row.process}</td>
                <td className="mono-cell dp-num">{row.target || '—'}</td>
                <td className="mono-cell dp-num">{row.dailyTarget.toLocaleString()}</td>
                {showBreakdown && hourColumns.map((h) => {
                  const value = row.hours?.[h] || 0;
                  return (
                    <td
                      key={h}
                      className={`mono-cell dp-hour-cell${value > 0 ? ' has-value' : ''}`}
                      title={value > 0 ? `${hourLabel(h)}: ${value} pcs` : `${hourLabel(h)}: no output`}
                    >
                      {value > 0 ? value.toLocaleString() : '·'}
                    </td>
                  );
                })}
                <td className="mono-cell dp-num dp-strong">{row.output.toLocaleString()}</td>
                <td className="mono-cell dp-num">
                  <span className={`dp-eff-badge ${effTone(row.efficiency)}`}>{row.efficiency}%</span>
                </td>
                <td className={`mono-cell dp-num dp-variance dp-variance-${row.varianceTone}`}>
                  {row.varianceLabel}
                </td>
                {isAdmin && (
                  <td className="dp-actions-col">
                    <div className="hourly-row-actions">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        title="Edit this record"
                        aria-label={`Edit ${row.employee} — ${row.process}`}
                        onClick={() => editRow(row)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        title="Delete this record"
                        aria-label={`Delete ${row.employee} — ${row.process}`}
                        onClick={() => setPendingDelete(row)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            )))}
          </tbody>
          {dailyRows.length > 0 && (
            <tfoot>
              <tr className="dp-sheet-total">
                <td colSpan={5}>Day total</td>
                <td className="mono-cell dp-num">{summary.target.toLocaleString()}</td>
                {showBreakdown && hourColumns.map((h) => (
                  <td key={h} className="mono-cell dp-hour-cell">
                    {dailyRows.reduce((s, r) => s + (r.hours?.[h] || 0), 0).toLocaleString()}
                  </td>
                ))}
                <td className="mono-cell dp-num">{summary.completedPieces.toLocaleString()}</td>
                <td className="mono-cell dp-num">
                  <span className={`dp-eff-badge ${effTone(summary.achievement)}`}>{summary.achievement}%</span>
                </td>
                <td className={`mono-cell dp-num dp-variance dp-variance-${summary.completedPieces - summary.target >= 0 ? 'good' : 'bad'}`}>
                  {summary.completedPieces - summary.target >= 0
                    ? `+${(summary.completedPieces - summary.target).toLocaleString()} Achieved`
                    : `${Math.abs(summary.completedPieces - summary.target).toLocaleString()} Due`}
                </td>
                {isAdmin && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {dailyRows.length > 0 && (
        <p className="dp-table-foot-note">
          {showBreakdown
            ? `Hourly breakdown shown for ${hourColumns.length} shift hour${hourColumns.length === 1 ? '' : 's'} (08:00 → 18:00; the 13:00 lunch half-hour is excluded from the target).`
            : 'Hourly breakdown hidden — totals and variance only.'}
        </p>
      )}

      {/* ---- The Edit form ----
          The SAME Hourly Production component the Daily Production module hosts, so
          a correction is made in the one editor that owns the hourly rows. It is
          mounted closed: the row's Edit button opens it on that row through the
          handle published by `onReady`. */}
      {isAdmin && (
        <HourlyTimesheet
          onReady={(api) => { entryApi.current = api; }}
          hideHeaderActions
          formOnly
        />
      )}

      {/* ---- The delete confirmation ----
          Yes/No, English only. The row's hourly entries are deleted only on YES. */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Confirm Deletion"
        message="Are you sure you want to delete this production record? This action cannot be undone."
        confirmLabel="YES"
        cancelLabel="NO"
        danger
        onConfirm={confirmDeleteRow}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
