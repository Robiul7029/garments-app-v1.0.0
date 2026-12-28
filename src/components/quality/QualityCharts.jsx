import React from 'react';

/**
 * ART BUTIQUE GARMENTS ERP — Quality Management charts.
 *
 * Hand-drawn SVG rather than a charting dependency: the module has to print,
 * has to respond to a filter change immediately, and must not add a 200 kB
 * library to a factory app that is used on a phone at the line. Every chart
 * here is a pure function of its data, so it is testable and it never animates
 * a figure a reader would copy.
 *
 * Each chart is INTERACTIVE in the way a manager actually uses it: hovering a
 * bar gives its exact figures, and the ranking charts name the best performer
 * outright rather than leaving it to be inferred from bar length.
 */

const PALETTE = {
  navy: 'var(--qm-chart-navy)',
  indigo: 'var(--qm-chart-indigo)',
  accent: 'var(--qm-chart-accent)',
  good: 'var(--qm-good)',
  warning: 'var(--qm-warning)',
  danger: 'var(--qm-danger)',
  muted: 'var(--qm-muted)',
};

const fmt = (n) => (Number(n) || 0).toLocaleString();
const pct = (n) => `${Number(n) || 0}%`;

/**
 * DAILY QUALITY TREND — a dual view.
 *
 * Bars are the daily checked quantity; the indigo line is the daily defect
 * rate on its own axis, so a small rate stays readable against a large
 * quantity. Each day is a column with a hover title carrying all four figures.
 */
export function TrendChart({ data = [], metric = 'defectRate' }) {
  if (!data.length) {
    return <div className="qm-chart-empty">No inspection data for this range yet.</div>;
  }
  const width = 760;
  const height = 260;
  const pad = { top: 18, right: 44, bottom: 34, left: 52 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const maxQty = Math.max(...data.map((d) => d.checked), 1);
  const maxRate = Math.max(...data.map((d) => Number(d[metric]) || 0), 1);
  const slot = innerW / data.length;
  const barW = Math.max(6, Math.min(46, slot * 0.55));
  const yQty = (v) => pad.top + innerH - (v / maxQty) * innerH;
  const yRate = (v) => pad.top + innerH - (v / maxRate) * innerH;

  const linePoints = data
    .map((d, i) => `${(pad.left + slot * i + slot / 2).toFixed(1)},${yRate(d[metric]).toFixed(1)}`)
    .join(' ');

  const ticks = [0, 0.5, 1];

  return (
    <div className="qm-chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="qm-chart-svg" role="img"
        aria-label={`Daily quality trend: ${data.length} days`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH * t} y2={pad.top + innerH * t}
              className="qm-chart-grid" />
            <text x={pad.left - 8} y={pad.top + innerH * t + 4} className="qm-chart-axis" textAnchor="end">
              {fmt(Math.round(maxQty * (1 - t)))}
            </text>
            <text x={width - pad.right + 8} y={pad.top + innerH * t + 4} className="qm-chart-axis" textAnchor="start">
              {`${Math.round(maxRate * (1 - t))}%`}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.left + slot * i + (slot - barW) / 2;
          const y = yQty(d.checked);
          return (
            <g key={d.date} className="qm-chart-col">
              <title>{`${d.date} · Checked ${fmt(d.checked)} · Defective ${fmt(d.defective)} · Defect Rate ${pct(d.defectRate)} · DHU ${d.dhu}`}</title>
              <rect x={x} y={y} width={barW} height={Math.max(0, pad.top + innerH - y)} rx="4" fill={PALETTE.indigo} opacity="0.85" />
              <text x={x + barW / 2} y={height - 14} className="qm-chart-axis" textAnchor="middle">
                {data.length > 10 ? d.date.slice(5) : d.date.slice(5)}
              </text>
            </g>
          );
        })}
        <polyline points={linePoints} fill="none" stroke={PALETTE.accent} strokeWidth="2.4" strokeLinejoin="round" />
        {data.map((d, i) => (
          <circle key={`p-${d.date}`} cx={pad.left + slot * i + slot / 2} cy={yRate(d[metric])} r="3.4"
            fill={PALETTE.accent} className="qm-chart-point">
            <title>{`${d.date} · ${metric === 'defectRate' ? 'Defect Rate' : 'DHU'} ${pct(d[metric])}`}</title>
          </circle>
        ))}
      </svg>
      <div className="qm-chart-legend">
        <span><i className="qm-legend-swatch" style={{ background: PALETTE.indigo }} /> Checked Qty</span>
        <span><i className="qm-legend-swatch" style={{ background: PALETTE.accent }} /> {metric === 'defectRate' ? 'Defect Rate' : 'DHU'}</span>
      </div>
    </div>
  );
}

