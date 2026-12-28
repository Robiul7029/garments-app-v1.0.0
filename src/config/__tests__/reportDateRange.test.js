import { describe, expect, it } from 'vitest';
import { filterRowsByDateRange } from '../reportDateRange';

const rows = [
  { date: '2026-04-02', due: '2026-05-10', id: 'early' },
  { date: '2026-04-10', due: '2026-05-20', id: 'middle' },
  { date: '2026-04-20', due: '', id: 'undated' },
];

describe('filterRowsByDateRange', () => {
  it('uses inclusive date boundaries', () => {
    expect(filterRowsByDateRange(rows, { from: '2026-04-02', to: '2026-04-10' }).map((row) => row.id))
      .toEqual(['early', 'middle']);
  });

  it('filters using the requested report date field', () => {
    expect(filterRowsByDateRange(rows, { from: '2026-05-15', field: 'due' }).map((row) => row.id))
      .toEqual(['middle']);
  });

  it('excludes undated rows when a boundary is selected', () => {
    expect(filterRowsByDateRange(rows, { to: '2026-05-30', field: 'due' }).map((row) => row.id))
      .toEqual(['early', 'middle']);
  });

  it('returns no rows for an invalid range', () => {
    expect(filterRowsByDateRange(rows, { from: '2026-04-20', to: '2026-04-01' })).toEqual([]);
  });

  it('returns a copy of all rows when no boundaries are selected', () => {
    const result = filterRowsByDateRange(rows);
    expect(result).toEqual(rows);
    expect(result).not.toBe(rows);
  });
});
