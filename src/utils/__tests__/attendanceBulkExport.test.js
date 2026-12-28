import { describe, it, expect } from 'vitest';
import {
  buildMonthlySummaryRows,
  monthlySummaryTotals,
  buildMonthDailyBreakdown,
} from '../attendanceExport';

/**
 * "Export All Excel" / "Print All Report" — the whole factory's month.
 *
 * The summary sheet must be the table exactly (same columns, same order, same totals),
 * and the detail sheet must be every entry A to Z by worker — that ordering is what
 * makes the printed/swreadsheet register readable without sorting it by hand.
 */
const SUMMARIES = [
  {
    worker: { workerId: 'W-2', employeeId: 'EMP-002', name: 'Rina Akter' },
    workerId: 'W-2', name: 'Rina Akter', department: 'Cutting',
    workingDays: 20, present: 18, absent: 2, late: 1, leave: 1, overtime: 3.5,
  },
  {
    worker: { workerId: 'W-1', employeeId: 'EMP-001', name: 'Salma Khatun' },
    workerId: 'W-1', name: 'Salma Khatun', department: 'Sewing',
    workingDays: 22, present: 20, absent: 0, late: 2, leave: 0, overtime: 6.25,
  },
];

const RECORDS = [
  { workerId: 'W-1', userName: 'Salma Khatun', date: '2026-11-02', department: 'Sewing', inTime: '08:00', outTime: '18:30', status: 'Present', lateMinutes: 0 },
  { workerId: 'W-2', userName: 'Rina Akter', date: '2026-11-01', department: 'Cutting', inTime: '08:45', outTime: '19:30', status: 'Late', lateMinutes: 45 },
  { workerId: 'W-1', userName: 'Salma Khatun', date: '2026-11-01', department: 'Sewing', inTime: '08:00', outTime: '18:30', status: 'Present', lateMinutes: 0 },
  { workerId: 'W-9', userName: 'Old Worker', date: '2026-10-15', inTime: '08:00', outTime: '18:30', status: 'Present' },
];

describe('the bulk monthly export', () => {
  it('uses the same columns as the Monthly Summary table, in table order', () => {
    const rows = buildMonthlySummaryRows(SUMMARIES);
    expect(Object.keys(rows[0])).toEqual([
      'Sl No', 'Employee ID', 'Worker Name', 'Department',
      'Total Working Days', 'Total Present', 'Total Absent',
      'Total Late', 'Total Leave', 'Total Overtime (Hours)',
    ]);
  });

  it('numbers the workers and keeps the row order the table shows', () => {
    const rows = buildMonthlySummaryRows(SUMMARIES);
    expect(rows.map((r) => r['Sl No'])).toEqual([1, 2]);
    expect(rows[0]['Worker Name']).toBe('Rina Akter');
  });

  it('rounds overtime to two places, so the sheet matches the screen', () => {
    const rows = buildMonthlySummaryRows(SUMMARIES);
    expect(rows[1]['Total Overtime (Hours)']).toBe(6.25);
  });

  it('totals every column for the footer line', () => {
    const totals = monthlySummaryTotals(buildMonthlySummaryRows(SUMMARIES));
    expect(totals).toEqual({
      workers: 2,
      workingDays: 42,
      present: 38,
      absent: 2,
      late: 3,
      leave: 1,
      overtime: 9.75,
    });
  });

  it('is empty-but-safe when the table is empty', () => {
    expect(buildMonthlySummaryRows([])).toEqual([]);
    expect(monthlySummaryTotals([]).workers).toBe(0);
  });

  it('lists only this month\'s entries, A to Z by worker then date', () => {
    const rows = buildMonthDailyBreakdown(RECORDS, '2026-11');
    expect(rows).toHaveLength(3); // the October row is excluded
    expect(rows.map((r) => `${r['Worker Name']} ${r.Date}`)).toEqual([
      'Rina Akter 2026-11-01',
      'Salma Khatun 2026-11-01',
      'Salma Khatun 2026-11-02',
    ]);
  });

  it('carries the worker name and ID on every detail row, so it reads on its own', () => {
    const [first] = buildMonthDailyBreakdown(RECORDS, '2026-11');
    expect(first['Worker Name']).toBe('Rina Akter');
    expect(first['Worker ID']).toBe('W-2');
    // 19:30 is 3h on the clock past the weekend's 16:30 shift close.
    expect(first['OT Hours']).toBe(3);
  });

  it('returns nothing for an unreadable month rather than all records', () => {
    expect(buildMonthDailyBreakdown(RECORDS, '')).toEqual([]);
  });
});
