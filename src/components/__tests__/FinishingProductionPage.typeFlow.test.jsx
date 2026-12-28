import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({ getData: vi.fn(), addEntry: vi.fn() }));

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getData: mocks.getData,
    addEntry: mocks.addEntry,
    updateEntry: vi.fn(),
    deleteEntry: vi.fn(),
  }),
}));

vi.mock('../../context/RoleContext', () => ({
  useRole: () => ({ isAdmin: true }),
}));

import FinishingProductionPage from '../FinishingProductionPage';

function fixtures() {
  return {
    'order-model': [{
      id: 'order-1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A',
      color: 'Navy, Black', qty: 500,
    }],
    'finishing-production': [],
    'employee-directory': [
      { id: 'e1', employeeId: 'EMP-001', name: 'Karim Ahmed', designation: 'Operator', status: 'active' },
    ],
    employees: [],
    // The Process Sheet Upload collection the Process dropdown reads.
    'process-breakdown': [{
      id: 'sheet-1', style: 'ST-100', order_no: 'ORD-10',
      operations: [{ operation: 'Iron' }, { operation: 'Fold' }],
    }],
  };
}

describe('New Finishing Entry — the Type → Employee → Process → per-colour output flow', () => {
  it('offers Select Type by default and renders no Employee/Process box until asked', () => {
    const data = fixtures();
    mocks.getData.mockImplementation((key) => data[key] || []);
    const html = renderToStaticMarkup(<FinishingProductionPage />);

    expect(html).toContain('New Finishing Entry');
    expect(html).toContain('Select Type');
    // Packing is no longer a Type — only Finish Output and Employee remain.
    expect(html).toContain('>Finish Output<');
    expect(html).toContain('>Employee<');
    expect(html).not.toContain('>Packing<');
    // The flow is progressive: Type comes first, Colour name right after it, and no
    // Total persons / Employee / Process box appears on a fresh form — so no gap.
    const typeAt = html.indexOf('<span>Type</span>');
    const colourAt = html.indexOf('<span>Colour name</span>');
    expect(typeAt).toBeGreaterThanOrEqual(0);
    expect(typeAt).toBeLessThan(colourAt);
    expect(html).not.toMatch(/<span>Total persons<\/span>/);
    expect(html).not.toMatch(/<span>Process<\/span>/);
    expect(html).not.toContain('fp-output-section');
  });

  it('reads employees from Manpower, processes from Process Sheet Upload, and saves per-colour output', () => {
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');

    // Employees come from the shared Manpower roster builder…
    expect(source).toMatch(/buildEmployeeOptions\(directory, employees,/);
    // …and the processes from the uploaded Process Sheet for the selected style.
    expect(source).toMatch(/processNamesForStyle\(processSheets, \{ style: orderReference\.style/);

    // Employee opens the Employee Name box AND the Process multi-select TOGETHER — the
    // Process box is gated on Type === Employee alone, not on a chosen employee. The
    // inputs are one box per ticked colour, per chosen process.
    expect(source).toMatch(/<span>Employee Name<\/span>/);
    expect(source).toMatch(/form\.entry_type === TYPE_EMPLOYEE && \(/);
    expect(source).not.toMatch(/form\.finishing_employee && \(/);
    expect(source).toMatch(/<\/span>\s*<SearchableSelect\s+multiple/);
    // Employee opens the per-colour OUTPUT boxes, one per ticked colour, per process.
    expect(source).toMatch(/form\.entry_type === TYPE_EMPLOYEE && outputVisible && \(/);
    expect(source).toMatch(/colorRows\.map\(\(color\) => \(\s*<label className="form-field fp-output-cell"/);

    // The DETAILED per-colour rows are gated on Finish Output alone — the output boxes
    // are gated on Employee — so the two never render together.
    expect(source).toMatch(/form\.entry_type === TYPE_FINISH_OUTPUT && colorRows\.length > 0 && \(/);
    expect(source).toMatch(/const usingTypeFlow = form\.entry_type === TYPE_EMPLOYEE;/);

    // The entry is saved with its type, employee, processes and per-colour figures while
    // keeping every existing key the report / table read.
    expect(source).toMatch(/finishing_type: form\.entry_type \|\| ''/);
    expect(source).toMatch(/employee_outputs: usingTypeFlow/);
    expect(source).toMatch(/final_finish: usingTypeFlow \? colorOutput : figures\.final/);

    // The colour name box is compact enough to sit beside the Type dropdown.
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.fp-colour-row \.fp-colour-name-field\s*{[^}]*max-width:\s*360px/);
    expect(css).toMatch(/\.fp-output-grid\s*{[^}]*repeat\(auto-fill, minmax\(140px, 1fr\)\)/);
  });

  it('after saving, keeps ONLY the Date and resets every other field to its empty default', () => {
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');
    const resetBody = source.match(/function replaceAfterSave\(\) \{([\s\S]*?)\n  \}/)[1];

    // The Date is preserved — the blank entry is seeded with the form's own date.
    expect(resetBody).toMatch(/setForm\(emptyEntry\(form\.date\)\)/);
    // Nothing else is carried over: no selected order, style or colour list survives.
    expect(resetBody).not.toMatch(/orderSelection|orderColors|colorRows|style|floors|line|table/);
    expect(resetBody).not.toMatch(/Object\.assign/);

    // `emptyEntry` is the default every field resets to: Style No, Supervisor, Type,
    // colours, Employee/Process and the per-colour figures all start blank.
    const emptyBody = source.match(/function emptyEntry\(date = todayKey\(\)\) \{([\s\S]*?)\n  \};/)[1];
    ['orderSelection', 'style', 'supervisor', 'entry_type', 'finishing_employee', 'total_persons']
      .forEach((key) => expect(emptyBody).toMatch(new RegExp(`${key}: ''`)));
    expect(emptyBody).toMatch(/finishing_processes: \[\]/);
    expect(emptyBody).toMatch(/colorRows: \[\]/);
    expect(emptyBody).toMatch(/colorEntries: \{\}/);
  });
});
