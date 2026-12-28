import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Print pagination for the per-employee attendance report.
 *
 * These are source-level assertions because the properties only take effect at print
 * time, where no DOM test runs. What is checked here is the part that actually broke
 * before: the declarations existing, using BOTH the modern and legacy property names,
 * and the last-block / bulk overrides that stop a trailing blank sheet.
 */
const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
// The attendance report block, not the register's @media print further up.
const printBlock = css.slice(css.indexOf('ATTENDANCE DETAIL — Export Excel / Print'));

describe('print page breaks', () => {
  it('forces a page break after each employee report block', () => {
    const rule = printBlock.slice(
      printBlock.indexOf('.attendance-print-sheet .attendance-print-block {'),
      printBlock.indexOf('.attendance-print-sheet .attendance-print-block:last-child'),
    );
    expect(rule).toContain('page-break-after: always;');
    expect(rule).toContain('break-after: page;');
  });

  it('keeps each block from splitting across pages', () => {
    const rule = printBlock.slice(
      printBlock.indexOf('.attendance-print-sheet .attendance-print-block {'),
      printBlock.indexOf('.attendance-print-sheet .attendance-print-block:last-child'),
    );
    expect(rule).toContain('page-break-inside: avoid;');
    expect(rule).toContain('break-inside: avoid;');
  });

  it('does not force a trailing blank page after the final block', () => {
    // From the last-block rule up to the next rule at the same level (the header rules
    // now sit between it and `.attendance-print-head {`).
    const rule = printBlock.slice(
      printBlock.indexOf('.attendance-print-sheet .attendance-print-block:last-child'),
    );
    const body = rule.slice(0, rule.indexOf('}'));
    expect(body).toContain('page-break-after: auto;');
    expect(body).toContain('break-after: auto;');
  });

  it('hides attendance navigation and controls during report print jobs', () => {
    expect(printBlock).toContain('body.print-single-worker .attendance-tabs-header,');
    expect(printBlock).toContain('body.print-bulk-report .attendance-tabs-header,');
    expect(printBlock).toContain('body.print-single-worker button,');
    expect(printBlock).toContain('body.print-bulk-report button,');
    expect(printBlock).toContain('display: none !important;');
  });

  it('lets a long single-worker report paginate naturally without a trailing blank page', () => {
    const activeSheet = printBlock.slice(
      printBlock.indexOf("body.print-single-worker .attendance-print-sheet[data-print-active='true'] {"),
    );
    expect(activeSheet).toContain('height: auto !important;');
    expect(activeSheet).toContain('max-width: 100% !important;');
    expect(activeSheet).toContain('page-break-after: auto !important;');
    expect(activeSheet).toContain('break-after: auto !important;');
  });

  it('sizes worker-month columns for their contents on screen and in print', () => {
    expect(css).toContain('.attendance-detail-table table.attendance-worker-month-table');
    expect(css).toContain('table-layout: auto;');
    expect(css).toContain('.attendance-worker-month-table col.attendance-col-date { width: 13%; }');
    expect(css).toContain('.attendance-worker-month-table col.attendance-col-department { width: 15%; }');
    expect(printBlock).toContain('table-layout: auto !important;');
    expect(printBlock).toContain('.attendance-worker-month-table col.attendance-col-late { width: 12% !important; }');
    expect(printBlock).toContain('.attendance-worker-month-table col.attendance-col-exit { width: 15% !important; }');
  });

  it('draws a distinct monthly date-group outline with lighter inner cell borders', () => {
    expect(css).toContain('tbody tr.attendance-date-group-row > td');
    expect(css).toContain('attendance-date-group-start');
    expect(css).toContain('attendance-date-group-end');
    expect(css).toContain('rgba(245, 158, 11, 0.62)');
    expect(css).toContain(':not(.attendance-date-group-start):not(.attendance-date-group-end) > td');
    // The print block keeps the same lighter inner borders (slate on the dark print sheet).
    expect(printBlock).toContain('border-color: #334155 !important;');
    expect(printBlock).toContain('border-top: 2px solid #0f172a !important;');
    expect(printBlock).toContain('border-bottom: 2px solid #0f172a !important;');
  });

  it('keeps a table row whole, and the title with its table', () => {
    expect(printBlock).toContain('.attendance-print-table tr { page-break-inside: avoid;');
    const headStart = printBlock.indexOf('.attendance-print-head {', printBlock.indexOf('Page breaks'));
    const head = printBlock.slice(headStart, printBlock.indexOf('.attendance-print-table {', headStart));
    expect(head).toContain('break-after: avoid;');
  });

  it('does not page-break every worker out of the bulk summary table', () => {
    const bulk = printBlock.slice(printBlock.indexOf('.attendance-print-bulk .attendance-print-block {'));
    expect(bulk).toContain('page-break-after: auto;');
    expect(bulk).toContain('break-after: auto;');
  });

  it('declares no page size at all, so the print dialog decides', () => {
    // TWO problems were caused by declaring one here, and both were reproduced in the real
    // print dialog: a static @page applies to every screen that shares this stylesheet, and a
    // forced size made Chrome lay the document out on two different papers — "Total: 2 pages",
    // the second one empty. Each job now states its own size for the length of that job
    // through applyPrintPageSize(); nothing is hard-coded in the sheet.
    const pageRules = [...printBlock.matchAll(/@page\s*\{([^}]*)\}/g)].map((m) => m[1].replace(/\s+/g, ' '));
    expect(pageRules).toEqual([]);
    expect(fs.readFileSync(path.resolve(__dirname, '../utils/printPageSize.js'), 'utf8'))
      .toMatch(/export function applyPrintPageSize/);
  });
});
