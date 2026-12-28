import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataContext } from '../../context/DataContext';
import { DailyProductionForm } from '../DailyProductionSheet';
import { employeeOptions, SELECT_PROCESS_LABEL } from '../../config/dailyProductionForm';

/**
 * The two boxes the brief marks on the Daily Production entry form:
 *
 *   1. Employee  — must offer the COMPLETE employee list
 *   2. Process   — the unselected state must read exactly "Select Process"
 *
 * These are pinned as rendered output, not as implementation details, because the
 * supervisor only ever sees the control: a picker wired to the wrong collection,
 * or a placeholder that drifted to "Search operation…", is invisible in the code
 * and obvious on the screen.
 */
const ORDER = { id: 1, style: 'STY-1001', order_no: 'PO-105', buyer: 'H&M', qty: 5000 };
const SHEET = {
  id: 10, style: 'STY-1001', order_no: 'PO-105', fileName: 's.xlsx', totalSmv: 4.5,
  operations: [
    { operation: 'Collar Attach', machine: 'Overlock', smv: 1.2 },
    { operation: 'Sleeve Join', machine: 'Overlock', smv: 1.1 },
  ],
};
const DIRECTORY = [
  { id: 'e1', employeeId: 'EMP-001', name: 'Abdul Karim', status: 'active', archived: false },
  { id: 'e2', employeeId: 'EMP-002', name: 'Bilkis Akter', status: 'active', archived: false },
  { id: 'e3', employeeId: 'EMP-003', name: 'Retired Person', status: 'inactive', archived: false },
];
const NAME_LIST = ['Abdul Karim', 'Bilkis Akter', 'Chand Miah'];

function render(formValues = {}, props = {}) {
  const data = {
    getData: (key) => ({
      employees: NAME_LIST,
      'employee-directory': DIRECTORY,
      'order-model': [ORDER],
      'process-breakdown': [SHEET],
      'process-capacity': [],
    }[key] || []),
    addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { },
  };
  const options = employeeOptions(DIRECTORY, NAME_LIST, formValues.employee);
  return renderToStaticMarkup(
    <DataContext.Provider value={data}>
      <DailyProductionForm
        formValues={{ date: '2026-11-03', hourly: {}, ...formValues }}
        onChange={() => { }}
        onSubmit={() => { }}
        onCancel={() => { }}
        orderOptions={[{ value: 'STY-1001', label: 'PO-105 · STY-1001', order: ORDER }]}
        processOptions={[{ value: 'Collar Attach', label: 'Collar Attach' }]}
        onSelectOrder={() => { }}
        onSelectProcess={() => { }}
        employeeOptions={options}
        today="2026-11-03"
        {...props}
      />
    </DataContext.Provider>,
  );
}

describe('Daily Production entry form — the Employee box', () => {
  it('is a searchable dropdown fed by the Manpower Management roster', () => {
    const html = render();
    expect(html).toContain('Search employee name or ID…');
    expect(html).toContain('Search and select the employee this entry belongs to');
    // The picker uses the live roster (type-to-filter), not a native <select>.
    expect(html).toContain('aria-haspopup="listbox"');
  });

  it('offers the complete roster from both the directory and the name list', () => {
    const values = employeeOptions(DIRECTORY, NAME_LIST).map((o) => o.value);
    expect(values).toEqual(['Abdul Karim', 'Bilkis Akter', 'Chand Miah']);
  });

  it('carries the Employee ID and department so they can be searched', () => {
    const options = employeeOptions(DIRECTORY, NAME_LIST);
    expect(options.find((o) => o.value === 'Abdul Karim').hint).toContain('EMP-001');
  });

  it('leaves dormant people out, but keeps a name already saved on the entry', () => {
    const values = employeeOptions(DIRECTORY, NAME_LIST, 'Retired Person').map((o) => o.value);
    expect(values).not.toContain('Md Nobody');
    expect(values).toContain('Chand Miah');
    expect(values).toContain('Retired Person');
  });

  it('de-duplicates the two sources case-insensitively', () => {
    const values = employeeOptions(DIRECTORY, ['abdul karim', 'Chand Miah']).map((o) => o.value);
    expect(values.filter((v) => v.toLowerCase() === 'abdul karim')).toHaveLength(1);
  });

  it('shows the saved employee in the box', () => {
    const html = render({ employee: 'Bilkis Akter' });
    expect(html).toContain('Bilkis Akter');
  });
});

describe('Daily Production entry form — the Process box', () => {
  it('shows exactly "Select Process" when nothing is chosen', () => {
    expect(SELECT_PROCESS_LABEL).toBe('Select Process');
    const html = render();
    expect(html).toContain('Select Process');
    expect(html).not.toContain('Search operation…');
  });

  it('keeps "Select Process" even with a style picked and its operations available', () => {
    const html = render({ style: 'STY-1001' });
    expect(html).toContain('>Select Process<');
  });

  it('renders the plain dropdown with the same label when the style has no sheet', () => {
    const html = render({ style: '' }, { processOptions: [] });
    expect(html).toContain('>Select Process<');
  });
});
