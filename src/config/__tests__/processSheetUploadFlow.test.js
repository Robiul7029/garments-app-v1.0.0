import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { parseOperations, findHeaderRow } from '../orderWorkflow';

/**
 * The UPLOAD path, not just the parser.
 *
 * ProcessUploadPage reads a file as an ArrayBuffer, runs `XLSX.read`, picks the first
 * NON-EMPTY sheet and parses it. These reproduce that exact sequence from real workbook
 * bytes, so "the parser works" and "the upload works" cannot drift apart.
 */
function uploadFlow(bytes) {
  const wb = XLSX.read(bytes, { type: 'array' });
  const grid = wb.SheetNames
    .map((name) => XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, blankrows: false }))
    .find((rows) => rows.some((row) => (row || []).some((cell) => String(cell ?? '').trim() !== '')));
  return { grid, rows: parseOperations(grid), header: findHeaderRow(grid) };
}

function workbookBytes(aoa, bookType = 'xlsx', extraEmptySheet = false) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  if (extraEmptySheet) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[]]), 'Cover');
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  return XLSX.write(wb, { type: 'array', bookType });
}

describe('uploading a sheet with no "Operation" header', () => {
  it('reads the operations from the first text column', () => {
    const bytes = workbookBytes([
      ['PALOU STYLE — PROCESS LIST'],
      [],
      ['S/L', 'Description', 'Machine', 'SMV'],
      [1, 'Join shoulder', 'Overlock', 1.2],
      [2, 'Hem bottom', 'Flatlock', 0.9],
      [3, 'Attach sleeve', 'Overlock', 1.1],
    ]);
    const { rows, header } = uploadFlow(bytes);
    expect(header.inferred).toBe(true);
    expect(rows.map((r) => r.operation)).toEqual(['Join shoulder', 'Hem bottom', 'Attach sleeve']);
    expect(rows[0].smv).toBe(1.2);
  });

  it('skips a leading EMPTY sheet instead of failing', () => {
    const bytes = workbookBytes([
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem bottom', 'Flatlock', 0.9],
      ['Attach sleeve', 'Overlock', 1.1],
    ], 'xlsx', true);
    const { rows } = uploadFlow(bytes);
    expect(rows.length).toBe(3);
  });

  it('parses a legacy .xls workbook', () => {
    const bytes = workbookBytes([
      ['Description', 'Machine', 'SMV'],
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem bottom', 'Flatlock', 0.9],
    ], 'biff8');
    expect(uploadFlow(bytes).rows.map((r) => r.operation)).toEqual(['Join shoulder', 'Hem bottom']);
  });

  it('raises no missing-header error when only Machine and SMV are labelled', () => {
    const bytes = workbookBytes([
      ['Machine', 'SMV'],
      ['Overlock', 1.2],
      ['Flatlock', 0.9],
    ]);
    // There is no honest operation column here, so the parser refuses the SHEET rather
    // than inventing operations from machine names — but with a message about the table,
    // never a demand for an "Operation" header.
    expect(() => uploadFlow(bytes)).toThrow();
    try {
      uploadFlow(bytes);
    } catch (error) {
      expect(error.message).not.toMatch(/operation column/i);
      expect(/[\u0980-\u09FF]/.test(error.message)).toBe(false);
    }
  });
});
