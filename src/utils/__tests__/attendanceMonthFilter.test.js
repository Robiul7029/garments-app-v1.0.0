import { describe, it, expect } from 'vitest';
import {
  buildWorkerMonthRows,
  workerMonthTotals,
  buildMonthDailyBreakdown,
} from '../attendanceExport';
import { isInMonth } from '../attendance';

/**
 * An EMPTY month must print empty.
 *
 * The bug this pins: rows were indexed by DAY OF MONTH alone, so "5th" was one key. An
 * unpopulated November pulled another month's 5th into the November 5th row — the print
 * showed a full day of August's attendance under a November date. A month with no
 * entries must now read "No Entry" on every one of its days.
 */
const AUGUST = [
  { workerId: 'W-1', userName: 'Salma', date: '2026-08-05', department: 'Sewing', inTime: '08:00', outTime: '18:30', status: 'Present' },
  { workerId: 'W-1', userName: 'Salma', date: '2026-08-06', department: 'Sewing', inTime: '09:10', outTime: '19:00', status: 'Late' },
];

describe('printing a month with no entries', () => {
  it('shows No Entry on every day, never another month\'s rows', () => {
    const rows = buildWorkerMonthRows(AUGUST, '2026-11');
    expect(rows).toHaveLength(30);
    expect(rows.every((row) => row.Status === 'No Entry')).toBe(true);
    expect(rows.every((row) => row.Department === '-')).toBe(true);
    expect(rows.every((row) => row['In-Time'] === '-')).toBe(true);
    // The August data must not have leaked into the November 5th row.
    const nov5 = rows.find((row) => row.Date === '2026-11-05');
    expect(nov5['In-Time']).toBe('-');
    expect(nov5['Out-Time']).toBe('-');
  });

  it('totals an empty month as zero rather than borrowing activity', () => {
    const totals = workerMonthTotals(buildWorkerMonthRows(AUGUST, '2026-11'));
    expect(totals).toEqual({ present: 0, late: 0, absent: 0, leave: 0, unmarked: 30, overtime: 0 });
  });

  it('still reads the month that DOES have the entries', () => {
    const rows = buildWorkerMonthRows(AUGUST, '2026-08');
    const aug5 = rows.find((row) => row.Date === '2026-08-05');
    expect(aug5.Status).toBe('Present');
    expect(rows.find((row) => row.Date === '2026-08-06').Status).toBe('Late');
    expect(rows.filter((row) => row.Status === 'No Entry')).toHaveLength(29); // 31 days - 2
  });

  it('ignores rows from every other month in the daily breakdown', () => {
    const rows = buildMonthDailyBreakdown(AUGUST, '2026-11');
    expect(rows).toEqual([]);
  });

  it('uses the same month test in the table and in the export', () => {
    // August via isInMonth (monthIndex 7 = August) and the builder agree.
    expect(isInMonth('2026-08-05', 2026, 7)).toBe(true);
    expect(isInMonth('2026-08-05', 2026, 10)).toBe(false);   // November
    expect(buildMonthDailyBreakdown(AUGUST, '2026-08')).toHaveLength(2);
  });

  it('handles a year boundary and a padded month correctly', () => {
    const records = [
      { date: '2025-12-31', userName: 'A', workerId: '1' },
      { date: '2026-01-01', userName: 'A', workerId: '1' },
    ];
    expect(buildMonthDailyBreakdown(records, '2026-01')).toHaveLength(1);
    expect(buildMonthDailyBreakdown(records, '2025-12')).toHaveLength(1);
    expect(buildWorkerMonthRows(records, '2026-01').find((r) => r.Date === '2026-01-01').Status).toBe('No Entry');
  });
});
