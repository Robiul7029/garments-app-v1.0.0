import { describe, it, expect } from 'vitest';
import {
  buildWorkerMonthRows,
  workerMonthTotals,
  monthTitle,
} from '../attendanceExport';

/**
 * The month sheet behind the detail dialog's Export Excel and Print buttons.
 *
 * The dialog, the spreadsheet and the printed page all read this ONE list, so these
 * tests pin the three things that would make the paper disagree with the table: a day
 * missing from the month, a blank day not reading "No Entry", and the totals not adding
 * up to the rows above them.
 */
const RECORDS = [
  { workerId: 'W-1', date: '2026-11-01', department: 'Sewing', inTime: '08:00', outTime: '18:30', status: 'Present', lateMinutes: 0 },
  { workerId: 'W-1', date: '2026-11-02', department: 'Sewing', inTime: '08:45', outTime: '19:30', status: 'Late', lateMinutes: 45 },
  { workerId: 'W-1', date: '2026-11-04', department: 'Sewing', inTime: '', outTime: '', status: 'Absent', lateMinutes: 0 },
];

describe('the monthly report behind Export Excel / Print', () => {
  it('names the month in English', () => {
    expect(monthTitle('2026-11')).toBe('November 2026');
    expect(monthTitle('2025-01')).toBe('January 2025');
  });

  it('gives one row per calendar day of the month, not one per record', () => {
    const rows = buildWorkerMonthRows(RECORDS, '2026-11');
    expect(rows).toHaveLength(30);
    expect(rows[0].Date).toBe('2026-11-01');
    expect(rows[29].Date).toBe('2026-11-30');
  });

  it('expands saved department slots into separate rows under one date group', () => {
    const records = [{
      workerId: 'W-1',
      date: '2026-11-05',
      department: 'Cutting, Sewing',
      inTime: '08:00',
      outTime: '13:30',
      status: 'Present',
      lateMinutes: 0,
      slots: [
        { department: 'Cutting', inTime: '08:00', outTime: '10:30' },
        { department: 'Sewing', inTime: '10:30', outTime: '13:30' },
      ],
    }];
    const rows = buildWorkerMonthRows(records, '2026-11');
    const slotRows = rows.filter((row) => row.Date === '2026-11-05');

    expect(slotRows).toHaveLength(2);
    expect(slotRows.map((row) => [row.Department, row['In-Time'], row['Out-Time'], row['Hours (hrs)']]))
      .toEqual([
        ['Cutting', '08:00', '10:30', 2.5],
        ['Sewing', '10:30', '13:30', 3],
      ]);
    expect(slotRows.map((row) => row.DateGroupSize)).toEqual([2, 0]);
    expect(slotRows.map((row) => row['Late Minutes'])).toEqual([0, '']);
    expect(slotRows.map((row) => row['OT Hours'])).toEqual([0, 0]);
    expect(workerMonthTotals(rows)).toMatchObject({
      present: 1,
      unmarked: 29,
    });
  });

  it('marks a day with no record as "No Entry" rather than dropping it', () => {
    const rows = buildWorkerMonthRows(RECORDS, '2026-11');
    const emptyDay = rows[2]; // 2026-11-03
    expect(emptyDay.Status).toBe('No Entry');
    expect(emptyDay['In-Time']).toBe('-');
    expect(employeeRow(rows, '2026-11-04').Status).toBe('Absent');
  });

  it('totals the month from the rows it printed', () => {
    const rows = buildWorkerMonthRows(RECORDS, '2026-11');
    const totals = workerMonthTotals(rows);
    expect(totals.present).toBe(2);   // Present + Late
    expect(totals.late).toBe(1);
    expect(totals.absent).toBe(1);
    expect(totals.unmarked).toBe(27); // 30 days - the 3 records above
    expect(totals.overtime).toBeGreaterThan(0);
  });

  it('returns no rows for a month it cannot read, so nothing empty is downloaded', () => {
    expect(buildWorkerMonthRows(RECORDS, '')).toEqual([]);
    expect(buildWorkerMonthRows(RECORDS, 'not-a-month')).toEqual([]);
  });
});

function employeeRow(rows, date) {
  return rows.find((row) => row.Date === date);
}
