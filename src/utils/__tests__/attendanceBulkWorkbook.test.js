import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { downloadMonthlySummaryWorkbook } from '../attendanceExport';

/**
 * END-TO-END: actually write the workbook, then read it back.
 *
 * Checking that the rows "look right" in memory proves the data, not the FILE. This test
 * writes the real .xlsx, opens it again with the same library, and asserts the three
 * sheets and the totals that a user would see after double-clicking the download — the
 * one thing a column-shape test cannot tell you.
 */
const SUMMARIES = [
  {
    worker: { workerId: 'W-1', employeeId: 'EMP-001', name: 'Rina Akter' },
    workerId: 'W-1', name: 'Rina Akter', department: 'Cutting',
    workingDays: 20, present: 18, absent: 2, late: 1, leave: 1, overtime: 3.5,
  },
  {
    worker: { workerId: 'W-2', employeeId: 'EMP-002', name: 'Salma Khatun' },
    workerId: 'W-2', name: 'Salma Khatun', department: 'Sewing',
    workingDays: 22, present: 20, absent: 0, late: 2, leave: 0, overtime: 6.25,
  },
];

const RECORDS = [
  { workerId: 'W-2', userName: 'Salma Khatun', date: '2026-11-01', department: 'Sewing', inTime: '08:00', outTime: '18:30', status: 'Present', lateMinutes: 0 },
  { workerId: 'W-1', userName: 'Rina Akter', date: '2026-11-01', department: 'Cutting', inTime: '08:45', outTime: '19:30', status: 'Late', lateMinutes: 45 },
];

describe('the exported monthly workbook', () => {
  it('writes a readable .xlsx with the summary, the daily detail and a read-me', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'att-export-'));
    const original = process.cwd();
    // XLSX.writeFile writes to a path (relative paths resolve against cwd), so the test
    // runs inside a temp directory and then opens the real file it produced.
    process.chdir(dir);

    try {
      const result = downloadMonthlySummaryWorkbook({ summaries: SUMMARIES, records: RECORDS, month: '2026-11' });

      expect(result.written).toBe(true);
      expect(result.workers).toBe(2);
      expect(result.records).toBe(2);

      const file = path.join(dir, 'attendance-monthly-summary-2026-11.xlsx');
      expect(fs.existsSync(file)).toBe(true);

      const book = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
      expect(book.SheetNames).toContain('Summary 2026-11');
      expect(book.SheetNames).toContain('Daily 2026-11');
      expect(book.SheetNames).toContain('Read Me');

      const summary = XLSX.utils.sheet_to_json(book.Sheets['Summary 2026-11']);
      // Two workers, then the "Total" footer line that carries the month's totals.
      expect(summary).toHaveLength(3);
      expect(summary[0]['Worker Name']).toBe('Rina Akter');
      expect(summary[0]['Total Present']).toBe(18);
      expect(summary[2][Object.keys(summary[2])[0]]).toBe('Total');
      expect(summary[2]['Total Present']).toBe(38);

      const daily = XLSX.utils.sheet_to_json(book.Sheets['Daily 2026-11']);
      expect(daily).toHaveLength(2);
      expect(daily[0]['Worker Name']).toBe('Rina Akter'); // A to Z
      // 19:30 is 3h on the clock past the weekend's 16:30 shift close.
      expect(daily[0]['OT Hours']).toBe(3);
    } finally {
      process.chdir(original);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports "not written" instead of saving an empty workbook', () => {
    const result = downloadMonthlySummaryWorkbook({ summaries: [], records: [], month: '2026-11' });
    expect(result).toEqual({ written: false, reason: 'empty' });
  });
});
