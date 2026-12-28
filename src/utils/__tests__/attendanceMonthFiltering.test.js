import { describe, it, expect } from 'vitest';
import {
  normalizeMonthKey,
  isRecordInMonth,
  filterRecordsForMonth,
  buildWorkerMonthRows,
  buildMonthDailyBreakdown,
  buildMonthlyRegister,
  buildDetailedTimeLogs,
  monthTitle,
} from '../attendanceExport';

/**
 * STRICT MONTH FILTERING — the rule every export and every print must obey.
 *
 * The Month selector's value is the only source of the month. No record whose own date is
 * outside it may reach a workbook or a printed sheet, whatever list the caller hands over.
 */
const RECORDS = [
  { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-10-31', status: 'Present', inTime: '08:00', outTime: '18:30' },
  { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-11-01', status: 'Present', inTime: '08:00', outTime: '18:30' },
  { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-11-30', status: 'Late', inTime: '08:45', outTime: '18:30' },
  { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-12-01', status: 'Absent', inTime: '', outTime: '' },
  { workerId: 7, userName: 'Md Saddam', date: '2026-11-15', status: 'Present', inTime: '08:00', outTime: '18:30' },
  { workerId: 7, userName: 'Md Saddam', date: '', status: 'Present' },
];

describe('the month key', () => {
  it('accepts a real month and normalises it', () => {
    expect(normalizeMonthKey('2026-11')).toBe('2026-11');
    expect(normalizeMonthKey('2026-1')).toBe('2026-01');
    expect(normalizeMonthKey(' 2026-11-01 ')).toBe('2026-11');
  });

  it('rejects anything that is not a month, instead of guessing one', () => {
    expect(normalizeMonthKey('')).toBe('');
    expect(normalizeMonthKey('November 2026')).toBe('');
    expect(normalizeMonthKey('2026-13')).toBe('');
    expect(normalizeMonthKey(null)).toBe('');
    expect(monthTitle('nonsense')).toBe('');
  });
});

describe('record filtering', () => {
  it('matches on the record\'s own year and month only', () => {
    expect(isRecordInMonth({ date: '2026-11-01' }, '2026-11')).toBe(true);
    expect(isRecordInMonth({ date: '2026-11-30' }, '2026-12')).toBe(false);
    expect(isRecordInMonth({ date: '2025-11-30' }, '2026-11')).toBe(false);
    expect(isRecordInMonth({ date: '' }, '2026-11')).toBe(false);
    expect(isRecordInMonth({ date: '2026-11-01' }, '')).toBe(false);
  });

  it('keeps both edges of the month and drops its neighbours', () => {
    const rows = filterRecordsForMonth(RECORDS, '2026-11');
    expect(rows.map((r) => r.date)).toEqual(['2026-11-01', '2026-11-30', '2026-11-15']);
  });

  it('returns nothing — not everything — when the month is unreadable', () => {
    expect(filterRecordsForMonth(RECORDS, '')).toEqual([]);
    expect(filterRecordsForMonth(RECORDS, '2026-13')).toEqual([]);
  });
});

describe("a worker's printed month", () => {
  const workerRecords = RECORDS.filter((r) => r.workerId === 4);

  it('has one row per calendar day and no row from another month', () => {
    const rows = buildWorkerMonthRows(workerRecords, '2026-11');
    expect(rows).toHaveLength(30);
    for (const row of rows) expect(row.Date.startsWith('2026-11-')).toBe(true);
  });

  it('marks every unrecorded day "No Entry" rather than borrowing one', () => {
    const rows = buildWorkerMonthRows(workerRecords, '2026-11');
    expect(rows[0].Status).toBe('Present');
    expect(rows[29].Status).toBe('Late');
    expect(rows[14].Status).toBe('No Entry');
  });

  it('reports an empty month as empty, never as the previous month', () => {
    const rows = buildWorkerMonthRows(workerRecords, '2027-01');
    expect(rows).toHaveLength(31);
    expect(rows.every((row) => row.Status === 'No Entry')).toBe(true);
  });

  it('uses a 30/31 day month length drawn from the month itself', () => {
    expect(buildWorkerMonthRows(workerRecords, '2026-11')).toHaveLength(30);
    expect(buildWorkerMonthRows(workerRecords, '2026-12')).toHaveLength(31);
    expect(buildWorkerMonthRows(workerRecords, '2026-02')).toHaveLength(28);
  });
});

describe('the bulk export', () => {
  it('lists only the selected month in the daily breakdown', () => {
    const rows = buildMonthDailyBreakdown(RECORDS, '2026-12');
    expect(rows.map((r) => r.Date)).toEqual(['2026-12-01']);
  });

  it('drops a record with no date instead of placing it on day one', () => {
    const rows = buildMonthDailyBreakdown(RECORDS, '2026-11');
    expect(rows.every((r) => r['Worker Name'] !== 'Md Saddam' || r.Date)).toBe(true);
    expect(rows).toHaveLength(3);
  });

  it('fills the register day columns from the selected month, with gaps left blank', () => {
    const workers = [{ workerId: 4, name: 'Md Zakirul Islam' }, { workerId: 99, name: 'Nobody' }];
    const rows = buildMonthlyRegister(workers, RECORDS, 2026, 10);
    expect(rows[0]['Day 1']).toBe('Present');
    expect(rows[0]['Day 30']).toBe('Late');
    expect(rows[0]['Day 15']).toBe('');
    expect(rows[1]['Day 1']).toBe('');
  });

  it('keeps the detailed log inside the month as well', () => {
    const rows = buildDetailedTimeLogs(RECORDS, 2026, 10);
    expect(rows.map((r) => r.Date)).toEqual(['2026-11-01', '2026-11-15', '2026-11-30']);
  });
});
