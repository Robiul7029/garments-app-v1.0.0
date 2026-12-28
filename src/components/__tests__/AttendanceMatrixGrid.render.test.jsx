import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import * as XLSX from 'xlsx-js-style';
import AttendanceMatrixGrid from '../AttendanceMatrixGrid';
import { downloadAttendanceMatrixWorkbook } from '../../utils/attendanceExport';

// The workbook is a real file, so the WRITER is mocked at module level: `XLSX.writeFile`
// records the workbook it was handed instead of saving it, and the test reads that sheet
// back. (A spy cannot replace it — the namespace's properties are not configurable.)
const written = vi.hoisted(() => ({ current: null }));
vi.mock('xlsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    writeFile: (workbook, filename) => {
      written.current = { workbook, filename };
    },
  };
});
import {
  dayCellSummary,
  formatLateMinutes,
  formatOtHours,
  isAbsentStatus,
  recordLateMinutes,
  recordOvertimeHours,
  TOTAL_LATE_LABEL,
  TOTAL_OT_LABEL,
  workerMonthSummary,
} from '../../utils/attendanceExport';

/**
 * The Monthly View attendance sheet.
 *
 * Three things were asked of the day grid, and each is pinned here:
 *   1. no "Present" line in a normal cell — Late and OT appear beside the times instead,
 *      and an Absent day reads "Absent" across the whole cell;
 *   2. two summary columns — Total Late and Total OT — at the end of every row;
 *   3. those same figures are what the print sheet and the .xlsx carry.
 *
 * The totals are asserted against the CELLS, not against a separate sum, so a future
 * change to one without the other fails here instead of on a payroll sheet.
 */
const MONTH = '2026-11';
const WORKER = { workerId: 'EMP-001', name: 'Salma Khatun', department: 'Sewing' };

const RECORDS = [
  // Monday: 07:58 → 19:00 is 0.5h strictly after the 18:30 weekday close.
  { workerId: 'EMP-001', date: '2026-11-02', status: 'Present', department: 'Sewing', inTime: '07:58', outTime: '19:00' },
  // Tuesday: late by 25 minutes, 1.5h strictly after the 18:30 close.
  { workerId: 'EMP-001', date: '2026-11-03', status: 'Late', department: 'Sewing', inTime: '08:25', outTime: '20:00' },
  // Absent: no figure at all, whatever else the row carries.
  { workerId: 'EMP-001', date: '2026-11-04', status: 'Absent', department: 'Sewing', inTime: '09:30', outTime: '21:00' },
  // Another month must never reach this month's totals.
  { workerId: 'EMP-001', date: '2026-10-31', status: 'Late', inTime: '09:00', outTime: '21:00' },
];

describe('the monthly sheet helpers describe a day', () => {
  it('treats an Absent day as filling the cell, with no late or overtime figure', () => {
    const cell = dayCellSummary(RECORDS[2]);
    expect(cell.kind).toBe('absent');
    // The record carries an in-time and a clock-out, and NEITHER may leak into the cell.
    expect(cell.lateMinutes).toBe(0);
    expect(cell.otHours).toBe(0);
    expect(isAbsentStatus('Absent')).toBe(true);
    expect(isAbsentStatus('absent')).toBe(true);
    expect(isAbsentStatus('Present')).toBe(false);
  });

  it('reports Late minutes and OT hours for a normal day', () => {
    const late = dayCellSummary(RECORDS[1]);
    expect(late.kind).toBe('normal');
    expect(late.lateMinutes).toBe(25);
    expect(recordOvertimeHours(RECORDS[1])).toBe(1.5);
    expect(recordLateMinutes(RECORDS[0])).toBe(0);
  });

  it('recomputes late minutes from the earliest saved slot', () => {
    expect(recordLateMinutes({
      lateMinutes: 210,
      inTime: '11:30',
      slots: [
        { inTime: '11:30', outTime: '14:00' },
        { inTime: '08:00', outTime: '11:30' },
      ],
    })).toBe(0);
    expect(recordLateMinutes({
      lateMinutes: 210,
      slots: [{ inTime: '08:05', outTime: '12:00' }],
    })).toBe(5);
  });

  it('formats minutes and hours for reading, and shows nothing for zero', () => {
    expect(formatLateMinutes(0)).toBe('');
    expect(formatLateMinutes(25)).toBe('25m');
    expect(formatLateMinutes(75)).toBe('1h 15m');
    expect(formatLateMinutes(120)).toBe('2h');
    expect(formatOtHours(0)).toBe('');
    expect(formatOtHours(1.5)).toBe('1.5h');
    expect(formatOtHours(2)).toBe('2h');
  });

  it('sums the row from the same per-day figures the cells print', () => {
    const summary = workerMonthSummary(WORKER, RECORDS, MONTH);
    // 0 + 25 + (absent → 0); the October record is out of scope.
    expect(summary.totalLateMinutes).toBe(25);
    expect(summary.totalLate).toBe('25m');
    // 0.5 + 1.5 + (absent → 0)
    expect(summary.totalOtHours).toBe(2);
    expect(summary.totalOt).toBe('2h');

    // The invariant: the total IS the sum of the printed cells.
    const cellLate = Object.values(summary.days).reduce((sum, cell) => sum + cell.lateMinutes, 0);
    const cellOt = Object.values(summary.days).reduce((sum, cell) => sum + cell.otHours, 0);
    expect(summary.totalLateMinutes).toBe(cellLate);
    expect(summary.totalOtHours).toBe(Number(cellOt.toFixed(2)));
  });

  it('ignores another worker and another month', () => {
    const other = workerMonthSummary({ workerId: 'EMP-002', name: 'Rina' }, RECORDS, MONTH);
    expect(other.totalLateMinutes).toBe(0);
    expect(other.totalOtHours).toBe(0);
    expect(workerMonthSummary(WORKER, RECORDS, '')).toEqual(expect.objectContaining({ totalLateMinutes: 0 }));
  });
});

