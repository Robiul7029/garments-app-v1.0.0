import { describe, it, expect } from 'vitest';
import {
  targetSummaryRows, targetSummaryTotals, targetSummaryHtml, printDate, DEFAULT_WORKING_DAYS,
  lineBalancingFigures, operationBreakdownRows, lineBalancingSummaryHtml,
} from '../targetSummaryPrint';

/**
 * The Printable Summary Layout for supervisors.
 *
 * The printed sheet must carry the same hourly / daily / monthly figures the screen
 * shows, because a supervisor walks the floor with this page. These pin that arithmetic,
 * the manual-target override, and that the page is printable: A4 landscape, English, and
 * escape-safe.
 */
const ROWS = [
  { operation: 'Join shoulder', machine: 'Overlock', section: 'Assembly', smv: 1.2, lineOutput: true },
  { operation: 'Hem 1', machine: 'Flatlock', section: 'Finishing', smv: 0.9 },
  { operation: '', machine: '', section: '', smv: 0 }, // a blank grid row
];

describe('summary rows', () => {
  it('skips a blank row', () => {
    expect(targetSummaryRows(ROWS)).toHaveLength(2);
  });

  it('numbers the operations in order', () => {
    expect(targetSummaryRows(ROWS).map((r) => r.no)).toEqual([1, 2]);
  });

  it('carries the SMV through unchanged', () => {
    const rows = targetSummaryRows(ROWS);
    expect(rows[0].smv).toBe(1.2);
    expect(rows[1].smv).toBe(0.9);
  });

  it('does the three targets for each operation', () => {
    const [first] = targetSummaryRows(ROWS, { bufferPct: 0, workingDays: 26 });
    // 60 / 1.2 = 50 per hour, 500 per day, 13,000 per month.
    expect(first.hourly).toBe(50);
    expect(first.daily).toBe(500);
    expect(first.monthly).toBe(500 * 26);
  });

  it('lets a manual target win over the automatic one', () => {
    const [row] = targetSummaryRows([{ operation: 'Press', smv: 2, manualTarget: 40 }]);
    expect(row.hourly).toBe(40);
    expect(row.daily).toBe(400);
    expect(row.manual).toBe(true);
  });

  it('applies the buffer to the hourly figure', () => {
    const [base] = targetSummaryRows([{ operation: 'X', smv: 1 }], { bufferPct: 0 });
    const [buffered] = targetSummaryRows([{ operation: 'X', smv: 1 }], { bufferPct: 20 });
    expect(base.hourly).toBe(60);
    expect(buffered.hourly).toBe(72);
  });

  it('uses a row\'s distributed SMV when it has no stated one', () => {
    const [row] = targetSummaryRows([{ operation: 'X', autoSmv: 1 }]);
    expect(row.smv).toBe(1);
    expect(row.hourly).toBe(60);
  });

  it('reports a zero target, never NaN, for an operation with no SMV', () => {
    const [row] = targetSummaryRows([{ operation: 'X' }]);
    expect(row.hourly).toBe(0);
    expect(row.daily).toBe(0);
    expect(row.monthly).toBe(0);
  });
});

describe('summary totals', () => {
  it('adds the three target columns', () => {
    const rows = targetSummaryRows(ROWS, { workingDays: 26 });
    const totals = targetSummaryTotals(rows);
    expect(totals.operations).toBe(2);
    expect(totals.daily).toBe(rows[0].daily + rows[1].daily);
    expect(totals.monthly).toBe(rows[0].monthly + rows[1].monthly);
  });

  it('reports the line-output operation rather than summing every operation', () => {
    const totals = targetSummaryTotals(targetSummaryRows(ROWS));
    expect(totals.lineOutputOperation).toBe('Join shoulder');
    // One operation's daily figure, NOT the sum of the whole table.
    expect(totals.lineOutputDaily).toBe(500);
  });

  it('is zero-safe for an empty sheet', () => {
    expect(targetSummaryTotals([])).toMatchObject({ operations: 0, daily: 0, monthly: 0, lineOutputDaily: 0 });
  });
});

describe('the printed page', () => {
  const html = targetSummaryHtml({
    style: 'STY-1001', buyer: 'H&M', orderNo: 'PO-105', date: '2026-11-01',
    bufferPct: 5, workingDays: 26, rows: ROWS,
  });

  it('names the three target columns in English', () => {
    expect(html).toContain('Hourly Target');
    expect(html).toContain('Daily Target');
    expect(html).toContain('Monthly Target');
  });

  it('identifies the style, buyer and order', () => {
    expect(html).toContain('STY-1001');
    expect(html).toContain('H&amp;M');
    expect(html).toContain('PO-105');
    expect(html).toContain('01 Nov 2026');
  });

  it('is set for a standard paper size', () => {
    expect(html).toContain('@page');
    expect(html).toContain('A4 landscape');
    // A long sheet keeps its headings on every page.
    expect(html).toContain('display: table-header-group');
  });

  it('prints the operations, not the blank row', () => {
    expect(html).toContain('Join shoulder');
    expect(html).toContain('Hem 1');
  });

  it('escapes free text instead of injecting it', () => {
    const injected = targetSummaryHtml({ rows: [{ operation: '<img src=x onerror=alert(1)>', smv: 1 }] });
    expect(injected).not.toContain('<img src=x');
    expect(injected).toContain('&lt;img');
  });

  it('is strictly English', () => {
    expect(/[\u0980-\u09FF]/.test(html)).toBe(false);
  });

  it('says so when there are no operations, instead of printing an empty frame', () => {
    expect(targetSummaryHtml({ rows: [] })).toContain('No operations on this sheet yet');
  });

  it('states the formula it used, so the figures can be checked on the floor', () => {
    expect(html).toContain('Hourly target = 60 / SMV');
  });
});

