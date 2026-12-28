import React, { useMemo } from 'react';
import { KpiCard, Panel, StatusPill, Rate, goodLowTone, goodHighTone, Segmented, Bar, EmptyState } from './QualityPrimitives';
import { TrendChart, LineChart, ParetoChart, PerformanceCards, FpyGauges, MiniTable, SeveritySplit } from './QualityCharts';
import QualitySectorCards from './QualitySectorCards';
import { inspectionStatus, summarizeSeverity } from '../../config/qualityEngine';

/**
 * ART BUTIQUE GARMENTS ERP — Quality Dashboard.
 *
 * The headline screen: ten KPI cards, the filter-driven analytics and the smart
 * alerts. Everything here is derived from the rows the page loaded and the
 * filters it holds, so a change to either moves the whole screen together.
 */

const fmt = (n) => (Number(n) || 0).toLocaleString();

export default function QualityDashboard({
  summary, analytics, alerts, rows, rework, onOpenAlert, onOpenSector, defects = [], reworkJobs = [],
}) {
  const [metric, setMetric] = React.useState('defectRate');
  const severity = useMemo(() => summarizeSeverity(rows), [rows]);

  const kpis = [
    { label: 'Total Inspected Qty', value: fmt(summary.checked), unit: 'pcs', icon: '🔎', tone: 'neutral', hint: `${summary.entries} inspection(s)` },
    { label: 'Total Passed Qty', value: fmt(summary.passed), unit: 'pcs', icon: '✅', tone: 'good', hint: `${summary.passRate}% of inspected` },
    { label: 'Total Defect Qty', value: fmt(summary.defective), unit: 'pcs', icon: '⛔', tone: goodLowTone(summary.defectRate), hint: `${summary.defectRate}% defect rate` },
    { label: 'Defect Rate', value: summary.defectRate, unit: '%', icon: '📉', tone: goodLowTone(summary.defectRate), hint: 'Defective pieces ÷ checked' },
    { label: 'DHU', value: summary.dhu, unit: '', icon: '🔁', tone: goodLowTone(summary.dhu, { good: 4, warn: 8 }), hint: 'Defect occurrences per 100 units' },
    { label: 'Rework Qty', value: fmt(summary.rework), unit: 'pcs', icon: '🛠️', tone: summary.rework > 0 ? 'warning' : 'good', hint: `${summary.reworkRate}% of inspected` },
    { label: 'Rejection Qty', value: fmt(summary.rejected), unit: 'pcs', icon: '🚫', tone: summary.rejected > 0 ? 'danger' : 'good', hint: `${summary.rejectionRate}% of inspected` },
    { label: 'First Pass Yield', value: summary.fpy, unit: '%', icon: '🎯', tone: goodHighTone(summary.fpy), hint: 'Passed first time ÷ inspected' },
    { label: 'Pending Inspection', value: fmt(rework.pending), unit: 'pcs', icon: '⏳', tone: rework.pending > 0 ? 'warning' : 'good', hint: `${rework.open} open rework job(s)` },
    { label: 'Critical Defects', value: fmt(summary.critical), unit: '', icon: '🔴', tone: summary.critical > 0 ? 'danger' : 'good', hint: 'Fails the lot outright' },
  ];

  return (
    <div className="qm-dashboard">
      {/*
        * THE SECTORS, AS CARDS.
        *
        * These replace the row of sub-menu buttons that used to sit in the tab
        * bar. Each card carries the sector's headline figure and two supporting
        * stats, and the card itself is the way in — clicking it opens that
        * sector's detailed view.
        */}
      <section className="qm-overview-section">
        <h2 className="qm-overview-title">Quality Sectors</h2>
        <QualitySectorCards
          rows={rows}
          rework={reworkJobs}
          defects={defects}
          onOpen={onOpenSector}
        />
      </section>

      <div className="qm-kpi-grid">
        {kpis.map((kpi) => <KpiCard key={kpi.label} {...kpi} />)}
      </div>

      <div className="qm-alert-strip">
        <div className="qm-alert-strip-summary">
          <span className="qm-alert-strip-icon" aria-hidden="true">🔔</span>
          <div>
            <strong>{alerts.length === 0 ? 'No quality alerts' : `${alerts.length} quality alert(s)`}</strong>
            <span>
              {alerts.length === 0
                ? 'Every line is within the configured thresholds.'
                : `${alerts.filter((a) => a.severity === 'critical').length} critical · ${alerts.filter((a) => a.severity === 'warning').length} warning`}
            </span>
          </div>
        </div>
        {alerts.length > 0 && (
          <div className="qm-alert-strip-list">
            {alerts.slice(0, 3).map((alert) => (
              <button type="button" key={alert.fingerprint} className={`qm-alert-chip qm-alert-chip-${alert.severity}`} onClick={() => onOpenAlert?.(alert)}>
                {alert.title}
              </button>
            ))}
            {alerts.length > 3 && <button type="button" className="qm-btn qm-btn-ghost qm-btn-sm" onClick={() => onOpenAlert?.(null)}>View all {alerts.length}</button>}
          </div>
        )}
      </div>

      <div className="qm-dash-grid">
        <Panel
          title="Daily Quality Trend"
          subtitle="Checked quantity, defect quantity and the daily rate — for the current filters."
          className="qm-span-2"
          actions={(
            <Segmented
              ariaLabel="Trend metric"
              items={[{ key: 'defectRate', label: 'Defect Rate' }, { key: 'dhu', label: 'DHU' }]}
              value={metric}
              onChange={setMetric}
            />
          )}
        >
          <TrendChart data={analytics.trend} metric={metric} />
        </Panel>

        <Panel title="Inspection Performance" subtitle="How each inspection point is performing.">
          <FpyGauges data={analytics.performance} />
          <PerformanceCards data={analytics.performance} />
        </Panel>

        <Panel title="Line-wise Quality Comparison" subtitle="Every line ranked by First Pass Yield." className="qm-span-2">
          <LineChart data={analytics.lines} />
        </Panel>

        <Panel title="Defect Pareto Analysis" subtitle="The most frequent defects and the share they account for.">
          <ParetoChart data={analytics.pareto} />
          <SeveritySplit {...severity} />
        </Panel>

        <Panel title="First Pass Yield Analysis" subtitle="The share of pieces that passed with no rework.">
          <div className="qm-fpy-block">
            <div className={`qm-fpy-big qm-tone-${goodHighTone(summary.fpy)}`}>
              <span className="qm-fpy-number">{summary.fpy}%</span>
              <span className="qm-fpy-label">First Pass Yield</span>
            </div>
            <div className="qm-fpy-facts">
              <div><span>First-time passes</span><strong>{fmt(summary.firstPass)}</strong></div>
              <div><span>Reworked pieces</span><strong>{fmt(summary.rework)}</strong></div>
              <div><span>Rejected pieces</span><strong>{fmt(summary.rejected)}</strong></div>
            </div>
            {analytics.performance.map((point) => (
              <div className="qm-fpy-row" key={point.key}>
                <span>{point.label}</span>
                <Bar value={point.fpy} tone={goodHighTone(point.fpy)} />
                <Rate value={point.fpy} tone={goodHighTone(point.fpy)} />
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Worst Performing Lines" subtitle="Where to send the quality engineer first." className="qm-span-2">
          <MiniTable
            columns={[
              { key: 'line', label: 'Line' },
              { key: 'checked', label: 'Checked', align: 'right', render: (r) => fmt(r.checked) },
              { key: 'defective', label: 'Defective', align: 'right', render: (r) => fmt(r.defective) },
              { key: 'defectRate', label: 'Defect Rate', align: 'right', render: (r) => <Rate value={r.defectRate} tone={goodLowTone(r.defectRate)} /> },
              { key: 'dhu', label: 'DHU', align: 'right' },
              { key: 'fpy', label: 'FPY', align: 'right', render: (r) => <Rate value={r.fpy} tone={goodHighTone(r.fpy)} /> },
            ]}
            rows={[...analytics.lines].sort((a, b) => b.defectRate - a.defectRate).slice(0, 5)}
            empty="No line has been inspected in this range."
          />
        </Panel>

        <Panel title="Inspector Performance" subtitle="Checks made and First Pass Yield per inspector.">
          <MiniTable
            columns={[
              { key: 'inspector', label: 'Inspector' },
              { key: 'checked', label: 'Checked', align: 'right', render: (r) => fmt(r.checked) },
              { key: 'fpy', label: 'FPY', align: 'right', render: (r) => <Rate value={r.fpy} tone={goodHighTone(r.fpy)} /> },
            ]}
            rows={analytics.inspectors.slice(0, 6)}
            empty="No inspector has recorded a check yet."
          />
        </Panel>

        <Panel title="Latest Inspections" subtitle="The most recent checks in this range." className="qm-span-3">
          <MiniTable
            columns={[
              { key: 'date', label: 'Date' },
              { key: 'type', label: 'Type', render: (r) => <span className="qm-type-chip">{r.type === 'inline' ? 'Inline' : r.type === 'endline' ? 'End-Line' : 'Final'}</span> },
              { key: 'po', label: 'PO' },
              { key: 'style', label: 'Style' },
              { key: 'line', label: 'Line' },
              { key: 'checked', label: 'Checked', align: 'right', render: (r) => fmt(r.checked) },
              { key: 'defective', label: 'Defect', align: 'right', render: (r) => fmt(r.defective) },
              { key: 'status', label: 'Status', render: (r) => { const s = inspectionStatus(r); return <StatusPill label={s.label} tone={s.tone} dot />; } },
            ]}
            rows={[...rows].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)}
            empty="Nothing has been inspected in this range yet."
          />
        </Panel>
      </div>

      {rows.length === 0 && (
        <EmptyState
          icon="🔍"
          title="No inspections in this range"
          message="Record an inline, end-line or final inspection and the dashboard will fill in automatically."
        />
      )}
    </div>
  );
}
