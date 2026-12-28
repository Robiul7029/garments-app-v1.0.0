import { describe, it, expect } from 'vitest';
import {
  buildDailyReport,
  reportDateKey,
  reportVerdict,
  summariseCutting,
  summariseFinishing,
  summariseLines,
  summariseOrders,
  summarisePacking,
  summariseQuality,
} from '../dailyReportEngine';

const DAY = '2026-11-08';

describe('reportDateKey', () => {
  it('reads a Date, a Firestore timestamp and an ISO string', () => {
    expect(reportDateKey(new Date(2026, 10, 8))).toBe('2026-11-08');
    expect(reportDateKey({ seconds: new Date(2026, 10, 8, 12).getTime() / 1000 })).toBe('2026-11-08');
    expect(reportDateKey({ toDate: () => new Date(2026, 10, 8) })).toBe('2026-11-08');
    expect(reportDateKey('2026-11-08')).toBe('2026-11-08');
  });

  it('keeps the LOCAL day, so an evening entry is not filed on yesterday', () => {
    // 23:30 local. `toISOString()` would report the previous day in most zones.
    const late = new Date(2026, 10, 8, 23, 30);
    expect(reportDateKey(late)).toBe('2026-11-08');
  });

  it('returns a blank key for rubbish rather than throwing', () => {
    expect(reportDateKey('not-a-date')).toBe('');
  });
});

describe('summariseCutting', () => {
  it('sums the cut pieces and derives the plan achievement', () => {
    const result = summariseCutting([
      { date: DAY, style: 'STY-1', cut_qty: 800, plan_qty: 1000, waste_pcs: 20 },
      { date: DAY, style: 'STY-1', cut_qty: 200, plan_qty: 0 },
    ]);
    expect(result.pieces).toBe(1000);
    expect(result.planned).toBe(1000);
    expect(result.lays).toBe(2);
    expect(result.waste).toBe(20);
    expect(result.achievement).toBe(100);
    expect(result.wasteRate).toBe(2);
    expect(result.styles).toEqual(['STY-1']);
  });

  it('derives pieces from layers × pieces per layer when no cut qty is stored', () => {
    const result = summariseCutting([{ layers: 40, pieces_per_layer: 12 }]);
    expect(result.pieces).toBe(480);
  });

  it('is zero-safe on an empty day', () => {
    const result = summariseCutting([]);
    expect(result.pieces).toBe(0);
    expect(result.achievement).toBe(0);
    expect(result.variance).toBe(0);
  });
});

describe('summariseOrders', () => {
  it('reads the order book without a date filter', () => {
    const result = summariseOrders([
      { order_no: '1', buyer: 'H&M', style: 'A', qty: 5000, packed_qty: 2000, status: 'Production' },
      { order_no: '2', buyer: 'Zara', style: 'B', qty: 3000, packed_qty: 500, status: 'Production' },
    ]);
    expect(result.orders).toBe(2);
    expect(result.orderQty).toBe(8000);
    expect(result.packed).toBe(2500);
    expect(result.pending).toBe(5500);
    expect(result.completion).toBe(31.3);
    expect(result.buyers).toBe(2);
    expect(result.statuses).toEqual({ Production: 2 });
  });

  it('drops rows that name no order and no style', () => {
    expect(summariseOrders([{ qty: 999 }, null]).orders).toBe(0);
  });
});

describe('summariseLines', () => {
  it('prefers the supervisor line total over the employee rows for the same line', () => {
    const result = summariseLines({
      lineRows: [{ line_no: 'Line-1', achievement: 1200, daily_target: 1000 }],
      productionRows: [
        { line_no: 'Line-1', dailyTotal: 700 },
        { line_no: 'Line-2', dailyTotal: 300, dailyTarget: 500 },
      ],
    });
    expect(result.lines).toBe(2);
    // Line-1 counts ONCE, from the line total (1200) — not 1200 + 700.
    expect(result.output).toBe(1500);
    expect(result.target).toBe(1500);
    const line1 = result.perLine.find((l) => l.line === 'Line-1');
    expect(line1.output).toBe(1200);
    expect(line1.achievement).toBe(120);
  });

  it('falls back to the employee rows on a day with no line total', () => {
    const result = summariseLines({
      productionRows: [
        { line_no: 'Line-3', dailyTotal: 400, dailyTarget: 500 },
        { line_no: 'Line-3', dailyTotal: 100, dailyTarget: 100 },
      ],
    });
    expect(result.output).toBe(500);
    expect(result.target).toBe(600);
    expect(result.achievement).toBe(83.3);
  });

  it('groups a row with no line name under "Unassigned"', () => {
    const result = summariseLines({ productionRows: [{ dailyTotal: 50 }] });
    expect(result.perLine[0].line).toBe('Unassigned');
  });
});

