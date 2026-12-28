import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNumber } from '../../../components/erp/Charts';
import { ErrorState, LoadingState, EmptyState } from '../../../components/erp/Primitives';
import { useCuttingProduction } from '../../../hooks/useCuttingProduction';
import { quantity } from '../../../config/cuttingManagement';
import './CuttingManagement.css';

function localDate(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export default function CuttingPlanPanel() {
  const { dailyReports, loading, error } = useCuttingProduction();
  const [planDate, setPlanDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return localDate(tomorrow);
  });
  const [orderFilter, setOrderFilter] = useState('');
  const allPlans = useMemo(() => dailyReports
    .filter((report) => ['Submitted', 'Approved'].includes(report.status) && report.planDate === planDate)
    .flatMap((report) => (report.plan || []).map((row, index) => ({
      ...row,
      sourceId: `${report.id}-${index}`,
      filterKey: String(row.orderOptionKey || row.orderId || `legacy:${row.orderNo}:${row.style}:${report.id}:${index}`),
      reportId: report.id,
      submittedBy: report.preparedBy || report.submittedBy || '',
    })))
    .sort((a, b) => `${a.orderNo} ${a.style} ${a.color}`.localeCompare(`${b.orderNo} ${b.style} ${b.color}`)),
  [dailyReports, planDate]);
  const orderOptions = useMemo(() => {
    const styles = new Map();
    allPlans.forEach((row) => {
      const style = String(row.style || '').trim();
      if (style) styles.set(style.toLowerCase(), (styles.get(style.toLowerCase()) || 0) + 1);
    });
    return allPlans.map((row, index) => ({
      value: row.filterKey || `legacy:${row.orderNo}:${row.style}:${index}`,
      orderNo: row.orderNo || '',
      style: row.style || '',
      label: row.style
        ? (styles.get(String(row.style).toLowerCase()) > 1 ? `${row.style} — ${row.orderNo}` : row.style)
        : row.orderNo,
    })).filter((option, index, list) => list.findIndex((item) => item.value === option.value) === index);
  }, [allPlans]);
  const plans = useMemo(() => allPlans.filter((row) => (
    !orderFilter || row.filterKey === orderFilter
  )), [allPlans, orderFilter]);
  const totalTarget = plans.reduce((sum, row) => sum + quantity(row.targetQty ?? row.target_pcs), 0);

  if (loading && dailyReports.length === 0) return <LoadingState label="Loading tomorrow's cutting plan…" rows={4} />;
  if (error && dailyReports.length === 0) return <ErrorState message={error} />;

  return (
    <div className="erp-page cutting-management">
      <header className="erp-page-header">
        <div>
          <h2 className="erp-page-title">Tomorrow&apos;s Cutting Plan</h2>
          <p className="erp-page-description">Approved and submitted daily entries publish the next-day plan here automatically.</p>
        </div>
        <div className="erp-page-actions">
          <Link className="btn btn-primary" to="/erp/cutting">Create / Update Plan</Link>
        </div>
      </header>

      <section className="erp-panel">
        <div className="cm-plan-toolbar">
          <label className="erp-field"><span className="erp-field-label">Plan Date</span>
            <input className="erp-input" type="date" value={planDate} onChange={(event) => setPlanDate(event.target.value)} />
          </label>
          <label className="erp-field"><span className="erp-field-label">Style No</span>
            <select className="erp-input" value={orderFilter} onChange={(event) => setOrderFilter(event.target.value)}>
              <option value="">All styles</option>{orderOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="cm-plan-total"><span>Total Planned</span><strong>{formatNumber(totalTarget)} pcs</strong></div>
        </div>
        <div className="cm-table-wrap">
          <table className="erp-table">
            <thead><tr>
              <th>Order / PO</th><th>Buyer</th><th>Style</th><th>Model</th><th>Colour</th>
              <th>Order Qty</th><th>Previous Cut</th><th>Remaining Order Qty</th><th>Target Pcs</th><th>Process</th><th>Remarks</th>
            </tr></thead>
            <tbody>{plans.map((row) => <tr key={row.sourceId}>
              <td>{row.poNo || row.orderNo}</td><td>{row.buyer}</td><td>{row.style}</td><td>{row.model}</td><td>{row.color}</td>
              <td>{formatNumber(row.totalOrderQty)}</td><td>{formatNumber(row.previousCutQty)}</td>
              <td>{formatNumber(row.remainingOrderQty)}</td><td className="cm-ready-value">{formatNumber(row.targetQty ?? row.target_pcs)}</td>
              <td>{row.plannedProcess || 'CUT'}</td><td>{row.remarks || '—'}</td>
            </tr>)}
            {plans.length === 0 && <tr><td colSpan="11">No plan rows have been submitted for {planDate}.</td></tr>}</tbody>
          </table>
        </div>
      </section>
      {!plans.length && <EmptyState icon="🗓️" title="No plan for this date" message="Open Cutting Daily Entry to add tomorrow's targets. The plan will appear here after the report is submitted." />}
    </div>
  );
}
