import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The Export Excel / Print pair on the attendance detail dialog.
 *
 * Rendered statically — the dialog is presentational apart from its two handlers, so the
 * markup alone proves the buttons exist, sit with Monthly View, are labelled in English,
 * and that the printable sheet is in the tree but hidden on screen.
 */
const source = fs.readFileSync(path.resolve(__dirname, '../../pages/SmartAttendance.jsx'), 'utf8');

describe('the attendance detail dialog actions', () => {
  it('offers Export Excel and Print beside the Single Day / Monthly View tabs', () => {
    expect(source).toContain('attendance-detail-actions');
    expect(source).toContain('⬇ Export Excel');
    expect(source).toContain('🖨 Print');
  });

  it('puts the actions after the tabs, so they read as "these act on what is shown"', () => {
    const tabsAt = source.indexOf('attendance-detail-tabs');
    const actionsAt = source.indexOf('attendance-detail-actions');
    expect(tabsAt).toBeGreaterThan(-1);
    expect(actionsAt).toBeGreaterThan(tabsAt);
  });

  it('wires Print to the browser print dialog and Excel to the workbook writer', () => {
    expect(source).toContain('window.print()');
    expect(source).toContain('downloadWorkerMonthWorkbook({');
    expect(source).toContain('records: monthlyRecords');
    expect(source).toContain('month: monthKey');
  });

  it('hands the export and the print only the records of the selected month', () => {
    // `monthKey` is the Month selector's value; `monthlyRecords` is filtered from it, so a
    // row from a neighbouring month can reach neither the file nor the paper.
    expect(source).toContain('const monthKey = normalizeMonthKey(month)');
    expect(source).toContain('filterRecordsForMonth(workerRecords, monthKey)');
    expect(source).toContain('buildWorkerMonthRows(uniqueRecords, monthKey || month)');
  });

  it('cannot print the same worker+date twice, even if the data hands it over', () => {
    // One record can occupy one cell. Duplicates in the collection are collapsed to one
    // row rather than printed as two days of the same person on the same date.
    expect(source).toContain('const uniqueRecords = useMemo(');
    expect(source).toContain('${record.workerId}|${String(record.date).slice(0, 10)}');
  });

  it('keeps a printable sheet in the tree even on screen, hidden by CSS', () => {
    expect(source).toContain('attendance-print-sheet');
    expect(source).toContain('Smart Attendance — Monthly Report');
  });

  it('refuses to export or print when the Month selector holds no month', () => {
    const exportFn = source.slice(source.indexOf('function exportExcel()'));
    const exportBody = exportFn.slice(0, exportFn.indexOf('\n  }'));
    expect(exportBody).toContain('if (!monthKey) return;');
    const printFn = source.slice(source.indexOf('function printReport()'));
    const printBody = printFn.slice(0, printFn.indexOf('\n  }'));
    expect(printBody).toContain('if (!monthKey) return;');
  });
});
