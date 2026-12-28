import { describe, expect, it } from 'vitest';
import {
  buildCuttingOrderOptions,
  openingBalanceFor,
  readySummary,
  savedEntries,
  validateCuttingReport,
} from '../cuttingManagement';

function report(id, status, rows) {
  return { id, status, date: '2026-11-06', results: rows };
}

function entry(process, batchId, completedQty, overrides = {}) {
  return {
    process,
    orderId: 'order-1',
    orderNo: 'PO-104',
    styleId: 'style-1',
    style: 'STY-1001',
    colorId: 'navy',
    color: 'Navy',
    batchId,
    completedQty,
    ...overrides,
  };
}

describe('cutting process tracking', () => {
  it('calculates ready pieces as the sum of per-batch process intersections', () => {
    const rows = [
      entry('CUT', 'B-1', 100),
      entry('PRESS', 'B-1', 90),
      entry('NUMBERING', 'B-1', 80),
      entry('SEPARATE', 'B-1', 70),
      entry('CUT', 'B-2', 60),
      entry('PRESS', 'B-2', 50),
      entry('NUMBERING', 'B-2', 50),
      entry('SEPARATE', 'B-2', 40),
    ];
    const [summary] = readySummary([report('r1', 'Submitted', rows)]);
    expect(summary).toMatchObject({
      cutQty: 160,
      pressQty: 140,
      numberingQty: 130,
      separateQty: 110,
      readyQty: 110,
      pendingQty: 50,
    });
  });

  it('never combines different batches to fake completion', () => {
    const [summary] = readySummary([report('r1', 'Submitted', [
      entry('CUT', 'B-1', 100),
      entry('PRESS', 'B-2', 100),
      entry('NUMBERING', 'B-2', 100),
      entry('SEPARATE', 'B-2', 100),
    ])]);
    expect(summary.readyQty).toBe(0);
    expect(summary.pendingQty).toBe(100);
  });

  it('excludes drafts, rejected reports and unapproved correction revisions', () => {
    const rows = ['CUT', 'PRESS', 'NUMBERING', 'SEPARATE'].map((process) => entry(process, 'B-1', 50));
    const reports = [
      report('submitted', 'Submitted', rows),
      report('draft', 'Draft', rows),
      report('rejected', 'Rejected', rows),
      { ...report('revision', 'Submitted', rows), revisionOf: 'submitted' },
    ];
    expect(savedEntries(reports).map((row) => row.reportId)).toEqual(Array(4).fill('submitted'));
    expect(readySummary(reports)[0].readyQty).toBe(50);
  });

  it('uses the verified previous process balance for the selected batch', () => {
    const history = [
      entry('CUT', 'B-1', 120),
      entry('PRESS', 'B-1', 70),
      entry('CUT', 'B-2', 500),
    ];
    const selected = entry('PRESS', 'B-1', 10);
    expect(openingBalanceFor(selected, history)).toBe(50);
  });

  it('does not permit advancing a batch with no prior process completion', () => {
    const errors = validateCuttingReport({
      date: '2026-11-06',
      factory: 'Robiul Garments',
      supervisor: 'Supervisor A',
      results: [{
        ...entry('PRESS', 'B-1', 1),
        orderOptionKey: 'option-1',
        openingBalance: 0,
      }],
      plan: [],
    });
    expect(errors.join(' ')).toContain('preceding process');
  });

  it('requires an explanation when an authorized quantity exceeds the balance', () => {
    const reportValue = {
      date: '2026-11-06',
      factory: 'Robiul Garments',
      supervisor: 'Supervisor A',
      results: [{
        ...entry('CUT', 'B-1', 12),
        orderOptionKey: 'option-1',
        openingBalance: 10,
        override: true,
        overrideReason: '',
      }],
      plan: [],
    };
    expect(validateCuttingReport(reportValue).join(' ')).toContain('quantity override');
    reportValue.results[0].overrideReason = 'Verified lay adjustment';
    expect(validateCuttingReport(reportValue)).toEqual([]);
  });

  it('keeps existing order-book orders available for auto-fetch', () => {
    const [order] = buildCuttingOrderOptions({
      legacyOrders: [{
        id: 'legacy-1',
        order_no: 'PO-104',
        buyer: 'H&M',
        style: 'STY-1001',
        model_no: 'MODEL-01',
        qty: 1000,
        color: 'Navy, Black',
      }],
    });
    expect(order).toMatchObject({
      orderNo: 'PO-104',
      buyer: 'H&M',
      style: 'STY-1001',
      model: 'MODEL-01',
      orderQty: 1000,
    });
    expect(order.colors.map((color) => color.name)).toEqual(['Navy', 'Black']);
  });
});
