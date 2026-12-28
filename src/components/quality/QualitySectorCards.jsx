import React, { useMemo } from 'react';
import { summariseInspections, summariseRework, defectPareto } from '../../config/qualityEngine';

/**
 * ART BUTIQUE GARMENTS ERP — the Quality sector cards.
 *
 * The Quality Control screen used to carry a row of sub-menu buttons (Inline QC,
 * End-Line QC, Final QC, Defect Library, Rework). A button that only says a name
 * tells the reader nothing about the sector behind it, so the buttons are
 * replaced by these cards: each one shows the sector's headline figures and is
 * itself the way in — clicking it opens that sector's detailed view.
 *
 * The same component is used on the main enterprise dashboard, so the two
 * screens show the SAME numbers from the SAME rows. Nothing is computed twice.
 *
 * @param {object}   props
 * @param {Array}    props.rows      every inspection row (inline + end-line + final)
 * @param {Array}    props.rework    rework jobs, already carrying their figures
 * @param {Array}    props.defects   the defect library
 * @param {Function} props.onOpen    (sectorKey) => void — the card's click handler
 * @param {string}   props.active    the sector currently open, if any
 * @param {boolean}  props.compact   a tighter layout for the main dashboard
 */
export default function QualitySectorCards({
  rows = [], rework = [], defects = [], onOpen, active = '', compact = false,
}) {
  const sectors = useMemo(() => buildSectors({ rows, rework, defects }), [rows, rework, defects]);

  return (
    <div className={`qm-sector-grid${compact ? ' qm-sector-grid-compact' : ''}`}>
      {sectors.map((sector) => (
        <button
          key={sector.key}
          type="button"
          className={`qm-sector-card qm-sector-${sector.tone}${active === sector.key ? ' qm-sector-active' : ''}`}
          onClick={() => onOpen?.(sector.key)}
          aria-label={`Open ${sector.title}`}
        >
          <span className="qm-sector-head">
            <span className="qm-sector-icon" aria-hidden="true">{sector.icon}</span>
            <span className="qm-sector-title">{sector.title}</span>
            <span className="qm-sector-arrow" aria-hidden="true">→</span>
          </span>

          <span className="qm-sector-value">
            {sector.value}
            {sector.unit && <span className="qm-sector-unit">{sector.unit}</span>}
          </span>
          <span className="qm-sector-caption">{sector.caption}</span>

          <span className="qm-sector-stats">
            {sector.stats.map((stat) => (
              <span className="qm-sector-stat" key={stat.label}>
                <span className="qm-sector-stat-label">{stat.label}</span>
                <strong className={`qm-sector-stat-value${stat.tone ? ` qm-sector-stat-${stat.tone}` : ''}`}>{stat.value}</strong>
              </span>
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}

const fmt = (n) => (Number(n) || 0).toLocaleString();

/**
 * The five sectors, each with its headline figure and two supporting stats.
 *
 * Every number is derived from the rows the caller passed in — the same
 * `summariseInspections` / `summariseRework` the detail screens use, so a card
 * can never disagree with the table it opens.
 */
export function buildSectors({ rows = [], rework = [], defects = [] } = {}) {
  const byType = (type) => rows.filter((row) => row.type === type);
  const inline = summariseInspections(byType('inline'));
  const endline = summariseInspections(byType('endline'));
  const final = summariseInspections(byType('final'));
  const reworkSummary = summariseRework(rework);
  const pareto = defectPareto(rows);
  const libraryCount = Array.isArray(defects) ? defects.length : 0;

  return [
    {
      key: 'inline',
      title: 'Inline QC',
      icon: '🔎',
      tone: 'info',
      value: fmt(inline.checked),
      unit: 'pcs',
      caption: `${fmt(inline.entries)} check${inline.entries === 1 ? '' : 's'} on the line`,
      stats: [
        { label: 'Defect Rate', value: `${inline.defectRate}%`, tone: inline.defectRate > 6 ? 'danger' : inline.defectRate > 3 ? 'warning' : 'good' },
        { label: 'DHU', value: inline.dhu, tone: inline.dhu > 8 ? 'danger' : inline.dhu > 4 ? 'warning' : 'good' },
      ],
    },
    {
      key: 'endline',
      title: 'End-Line QC',
      icon: '🧵',
      tone: 'good',
      value: fmt(endline.checked),
      unit: 'pcs',
      caption: `${fmt(endline.entries)} finished-body check${endline.entries === 1 ? '' : 's'}`,
      stats: [
        { label: 'First Pass Yield', value: `${endline.fpy}%`, tone: endline.fpy >= 95 ? 'good' : endline.fpy >= 90 ? 'warning' : 'danger' },
        { label: 'Rework / Reject', value: `${fmt(endline.rework)} / ${fmt(endline.rejected)}` },
      ],
    },
    {
      key: 'final',
      title: 'Final QC',
      icon: '✅',
      tone: 'accent',
      value: fmt(final.checked),
      unit: 'pcs',
      caption: `${fmt(final.entries)} AQL lot${final.entries === 1 ? '' : 's'} inspected`,
      stats: [
        { label: 'Critical Defects', value: fmt(final.critical), tone: final.critical > 0 ? 'danger' : 'good' },
        { label: 'Pass Rate', value: `${final.passRate}%`, tone: final.passRate >= 95 ? 'good' : final.passRate >= 90 ? 'warning' : 'danger' },
      ],
    },
    {
      key: 'defects',
      title: 'Defect Library',
      icon: '🐞',
      tone: 'warning',
      value: fmt(libraryCount),
      unit: 'defects',
      caption: libraryCount === 0 ? 'No defects catalogued yet' : 'Catalogued defect types',
      stats: [
        { label: 'Most Frequent', value: pareto[0]?.name || '—' },
        { label: 'Recorded', value: fmt(pareto.reduce((sum, d) => sum + (Number(d.count) || 0), 0)) },
      ],
    },
    {
      key: 'rework',
      title: 'Rework',
      icon: '🛠️',
      tone: reworkSummary.open > 0 ? 'danger' : 'good',
      value: fmt(reworkSummary.open),
      unit: 'open',
      caption: `${fmt(reworkSummary.jobs)} job${reworkSummary.jobs === 1 ? '' : 's'} in total`,
      stats: [
        { label: 'Pending Qty', value: fmt(reworkSummary.pending), tone: reworkSummary.pending > 0 ? 'warning' : 'good' },
        { label: 'Repaired', value: fmt(reworkSummary.passed), tone: 'good' },
      ],
    },
  ];
}