/**
 * LINE-WISE COMPARISON — a ranked horizontal bar chart of First Pass Yield.
 * The best line is labelled outright; the worst is flagged.
 */
export function LineChart({ data = [] }) {
  if (!data.length) return <div className="qm-chart-empty">No line has been inspected in this range.</div>;
  const best = data[0];
  const worst = data[data.length - 1];
  return (
    <div className="qm-bars">
      <div className="qm-bars-caption">
        <span className="qm-good-text">Best: {best.line} · FPY {pct(best.fpy)}</span>
        <span className="qm-danger-text">Lowest: {worst.line} · FPY {pct(worst.fpy)}</span>
      </div>
      {data.map((line, index) => (
        <div className="qm-bar-row" key={line.line}>
          <span className="qm-bar-rank">{index + 1}</span>
          <span className="qm-bar-label" title={line.line}>{line.line}</span>
          <div className="qm-bar-track">
            <div
              className={`qm-bar-fill ${line.fpy >= 95 ? 'good' : line.fpy >= 90 ? 'warning' : 'danger'}`}
              style={{ width: `${Math.max(2, Math.min(100, line.fpy))}%` }}
              title={`${line.line} · Checked ${fmt(line.checked)} · Defect Rate ${pct(line.defectRate)} · DHU ${line.dhu}`}
            />
          </div>
          <span className="qm-bar-value">{pct(line.fpy)}</span>
          <span className="qm-bar-meta">{fmt(line.checked)} pcs</span>
        </div>
      ))}
    </div>
  );
}

/** DEFECT PARETO — ranked bars plus the cumulative 80/20 line. */
export function ParetoChart({ data = [] }) {
  if (!data.length) return <div className="qm-chart-empty">No defects recorded for this range.</div>;
  const width = 760;
  const height = 240;
  const pad = { top: 16, right: 44, bottom: 62, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(...data.map((d) => d.qty), 1);
  const slot = innerW / data.length;
  const barW = Math.max(8, Math.min(44, slot * 0.6));
  const y = (v) => pad.top + innerH - (v / max) * innerH;
  const yCum = (v) => pad.top + innerH - (v / 100) * innerH;
  const cum = data.map((d, i) => `${pad.left + slot * i + slot / 2},${yCum(d.cumulative)}`).join(' ');

  return (
    <div className="qm-chart">
      <svg viewBox={`0 0 ${width} ${height}`} className="qm-chart-svg" role="img" aria-label="Defect Pareto analysis">
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH * t} y2={pad.top + innerH * t} className="qm-chart-grid" />
            <text x={pad.left - 8} y={pad.top + innerH * t + 4} className="qm-chart-axis" textAnchor="end">
              {`${Math.round(max * (1 - t))}`}
            </text>
          </g>
        ))}
        {data.slice(0, 12).map((d, i) => (
          <g key={d.name}>
            <title>{`#${d.rank} ${d.name} · ${d.qty} occurrence(s) · ${pct(d.share)} of defects · cumulative ${pct(d.cumulative)}`}</title>
            <rect x={pad.left + slot * i + (slot - barW) / 2} y={y(d.qty)} width={barW}
              height={Math.max(0, pad.top + innerH - y(d.qty))} rx="3"
              fill={d.cumulative <= 80 ? PALETTE.danger : PALETTE.muted} opacity="0.85" />
            <text x={pad.left + slot * i + slot / 2} y={height - 40} className="qm-chart-axis" textAnchor="end"
              transform={`rotate(-32 ${pad.left + slot * i + slot / 2} ${height - 40})`}>
              {d.name.length > 16 ? `${d.name.slice(0, 15)}…` : d.name}
            </text>
          </g>
        ))}
        <polyline points={cum} fill="none" stroke={PALETTE.accent} strokeWidth="2" />
        {data.slice(0, 12).map((d, i) => (
          <circle key={`c-${d.name}`} cx={pad.left + slot * i + slot / 2} cy={yCum(d.cumulative)} r="3" fill={PALETTE.accent} />
        ))}
      </svg>
      <div className="qm-chart-legend">
        <span><i className="qm-legend-swatch" style={{ background: PALETTE.danger }} /> Occurrences (top 80%)</span>
        <span><i className="qm-legend-swatch" style={{ background: PALETTE.accent }} /> Cumulative %</span>
      </div>
    </div>
  );
}

