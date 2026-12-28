import { describe, it, expect } from 'vitest';
import {
  orderForStyle, targetForCheck, processesForStyle, resolveCheckRow, resolveCheckRows,
} from '../qualityCheckLink';

const ORDERS = [
  { id: 1, buyer: 'HILTL', style: 'PECINO', order_no: '35338', qty: 666 },
  { id: 2, buyer: 'HILTL', style: 'PUGLIA', order_no: '35407', qty: 206 },
];

const SHEETS = [
  {
    id: 's1',
    style: 'PECINO',
    uploadedAt: '2026-10-01',
    operations: [{ operation: 'Collar Attach' }, { operation: 'Side Seam' }],
  },
];

describe('the Quality Check link to the master order and production data', () => {
  it('finds the order row for a style, case-insensitively', () => {
    expect(orderForStyle(ORDERS, 'pecino')).toMatchObject({ buyer: 'HILTL', order_no: '35338' });
    expect(orderForStyle(ORDERS, 'UNKNOWN')).toBeNull();
    expect(orderForStyle(ORDERS, '')).toBeNull();
  });

  it('takes the target from the process table, so it matches the production screens', () => {
    // Collar Attach is 10 pcs/hr in PROCESS_TARGETS — the same figure the
    // Finishing Production form shows as "Target".
    expect(targetForCheck({ style: 'PECINO', process: 'Collar Attach', orders: ORDERS })).toBe(10);
  });

  it('falls back to the order quantity when the process is not in the table', () => {
    expect(targetForCheck({ style: 'PECINO', process: 'Not A Process', orders: ORDERS })).toBe(666);
  });

  it('returns 0 rather than inventing a target when nothing is known', () => {
    expect(targetForCheck({ style: 'UNKNOWN', process: 'Not A Process', orders: ORDERS })).toBe(0);
  });

  it('offers the style’s own process-sheet operations', () => {
    expect(processesForStyle(SHEETS, 'PECINO')).toEqual(['Collar Attach', 'Side Seam']);
    expect(processesForStyle(SHEETS, 'PUGLIA')).toEqual([]);
  });

  it('resolves a row: target, difference, buyer and order number', () => {
    const row = resolveCheckRow(
      { id: 1, style: 'PECINO', process: 'Collar Attach', checked: 8 },
      { orders: ORDERS, sheets: SHEETS },
    );
    expect(row).toMatchObject({
      target: 10,
      checked: 8,
      difference: 2,
      buyer: 'HILTL',
      order_no: '35338',
      linked: true,
    });
  });

  it('keeps a stored target instead of re-deriving it', () => {
    // A row saved before the link existed keeps the figure it was judged against.
    const row = resolveCheckRow({ style: 'PECINO', process: 'Collar Attach', target: 120, checked: 100 }, { orders: ORDERS });
    expect(row.target).toBe(120);
    expect(row.difference).toBe(20);
  });

  it('resolves a whole list', () => {
    const rows = resolveCheckRows(
      [{ style: 'PECINO', process: 'Collar Attach', checked: 10 }, { style: 'PUGLIA', process: 'Side Seam', checked: 4 }],
      { orders: ORDERS, sheets: SHEETS },
    );
    // Collar Attach is 10 pcs/hr and Side Seam 15 pcs/hr in the process table.
    expect(rows.map((r) => r.target)).toEqual([10, 15]);
    expect(rows.map((r) => r.difference)).toEqual([0, 11]);
  });
});
