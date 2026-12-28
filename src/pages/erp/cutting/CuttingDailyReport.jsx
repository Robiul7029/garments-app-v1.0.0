import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useErpData } from '../../../context/ErpDataContext';
import { usePermissions } from '../../../context/PermissionContext';
import { MODULE, ACTION } from '../../../config/erpRoles';
import { formatNumber } from '../../../components/erp/Charts';
import { EmptyState, ErrorState, LoadingState, Notice, StatusBadge } from '../../../components/erp/Primitives';
import { useCuttingProduction } from '../../../hooks/useCuttingProduction';
import {
  CUTTING_PROCESSES,
  quantity,
  readySummary,
  savedEntries,
  withLegacyCuttingEntries,
} from '../../../config/cuttingManagement';
import { printCuttingReport } from '../../../utils/cuttingReportPrint';
import './CuttingManagement.css';

function dayKey(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const EMPTY_FILTERS = { from: dayKey(), to: dayKey(), orderNo: '', buyer: '', style: '', color: '', process: '', supervisor: '' };

function matches(entry, filters) {
  return (!filters.orderNo || entry.orderNo === filters.orderNo)
    && (!filters.buyer || entry.buyer === filters.buyer)
    && (!filters.style || entry.style === filters.style)
    && (!filters.color || entry.color === filters.color)
    && (!filters.supervisor || entry.supervisor === filters.supervisor);
}

function toSpreadsheetRow(row) {
  return {
    'Production Date': row.reportDate,
    Process: row.process,
    Buyer: row.buyer,
    Style: row.style,
    'Order / PO': row.poNo || row.orderNo,
    Colour: row.color,
    Batch: row.batchId,
    Opening: quantity(row.openingBalance),
    Finish: quantity(row.completedQty),
    Rest: quantity(row.remainingQty),
    Remarks: row.remarks || '',
  };
}

export default function CuttingDailyReportPage() {
  const erp = useErpData();
  const permissions = usePermissions();
  const { dailyReports, entries: cuttingEntries, loading, error } = useCuttingProduction();
  const canApprove = permissions.can(MODULE.PRODUCTION_CUTTING, ACTION.APPROVE);
  const canExport = permissions.can(MODULE.PRODUCTION_CUTTING, ACTION.EXPORT)
    || permissions.can(MODULE.PRODUCTION, ACTION.EXPORT)
    || permissions.can(MODULE.REPORTS, ACTION.EXPORT);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [notice, setNotice] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [rejectingId, setRejectingId] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [busy, setBusy] = useState(false);

  const reports = useMemo(
    () => [...dailyReports].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    [dailyReports],
  );
  const productionReports = useMemo(
    () => withLegacyCuttingEntries(reports, cuttingEntries),
    [reports, cuttingEntries],
  );
  const orderOptions = useMemo(() => {
    const options = productionReports.flatMap((report) => (report.results || []).map((row, index) => {
      const orderNo = String(row.orderNo || row.order_no || '').trim();
      const style = String(row.style || row.client_style || '').trim();
      const orderId = String(row.orderId || row.order_id || '').trim();
      if (!orderNo) return null;
      return {
        value: String(row.orderOptionKey || orderId || `legacy:${orderNo}:${style}:${report.id}:${index}`),
        orderId,
        orderNo,
        style,
      };
    }).filter(Boolean));
    const unique = [...new Map(options.map((option) => [option.value, option])).values()];
    const styleCounts = new Map();
    unique.forEach((option) => {
      if (option.style) styleCounts.set(option.style.toLowerCase(), (styleCounts.get(option.style.toLowerCase()) || 0) + 1);
    });
    unique.forEach((option) => {
      option.label = option.style
        ? (styleCounts.get(option.style.toLowerCase()) > 1 ? `${option.style} — ${option.orderNo}` : option.style)
        : option.orderNo;
    });
    return unique.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  }, [productionReports]);
  const selectedOrderOption = orderOptions.find((option) => option.value === filters.orderNo) || null;
  function matchesSelectedOrder(row) {
    if (!selectedOrderOption) return true;
    const rowId = String(row.orderId || row.order_id || '');
    if (selectedOrderOption.orderId && rowId && selectedOrderOption.orderId !== rowId) return false;
    const rowOrderNo = String(row.orderNo || row.order_no || '');
    if (rowOrderNo !== selectedOrderOption.orderNo) return false;
    const rowStyle = String(row.style || row.client_style || '');
    return !selectedOrderOption.style || !rowStyle || rowStyle === selectedOrderOption.style;
  }
  const reportsInRange = useMemo(() => reports.filter((report) => (
    (!filters.from || String(report.date || '') >= filters.from)
    && (!filters.to || String(report.date || '') <= filters.to)
    && (!filters.supervisor || report.supervisor === filters.supervisor)
    && (!filters.orderNo || (report.results || []).some(matchesSelectedOrder))
    && (!filters.buyer || (report.results || []).some((row) => row.buyer === filters.buyer))
    && (!filters.style || (report.results || []).some((row) => (row.style || row.client_style) === filters.style))
    && (!filters.color || (report.results || []).some((row) => row.color === filters.color))
    && (!filters.process || (report.results || []).some((row) => (row.process || row.stage) === filters.process))
  )), [
    reports, filters.from, filters.to, filters.supervisor, filters.orderNo, selectedOrderOption,
    filters.buyer, filters.style, filters.color, filters.process,
  ]);
  const history = useMemo(() => savedEntries(productionReports), [productionReports]);
  const filteredEntries = useMemo(() => history.filter((entry) => (
    (!filters.from || entry.reportDate >= filters.from)
    && (!filters.to || entry.reportDate <= filters.to)
    && matchesSelectedOrder(entry)
    && matches({ ...entry, supervisor: reports.find((r) => r.id === entry.reportId)?.supervisor || '' }, { ...filters, orderNo: '' })
    && (!filters.process || entry.process === filters.process)
  )), [history, filters, reports, selectedOrderOption]);

  const processTotals = useMemo(() => Object.fromEntries(
    CUTTING_PROCESSES.map((process) => [
      process,
      filteredEntries.filter((entry) => entry.process === process)
        .reduce((sum, entry) => sum + quantity(entry.completedQty), 0),
    ]),
  ), [filteredEntries]);

  const scopeReports = useMemo(() => productionReports.filter((report) => (
    (!filters.to || String(report.date || '') <= filters.to)
    && (!filters.orderNo || (report.results || []).some(matchesSelectedOrder))
    && (!filters.buyer || (report.results || []).some((row) => row.buyer === filters.buyer))
    && (!filters.style || (report.results || []).some((row) => (row.style || row.client_style) === filters.style))
    && (!filters.color || (report.results || []).some((row) => row.color === filters.color))
  )), [productionReports, filters.to, filters.orderNo, filters.buyer, filters.style, filters.color, selectedOrderOption]);
  const readyRows = useMemo(() => readySummary(scopeReports), [scopeReports]);
  const readyQty = readyRows.reduce((sum, row) => sum + row.readyQty, 0);
  const pendingQty = readyRows.reduce((sum, row) => sum + row.pendingQty, 0);
  const manpower = reportsInRange
    .filter((report) => !filters.supervisor || report.supervisor === filters.supervisor)
    .reduce((sum, report) => sum + quantity(report.total_persons), 0);

  const selectedReport = reports.find((report) => report.id === selectedId)
    || reportsInRange[0]
    || null;

  const buyerOptions = [...new Set(history.map((entry) => entry.buyer).filter(Boolean))].sort();
  const styleOptions = [...new Set(history.map((entry) => entry.style).filter(Boolean))].sort();
  const colorOptions = [...new Set(history.map((entry) => entry.color).filter(Boolean))].sort();
  const supervisorOptions = [...new Set(reports.map((report) => report.supervisor).filter(Boolean))].sort();

  function setFilter(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  function filteredRowsForDate(date) {
    return history.filter((entry) => entry.reportDate === date && matches({
      ...entry,
      supervisor: reports.find((report) => report.id === entry.reportId)?.supervisor || '',
    }, { ...filters, orderNo: '' }) && matchesSelectedOrder(entry));
  }

  function printSelected() {
    if (!selectedReport) {
      setNotice({ kind: 'error', text: 'There is no saved report to preview or print.' });
      return;
    }
    const savedDateRows = filteredRowsForDate(selectedReport.date);
    const dateRows = ['Submitted', 'Approved'].includes(selectedReport.status)
      ? savedDateRows
      : (selectedReport.results || []).map((row) => ({
        ...row,
        process: row.process || row.stage,
        orderNo: row.orderNo || row.order_no || '',
        poNo: row.poNo || '',
        style: row.style || row.client_style || '',
        completedQty: quantity(row.completedQty ?? row.output_qty),
        remainingQty: quantity(row.remainingQty ?? row.rest_qty),
      }));
    const plan = (selectedReport.plan || []).map((row) => ({
      ...row,
      style: row.style || '',
      model: row.model || '',
      color: row.color || '',
      target_pcs: quantity(row.targetQty ?? row.target_pcs),
    }));
    const asOf = readySummary(productionReports.filter((report) => report.date <= selectedReport.date));
    printCuttingReport({
      ...selectedReport,
      reportNo: selectedReport.reportNo || `CUT-${String(selectedReport.date || '').replace(/-/g, '')}-${selectedReport.id.slice(-5).toUpperCase()}`,
      results: dateRows.map((row) => ({
        ...row,
        stage: row.process,
        client_style: [row.buyer, row.style].filter(Boolean).join(' / '),
        order_no: row.poNo || row.orderNo,
        output_qty: row.completedQty,
        rest_qty: row.remainingQty,
      })),
      plan,
      readySummary: asOf,
      totals: {
        output: dateRows.reduce((sum, row) => sum + quantity(row.completedQty), 0),
        rest: dateRows.reduce((sum, row) => sum + quantity(row.remainingQty), 0),
        totalPlan: plan.reduce((sum, row) => sum + quantity(row.target_pcs), 0),
        planRowsTotal: plan.reduce((sum, row) => sum + quantity(row.target_pcs), 0),
      },
    });
  }

  function exportExcel() {
    if (!canExport) {
      setNotice({ kind: 'error', text: 'You do not have permission to export this report.' });
      return;
    }
    const wb = XLSX.utils.book_new();
    const productionSheet = XLSX.utils.json_to_sheet(filteredEntries.map(toSpreadsheetRow));
    XLSX.utils.book_append_sheet(wb, productionSheet, 'Production');
    const readySheet = XLSX.utils.json_to_sheet(readyRows.map((row) => ({
      'Order No': row.orderNo,
      Buyer: row.buyer,
      Style: row.style,
      Colour: row.color,
      'Cut Completed': row.cutQty,
      'Press Completed': row.pressQty,
      'Numbering Completed': row.numberingQty,
      'Separate Completed': row.separateQty,
      'Ready for Production': row.readyQty,
      Pending: row.pendingQty,
    })));
    XLSX.utils.book_append_sheet(wb, readySheet, 'Ready Summary');
    const plans = reportsInRange.flatMap((report) => (report.plan || []).map((row) => ({
      'Plan Date': report.planDate || '',
      'Order No': row.orderNo,
      Buyer: row.buyer,
      Style: row.style,
      Model: row.model,
      Colour: row.color,
      'Total Order Qty': quantity(row.totalOrderQty),
      'Previous Cutting Qty': quantity(row.previousCutQty),
      'Remaining Order Qty': quantity(row.remainingOrderQty),
      'Target Qty': quantity(row.targetQty ?? row.target_pcs),
      'Planned Process': row.plannedProcess || '',
      Remarks: row.remarks || '',
    })));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(plans), 'Tomorrow Plan');
    XLSX.writeFile(wb, `cutting-production-${filters.from || 'all'}-${filters.to || 'all'}.xlsx`);
  }

  async function decide(report, decision) {
    if (busy) return;
    if (decision === 'Rejected' && !rejectionReason.trim()) {
      setNotice({ kind: 'error', text: 'Enter a rejection reason before rejecting this report.' });
      return;
    }
    setBusy(true);
    setNotice(null);
    const result = await erp.decideCuttingDailyReport(report.id, decision, rejectionReason);
    setBusy(false);
    if (!result.ok) {
      setNotice({ kind: 'error', text: result.error || 'Could not update approval status.' });
      return;
    }
    setRejectingId('');
    setRejectionReason('');
    setNotice({ kind: 'success', text: `Report ${decision.toLowerCase()} successfully.` });
  }

  if (loading && reports.length === 0) return <LoadingState label="Loading daily cutting reports…" rows={4} />;
  if (error && reports.length === 0) return <ErrorState message={error} />;

  const summaryCards = [
    ['CUT Qty', processTotals.CUT],
    ['PRESS', processTotals.PRESS],
    ['NUMBERING', processTotals.NUMBERING],
    ['SEPARATE', processTotals.SEPARATE],
    ['Ready for Production', readyQty],
    ['Pending Cutting Qty', pendingQty],
    ['Total Manpower', manpower],
  ];

  return (
    <div className="erp-page cutting-management">
      <header className="erp-page-header">
        <div>
          <h2 className="erp-page-title">Daily Cutting Production Report</h2>
          <p className="erp-page-description">Production by process, actual ready quantity, approvals and a print-ready factory report.</p>
        </div>
        <div className="erp-page-actions">
          <button type="button" className="btn btn-outline" onClick={printSelected} disabled={!selectedReport}>Preview / Print / PDF</button>
          {canExport && <button type="button" className="btn btn-primary" onClick={exportExcel}>Export Excel</button>}
        </div>
      </header>

      {notice && <Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}

      <div className="cm-kpi-grid">
        {summaryCards.map(([label, value]) => <article className="cm-kpi" key={label}>
          <span>{label}</span><strong>{formatNumber(value)}</strong><small>pcs</small>
        </article>)}
      </div>

      <section className="erp-panel">
        <div className="cm-section-heading"><div><h3>Report Filters</h3><p>Filters apply to daily results and exported data.</p></div></div>
        <div className="cm-filter-grid">
          <label className="erp-field"><span className="erp-field-label">From</span><input className="erp-input" type="date" value={filters.from} onChange={(event) => setFilter('from', event.target.value)} /></label>
          <label className="erp-field"><span className="erp-field-label">To</span><input className="erp-input" type="date" value={filters.to} onChange={(event) => setFilter('to', event.target.value)} /></label>
          <SelectFilter label="Style No" value={filters.orderNo} options={orderOptions} onChange={(value) => setFilter('orderNo', value)} />
          <SelectFilter label="Buyer" value={filters.buyer} options={buyerOptions} onChange={(value) => setFilter('buyer', value)} />
          <SelectFilter label="Style" value={filters.style} options={styleOptions} onChange={(value) => setFilter('style', value)} />
          <SelectFilter label="Colour" value={filters.color} options={colorOptions} onChange={(value) => setFilter('color', value)} />
          <SelectFilter label="Process" value={filters.process} options={CUTTING_PROCESSES} onChange={(value) => setFilter('process', value)} />
          <SelectFilter label="Supervisor" value={filters.supervisor} options={supervisorOptions} onChange={(value) => setFilter('supervisor', value)} />
          <button type="button" className="btn btn-outline btn-sm cm-clear-filters" onClick={() => setFilters({ ...EMPTY_FILTERS, from: '', to: '' })}>Clear filters</button>
        </div>
      </section>

      <section className="erp-panel">
        <div className="cm-section-heading"><div><h3>Daily Production Results</h3><p>Results are grouped by CUT, PRESS, NUMBERING and SEPARATE. Draft and rejected rows are excluded.</p></div></div>
        {CUTTING_PROCESSES.map((process) => {
          const processRows = filteredEntries.filter((entry) => entry.process === process);
          if (filters.process && filters.process !== process) return null;
          return <div className="cm-process-group" key={process}>
            <h4>{process}<span>{formatNumber(processRows.reduce((sum, row) => sum + quantity(row.completedQty), 0))} pcs</span></h4>
            <div className="cm-table-wrap"><table className="erp-table">
              <thead><tr><th>Date</th><th>Buyer / Style</th><th>Order No.</th><th>Colour</th><th>Batch</th><th>Finish</th><th>Rest</th><th>Supervisor</th></tr></thead>
              <tbody>{processRows.map((row, index) => <tr key={`${row.reportId}-${row.batchId}-${index}`}>
                <td>{row.reportDate}</td><td>{row.buyer} / {row.style}</td><td>{row.poNo || row.orderNo}</td><td>{row.color}</td><td>{row.batchId}</td>
                <td className="cm-quantity">{formatNumber(row.completedQty)}</td><td className="cm-quantity">{formatNumber(row.remainingQty)}</td>
                <td>{reports.find((report) => report.id === row.reportId)?.supervisor || '—'}</td>
              </tr>)}
              {processRows.length === 0 && <tr><td colSpan="8">No {process.toLowerCase()} production matches these filters.</td></tr>}
              </tbody>
            </table></div>
          </div>;
        })}
      </section>

      <section className="erp-panel">
        <div className="cm-section-heading"><div><h3>Ready for Production</h3><p>Quantity is the intersection of completed process quantities per order, colour and batch—never the sum of process outputs.</p></div></div>
        <div className="cm-table-wrap"><table className="erp-table">
          <thead><tr><th>Order Number</th><th>Buyer</th><th>Style</th><th>Colour</th><th>Cut</th><th>Press</th><th>Numbering</th><th>Separate</th><th>Ready</th><th>Pending</th></tr></thead>
          <tbody>{readyRows.filter((row) => (
            (!filters.orderNo || row.orderNo === filters.orderNo)
            && (!filters.buyer || row.buyer === filters.buyer)
            && (!filters.style || row.style === filters.style)
            && (!filters.color || row.color === filters.color)
          )).map((row) => <tr key={`${row.orderNo}-${row.style}-${row.color}`}>
            <td>{row.orderNo}</td><td>{row.buyer}</td><td>{row.style}</td><td>{row.color}</td>
            <td>{formatNumber(row.cutQty)}</td><td>{formatNumber(row.pressQty)}</td><td>{formatNumber(row.numberingQty)}</td><td>{formatNumber(row.separateQty)}</td>
            <td className="cm-ready-value">{formatNumber(row.readyQty)}</td><td>{formatNumber(row.pendingQty)}</td>
          </tr>)}
          {readyRows.length === 0 && <tr><td colSpan="10">No submitted production batches are available for this date.</td></tr>}</tbody>
        </table></div>
      </section>

      <section className="erp-panel">
        <div className="cm-section-heading"><div><h3>Reports & Supervisor Approval</h3><p>Submitted reports require an authorized approval decision. Approved reports are locked; revisions retain the prior report.</p></div></div>
        <div className="cm-table-wrap"><table className="erp-table">
          <thead><tr><th>Date</th><th>Report No.</th><th>Factory</th><th>Supervisor</th><th>Prepared By</th><th>Manpower</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{reportsInRange.map((report) => <tr key={report.id}>
            <td>{report.date}</td><td>{report.reportNo || `CUT-${String(report.date || '').replace(/-/g, '')}`}</td>
            <td>{report.factory || '—'}</td><td>{report.supervisor || '—'}</td><td>{report.preparedBy || '—'}</td>
            <td>{formatNumber(report.total_persons)}</td><td><StatusBadge status={report.status || 'Legacy'} /></td>
            <td className="cm-report-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedId(report.id)}>Preview</button>
              {canApprove && report.status === 'Submitted' && <>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => decide(report, 'Approved')}>Approve</button>
                <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => { setRejectingId(report.id); setSelectedId(report.id); }}>Reject</button>
              </>}
            </td>
          </tr>)}
          {reportsInRange.length === 0 && <tr><td colSpan="8">No reports in this date range.</td></tr>}</tbody>
        </table></div>
        {rejectingId && selectedReport?.id === rejectingId && <div className="cm-reject-box">
          <label className="erp-field"><span className="erp-field-label">Rejection reason *</span><textarea className="erp-input" rows="2" value={rejectionReason} onChange={(event) => setRejectionReason(event.target.value)} /></label>
          <button className="btn btn-danger btn-sm" type="button" disabled={busy} onClick={() => decide(selectedReport, 'Rejected')}>Confirm Rejection</button>
          <button className="btn btn-outline btn-sm" type="button" onClick={() => { setRejectingId(''); setRejectionReason(''); }}>Cancel</button>
        </div>}
      </section>

      {selectedReport && <section className="erp-panel cm-report-preview">
        <div className="cm-section-heading">
          <div><h3>Preview: {selectedReport.date}</h3><p>{selectedReport.factory || 'Robiul Garments'} · Report {selectedReport.reportNo || selectedReport.id}</p></div>
          <button type="button" className="btn btn-outline btn-sm" onClick={printSelected}>Print / Save as PDF</button>
        </div>
        <p><strong>Approval:</strong> {selectedReport.status || 'Legacy'}
          {selectedReport.approvedBy ? ` · Approved by ${selectedReport.approvedBy} at ${selectedReport.approvedAt}` : ''}
          {selectedReport.rejectionReason ? ` · Rejection: ${selectedReport.rejectionReason}` : ''}
        </p>
        {(selectedReport.approvalHistory || []).map((event, index) => <p className="cm-history-event" key={`${event.at}-${index}`}>{event.status} · {event.actor} · {event.at}{event.reason ? ` · ${event.reason}` : ''}</p>)}
      </section>}

      {!reports.length && <EmptyState icon="✂️" title="No cutting reports yet" message="Create a daily entry to generate the report and ready-for-production summary." />}
    </div>
  );
}

function SelectFilter({ label, value, options, onChange }) {
  return <label className="erp-field"><span className="erp-field-label">{label}</span>
    <select className="erp-input" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">All {label.toLowerCase()}s</option>
      {options.map((option) => {
        const optionValue = typeof option === 'string' ? option : option.value;
        const optionLabel = typeof option === 'string' ? option : option.label;
        return <option key={optionValue} value={optionValue}>{optionLabel}</option>;
      })}
    </select>
  </label>;
}