/** INSPECTION PERFORMANCE — a card per inspection point with its FPY meter. */
export function PerformanceCards({ data = [] }) {
  return (
    <div className="qm-perf-grid">
      {data.map((point) => (
        <div className="qm-perf-card" key={point.key}>
          <div className="qm-perf-head">
            <span className="qm-perf-icon" aria-hidden="true">{point.icon}</span>
            <span className="qm-perf-title">{point.label}</span>
          </div>
          <dl className="qm-perf-list">
            <div><dt>Checked</dt><dd>{fmt(point.checked)}</dd></div>
            <div><dt>Defect Rate</dt><dd>{pct(point.defectRate)}</dd></div>
            <div><dt>DHU</dt><dd>{point.dhu}</dd></div>
            <div><dt>Checks</dt><dd>{point.entries}</dd></div>
          </dl>
        </div>
      ))}
    </div>
  );
}

function goodHighTone(value) {
  const n = Number(value) || 0;
  if (n >= 95) return 'good';
  if (n >= 90) return 'warning';
  return 'danger';
}

/** FIRST PASS YIELD BY INSPECTION POINT — a compact gauge row. */
export function FpyGauges({ data = [] }) {
  return (
    <div className="qm-gauges">
      {data.map((point) => {
        const tone = goodHighTone(point.fpy);
        const radius = 44;
        const circumference = 2 * Math.PI * radius;
        const dash = (Math.max(0, Math.min(100, point.fpy)) / 100) * circumference;
        return (
          <div className="qm-gauge" key={point.key}>
            <svg viewBox="0 0 110 110" className="qm-gauge-svg" role="img" aria-label={`${point.label} First Pass Yield ${point.fpy}%`}>
              <circle cx="55" cy="55" r={radius} className="qm-gauge-track" />
              <circle
                cx="55" cy="55" r={radius}
                className={`qm-gauge-arc ${tone}`}
                strokeDasharray={`${dash} ${circumference - dash}`}
                transform="rotate(-90 55 55)"
              />
              <text x="55" y="60" textAnchor="middle" className="qm-gauge-text">{pct(point.fpy)}</text>
            </svg>
            <span className="qm-gauge-label">{point.shortLabel}</span>
          </div>
        );
      })}
    </div>
  );
}

/** A compact table used inside the dashboard cards (top N lists). */
export function MiniTable({ columns = [], rows = [], empty = 'No data' }) {
  if (!rows.length) return <div className="qm-chart-empty">{empty}</div>;
  return (
    <div className="qm-mini-table-wrap">
      <table className="qm-mini-table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'right' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id ?? row.key ?? index}>
              {columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? 'right' : ''}>{c.render ? c.render(row) : row[c.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A defect-severity split — three stacked segments with a legend. */
export function SeveritySplit({ critical = 0, major = 0, minor = 0 }) {
  const total = critical + major + minor;
  if (!total) return <div className="qm-chart-empty">No defects recorded.</div>;
  const share = (n) => `${Math.round((n / total) * 100)}%`;
  return (
    <div className="qm-severity-split">
      <div className="qm-severity-bar">
        {critical > 0 && <span className="danger" style={{ width: share(critical) }} />}
        {major > 0 && <span className="warning" style={{ width: share(major) }} />}
        {minor > 0 && <span className="good" style={{ width: share(minor) }} />}
      </div>
      <ul className="qm-severity-legend">
        <li><i className="danger" /> Critical <strong>{fmt(critical)}</strong></li>
        <li><i className="warning" /> Major <strong>{fmt(major)}</strong></li>
        <li><i className="good" /> Minor <strong>{fmt(minor)}</strong></li>
      </ul>
    </div>
  );
}
