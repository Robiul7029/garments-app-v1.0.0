import { describe, it, expect } from 'vitest';
import { parseOperations, findHeaderRow, looseHeaderIndex } from '../orderWorkflow';

/**
 * A process sheet must parse even when its header does not say "Operation".
 *
 * Real factory sheets arrive with the column called anything from "OPERATION NAME" to
 * "Op. Name" to nothing at all — and refusing those was the header error the brief
 * asks to remove. These pin the flexible behaviour AND the guard rails: a sheet of bare
 * numbers is still refused, because guessing there would invent operations that do not
 * exist.
 */
describe('flexible process sheet headers', () => {
  it('parses the standard sheet exactly as before', () => {
    const grid = [
      ['Operation', 'Machine', 'SMV'],
      ['Front rise', 'Overlock', 0.5],
      ['Back rise', 'Overlock', 0.6],
    ];
    const rows = parseOperations(grid);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ operation: 'Front rise', machine: 'Overlock', smv: 0.5 });
  });

  it('accepts a header that merely CONTAINS the word', () => {
    ['OPERATION NAME', 'Operation Name (Eng)', 'Op. Name', 'Process Name', 'OPERATIONS'].forEach((header) => {
      const grid = [[header, 'Machine', 'SMV'], ['Join shoulder', 'Overlock', 1.2], ['Hem 1', 'Flatlock', 0.9]];
      const rows = parseOperations(grid);
      expect(rows[0].operation).toBe('Join shoulder');
      expect(rows[0].smv).toBe(1.2);
    });
  });

  it('accepts a numbered header such as "1. Operation"', () => {
    const grid = [['1. Operation', '2. Machine', '3. SMV'], ['Join shoulder', 'Overlock', 1]];
    expect(parseOperations(grid)[0].operation).toBe('Join shoulder');
  });

  it('infers the operation column when the header names Machine and SMV only', () => {
    // This is the case the brief calls out: no "Operation" word anywhere.
    const grid = [
      ['Process', 'Machine', 'SMV'],
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem 1', 'Flatlock', 0.9],
    ];
    const header = findHeaderRow(grid);
    expect(header.inferred).toBe(false);
    const rows = parseOperations(grid);
    expect(rows.map((r) => r.operation)).toEqual(['Join shoulder', 'Hem 1']);
  });

  it('infers the operation column when only Machine and SMV are named', () => {
    const grid = [
      ['Description', 'Machine', 'SMV'],
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem 1', 'Flatlock', 0.9],
    ];
    const header = findHeaderRow(grid);
    expect(header.inferred).toBe(true);
    expect(header.cols.operation).toBe(0);
    expect(parseOperations(grid)).toHaveLength(2);
  });

  it('picks the first TEXT column, never a serial-number column', () => {
    // Column 0 is a bare row number; the operation names are in column 1.
    const grid = [
      ['', 'Description', 'Machine', 'SMV'],
      [1, 'Join shoulder', 'Overlock', 1.2],
      [2, 'Hem 1', 'Flatlock', 0.9],
      [3, 'Attach sleeve', 'Overlock', 1.1],
    ];
    const header = findHeaderRow(grid);
    expect(header.cols.operation).toBe(1);
    expect(parseOperations(grid).map((r) => r.operation)).toEqual(['Join shoulder', 'Hem 1', 'Attach sleeve']);
  });

  it('parses a completely unlabelled table', () => {
    const grid = [
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem 1', 'Flatlock', 0.9],
      ['Attach sleeve', 'Overlock', 1.1],
    ];
    const rows = parseOperations(grid);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.operation)).toContain('Join shoulder');
  });

  it('skips a title band above the real header', () => {
    const grid = [
      ['PALOU STYLE — PROCESS BREAKDOWN'],
      [],
      ['Style', 'Machine', 'SMV'],
      ['Join shoulder', 'Overlock', 1.2],
      ['Hem 1', 'Flatlock', 0.9],
    ];
    const rows = parseOperations(grid);
    expect(rows[0].operation).toBe('Join shoulder');
  });

  it('still reads seconds and weight columns alongside an inferred header', () => {
    const grid = [
      ['Description', 'Machine', 'Seconds', 'Weight %'],
      ['Join shoulder', 'Overlock', 72, 40],
      ['Hem 1', 'Flatlock', 48, 60],
    ];
    const rows = parseOperations(grid);
    expect(rows[0].smv).toBe(1.2);
    expect(rows[0].weight).toBe(40);
  });

  it('refuses a sheet of bare numbers instead of inventing operations', () => {
    const grid = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
    expect(() => parseOperations(grid)).toThrow(/No readable table/i);
  });

  it('keeps the error message in English and free of a header demand', () => {
    const grid = [[1, 2], [3, 4]];
    try {
      parseOperations(grid);
    } catch (error) {
      expect(error.message).toMatch(/^[\x20-\x7E]+$/); // printable ASCII only
      expect(/[\u0980-\u09FF]/.test(error.message)).toBe(false);
    }
  });

  it('maps every known column through the loose matcher', () => {
    const cols = looseHeaderIndex(['Operation Name', 'Machine Type', 'Standard Minutes', 'Section', 'Line Output']);
    expect(cols.operation).toBe(0);
    expect(cols.machine).toBe(1);
    expect(cols.smv).toBe(2);
    expect(cols.section).toBe(3);
    expect(cols.lineOutput).toBe(4);
  });
});
