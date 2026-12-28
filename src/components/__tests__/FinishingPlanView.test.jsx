import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildFinishingPlan, buildStyleColourBreakdown, finishingStatus, finishedPercent, daysLeftLabel,
} from '../FinishingPlanView';

const ORDERS = [
  { id: 1, buyer: 'HILTL', style: 'PECINO', qty: 1000, ship_date: '2099-01-01' },
  { id: 2, buyer: 'HILTL', style: 'PUGLIA', qty: 500, ship_date: '2000-01-01' },
  { id: 3, buyer: 'HILTL', style: 'PALO', qty: 200, ship_date: '2099-06-01' },
];

const PRODUCTION = [
  { style: 'PECINO', quantity: 400 },
  { style: 'PECINO', quantity: 100 },
  { style: 'PUGLIA', quantity: 500 },
];

const FINISHING = [
  { style: 'PECINO', quantity: 250 },
  { style: 'PUGLIA', quantity: 500 },
];

describe('the Finishing Plan', () => {
  it('sums the sewn and finished quantities per style', () => {
    const rows = buildFinishingPlan({ orders: ORDERS, production: PRODUCTION, finishing: FINISHING });
    const pecino = rows.find((r) => r.style === 'PECINO');
    expect(pecino).toMatchObject({ sewnOut: 500, finishedOut: 250, orderQty: 1000, percent: 25 });
  });

  it('marks a style whose finished quantity reached the order as Completed', () => {
    const rows = buildFinishingPlan({ orders: ORDERS, production: PRODUCTION, finishing: FINISHING });
    expect(rows.find((r) => r.style === 'PUGLIA').status).toMatchObject({ key: 'completed', label: 'Completed' });
  });

  it('marks a past ship date that is not finished as Delayed', () => {
    expect(finishingStatus({ orderQty: 500, finishedOut: 100, daysLeft: -3 })).toMatchObject({ key: 'delayed', label: 'Delayed' });
  });

  it('marks a started style with time left as In Progress', () => {
    expect(finishingStatus({ orderQty: 500, finishedOut: 100, daysLeft: 5 })).toMatchObject({ key: 'in-progress', label: 'In Progress' });
  });

  it('marks an untouched style with time left as Not Started', () => {
    expect(finishingStatus({ orderQty: 500, finishedOut: 0, daysLeft: 5 })).toMatchObject({ key: 'not-started', label: 'Not Started' });
  });

  it('sorts the most urgent style first', () => {
    const rows = buildFinishingPlan({ orders: ORDERS, production: PRODUCTION, finishing: FINISHING });
    expect(rows[0].style).toBe('PUGLIA');
  });

  it('caps the progress bar at 100% and never divides by zero', () => {
    expect(finishedPercent(1200, 1000)).toBe(100);
    expect(finishedPercent(0, 0)).toBe(0);
    expect(finishedPercent(250, 1000)).toBe(25);
  });

  it('says the countdown in plain English', () => {
    expect(daysLeftLabel(0)).toBe('Due today');
    expect(daysLeftLabel(1)).toBe('1 day left');
    expect(daysLeftLabel(4)).toBe('4 days left');
    expect(daysLeftLabel(-3)).toBe('3 days overdue');
    expect(daysLeftLabel(null)).toBe('No ship date');
  });

  it('renders the status badges and the progress bars', () => {
    const rows = buildFinishingPlan({ orders: ORDERS, production: PRODUCTION, finishing: FINISHING });
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          {rows.map((row) => (
            <tr key={row.style}>
              <td><span className={`fp-badge fp-badge-${row.status.tone}`}>{row.status.label}</span></td>
              <td><div className="fp-progress-fill" style={{ width: `${row.percent}%` }} /></td>
            </tr>
          ))}
        </tbody>
      </table>,
    );
    expect(html).toContain('Completed');
    expect(html).toContain('In Progress');
    expect(html).toContain('fp-badge-success');
    expect(html).toContain('width:25%');
  });
});

