import { describe, it, expect } from 'vitest';
import { parseOperations } from '../orderWorkflow';

/**
 * Messy real-world sheets. Each case is a shape a factory actually sends; the parser
 * must produce the operations from it rather than a header error.
 */
const cases = {
  'merged title + blanks + header': [
    ['PALOU PROCESS BREAKDOWN'],
    [],
    [],
    ['Sr', 'Operation', 'Machine', 'SMV'],
    [1, 'Join shoulder', 'Overlock', 1.2],
    [2, 'Hem bottom', 'Flatlock', 0.9],
  ],
  'single header cell then data': [
    ['Operation'],
    ['Join shoulder'],
    ['Hem bottom'],
    ['Attach sleeve'],
  ],
  'header words used in data too': [
    ['Process', 'SMV'],
    ['Process check', 0.3],
    ['Machine setting', 0.2],
    ['Join shoulder', 0.5],
    ['Hem bottom', 0.9],
  ],
  'numeric-first column, text second': [
    ['S/L', 'Description', 'Machine', 'SMV', 'Sec'],
    [1, 'Join shoulder', 'Overlock', 1.2, 'A'],
    [2, 'Hem bottom', 'Flatlock', 0.9, 'B'],
  ],
  'no header at all with serial column': [
    [1, 'Join shoulder', 'Overlock', 1.2],
    [2, 'Hem bottom', 'Flatlock', 0.9],
    [3, 'Attach sleeve', 'Overlock', 1.1],
  ],
  'tab-ish uppercase headers': [
    ['OPN NAME', 'M/C', 'SAM'],
    ['Join shoulder', 'Overlock', 1.2],
    ['Hem bottom', 'Flatlock', 0.9],
  ],
};

describe('messy process sheets still parse', () => {
  Object.entries(cases).forEach(([name, grid]) => {
    it(name, () => {
      const rows = parseOperations(grid);
      expect(rows.length).toBeGreaterThan(0);
      // Every row must be a real operation name, never a bare number or a header word.
      rows.forEach((row) => {
        expect(row.operation).toBeTruthy();
        expect(/^\d+$/.test(row.operation)).toBe(false);
      });
      expect(rows.map((r) => r.operation)).toContain('Join shoulder');
      expect(rows.map((r) => r.operation)).toContain('Hem bottom');
    });
  });

  it('does not swallow a data row that happens to read "Process check"', () => {
    const rows = parseOperations(cases['header words used in data too']);
    expect(rows.map((r) => r.operation)).toEqual(['Process check', 'Machine setting', 'Join shoulder', 'Hem bottom']);
  });
});