describe('the monthly grid renders the cells and the two totals', () => {
  const html = renderToStaticMarkup(
    <AttendanceMatrixGrid workers={[WORKER]} records={RECORDS} month={MONTH} />,
  );

  it('heads the table with Total Late and Total OT', () => {
    expect(html).toContain(TOTAL_LATE_LABEL);
    expect(html).toContain(TOTAL_OT_LABEL);
    expect(html).toContain('att-matrix-total-head-late');
    expect(html).toContain('att-matrix-total-head-ot');
  });

  it('shows the row totals at the end of the row', () => {
    expect(html).toContain('att-matrix-total-late');
    expect(html).toContain('>25m<');
    expect(html).toContain('>2h<');
  });

  it('does not print a "Present" line in a normal cell', () => {
    // The label function still exists for the card filter; the CELL must not use it.
    expect(html).not.toContain('att-cell-status">Present');
    // …but the normal day's time is there, with its Late and OT beside it.
    expect(html).toContain('07:58');
    expect(html).toContain('Late 25m');
    expect(html).toContain('OT 1.5h');
  });

  it('fills an Absent cell with the word alone — no times under it', () => {
    expect(html).toContain('att-cell-absent-label">Absent');
    // The absent record's 09:30 / 21:00 must not be rendered anywhere.
    expect(html).not.toContain('09:30');
    expect(html).not.toContain('21:00');
  });
});

describe('the Excel export carries the same month and totals', () => {
  /**
   * The workbook is a real file, so `writeFile` is intercepted with a spy (xlsx-js-style
   * ships a mutable namespace) and the SHEET it was handed is read back. Two things are
   * pinned: the day columns stop at the month's own last day (November → Day 30, never a
   * phantom Day 31), and Total Late / Total OT are the LAST two columns with the same
   * figures the on-screen row shows.
   */
  function captureSheet(args) {
    written.current = null;
    const result = downloadAttendanceMatrixWorkbook(args);
    if (!written.current) return { result, filename: '', rows: [] };
    const { workbook, filename } = written.current;
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: true });
    return { result, filename, rows };
  }

  it('ends the day columns at the month length and puts the totals last', () => {
    const { result, filename, rows } = captureSheet({ workers: [WORKER], records: RECORDS, month: MONTH });
    expect(result.written).toBe(true);
    expect(filename).toContain('2026-11');

    const header = rows[3];
    const dayHeaders = header.filter((cell) => String(cell).startsWith('Day '));
    expect(dayHeaders).toHaveLength(30); // November, not 31
    expect(dayHeaders[dayHeaders.length - 1]).toBe('Day 30');
    expect(header.slice(-2)).toEqual([TOTAL_LATE_LABEL, TOTAL_OT_LABEL]);

    // The worker row: an Absent day is the word, a normal day carries its figures, and the
    // last two cells are the row totals.
    const row = rows[4];
    expect(row).toContain('Absent');
    expect(row.join(' | ')).toContain('Late 25m');
    expect(row.slice(-2)).toEqual(['25m', '2h']);
  });

  it('writes nothing for an unusable month or an empty roster', () => {
    expect(downloadAttendanceMatrixWorkbook({ workers: [WORKER], records: RECORDS, month: 'nope' }))
      .toEqual(expect.objectContaining({ written: false }));
    expect(downloadAttendanceMatrixWorkbook({ workers: [], records: RECORDS, month: MONTH }))
      .toEqual(expect.objectContaining({ written: false }));
  });
});
