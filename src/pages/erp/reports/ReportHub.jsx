import { useMemo, useState } from 'react';
import { LoadingState, ErrorState, EmptyState, StatCard, Notice } from '../../../components/erp/Primitives';
import { BarChartCard, formatNumber } from '../../../components/erp/Charts';
import { downloadCSV } from '../../../utils/csv';
import { toNumber, toDateKey, summariseProductionDay, summariseEndLineQc } from '../../../utils/erpCalculations';
import { useErpSources, useErpOverview, useToday } from '../../../components/erp/useErpOverview';
import { filterRowsByDateRange } from '../../../config/reportDateRange';
import { runPrintJob } from '../../../utils/printPageSize';
import EmailReportModal from './EmailReportModal';
import AttendanceReport from '../../AttendanceReport';
import './ReportHub.css';

/**
 * ROBIUL GARMENTS ERP — Reports hub.
 *
 * Five reports over the live data — Production, Quality, Orders, Stock and the
 * Attendance Report (moved here from the Attendance sub-menu). The first four are
 * roll-ups that can be read on screen and exported as CSV; the attendance tab
 * renders the full report screen (date range, worker summary, printable register).
 *
 * Every figure is computed by the same helpers the dashboards use, so a number
 * exported here matches the number on the screen it came from. A report that
 * disagreed with the dashboard beside it would be worse than no report, because
 * someone would have to decide which one to believe.
 *
 * The roll-ups are grouped by DAY, not by line or hour: this is the sheet a
 * manager carries into a morning meeting, and "how did we do on Tuesday" is the
 * question it has to answer.
 *
 * The production and quality reports can be narrowed to a date range; order rows
 * can be narrowed by due date. Stock is a current position, so it is not date-filtered.
 */

// The company name used across the app (Header and the attendance register both use it), so
// the emailed report is branded the same as the sheets printed from this installation.
const FACTORY_NAME = 'ART BOUTIQUE SRL';

const ATTENDANCE_KEY = 'attendance';
const REPORTS = [
  { key: 'production', label: 'Production', icon: '🏭' },
  { key: 'quality', label: 'Quality', icon: '🔍' },
  { key: 'orders', label: 'Orders', icon: '📑' },
  { key: 'stock', label: 'Stock', icon: '🏬' },
  // Attendance Report moved here from the Attendance sub-menu. It is one of the
  // Reports now, so it sits in the same tab bar rather than behind a second
  // sidebar entry — the Reports entry in the drawer stays a single destination.
  { key: ATTENDANCE_KEY, label: 'Attendance Report', icon: '📊' },
];

export default function ReportHub({ initialReport = 'report-hub' } = {}) {
  const today = useToday();
  const { loading, error } = useErpSources();

  // The Attendance Report is a TAB of this screen, not a report built from the ERP
  // sources. Rendering it must not wait on those sources: gated behind them it
  // stayed on "Loading reports…" forever whenever the ERP data never settled, which
  // is exactly the screen the Reports menu entry has to open reliably.
  if (initialReport === ATTENDANCE_KEY) return <AttendanceReport />;

  if (loading) return <LoadingState label="Loading reports…" rows={4} />;
  if (error) return <ErrorState message={error} />;

  // `initialReport` opens the hub on a named tab: the old /reports/attendance-report
  // bookmark lands on the Attendance Report tab rather than on Production.
  return <ReportHubBody today={today} initialReport={initialReport} />;
}

/**
 * Split from the gate above so the data hook only runs once loading has settled.
 * The hook itself is not conditional — React would reject that — and the gate
 * means the reports never render against a half-filled cache.
 */
