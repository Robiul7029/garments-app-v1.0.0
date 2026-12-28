import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseOperations } from '../orderWorkflow';

/**
 * The parser must work on the REAL file bytes a supervisor uploads — not only on a
 * hand-built array. These build an actual .xlsx and .csv in memory and read them back
 * through the same `XLSX.read` + `sheet_to_json` path ProcessUploadPage uses, so a
 * difference between "the parser is fine" and "the upload is fine" cannot hide.
 */
function parseWorkbook(bytes, type = 'array') {
  const wb = XLSX.read(bytes, { type });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  return parseOperations(grid);
}

const ROWS = [
  ['Cut / Process', 'Machine', 'SMV'],
  ['Join shoulder', 'Overlock', 1.2],
  ['Hem bottom', 'Flatlock', 0.9],
  ['Attach sleeve', 'Overlock', 1.1],
];

describe('a real .xlsx upload', () => {
  it('parses a workbook whose header says "Cut / Process"', () => {
    const ws = XLSX.utils.aoa_to_sheet(ROWS);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const rows = parseWorkbook(bytes);
    expect(rows.map((r) => r.operation)).toEqual(['Join shoulder', 'Hem bottom', 'Attach sleeve']);
    expect(rows[0].smv).toBe(1.2);
  });

  it('parses a workbook with NO header row at all', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem bottom', 'Flatlock', 0.9],
      ['Attach sleeve', 'Overlock', 1.1],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const rows = parseWorkbook(bytes);
    expect(rows.length).toBe(3);
    expect(rows.map((r) => r.operation)).toContain('Join shoulder');
  });

  it('parses a workbook with a title band above an unlabelled table', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['STYLE STY-1001 PROCESS LIST'],
      [],
      ['Description', 'Machine', 'SMV'],
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem bottom', 'Flatlock', 0.9],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    expect(parseWorkbook(bytes).map((r) => r.operation)).toEqual(['Join shoulder', 'Hem bottom']);
  });
});

describe('a real .csv upload', () => {
  it('parses a comma-separated sheet', () => {
    const csv = ROWS.map((r) => r.join(',')).join('\n');
    const rows = parseOperations(XLSX.utils.sheet_to_json(
      XLSX.read(csv, { type: 'string' }).Sheets.Sheet1,
      { header: 1, blankrows: false },
    ));
    expect(rows.map((r) => r.operation)).toEqual(['Join shoulder', 'Hem bottom', 'Attach sleeve']);
  });

  it('parses a csv with no header row', () => {
    const csv = 'Join shoulder,Overlock,1.2\nHem bottom,Flatlock,0.9\nAttach sleeve,Overlock,1.1';
    const grid = XLSX.utils.sheet_to_json(XLSX.read(csv, { type: 'string' }).Sheets.Sheet1, { header: 1, blankrows: false });
    expect(parseOperations(grid)).toHaveLength(3);
  });
});
