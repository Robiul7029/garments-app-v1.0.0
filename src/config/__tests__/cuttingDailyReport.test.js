import { describe, it, expect } from 'vitest';
import { cuttingReportHtml } from '../../utils/cuttingReportPrint';
import {
  blankReport, blankPlanRow, blankResultRow, toRecord, toForm, totalsOf, validateReport, CUTTING_STAGES,
} from '../cuttingDailyReport';

/**
 * Daily Cutting Production Report — the sheet's arithmetic, storage and print.
 *
 * These pin the three things a wrong answer would damage:
 *
 *   1. the totals under the tables, which a supervisor reads as the day's output;
 *   2. the record written to Firestore — numbers, not strings; blank rows dropped;
 *   3. the printed sheet, which must carry the same figures and be escape-safe.
 */
const FORM = {
  date: '2026-11-01',
  total_persons: '24',
  supervisor: 'Md Robiul Islam',
  results: [
    { stage: 'Cut', client_style: 'PALOU', order_no: 'PO-105', color: 'Navy', output_qty: '69', rest_qty: '31' },
    { stage: 'Number', client_style: 'H&M', order_no: 'PO-106', color: 'Black', output_qty: '120', rest_qty: '80' },
  ],
  plan_summary: 'PALOU ALL cutting',
  plan_total: '4200',
  plan: [
    { style: 'STY-2001', model: 'Model A', color: 'Olive', target_pcs: '2000' },
    { style: 'STY-2002', model: 'Model B', color: 'Black', target_pcs: '2200' },
  ],
  signature: 'Md Robiul Islam',
};

describe('totals under the two tables', () => {
  it('adds the output and rest quantities', () => {
    const totals = totalsOf(FORM);
    expect(totals.output).toBe(189);
    expect(totals.rest).toBe(111);
  });

  it('adds the planning rows', () => {
    expect(totalsOf(FORM).planRowsTotal).toBe(4200);
    expect(totalsOf(FORM).totalPlan).toBe(4200);
  });

  it('falls back to the detail rows when no total is declared', () => {
    const totals = totalsOf({ ...FORM, plan_total: '' });
    expect(totals.totalPlan).toBe(4200);
    expect(totals.planMismatch).toBe(false);
  });

  it('flags a declared total that disagrees with its own rows', () => {
    // Both are kept as entered, but the difference must be visible rather than
    // silently reconciled — one of the two figures is a typo.
    const totals = totalsOf({ ...FORM, plan_total: '5000' });
    expect(totals.totalPlan).toBe(5000);
    expect(totals.planMismatch).toBe(true);
  });

  it('treats an empty or unreadable figure as zero, never NaN', () => {
    const totals = totalsOf({ results: [{ output_qty: '', rest_qty: 'abc' }], plan: [] });
    expect(totals.output).toBe(0);
    expect(totals.rest).toBe(0);
    expect(totals.planRowsTotal).toBe(0);
  });

  it('survives a report with no tables at all', () => {
    const totals = totalsOf({});
    expect(totals).toMatchObject({ output: 0, rest: 0, planRowsTotal: 0, resultRows: 0 });
  });
});

describe('the saved record', () => {
  it('stores real numbers, not numeric strings', () => {
    const record = toRecord(FORM);
    expect(record.total_persons).toBe(24);
    expect(record.plan_total).toBe(4200);
    expect(record.results[0].output_qty).toBe(69);
    expect(record.plan[1].target_pcs).toBe(2200);
  });

  it('drops a blank row the user never filled in', () => {
    const withBlank = { ...FORM, results: [...FORM.results, blankResultRow()], plan: [...FORM.plan, blankPlanRow()] };
    const record = toRecord(withBlank);
    expect(record.results).toHaveLength(2);
    expect(record.plan).toHaveLength(2);
  });

  it('stores the totals WITH the record, so a past report prints the right figures', () => {
    const record = toRecord(FORM);
    expect(record.totals).toMatchObject({ output: 189, rest: 111, totalPlan: 4200 });
  });

  it('trims free text', () => {
    const record = toRecord({ ...FORM, supervisor: '  Salma  ', plan_summary: '  PALOU  ' });
    expect(record.supervisor).toBe('Salma');
    expect(record.plan_summary).toBe('PALOU');
  });

  it('round-trips a saved record back into an editable form', () => {
    const form = toForm(toRecord(FORM));
    expect(form.date).toBe('2026-11-01');
    expect(form.total_persons).toBe('24');
    expect(form.results).toHaveLength(2);
    expect(form.plan).toHaveLength(2);
  });

  it('always opens with one editable row, even for an empty record', () => {
    const form = toForm({ date: '2026-11-01' });
    expect(form.results).toHaveLength(1);
    expect(form.plan).toHaveLength(1);
  });
});

