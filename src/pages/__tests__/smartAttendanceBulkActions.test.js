import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The master action bar above the Monthly Summary table.
 *
 * Layout claims are checked against the rendered ORDER in the source: the buttons must
 * come BEFORE the summary table and sit inside the same Monthly Summary section, or a
 * user reading the screen would take them for row actions.
 */
const source = fs.readFileSync(path.resolve(__dirname, '../../pages/SmartAttendance.jsx'), 'utf8');

describe('the monthly summary master actions', () => {
  it('offers both bulk actions, labelled in English', () => {
    expect(source).toContain('⬇ Export All Excel');
    expect(source).toContain('🖨 Print All Report');
  });

  it('places the action bar above the summary table inside the monthly section', () => {
    const monthlyOpen = source.indexOf("activeSection === 'monthly' && <>");
    const bar = source.indexOf('attendance-summary-actions');
    const table = source.indexOf('Total Overtime (Hours)</th>');
    expect(monthlyOpen).toBeGreaterThan(-1);
    expect(bar).toBeGreaterThan(monthlyOpen);
    expect(table).toBeGreaterThan(bar);
  });

  it('exports through the bulk workbook writer, not a per-worker one', () => {
    expect(source).toContain('downloadMonthlySummaryWorkbook({');
    expect(source).toContain('records: monthlyRecords');
    expect(source).toContain('month: selectedMonth');
  });

  it('prints through the browser dialog and refuses to print an empty month', () => {
    expect(source).toContain('function printAllReport()');
    expect(source).toContain('There is no attendance summary for this month to print yet.');
    expect(source).toContain('window.print()');
  });

  it('keeps a batch sheet in the tree, built from the same rows as the table', () => {
    expect(source).toContain('attendance-print-bulk');
    expect(source).toContain('Smart Attendance — Monthly Summary Report');
    expect(source).toContain('monthlySummaryRows.map');
  });
});
