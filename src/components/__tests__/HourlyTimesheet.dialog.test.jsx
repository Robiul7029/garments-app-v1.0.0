import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataContext } from '../../context/DataContext';
import { AuthContext } from '../../context/AuthContext';
import HourlyTimesheet from '../HourlyTimesheet';

/**
 * THE QC PRODUCT CHECK AS A DIALOG.
 *
 * The Quality Control screen's "New Inspection" button opens THIS form — the same
 * one the Daily Production tab uses — so the colour cards, the five figures, the OK
 * formula and the defect rows are identical however a check is entered. These pin
 * that contract: the dialog shell, the fields, and the absence of the Daily
 * Production chrome that has no place in a Quality dialog.
 */

const LIBRARY = [
  { name: 'Skip Stitch', category: 'Stitching Defects', severity: 'Major', code: 'ST-01' },
];

function renderDialog(entry = {}) {
  const data = {
    getData: (key) => ({
      'hourly-timesheet-rows': [],
      employees: [],
      'order-model': [{ id: 1, order_no: 'PO-105', style: 'STY-1', buyer: 'H&M', qty: 5000, color: 'Navy, White' }],
      'process-breakdown': [],
      'process-capacity': [],
      'employee-directory': [],
      defectCategories: LIBRARY,
    }[key] || []),
    addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { }, setRaw: () => { },
  };
  const auth = { user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true }, loading: false, authReady: true, usersVersion: 0 };
  return renderToStaticMarkup(
    <AuthContext.Provider value={auth}>
      <DataContext.Provider value={data}>
        <HourlyTimesheet hostedAsDialog open defectLibrary={LIBRARY} defaultEntry={entry} />
      </DataContext.Provider>
    </AuthContext.Provider>,
  );
}

describe('the QC Product Check dialog', () => {
  it('opens as a dialog, on the QC form, without the Daily Production chrome', () => {
    const html = renderDialog({ check_type: 'End Line Check', order_no: 'PO-105' });
    expect(html).toContain('hourly-dialog-backdrop');
    expect(html).toContain('hourly-dialog');
    expect(html).toContain('role="dialog"');
    // The four-mode selector belongs to Daily Production, not to a Quality dialog.
    expect(html).not.toContain('hourly-entry-modes');
    // Nor the Working Day bar or the daily totals.
    expect(html).not.toContain('Working Day');
    expect(html).not.toContain('Daily totals');
    // And the old inspection dialog is NOT used.
    expect(html).not.toContain('qm-form-type-switch');
  });

  it('opens per-colour quantity cards without the duplicate aggregate row', () => {
    const html = renderDialog({
      check_type: 'End Line Check',
      order_no: 'PO-105',
      qc_colors: ['Navy', 'White'],
      qc_color_data: {
        Navy: { checked: 500, alter: 20, defect: 10, rework: 5 },
        White: { checked: 300, alter: 8, defect: 2, rework: 1 },
      },
    });
    // One card per colour, plus the read-only Total card and per-colour rate panels.
    expect(html).not.toContain('qc-grid qc-grid-five');
    expect(html).not.toContain('hourly-grid-head');
    expect(html).toContain('qc-color-data-list');
    expect(html).toContain('qc-color-data-total');
    expect(html).toContain('aria-label="Navy total checked"');
    expect(html).toContain('aria-label="White total checked"');
    expect(html).not.toContain('aria-label="QC percentages"');
    expect(html).toContain('aria-label="Navy calculated figures"');
    // Navy 500 - (20 + 10) = 470; White 300 - 10 = 290; total 760. Rework is
    // reported but not subtracted.
    expect(html).toContain('value="470"');
    expect(html).toContain('value="290"');
    expect(html).toContain('>760<');
  });

  it('offers the check types the Quality screen offers, including Final QC', () => {
    const html = renderDialog({ check_type: 'Inline Check' });
    ['Inline Check', 'End Line Check', 'Final QC Check'].forEach((t) => expect(html).toContain(t));
  });

  it('uses the shared four-column defect row', () => {
    const html = renderDialog({
      check_type: 'End Line Check',
      order_no: 'PO-105',
      qc_defects: [{ name: 'Skip Stitch', category: 'Stitching Defects', severity: 'Major', qty: 3 }],
    });
    expect(html).toContain('qc-defect-row');
    expect(html).toContain('aria-label="Defect type for row 1"');
    expect(html).toContain('aria-label="Category for row 1"');
    expect(html).toContain('aria-label="Severity for row 1"');
    expect(html).toContain('aria-label="Pieces with defect, row 1"');
  });

  it('derives OK Pcs from the colour card', () => {
    const html = renderDialog({
      check_type: 'End Line Check', order_no: 'PO-105', qc_colors: ['Navy'],
      qc_color_data: { Navy: { checked: 500, alter: 22 } },
    });
    expect(html).not.toContain('aria-label="QC percentages"');
    expect(html).toContain('aria-label="Navy calculated figures"');
    expect(html).toContain('>478<');
  });
});