describe('validation', () => {
  it('accepts a complete report', () => {
    expect(validateReport(FORM)).toEqual([]);
  });

  it('requires a date and a supervisor', () => {
    const errors = validateReport({ date: '', supervisor: '' });
    expect(errors).toHaveLength(2);
    expect(errors.join(' ')).toMatch(/date/i);
    expect(errors.join(' ')).toMatch(/supervisor/i);
  });

  it('does not complain about an untouched empty row', () => {
    expect(validateReport({ ...FORM, results: [...FORM.results, blankResultRow()] })).toEqual([]);
  });

  it('asks for a stage once a row carries data', () => {
    const errors = validateReport({
      ...FORM,
      results: [{ stage: '', client_style: 'PALOU', output_qty: '10' }],
    });
    expect(errors.join(' ')).toMatch(/Cut \/ Process Stage/i);
  });

  it('rejects a negative person count', () => {
    expect(validateReport({ ...FORM, total_persons: '-5' }).join(' ')).toMatch(/negative/i);
  });
});

describe('the printed sheet', () => {
  const html = cuttingReportHtml(FORM);

  it('carries the title and both table headings in English', () => {
    expect(html).toContain('Daily Cutting Production Report');
    expect(html).toContain('Cut / Process Stage');
    expect(html).toContain('Finish / Output Qty');
    expect(html).toContain('Rest / Remaining Qty');
    expect(html).toContain('Target Pcs');
    expect(html).toContain('Plan for Tomorrow');
    expect(html).toContain('Supervisor Signature');
  });

  it('prints the same totals as the form', () => {
    expect(html).toContain('189');
    expect(html).toContain('111');
    expect(html).toContain('4,200');
  });

  it('prints the header figures', () => {
    expect(html).toContain('01 Nov 2026');
    expect(html).toContain('Md Robiul Islam');
    expect(html).toContain('24');
  });

  it('escapes free text instead of injecting it', () => {
    const injected = cuttingReportHtml({
      ...FORM,
      results: [{ stage: '<script>alert(1)</script>', client_style: '', order_no: '', color: '', output_qty: '', rest_qty: '' }],
    });
    expect(injected).not.toContain('<script>alert(1)</script>');
    expect(injected).toContain('&lt;script&gt;');
  });

  it('is strictly English — no Bengali anywhere on the sheet', () => {
    expect(/[\u0980-\u09FF]/.test(html)).toBe(false);
  });

  it('says so when a table has no rows instead of printing an empty frame', () => {
    const empty = cuttingReportHtml({ date: '2026-11-01', supervisor: 'A' });
    expect(empty).toContain('No production recorded.');
    expect(empty).toContain('No plan for tomorrow recorded.');
  });
});

describe('the stage suggestions', () => {
  it('offers the brief\'s five stages, in order', () => {
    expect(CUTTING_STAGES).toEqual(['Cut', 'Pres', 'Number', 'Separate', 'Ready for Production']);
  });

  it('starts every new report with one row per table and today\'s date', () => {
    const report = blankReport('2026-11-01');
    expect(report.date).toBe('2026-11-01');
    expect(report.results).toHaveLength(1);
    expect(report.plan).toHaveLength(1);
  });
});
