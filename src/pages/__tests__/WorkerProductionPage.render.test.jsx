import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DataContext } from '../../context/DataContext';
import { AuthContext } from '../../context/AuthContext';
import { RoleProvider } from '../../context/RoleContext';
import WorkerProductionPage from '../WorkerProductionPage';

/**
 * The Worker Production page, pinned to the restructure the brief asks for:
 *
 *   1. It carries the Daily All-Employee report — the aggregated rows, grouped by
 *      employee, with the hourly breakdown and the day totals.
 *   2. The "New Worker Production Entry" form is gone.
 *   3. Every row offers an explicit Edit and Delete action.
 *   4. The page title and its instruction subtext are gone.
 *
 * The rows are hourly entries, because that is what the report aggregates — the
 * same collection the Daily All-Employee sheet reads.
 */
const today = new Date().toISOString().slice(0, 10);

const ROWS = [
  { id: 1, date: today, employee: 'Md Robiul Islam', style: 'STY-1001', order_no: 'PO-105', line_no: 'Line-03', process: 'Collar Attach', workingHours: 8, hours: { 8: 50, 9: 55 }, dailyTarget: 500 },
  { id: 2, date: today, employee: 'Md Robiul Islam', style: 'STY-1001', order_no: 'PO-105', line_no: 'Line-03', process: 'Sleeve Join', workingHours: 8, hours: { 10: 40 }, dailyTarget: 400 },
  { id: 3, date: today, employee: 'Md Sumon', style: 'STY-1001', order_no: 'PO-105', line_no: 'Line-03', process: 'Collar Attach', workingHours: 8, hours: { 8: 30 }, dailyTarget: 500 },
];

const data = {
  getData: (key) => ({ 'hourly-timesheet-rows': ROWS }[key] || []),
  addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { }, setRaw: () => { },
};

const auth = {
  user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true },
  loading: false, authReady: true, usersVersion: 0, getLiveStatus: () => 'approved',
};

const html = renderToStaticMarkup(
  <MemoryRouter>
    <AuthContext.Provider value={auth}>
      <DataContext.Provider value={data}>
        <RoleProvider>
          <WorkerProductionPage category={{ icon: '👥', label: 'Sewing Department' }} item={{ icon: '👥', label: 'Worker Production' }} />
        </RoleProvider>
      </DataContext.Provider>
    </AuthContext.Provider>
  </MemoryRouter>,
);

describe('the Worker Production report', () => {
  it('renders the daily all-employee report columns', () => {
    ['Employee', 'Line', 'Order / Style', 'Process Name', 'Target/hr', 'Daily Target (10h)',
      'Total Produced', 'Efficiency %', 'Variance / Due'].forEach((label) => {
      expect(html).toContain(label);
    });
    // The hourly breakdown and the day total row come with it.
    expect(html).toContain('08:00');
    expect(html).toContain('Day total');
  });

  it('shows the individual employee breakdown from the daily view', () => {
    expect(html).toContain('Md Robiul Islam');
    expect(html).toContain('Md Sumon');
    expect(html).toContain('Collar Attach');
    expect(html).toContain('Sleeve Join');
    // One employee, many processes: the name is merged, the process count stated.
    expect(html).toContain('2 processes');
    expect(html).toContain('rowspan="2"');
  });

  it('has no entry form', () => {
    expect(html).not.toContain('New Worker Production Entry');
    expect(html).not.toContain('Save Worker Entry');
    expect(html).not.toContain('Production Date');
    expect(html).not.toContain('Actual Achievement');
  });

  it('offers Edit and Delete on every row', () => {
    const editButtons = html.match(/aria-label="Edit Md Robiul Islam/g) || [];
    const deleteButtons = html.match(/aria-label="Delete Md Robiul Islam/g) || [];
    expect(editButtons.length).toBe(2);
    expect(deleteButtons.length).toBe(2);
    expect(html).toContain('>Edit</button>');
    expect(html).toContain('>Delete</button>');
  });

  it('has no page title or instruction subtext in the body', () => {
    expect(html).not.toContain('rge-dash-title');
    expect(html).not.toContain('<h1');
    expect(html).not.toContain('<h2');
    expect(html).not.toContain('Pick the style, employee and operation');
  });

  it('is strictly English', () => {
    // No Bengali (or other non-Latin) letter anywhere in the rendered page.
    expect(html).not.toMatch(/[\u0980-\u09FF]/);
  });
});