describe('the Finishing Plan colour-wise details', () => {
  const order = {
    id: 1, style: 'ST-200', buyer: 'HILTL', qty: 1000, color: 'Navy, Black',
    color_breakdown: { Navy: 700, Black: 300 },
  };
  const records = [
    { style: 'ST-200', color: 'Navy', packed_qty: 800 },
    { style: 'ST-200', color: 'Black', packed_qty: 200 },
  ];

  it('lists every colour with order qty, completed, balance and extra', () => {
    const detail = buildStyleColourBreakdown({ order, finishing: records });
    expect(detail.colourCount).toBe(2);
    expect(detail.rows).toEqual([
      { colour: 'Navy', orderQty: 700, completed: 800, balance: 0, extra: 100 },
      { colour: 'Black', orderQty: 300, completed: 200, balance: 100, extra: 0 },
    ]);
  });

  it('shows a single colour with no map against the whole order qty', () => {
    const detail = buildStyleColourBreakdown({
      order: { style: 'ST-300', qty: 400, color: 'Grey' },
      finishing: [{ style: 'ST-300', color: 'Grey', packed_qty: 150 }],
    });
    expect(detail.colourCount).toBe(1);
    expect(detail.rows[0]).toMatchObject({ colour: 'Grey', orderQty: 400, completed: 150, balance: 250, extra: 0 });
  });

  it('still lists a colour only seen on a finishing record and gives one row to a colourless style', () => {
    const detail = buildStyleColourBreakdown({
      order: { style: 'ST-400', qty: 300, color: 'Blue' },
      finishing: [
        { style: 'ST-400', color: 'Blue', packed_qty: 100 },
        { style: 'ST-400', color: 'Red', packed_qty: 50 },
      ],
    });
    expect(detail.colourCount).toBe(2);
    expect(detail.rows.map((r) => r.colour)).toEqual(['Blue', 'Red']);

    const bare = buildStyleColourBreakdown({
      order: { style: 'ST-500', qty: 100 },
      finishing: [{ style: 'ST-500', packed_qty: 40 }],
    });
    expect(bare.rows).toHaveLength(1);
    expect(bare.rows[0]).toMatchObject({ orderQty: 100, completed: 40, balance: 60, extra: 0 });
  });
});

describe('the Finishing Plan page layout', () => {
  const source = readFileSync(new URL('../FinishingPlanView.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

  it('starts with the summary cards — no duplicate heading block', () => {
    expect(source).not.toContain('Finishing Department');
    expect(source).not.toContain('Sorted by delivery urgency');
    expect(source).not.toContain('module-header');
    // The KPI strip is the first thing inside the module.
    expect(source).toMatch(/<div className="module finishing-plan">\s*<div className="fp-kpis">/);
  });

  it('makes each style row clickable and opens a colour-wise modal', () => {
    expect(source).toMatch(/className="fp-plan-row"/);
    expect(source).toMatch(/onClick=\{\(\) => setDetailRow\(row\)\}/);
    expect(source).toMatch(/className="erp-modal-backdrop"/);
    expect(source).toMatch(/role="dialog"/);
    // The modal carries all five advertised figures.
    ['Colour', 'Order Qty', 'Completed / Finished', 'Remaining / Balance', 'Extra']
      .forEach((label) => expect(source).toContain(label));
    expect(source).toContain('Total colours:');
  });

  it('freezes the header at the top and the Style column at the left, corner at z-30', () => {
    expect(css).toMatch(/\.fp-plan-table thead th\s*{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*z-index:\s*20;/);
    expect(css).toMatch(/\.fp-plan-table \.fp-plan-sticky-col\s*{[^}]*position:\s*sticky;[^}]*left:\s*0;[^}]*z-index:\s*20;[^}]*background:\s*#11161d;/);
    expect(css).toMatch(/\.fp-plan-table thead th\.fp-plan-corner\s*{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*left:\s*0;[^}]*z-index:\s*30;/);
    expect(source).toContain('fp-plan-sticky-col fp-plan-corner');
  });
});