describe('summariseQuality', () => {
  it('keeps PIECES FAILED and DEFECTS FOUND apart', () => {
    const result = summariseQuality({
      inline: [{ checked: 1000, defective: 50, defect_occurrences: 120, ok_pcs: 950 }],
    });
    expect(result.checked).toBe(1000);
    expect(result.defective).toBe(50);
    expect(result.occurrences).toBe(120);
    // Defect rate is per PIECE (5%), DHU is per DEFECT FOUND (12%) — different numbers.
    expect(result.defectRate).toBe(5);
    expect(result.dhu).toBe(12);
    expect(result.passRate).toBe(95);
  });

  it('reports each inspection point separately as well as together', () => {
    const result = summariseQuality({
      inline: [{ checked: 500, defective: 10, ok_pcs: 490 }],
      endline: [{ checked: 300, defective: 30, ok_pcs: 270 }],
      final: [{ checked: 200, defective: 0, ok_pcs: 200 }],
    });
    expect(result.checked).toBe(1000);
    expect(result.byPoint.inline.defectRate).toBe(2);
    expect(result.byPoint.endline.defectRate).toBe(10);
    expect(result.byPoint.final.defectRate).toBe(0);
    expect(result.defectRate).toBe(4);
  });

  it('never reports more failed pieces than pieces checked', () => {
    const result = summariseQuality({ inline: [{ checked: 10, defective: 99 }] });
    expect(result.defective).toBe(10);
    expect(result.defectRate).toBe(100);
  });

  it('ranks the top defect types', () => {
    const result = summariseQuality({
      inline: [
        { checked: 100, defect_type: 'Skip Stitch', defect_qty: 12 },
        { checked: 100, defect_type: 'Skip Stitch', defect_qty: 8 },
        { checked: 100, defect_type: 'Oil Spot', defect_qty: 5 },
      ],
    });
    expect(result.topDefects[0]).toEqual({ defect: 'Skip Stitch', qty: 20 });
    expect(result.topDefects[1]).toEqual({ defect: 'Oil Spot', qty: 5 });
  });

  it('is zero-safe', () => {
    const result = summariseQuality({});
    expect(result.checked).toBe(0);
    expect(result.defectRate).toBe(0);
    expect(result.dhu).toBe(0);
    expect(result.topDefects).toEqual([]);
  });
});

describe('summariseFinishing / summarisePacking', () => {
  it('reads the finishing ledger', () => {
    const result = summariseFinishing([
      { qty_received: 500, qty_completed: 400 },
      { qty_received: 300, qty_completed: 300 },
    ]);
    expect(result.received).toBe(800);
    expect(result.completed).toBe(700);
    expect(result.pending).toBe(100);
    expect(result.completion).toBe(87.5);
  });

  it('reads the packing ledger and averages pieces per carton', () => {
    const result = summarisePacking([
      { cartons: 10, qty: 300 },
      { cartons: 5, qty: 150 },
    ]);
    expect(result.cartons).toBe(15);
    expect(result.pieces).toBe(450);
    expect(result.pcsPerCarton).toBe(30);
  });
});