function ReportHubBody({ today, initialReport = 'production' }) {
  const data = useErpOverview(today);
  // An unknown or missing tab key falls back to Production, so a stale bookmark
  // never lands on an empty panel.
  const [report, setReport] = useState(
    REPORTS.some((r) => r.key === initialReport) ? initialReport : 'production',
  );
  const [note, setNote] = useState(null);
  // The email preview dialog: opened by "Send Email", closed without sending from it.
  const [emailOpen, setEmailOpen] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  /** Production rolled up per day, newest first. */
  const productionRows = useMemo(() => {
    const byDay = {};
    data.allProduction.forEach((row) => {
      const day = toDateKey(row.date);
      if (!day) return;
      (byDay[day] = byDay[day] || []).push(row);
    });
    return Object.entries(byDay).map(([date, rows]) => {
      const s = summariseProductionDay(rows);
      return {
        date,
        target: s.target,
        actual: s.actual,
        achievement: s.achievement,
        efficiency: s.efficiency,
        rework: s.rework,
        reject: s.reject,
        downtimeMin: s.downtimeMin,
      };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [data.allProduction]);

  /** Quality rolled up per day, newest first. */
  const qualityRows = useMemo(() => {
    const byDay = {};
    data.qcRows.forEach((row) => {
      const day = toDateKey(row.date);
      if (!day) return;
      (byDay[day] = byDay[day] || []).push(row);
    });
    return Object.entries(byDay).map(([date, rows]) => {
      const s = summariseEndLineQc(rows);
      return {
        date,
        checked: s.checkedQty,
        passed: s.passedQty,
        failed: s.failedQty,
        rework: s.reworkQty,
        reject: s.rejectQty,
        dhu: s.dhu,
        rejectPct: s.rejectPct,
      };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [data.qcRows]);

  /** The order pipeline, as exported: one row per PO. */
  const orderRows = useMemo(
    () => data.orderRows.map((r) => ({
      poNo: r.poNo,
      buyer: r.buyer,
      due: r.due ? toDateKey(r.due) : '',
      daysLeft: r.daysLeft === null ? '' : r.daysLeft,
      totalQty: r.total,
      shippedQty: r.shipped,
      balanceQty: Math.max(0, r.total - r.shipped),
      progress: r.progress,
      status: r.status,
    })),
    [data.orderRows]
  );

  const definitions = {
    production: {
      rows: productionRows,
      icon: '🏭',
      description: 'Daily target, actual, achievement and efficiency.',
      columns: [
        { name: 'date', label: 'Date' },
        { name: 'target', label: 'Target' },
        { name: 'actual', label: 'Actual' },
        { name: 'achievement', label: 'Achievement %' },
        { name: 'efficiency', label: 'Efficiency %' },
        { name: 'rework', label: 'Rework' },
        { name: 'reject', label: 'Reject' },
        { name: 'downtimeMin', label: 'Downtime (min)' },
      ],
      stats: [
        ['Days recorded', formatNumber(productionRows.length)],
        ['Total produced', formatNumber(productionRows.reduce((s, r) => s + r.actual, 0))],
        ['Avg achievement', productionRows.length
          ? `${(productionRows.reduce((s, r) => s + r.achievement, 0) / productionRows.length).toFixed(1)}%`
          : '—'],
      ],
      chart: {
        title: 'Actual produced per day',
        data: [...productionRows].reverse().slice(-10).map((r) => ({
          id: r.date, label: r.date.slice(5), actual: r.actual, target: r.target,
        })),
        series: [
          { key: 'target', label: 'Target', color: '#94a3b8' },
          { key: 'actual', label: 'Actual', color: '#38bdf8' },
        ],
      },
      empty: ['No production recorded', 'Daily totals appear once supervisors enter hourly output.'],
    },
    quality: {
      rows: qualityRows,
      icon: '🔍',
      description: 'Daily pieces checked, passed, reworked and rejected.',
      columns: [
        { name: 'date', label: 'Date' },
        { name: 'checked', label: 'Checked' },
        { name: 'passed', label: 'Passed' },
        { name: 'failed', label: 'Failed' },
        { name: 'rework', label: 'Rework' },
        { name: 'reject', label: 'Reject' },
        { name: 'dhu', label: 'DHU' },
        { name: 'rejectPct', label: 'Reject %' },
      ],
      stats: [
        ['Days recorded', formatNumber(qualityRows.length)],
        ['Total checked', formatNumber(qualityRows.reduce((s, r) => s + r.checked, 0))],
        ['Avg DHU', qualityRows.length
          ? (qualityRows.reduce((s, r) => s + r.dhu, 0) / qualityRows.length).toFixed(2)
          : '—'],
      ],
      chart: {
        title: 'Rejects per day',
        data: [...qualityRows].reverse().slice(-10).map((r) => ({
          id: r.date, label: r.date.slice(5), reject: r.reject, rework: r.rework,
        })),
        series: [
          { key: 'rework', label: 'Rework', color: '#f59e0b' },
          { key: 'reject', label: 'Reject', color: '#f87171' },
        ],
      },
      empty: ['No end-line QC recorded', 'Roll-ups appear once inspection results are entered.'],
    },
    orders: {
      rows: orderRows,
      icon: '📑',
      description: 'Every purchase order with its shipping progress.',
      columns: [
        { name: 'poNo', label: 'PO' },
        { name: 'buyer', label: 'Buyer' },
        { name: 'due', label: 'Due' },
        { name: 'daysLeft', label: 'Days left' },
        { name: 'totalQty', label: 'Order qty' },
        { name: 'shippedQty', label: 'Shipped qty' },
        { name: 'balanceQty', label: 'Balance' },
        { name: 'progress', label: 'Progress %' },
        { name: 'status', label: 'Status' },
      ],
      stats: [
        ['Purchase orders', formatNumber(orderRows.length)],
        ['Total quantity', formatNumber(orderRows.reduce((s, r) => s + r.totalQty, 0))],
        ['Overdue', formatNumber(orderRows.filter((r) => typeof r.daysLeft === 'number' && r.daysLeft < 0).length)],
      ],
      chart: null,
      empty: ['No purchase orders', 'Orders appear once merchandising raises a PO.'],
    },
    stock: {
      rows: data.stock.byItem,
      icon: '🏬',
      description: 'Item balances derived from the movement ledger.',
      columns: [
        { name: 'label', label: 'Item' },
        { name: 'value', label: 'On hand' },
        { name: 'unit', label: 'Unit' },
        { name: 'minQty', label: 'Minimum' },
        { name: 'maxQty', label: 'Maximum' },
        { name: 'value_currency', label: 'Value' },
        { name: 'level', label: 'Level' },
      ],
      stats: [
        ['Items', formatNumber(data.stock.byItem.length)],
        ['Units on hand', formatNumber(data.stock.totalQty)],
        ['Below minimum', formatNumber(data.stock.low.length)],
      ],
      chart: null,
      empty: ['No stock movements', 'Stock appears with the first goods receipt or issue.'],
    },
  };

  const active = definitions[report] || definitions.production;
  const supportsDateRange = report === 'production' || report === 'quality' || report === 'orders';
  const rangeError = Boolean(fromDate && toDate && fromDate > toDate);
  const reportRows = useMemo(() => {
    if (!supportsDateRange) return active.rows;
    const dateField = report === 'orders' ? 'due' : 'date';
    return filterRowsByDateRange(active.rows, { from: fromDate, to: toDate, field: dateField });
  }, [active.rows, supportsDateRange, rangeError, report, fromDate, toDate]);

  const reportStats = useMemo(() => {
    if (report === 'production') {
      return [
        ['Days recorded', formatNumber(reportRows.length)],
        ['Total produced', formatNumber(reportRows.reduce((sum, row) => sum + row.actual, 0))],
        ['Avg achievement', reportRows.length
          ? `${(reportRows.reduce((sum, row) => sum + row.achievement, 0) / reportRows.length).toFixed(1)}%`
          : '—'],
      ];
    }
    if (report === 'quality') {
      return [
        ['Days recorded', formatNumber(reportRows.length)],
        ['Total checked', formatNumber(reportRows.reduce((sum, row) => sum + row.checked, 0))],
        ['Avg DHU', reportRows.length
          ? (reportRows.reduce((sum, row) => sum + row.dhu, 0) / reportRows.length).toFixed(2)
          : '—'],
      ];
    }
    if (report === 'orders') {
      return [
        ['Purchase orders', formatNumber(reportRows.length)],
        ['Total quantity', formatNumber(reportRows.reduce((sum, row) => sum + row.totalQty, 0))],
        ['Overdue', formatNumber(reportRows.filter((row) => typeof row.daysLeft === 'number' && row.daysLeft < 0).length)],
      ];
    }
    return active.stats;
  }, [active.stats, report, reportRows]);

  const reportChart = useMemo(() => {
    if (!active.chart) return null;
    const chartRows = [...reportRows].reverse().slice(-10);
    return {
      ...active.chart,
      data: chartRows.map((row) => report === 'production'
        ? { id: row.date, label: row.date.slice(5), actual: row.actual, target: row.target }
        : { id: row.date, label: row.date.slice(5), reject: row.reject, rework: row.rework }),
    };
  }, [active.chart, report, reportRows]);

  // Attendance Report is a whole screen of its own (date range, worker summary,
  // printable register). It renders as the fifth panel of this report screen, so the
  // Reports drawer entry stays one destination. The CSV button and the roll-up
  // tables below belong to the other four reports.
  const attendanceTab = report === ATTENDANCE_KEY;

  function onExport() {
    if (attendanceTab || reportRows.length === 0 || rangeError) {
      setNote({ kind: 'error', message: 'There is nothing to export for this report yet.' });
      return;
    }
    downloadCSV(`erp-${report}-${fromDate || 'all'}-to-${toDate || 'all'}.csv`, reportRows, active.columns);
    setNote({ kind: 'success', message: `Exported ${reportRows.length} rows to CSV.` });
  }

  return (
    <>
      <header className="erp-page-header">
        <div>
          <h1 className="erp-page-title">📄 Reports</h1>
          <p className="erp-page-description">
            {attendanceTab
              ? 'Daily logs, worker summaries and the printable attendance register.'
              : active.description}
          </p>
        </div>
        {!attendanceTab && (
          <div className="erp-page-actions">
            {/* Opens the preview first: the report is read and confirmed before anything
                is dispatched. The modal sends through the same pipeline as the daily report. */}
            <button className="btn btn-outline" onClick={() => setEmailOpen(true)}>
              ✉️ Send Email
            </button>
            {/* The roll-up tables run to nine columns, so they are printed LANDSCAPE. The
                page size is applied for this one job only, never left in the stylesheet. */}
            <button
              className="btn btn-outline"
              onClick={() => runPrintJob({ bodyClass: 'print-landscape', scope: 'bulk' })}
            >
              Print report
            </button>
            <button className="btn btn-primary" onClick={onExport} disabled={reportRows.length === 0 || rangeError}>
              ⬇ Export CSV
            </button>
          </div>
        )}
      </header>

      {note && <Notice kind={note.kind} onDismiss={() => setNote(null)}>{note.message}</Notice>}

      <div className="erp-filter-bar">
        <div className="erp-segmented" role="tablist" aria-label="Report">
          {REPORTS.map((r) => (
            <button
              key={r.key}
              role="tab"
              aria-selected={report === r.key}
              className={`erp-segment${report === r.key ? ' active' : ''}`}
              onClick={() => { setReport(r.key); setNote(null); }}
            >
              <span aria-hidden="true">{r.icon}</span> {r.label}
            </button>
          ))}
        </div>
      </div>

      {emailOpen && (
        <EmailReportModal
          overview={data}
          factoryName={FACTORY_NAME}
          onClose={() => setEmailOpen(false)}
        />
      )}

      {attendanceTab && <AttendanceReport />}

      {!attendanceTab && (
        <>
      {supportsDateRange && (
        <div className="erp-filter-bar report-date-range">
          <label className="form-field">
            <span>{report === 'orders' ? 'Due date from' : 'Date from'}</span>
            <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          </label>
          <label className="form-field">
            <span>{report === 'orders' ? 'Due date to' : 'Date to'}</span>
            <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </label>
          {(fromDate || toDate) && (
            <button className="btn btn-outline btn-sm" onClick={() => { setFromDate(''); setToDate(''); }}>
              Clear dates
            </button>
          )}
          <span className="report-range-note">Filters the records currently loaded by the ERP.</span>
        </div>
      )}
      {rangeError && <Notice kind="error">The start date must be on or before the end date.</Notice>}
      <div className="erp-stat-grid">
        {reportStats.map(([label, value]) => (
          <StatCard key={label} label={label} value={value} />
        ))}
      </div>

      {reportChart && reportChart.data.length > 0 && (
        <BarChartCard
          title={reportChart.title}
          icon={active.icon}
          data={reportChart.data}
          series={reportChart.series}
        />
      )}

      <section className="erp-panel">
        <h2 className="erp-panel-title">
          {active.icon} {REPORTS.find((r) => r.key === report).label} detail
          <span className="erp-panel-sub">{formatNumber(reportRows.length)} rows</span>
        </h2>

        {reportRows.length === 0 ? (
          <EmptyState icon={active.icon} title={active.empty[0]} message={active.empty[1]} />
        ) : (
          <>
            <div className="erp-table-wrap">
              <table className="erp-table erp-table-compact">
                <thead>
                  <tr>
                    {active.columns.map((c) => <th key={c.name}>{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {reportRows.map((row, i) => (
                    <tr key={row.id ?? row.date ?? row.poNo ?? i}>
                      {active.columns.map((c) => (
                        <td key={c.name} className="erp-mono">{cell(row[c.name])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
        </>
      )}
    </>
  );
}

/** One table cell. Numbers are grouped; empties are a dash, never "undefined". */
function cell(value) {
  if (value === '' || value === null || value === undefined) return '—';
  if (typeof value === 'number') return toNumber(value).toLocaleString();
  return String(value);
}