describe('helpers', () => {
  it('formats a date for the sheet', () => {
    expect(printDate('2026-11-01')).toBe('01 Nov 2026');
    expect(printDate('not a date')).toBe('not a date');
  });

  it('plans a month on 26 working days by default', () => {
    expect(DEFAULT_WORKING_DAYS).toBe(26);
  });
});

/**
 * The printable floor sheet for Smart Line Balancing & Target Generator.
 *
 * It has to carry the five figures the brief names — hourly, daily and monthly targets,
 * total SMV and manpower — plus the operation breakdown, on one standard-size page a
 * supervisor can carry. The figures are passed IN, so the test pins that the print
 * reproduces them rather than recalculating its own.
 */
describe('the line balancing print sheet', () => {
  const FIGURES = {
    hourlyTarget: 161,
    dailyTarget: 1292,
    monthlyTarget: 33592,
    totalSmv: 6.5,
    manpower: 25,
    workingHours: 8,
    efficiency: 70,
    availableMinutes: 8400,
    smvPerOperator: '0.26',
  };

  const html = lineBalancingSummaryHtml({
    style: 'STY-1001',
    buyer: 'H&M',
    orderNo: 'PO-105',
    date: '2026-11-01',
    workingDays: 26,
    bufferPct: 5,
    figures: FIGURES,
    operations: [
      { operation: 'Join shoulder', machine: 'Overlock', section: 'Assembly', smv: 1.2 },
      { operation: 'Hem 1', machine: 'Flatlock', section: 'Finishing', smv: 0.9 },
      { operation: '', machine: '', section: '', smv: 0 },
    ],
  });

  it('names the five headline figures in English', () => {
    expect(html).toContain('Hourly Target');
    expect(html).toContain('Daily Target');
    expect(html).toContain('Monthly Target');
    expect(html).toContain('Total SMV');
    expect(html).toContain('Manpower');
  });

  it('prints the figures it was given, not its own arithmetic', () => {
    expect(html).toContain('1,292');
    expect(html).toContain('161');
    expect(html).toContain('33,592');
    expect(html).toContain('6.5');
    expect(html).toContain('25');
    // The line's own planning inputs are stated alongside them.
    expect(html).toContain('Target Efficiency');
    expect(html).toContain('Available Minutes');
    expect(html).toContain('Standard Work / Operator');
  });

  it('identifies the order and style the sheet belongs to', () => {
    expect(html).toContain('STY-1001');
    expect(html).toContain('H&amp;M');
    expect(html).toContain('PO-105');
    expect(html).toContain('01 Nov 2026');
    expect(html).toContain('5%');
  });

  it('carries the operation breakdown and drops the blank row', () => {
    expect(html).toContain('Operation Breakdown');
    expect(html).toContain('Join shoulder');
    expect(html).toContain('Hem 1');
    expect(html).toContain('2 operations');
    // The blank grid row never reaches the paper.
    expect(html).not.toContain('3 operations');
  });

  it('is set for a standard paper size with repeating headings', () => {
    expect(html).toContain('@page');
    expect(html).toContain('A4 portrait');
    expect(html).toContain('display: table-header-group');
    expect(html).toContain('page-break-inside: avoid');
  });

  it('keeps the targets legible in black and white', () => {
    // Emphasis must not rest on colour alone: the headline figures carry a border and a
    // heavier weight too, so a mono printer still ranks them.
    expect(html).toContain('.fig-primary');
    expect(html).toContain('border: 2px solid #0f172a');
  });

  it('is strictly English', () => {
    expect(/[\u0980-\u09FF]/.test(html)).toBe(false);
  });

  it('escapes free text and states an empty sheet instead of a blank frame', () => {
    const injected = lineBalancingSummaryHtml({ operations: [{ operation: '<img src=x onerror=alert(1)>', smv: 1 }] });
    expect(injected).not.toContain('<img src=x');
    expect(lineBalancingSummaryHtml({ operations: [] })).toContain('No operations on this sheet yet');
  });

  it('builds the nine figure items in the brief\'s order', () => {
    const bands = lineBalancingFigures(FIGURES);
    expect(bands.slice(0, 5).map((band) => band.label)).toEqual([
      'Hourly Target', 'Daily Target', 'Monthly Target', 'Total SMV', 'Manpower',
    ]);
    // A missing figure prints as 0, never "NaN" or "undefined".
    expect(lineBalancingFigures({}).every((band) => !/NaN|undefined/.test(band.value))).toBe(true);
  });

  it('uses a row\'s distributed SMV when it has no stated one', () => {
    expect(operationBreakdownRows([{ operation: 'X', autoSmv: 1.4 }])[0].smv).toBe(1.4);
  });
});