describe('buildDailyReport', () => {
  const source = {
    cuttingEntries: [{ date: DAY, cut_qty: 900, plan_qty: 1000, waste_pcs: 10 }],
    'order-model': [{ order_no: 'PO-1', buyer: 'H&M', style: 'A', qty: 5000, packed_qty: 1000 }],
    'line-output': [{ date: DAY, line_no: 'Line-1', achievement: 900, daily_target: 1000 }],
    inlineQc: [{ date: DAY, checked: 500, defective: 20, ok_pcs: 480, defect_type: 'Skip Stitch', defect_qty: 20 }],
    endLineQc: [{ date: DAY, checked: 400, defective: 40, ok_pcs: 360 }],
    finalInspections: [{ date: DAY, checked: 100, defective: 0, ok_pcs: 100 }],
    finishingLedger: [{ date: DAY, qty_received: 1000, qty_completed: 800 }],
    packingLedger: [{ date: DAY, cartons: 20, qty: 600 }],
  };

  it('aggregates every module for the chosen date', () => {
    const report = buildDailyReport(source, { date: DAY, factoryName: 'ART BOUTIQUE SRL' });
    expect(report.date).toBe(DAY);
    expect(report.factoryName).toBe('ART BOUTIQUE SRL');
    expect(report.cutting.pieces).toBe(900);
    expect(report.production.output).toBe(900);
    expect(report.quality.checked).toBe(1000);
    expect(report.quality.defective).toBe(60);
    expect(report.quality.defectRate).toBe(6);
    expect(report.finishing.completed).toBe(800);
    expect(report.packing.pieces).toBe(600);
  });

  it('uses Finishing Production entries when no finishing ledger rows exist', () => {
    const report = buildDailyReport({
      'finishing-production': [
        { date: DAY, qty_received: 700, qty_completed: 600, reject_pcs: 12 },
      ],
    }, { date: DAY });
    expect(report.finishing.received).toBe(700);
    expect(report.finishing.completed).toBe(600);
    expect(report.finishing.rejected).toBe(12);
  });

  it('prefers finishing ledger rows when both sources contain entries', () => {
    const report = buildDailyReport({
      finishingLedger: [{ date: DAY, qty_received: 100, qty_completed: 90 }],
      'finishing-production': [{ date: DAY, qty_received: 700, qty_completed: 600 }],
    }, { date: DAY });
    expect(report.finishing.received).toBe(100);
    expect(report.finishing.completed).toBe(90);
  });

  it('excludes rows from another date', () => {
    const report = buildDailyReport({
      ...source,
      inlineQc: [
        ...source.inlineQc,
        { date: '2026-11-07', checked: 9999, defective: 0 },
      ],
    }, { date: DAY });
    expect(report.quality.checked).toBe(1000);
  });

  it('excludes a dateless row rather than putting it on today', () => {
    const report = buildDailyReport({
      inlineQc: [{ checked: 500, defective: 0 }],
    }, { date: DAY });
    expect(report.quality.checked).toBe(0);
  });

  it('survives missing collections entirely', () => {
    const report = buildDailyReport({}, { date: DAY });
    expect(report.cutting.pieces).toBe(0);
    expect(report.production.lines).toBe(0);
    expect(report.quality.checked).toBe(0);
    expect(report.verdict.key).toBe('empty');
  });

  it('never produces NaN in a percentage', () => {
    const report = buildDailyReport({ lineRows: [] }, { date: DAY });
    expect(Number.isNaN(report.production.achievement)).toBe(false);
    expect(Number.isNaN(report.quality.defectRate)).toBe(false);
  });
});

describe('reportVerdict', () => {
  const make = (over) => buildDailyReport(over, { date: DAY });

  it('says NO DATA when nothing was recorded', () => {
    expect(make({}).verdict.key).toBe('empty');
  });

  it('says ACTION REQUIRED when the defect rate is 8% or worse', () => {
    const report = make({ inlineQc: [{ date: DAY, checked: 100, defective: 9, ok_pcs: 91 }] });
    expect(report.verdict.key).toBe('action');
  });

  it('says WATCH between 5% and 8%', () => {
    const report = make({ inlineQc: [{ date: DAY, checked: 100, defective: 6, ok_pcs: 94 }] });
    expect(report.verdict.key).toBe('watch');
  });

  it('says GOOD when quality and output are both fine', () => {
    const report = make({
      inlineQc: [{ date: DAY, checked: 100, defective: 1, ok_pcs: 99 }],
      'line-output': [{ date: DAY, line_no: 'L1', achievement: 1000, daily_target: 1000 }],
    });
    expect(report.verdict.key).toBe('good');
  });
});
