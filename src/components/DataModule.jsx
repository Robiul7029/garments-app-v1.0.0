import React, { useEffect, useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
import { downloadCSV } from '../utils/csv';
import { targetForProcess, dueLabel } from '../utils/calc';
import FieldInput from './FieldInput';
import AttendanceView from './AttendanceView';
import SmartAttendance from '../pages/SmartAttendance';
import AttendanceExport from '../pages/AttendanceExport';
import LateAttendance from '../pages/LateAttendance';
import LeaveAttendance from '../pages/LeaveAttendance';
import AttendanceReport from '../pages/AttendanceReport';
// The Daily Production & Quality email report — one screen that reads every
// module and emails the day's summary (now, or automatically at a set time).
import DailyReportMailer from '../pages/DailyReportMailer';
// The Quality Management module (dashboard, inspections, defect library, rework,
// reports). Routed through the ERP-quality entry below, which keeps one module
// screen instead of a second, parallel Quality Control list.
import QualityControl from '../pages/erp/quality/QualityControl';
import EmployeeTargetChart from './EmployeeTargetChart';
import LineStatusView from './LineStatusView';
import HourlyTimesheet from './HourlyTimesheet';
import FinishingProductionPage from './FinishingProductionPage';
import FinishingPlanView from './FinishingPlanView';
import DailyProductionTabs from './DailyProductionTabs';
import OperatorPerformance from '../pages/erp/production/OperatorPerformance';
import DailyProductionEntry from '../pages/DailyProductionEntry';
import WorkerProductionPage from '../pages/WorkerProductionPage';
import LineProductionPage from './LineProductionPage';
import OrderInputPage from '../pages/OrderInputPage';
import ProcessUploadPage from '../pages/ProcessUploadPage';
import OrderManagementTabs from '../pages/OrderManagementTabs';
import ManpowerManagementTabs from '../pages/ManpowerManagementTabs';
import LineInputTabs from '../pages/erp/lineInput/LineInputTabs';
import InventoryStock from '../pages/erp/inventory/InventoryStock';
import ReportHub from '../pages/erp/reports/ReportHub';
import AlertCenter from '../pages/erp/alerts/AlertCenter';
import CuttingTabs from '../pages/erp/cutting/CuttingTabs';
import CuttingPlanView from './CuttingPlanView';
import AuditLogScreen from '../pages/erp/audit/AuditLogScreen';
import TnaCalendarPage from '../pages/TnaCalendarPage';
import AttendanceTabs from '../pages/AttendanceTabs';
import LineDeploymentPage from '../pages/LineDeploymentPage';
import { ProductionReportView, CuttingReportView, FinishingReportView } from './ReportViews';
import { SHORTFALL_REASONS } from '../config/menuConfig';
import { resolveCheckRow } from '../config/qualityCheckLink';
import { QC_COLLECTION } from '../config/hourlyEntryMode';
import AttendanceSummaryDashboard from './AttendanceSummaryDashboard';
import WashingPlanTabs from './WashingPlanTabs';

const MONTHLY_TARGET = 10000;

export default function DataModule({ category, item, parentItem }) {
  const { getData, addEntry, updateEntry, deleteEntry } = useData();
  const { isAdmin } = useRole();
  const [showForm, setShowForm] = useState(false);
  const [formValues, setFormValues] = useState({});
  const [editingId, setEditingId] = useState(null);

  // A notification can deep-link here asking for read-only. The flag is consumed on the
  // first render so a normal visit to the same page is unaffected.
  const [openedReadOnly, setOpenedReadOnly] = useState(() => {
    const forced = sessionStorage.getItem('viewOnlyTarget') === '1';
    if (forced) sessionStorage.removeItem('viewOnlyTarget');
    return forced;
  });
  const readOnly = openedReadOnly || !isAdmin;

  // ---- route to specialized views ----
// The old /attendance/attendance-report bookmark (and the /reports/attendance-report
// path, kept routable) opens the Reports screen on its Attendance Report tab. The
// report itself is a tab inside ReportHub now, so there is one implementation.
if (!item) return null;
// Washing is one workflow with five in-page sections. Keep the legacy menu
// destinations routable, but send them to the matching tab in the unified page.
if (item.variant === 'washing-plan-tabs') {
  return <WashingPlanTabs initialTab={item.key} readOnly={openedReadOnly} />;
}
// The attendance screens are matched by their key first, not by the variant: `late` and
// `attendance-leave` carry `variant: 'table'` in the config (they describe the shape of a
// row, not the screen), so a variant-first check rendered the plain generic table and the
// dedicated Late / Leave pages were unreachable even though the route existed.
// Daily Production is now the 3-tab aggregated view (Daily All-Employee sheet,
// Monthly matrix, Overall Summary) plus an Hourly Entry tab that hosts the same
// Hourly Production form — so the screen is a set of views of the hourly rows
// rather than a second place to type the same day in.
if (item.key === 'daily-production' || item.variant === 'daily-production-tabs') return <DailyProductionTabs />;
// Worker Production is its own entry screen: a supervisor picks the employee and
// operation, the target is derived from the uploaded sheet's SMV, and only the
// actual output and defects are typed. It writes to `daily-production`, so a
// worker entry appears in the Daily Production summary immediately.
if (item.key === 'worker-production') return <WorkerProductionPage category={category} item={item} />;
// Line Production: the day's line-by-line output, with Edit / Delete per row. A line
// nobody submitted a Total Line Output entry for is filled in from the day's employee
// entries, so the table is never empty while the floor recorded work.
if (item.variant === 'line-production' || item.key === 'line-production') {
  return <LineProductionPage />;
}
// The sidebar's nested "Daily Production Entry" link lands here: the same
// three-section Hourly Production Tracking form, rendered as a full page
// rather than a modal, so every hour box is directly tabbable.
if (item.variant === 'daily-production-entry') {
  return <DailyProductionEntry category={category} item={item} parentItem={parentItem} />;
}
// Cutting Plan opens the plan table, and carries the links into the cutting
// book (Cutting Entry / Cutting Report) from inside the page rather than as a
// sidebar sub-button. Both links point at the SAME tabbed screen at
// /erp/cutting, so the plan and the book cannot disagree. Every other route
// into the plan table (the old nested child, a bookmark) gets the same page.
// See CuttingPlanView.jsx.
if (item.key === 'cutting-plan' && !item.planTable) {
  return <CuttingTabs />;
}
// Order Management and TNA Management screens. Each is routed here by its own
// variant, the same way every other bespoke screen in this file is, so the
// sidebar entry and the screen stay in step through menuConfig alone.
// Order Management is ONE screen with a tab bar, so its sidebar entry routes
// here rather than to an accordion of three separate pages. The individual
// `order-input` / `process-upload` branches below are kept so a bookmark or a
// notification deep-link to one of the old URLs still opens the right screen
// instead of falling through to the catch-all.
if (item.variant === 'order-management-tabs') return <OrderManagementTabs />;
if (item.variant === 'order-input') return <OrderInputPage category={category} item={item} />;
if (item.variant === 'process-upload') return <ProcessUploadPage category={category} item={item} />;
if (item.variant === 'tna-calendar') return <TnaCalendarPage category={category} item={item} />;
// Manpower Management is ONE screen with a tab bar (Line Deployment /
// Absenteeism), so its sidebar entry routes here rather than to an accordion of
// two separate pages. The individual `line-deployment` / `manpower-absent`
// branches below are kept so a bookmark or a notification deep-link to one of
// the old URLs still opens the right screen instead of falling through to the
// catch-all.
if (item.variant === 'manpower-management-tabs'
  || item.key === 'manpower-deployment'
  || item.key === 'manpower-management') {
  return <ManpowerManagementTabs />;
}
// The employee directory — a name in, a generated Employee ID out. Every other
// employee dropdown in the app selects from the list it maintains.
if (item.variant === 'line-deployment') return <LineDeploymentPage category={category} item={item} />;
// ATTENDANCE — ONE screen with a horizontal tab bar (Daily Attendance, Present / Absent,
// Late, Leave, Monthly Attendance Export). The five sidebar sub-entries are tabs now, so
// switching between them is a click on the page instead of reopening the drawer. Every old
// /attendance/<key> path still resolves here, so a bookmark opens the same screen.
if (item.variant === 'attendance-tabs' || category?.key === 'attendance') {
  return <AttendanceTabs initialTab={item.key} />;
}
// The Attendance Report is a REPORT, so it hangs off the Reports section (see
// menuConfig.js) rather than off Attendance. It is its own screen, opened by its
// own Reports sub-entry; a bookmark to the old /attendance/attendance-report URL
// still reaches it here.
if (item.key === 'attendance-report') return <AttendanceReport />;
// The daily emailed report is its own screen: it aggregates every module, so it
// belongs to no single category. Reachable from Reports and by variant, so a
// bookmark to either path lands here.
if (item.variant === 'daily-report-mailer' || item.key === 'daily-production-report') {
  return <DailyReportMailer />;
}
if (item.key === 'daily-attendance') return <SmartAttendance />;
  if (item.key === 'late') return <LateAttendance />;
  if (item.key === 'attendance-leave') return <LeaveAttendance />;
  if (item.variant === 'attendance') return <AttendanceView category={category} item={item} />;
  if (item.variant === 'attendance-export') return <AttendanceExport />;
  // QUALITY MANAGEMENT — one screen, reached from every door.
  //
  // The Sewing Department's "Quality Control" item, the Quality Control group's
  // "QC Check" / "Defect Tracking" items and /erp/quality all open the SAME
  // module (whose own tab bar reaches the inline / end-line / final inspections,
  // the defect library, rework, reports and settings). The old four-column QC
  // table is no longer a destination: it is the legacy `quality-control`
  // collection, which the module still READS, so no record is lost.
  if (item.variant === 'quality-management' || category?.key === 'qc') return <QualityControl />;
  // The Reports group's "Quality Reports" entry opens the SAME Quality Control
  // screen on its reports view. The reports are a tab of that module (they read
  // its live rows), so this is a door to it, not a second implementation.
  if (item.variant === 'quality-reports') return <QualityControl initialTab="reports" />;
  // A bookmark to the old variant still resolves to the module rather than a
  // blank page — the variant is kept only as a compatibility alias.
  if (item.variant === 'quality-control') return <QualityControl />;
  // FINISHING → QUALITY CHECK. The Finishing Department's Quality Check screen is
  // the SAME QC Product Check the Quality Control page records: the old generic
  // table form is replaced by that one entry form (opened from "+ Add Entry"), and
  // the duplicate header block above it is gone. The rows listed are the QC checks
  // in the shared `quality-control` collection, so a check recorded here appears on
  // the Quality Control screen and vice versa.
  if (item.key === 'quality-check') return <FinishingQualityCheck item={item} />;
  if (item.variant === 'employee-chart') return <EmployeeTargetChart item={item} />;
  if (item.variant === 'line-status') return <LineStatusView item={item} />;
  if (item.variant === 'hourly-timesheet') return <HourlyTimesheet />;
  if (item.variant === 'finishing-production') return <FinishingProductionPage />;
  if (item.variant === 'finishing-plan') return <FinishingPlanView />;
  if (item.variant === 'production-report') return <ProductionReportView />;
  if (item.variant === 'cutting-report') return <CuttingReportView />;
  if (item.variant === 'finishing-report') return <FinishingReportView />;
  if (item.variant === 'progress') return <ProgressView item={item} getData={getData} />;
  if (item.variant === 'present-absent') return <PresentAbsentView item={item} getData={getData} isAdmin={isAdmin} />;
  if (item.variant === 'monthly-matrix') return <MonthlyMatrixView item={item} />;
  // Operator Performance is ONE screen with an in-page segmented switch (Operator
  // Output / Efficiency %), so both old sub-menu entries now route here.
  if (item.variant === 'operator-performance'
    || item.key === 'operator-output'
    || item.key === 'operator-efficiency') {
    return <OperatorPerformance />;
  }
  // Line Input & WIP is ONE screen with an in-page tab bar (Line Input Entry /
  // WIP & Balance / Input vs Output). It is the main-level entry in menuConfig.js;
  // the ERP group links to the same tabs at /erp/lineInput.
  if (item.variant === 'line-input-wip-tabs') return <LineInputTabs />;
  // Inventory & Stock is the main-level entry in menuConfig.js; the ERP group
  // links to the same screen at /erp/inventory.
  if (item.variant === 'inventory-stock') return <InventoryStock />;
  // Reports is the main-level entry in menuConfig.js; the ERP group links to the
  // same report hub at /erp/reports.
  if (item.variant === 'report-hub') return <ReportHub />;
  // Alert Center is the main-level entry in menuConfig.js; the ERP group links to
  // the same screen at /erp/alerts.
  if (item.variant === 'alert-center') return <AlertCenter />;
  // Cutting Book is the main-level entry in menuConfig.js; the ERP group links to
  // the same tabbed screen at /erp/cutting.
  if (item.variant === 'cutting-tabs') return <CuttingTabs initialTab={item.initialTab} />;
  // Audit Log is a main-level entry in menuConfig.js (the last one). It opens the
  // same ERP screen and the same /erp/audit route the removed ERP group used.
  if (item.variant === 'audit-log' || item.key === 'audit-log') return <AuditLogScreen />;
  if (item.variant === 'report') return <ReportView item={item} getData={getData} isAdmin={isAdmin} />;

  // A general user is always read-only here, and a notification deep-link hides the
  // controls even for a manager, so the screen only shows the data that was entered.
  const rows = getData(item.key);
  const canAdd = !readOnly && (isAdmin || item.userCanAdd);
  const canEditDelete = isAdmin && !openedReadOnly;
  const canDownload = isAdmin && item.downloadable && !openedReadOnly;

  function openAddForm() {
    setEditingId(null);
    setFormValues({});
    setShowForm(true);
  }
  function openEditForm(row) {
    setEditingId(row.id);
    setFormValues(row);
    setShowForm(true);
  }
  function handleSubmit(e) {
    e.preventDefault();
    // A linked row stores the target it was judged against, so a later change to
    // the process table cannot rewrite history.
    const values = item.linkedTarget ? { ...formValues, target: linkedTarget } : formValues;
    if (editingId) updateEntry(item.key, editingId, values);
    else addEntry(item.key, values);
    setShowForm(false);
    setFormValues({});
    setEditingId(null);
  }

  const extraFields = item.shortfallReason ? [{ name: 'shortfall_reason', label: 'Reason (if under target)', type: 'select', options: SHORTFALL_REASONS }] : [];
  const allFields = [...item.fields, ...extraFields];

  // The master data a linked row resolves its target from: the order book the
  // Order Input screen writes and the process sheets the uploader saves.
  const linkMasters = useMemo(() => ({
    orders: getData('order-model'),
    sheets: getData('process-breakdown'),
  }), [getData]);

  // A linked target is derived, so the form shows it live as the style and
  // process are picked — the user never types it.
  const linkedTarget = item.linkedTarget
    ? resolveCheckRow(formValues, linkMasters).target
    : 0;

  function computeRow(row) {
    if (item.linkedTarget) {
      const resolved = resolveCheckRow(row, linkMasters);
      const due = dueLabel(resolved.target, resolved.checked);
      return { ...resolved, diff: due.label, diffOk: due.ok };
    }
    if (item.autoTarget) {
      const target = targetForProcess(row.process);
      const due = dueLabel(target, Number(row.quantity || 0));
      return { ...row, target, due: due.label, dueOk: due.ok };
    }
    if (item.diffCalc) {
      const target = Number(row[item.diffCalc.target] || 0);
      const actual = Number(row[item.diffCalc.actual] || 0);
      const due = dueLabel(target, actual);
      return { ...row, diff: due.label, diffOk: due.ok };
    }
    if (item.balanceCalc) {
      // Balance Qty = Received − Issued. Derived on every render, never stored,
      // so editing either quantity moves the balance with it.
      const received = Number(row[item.balanceCalc.received] || 0);
      const issued = Number(row[item.balanceCalc.issued] || 0);
      return { ...row, balance_qty: received - issued };
    }
    return row;
  }

  const downloadColumns = item.autoTarget
    ? [...allFields, { name: 'target', label: 'Target' }, { name: 'due', label: 'Due' }]
    : item.linkedTarget
    ? [...allFields, { name: 'diff', label: 'Difference' }]
    : item.diffCalc
    ? [...allFields, { name: 'diff', label: 'Difference' }]
    : item.balanceCalc
    ? [...allFields, { name: 'balance_qty', label: 'Balance Qty' }]
    : allFields;

  return (
    <div className="module">
      <ModuleHeader item={item} category={category} showViewOnly={!canEditDelete} />
      <div className="module-actions">
        {canAdd && <button className="btn btn-primary" onClick={openAddForm}>+ Add Entry</button>}
        {canDownload && (
          <button className="btn btn-outline" onClick={() => downloadCSV(`${item.key}.csv`, rows.map(computeRow), downloadColumns)}>
            ⬇ Download Report
          </button>
        )}
      </div>

      {showForm && (
        <form className="entry-form" onSubmit={handleSubmit}>
          {allFields.map((f) => (
            <FieldInput
              key={f.name}
              field={f}
              value={f.name === 'target' && item.linkedTarget ? linkedTarget : formValues[f.name]}
              formValues={formValues}
              onChange={(v, order) => setFormValues({
                ...formValues,
                [f.name]: v,
                ...(order ? {
                  orderId: order.id || order.orderId || '',
                  order_id: order.id || order.orderId || '',
                  style: order.style || order.styleNo || '',
                  styleNo: order.style || order.styleNo || '',
                  buyer: order.buyer || formValues.buyer || '',
                  item: order.item || order.product || formValues.item || '',
                  color: order.color || formValues.color || '',
                  size_range: order.size_range || order.sizeRange || formValues.size_range || '',
                  po_qty: order.po_qty || order.totalQty || order.quantity || formValues.po_qty || '',
                } : {}),
              })}
            />
          ))}
          {item.linkedTarget && (
            <p className="hint" style={{ gridColumn: '1 / -1' }}>
              Target is filled automatically from the selected style’s order and process sheet.
            </p>
          )}
          {item.balanceCalc && (
            <label className="form-field">
              <span>Balance Qty <em className="auto-note">(auto)</em></span>
              <input
                readOnly
                disabled
                value={Number(formValues[item.balanceCalc.received] || 0) - Number(formValues[item.balanceCalc.issued] || 0)}
              />
            </label>
          )}
          {item.autoTarget && <p className="hint" style={{ gridColumn: '1 / -1' }}>Target and Due are calculated automatically from the selected process.</p>}
          {item.balanceCalc && <p className="hint" style={{ gridColumn: '1 / -1' }}>Balance Qty is calculated automatically as Received Qty minus Issued Qty.</p>}
          <div className="form-actions">
            <button type="submit" className="btn btn-primary">{editingId ? 'Save Changes' : 'Add'}</button>
            <button type="button" className="btn btn-outline" onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {allFields.map((f) => <th key={f.name}>{f.label}</th>)}
              {item.autoTarget && <><th>Target</th><th>Due</th></>}
              {item.diffCalc && <th>Difference</th>}
              {item.balanceCalc && <th>Balance Qty</th>}
              {canEditDelete && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={allFields.length + (item.autoTarget ? 2 : 0) + (item.diffCalc ? 1 : 0) + (item.balanceCalc ? 1 : 0) + 1} className="empty-row">No entries yet.</td></tr>
            )}
            {rows.map((row) => {
              const c = computeRow(row);
              return (
                <tr key={row.id}>
                  {allFields.map((f) => <td key={f.name}>{row[f.name]}</td>)}
                  {item.autoTarget && (
                    <>
                      <td className="mono-cell">{c.target}</td>
                      <td style={{ color: c.dueOk ? '#34d399' : '#f87171' }}>{c.due}</td>
                    </>
                  )}
                  {item.diffCalc && (
                    <td style={{ color: c.diffOk ? '#34d399' : '#f87171' }}>{c.diff}</td>
                  )}
                  {item.balanceCalc && (
                    <td className="mono-cell" style={{ color: c.balance_qty < 0 ? '#f87171' : '#34d399' }}>
                      {c.balance_qty.toLocaleString()}
                    </td>
                  )}
                  {canEditDelete && (
                    <td className="row-actions">
                      <button className="btn-icon" onClick={() => openEditForm(row)}>✏️</button>
                      <button className="btn-icon" onClick={() => deleteEntry(item.key, row.id)}>🗑️</button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ModuleHeader({ item, category, showViewOnly }) {
  return (
    <div className="module-header">
      <div className="breadcrumb">{category.icon} {category.label}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <h2 style={{ margin: 0 }}>{item.icon} {item.label}</h2>
        {showViewOnly && <span className="badge badge-amber">View Only</span>}
      </div>
    </div>
  );
}

function ProgressView({ item, getData }) {
  const rows = getData(item.source);
  const qtyField = rows[0] && ('achieved' in rows[0] ? 'achieved' : 'quantity' in rows[0] ? 'quantity' : null);
  const totalDone = qtyField ? rows.reduce((s, r) => s + Number(r[qtyField] || 0), 0) : 0;
  const pct = Math.min(100, Math.round((totalDone / MONTHLY_TARGET) * 100));
  const remaining = Math.max(0, MONTHLY_TARGET - totalDone);

  return (
    <div className="module">
      <div className="module-header"><h2>{item.icon} {item.label}</h2></div>
      <div className="progress-card">
        <div className="progress-stats">
          <div><span className="big-num">{totalDone.toLocaleString()}</span><span className="stat-label">Done so far</span></div>
          <div><span className="big-num">{remaining.toLocaleString()}</span><span className="stat-label">Remaining</span></div>
          <div><span className="big-num" style={{ color: pct >= 80 ? '#34d399' : pct >= 50 ? '#fbbf24' : '#f87171' }}>{pct}%</span><span className="stat-label">of target</span></div>
        </div>
        <div className="progress-bar-track"><div className="progress-bar-fill" style={{ width: `${pct}%` }} /></div>
      </div>
    </div>
  );
}

function PresentAbsentView({ item }) {
  return (
    <div className="module">
      <div className="module-header"><h2>{item.icon} {item.label}</h2></div>
      <AttendanceSummaryDashboard />
    </div>
  );
}

function MonthlyMatrixView({ item }) {
  return (
    <div className="module">
      <div className="module-header"><h2>{item.icon} {item.label}</h2></div>
      <AttendanceSummaryDashboard />
    </div>
  );
}

function ReportView({ item, getData, isAdmin }) {
  const rows = getData(item.source);
  const columns = rows.length ? Object.keys(rows[0]).filter((k) => k !== 'id').map((k) => ({ name: k, label: k })) : [];

  return (
    <div className="module">
      <div className="module-header">
        <h2>{item.icon} {item.label}</h2>
        {!isAdmin && <span className="badge badge-amber" style={{ marginTop: 8, display: 'inline-block' }}>View Only</span>}
      </div>
      {isAdmin && (
        <div className="module-actions">
          <button className="btn btn-outline" onClick={() => downloadCSV(`${item.key}.csv`, rows, columns)}>⬇ Download Report</button>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead><tr>{columns.map((c) => <th key={c.name}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>{columns.map((c) => <td key={c.name}>{r[c.name]}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * FINISHING DEPARTMENT → QUALITY CHECK.
 *
 * The screen keeps ONLY the working parts of the page — the two actions and the
 * list of checks. The duplicate heading block (breadcrumb + "<icon> Quality Check"
 * <h2>) is gone, so the page starts at its actions, and the old generic table form
 * is replaced by the ONE QC Product Check form the Quality Control screen uses
 * (`HourlyTimesheet` hosted as a dialog): "+ Add Entry" opens it, and the check is
 * written to the shared `quality-control` collection either screen reads.
 */
function FinishingQualityCheck({ item }) {
  const { getData, deleteEntry } = useData();
  const { isAdmin } = useRole();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  // The QC Product Check rows — the same collection the Quality Control screen and
  // the hosted form both write, so a check entered here shows there and back.
  const rows = getData(QC_COLLECTION);

  const columns = [
    { name: 'date', label: 'Date' },
    { name: 'style', label: 'Style' },
    { name: 'order_no', label: 'Order No' },
    { name: 'process', label: 'Process' },
    { name: 'color', label: 'Colour' },
    { name: 'check_type', label: 'Check Type' },
    { name: 'total_checked', label: 'Checked Qty' },
    { name: 'ok_pcs', label: 'OK Qty' },
    { name: 'alter_pcs', label: 'Alter Qty' },
    { name: 'defect_pcs', label: 'Defect Qty' },
    { name: 'qc_name', label: 'QC Name' },
  ];

  function openAdd() {
    setEditing(null);
    setOpen(true);
  }
  function openEdit(row) {
    setEditing(row);
    setOpen(true);
  }

  return (
    <div className="module">
      <div className="module-actions">
        {isAdmin && (
          <button className="btn btn-primary" onClick={openAdd}>+ Add Entry</button>
        )}
        {isAdmin && (
          <button className="btn btn-outline" onClick={() => downloadCSV(`${item.key}.csv`, rows, columns)}>
            ⬇ Download Report
          </button>
        )}
        {!isAdmin && <span className="badge badge-amber">View Only</span>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((c) => <th key={c.name}>{c.label}</th>)}
              {isAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columns.length + (isAdmin ? 1 : 0)} className="empty-row">No entries yet.</td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.id}>
                {columns.map((c) => <td key={c.name}>{row[c.name] ?? '—'}</td>)}
                {isAdmin && (
                  <td className="row-actions">
                    <button className="btn-icon" onClick={() => openEdit(row)}>✏️</button>
                    <button className="btn-icon" onClick={() => deleteEntry(QC_COLLECTION, row.id)}>🗑️</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* The ONE QC Product Check entry form — the same dialog the Quality Control
          screen opens from its "New Inspection" button. */}
      <HourlyTimesheet
        hostedAsDialog
        open={open}
        editingEntry={editing}
        onClose={() => { setOpen(false); setEditing(null); }}
        onEntrySaved={() => { setOpen(false); setEditing(null); }}
      />
    </div>
  );
}
