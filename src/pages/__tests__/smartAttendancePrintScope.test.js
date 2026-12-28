import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * ONE PRINT JOB, ONE SHEET.
 *
 * `window.print()` prints the whole DOCUMENT, not the dialog on screen. The page mounts a
 * per-worker print sheet in the detail modal and a bulk summary sheet at the bottom of the
 * module, and before this guard the two came out in the same job — a single worker's report
 * carried another report's rows (the "Monthly Summary — N workers" block, the other
 * employees' sheets) underneath the person being printed.
 *
 * The fix is a print-only flag on <body> that each button sets for the length of the call.
 * These tests read the real source and the real stylesheet, so a future edit that renames
 * the class on one side without the other fails here rather than on paper.
 */
const page = fs.readFileSync(path.resolve(__dirname, '../../pages/SmartAttendance.jsx'), 'utf8');
const css = fs.readFileSync(path.resolve(__dirname, '../../index.css'), 'utf8');

describe('each print button scopes the job to its own sheet', () => {
  it('flags the body for the batch summary', () => {
    const fn = page.slice(page.indexOf('function printAllReport()'));
    const body = fn.slice(0, fn.indexOf('\n  }'));
    expect(body).toContain('printWithScope(');
    expect(body).toContain("'print-bulk-report'");
  });

  it('flags the body for a single worker', () => {
    const fn = page.slice(page.indexOf('function printReport()'));
    const body = fn.slice(0, fn.indexOf('\n  }'));
    expect(body).toContain('printWithScope(');
    expect(body).toContain("'print-single-worker'");
  });

  it('lifts the flag only after the job has really finished', () => {
    // `window.print()` returns while the dialog is still open, so removing the flag on the
    // next line un-scoped the job before the browser took its snapshot — every sheet the
    // page had mounted then printed together. The cleanup must be event-driven.
    const fn = page.slice(page.indexOf('function printWithScope('));
    // Up to the LAST print call in the helper (the real job), not the one in the comment.
    const body = fn.slice(0, fn.lastIndexOf('window.print()') + 'window.print()'.length);
    expect(body).toContain("addEventListener('afterprint'");
    expect(body).toContain('const cleanup = () =>');
    expect(page).toContain("removeEventListener('afterprint', cleanup)");
    expect(body).toContain('window.print()');
    // The flag must NOT be cleared by a bare statement right after print(): that line runs
    // while the dialog is still open and un-scopes the job before anything is printed.
    const printAt = body.lastIndexOf('window.print()');
    expect(printAt).toBeGreaterThan(-1);
    const immediatelyAfter = body.slice(printAt + 'window.print()'.length).trimStart();
    expect(immediatelyAfter.startsWith('document.body.classList.remove')).toBe(false);
  });

  it('marks the one sheet being printed, and reveals only that element', () => {
    // A class is not specific enough: `:not(.attendance-print-bulk)` matched EVERY mounted
    // worker sheet, so a second copy of the same dialog printed the same month twice.
    expect(page).toContain("sheet.setAttribute('data-print-active', 'true')");
    expect(page).toContain("printWithScope('print-single-worker', sheetRef.current)");
    expect(page).toContain("printWithScope('print-bulk-report', bulkSheetRef.current)");
    // `flex`, not `block`: the sheet is a column that hands the remaining page height to the
    // table, so a 28-day month and a 31-day month both fill one sheet. `block` here was
    // overriding that flex container and leaving 150px of the page empty.
    expect(css).toContain("body.print-single-worker .attendance-print-sheet[data-print-active='true'] { display: flex !important; }");
    // The mark must be cleared with the flag, or the next job would print a stale sheet.
    expect(page).toContain("querySelectorAll('[data-print-active]')");
  });

  it('reveals exactly one sheet for each flag in the print stylesheet', () => {
    expect(css).toContain('body.print-bulk-report .attendance-print-sheet,');
    expect(css).toContain('body.print-single-worker .attendance-print-sheet { display: none !important; }');
    expect(css).toContain("body.print-single-worker:has(.attendance-print-sheet[data-print-active='true']) .attendance-print-sheet:not([data-print-active='true']) { display: none !important; }");
  });

  it('prints the modal as a bare sheet — no header bar, tabs, picker or screen table', () => {
    // The dialog's chrome stayed in the flow and its dark header bar clipped the top of the
    // report title: the half-hidden "Smart Attendance" line in the printed page.
    expect(css).toContain('.attendance-modal > :not(.attendance-print-sheet) {');
    expect(css).toContain('display: none !important;');
  });

  it('keeps the report in normal flow, never absolutely positioned', () => {
    // An absolutely-positioned sheet cannot be paginated: the browser re-paints its top on
    // the next page, which read as "the same month printed twice".
    const sheetBlock = css.slice(css.indexOf('  .attendance-print-sheet {'), css.indexOf('  .attendance-print-sheet {') + 260);
    expect(sheetBlock).toContain('position: static;');
    expect(sheetBlock).not.toContain('position: absolute');
  });

  it('does not use display:contents on the app shell in print', () => {
    // `display: contents` dissolves the box and broke the print engine's pagination
    // (measured: 3 pages with it, 1 page without). Scoped to the print block: the same
    // declaration is legitimate elsewhere, on unlocked page surfaces.
    const start = css.indexOf('THE SHEET IS IN NORMAL FLOW');
    expect(start).toBeGreaterThan(-1);
    const end = css.indexOf('.attendance-print-title {', start);
    expect(end).toBeGreaterThan(start);
    const attendancePrint = css.slice(start, end);
    // Strip comments first: the explanatory text above the rules names the property it
    // warns about, and a plain substring check cannot tell prose from a declaration.
    const declarations = attendancePrint.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(declarations).not.toMatch(/display:\s*contents/);
    expect(attendancePrint).toContain('.sidebar,');
    expect(attendancePrint).toContain('.app-header,');
  });
});

describe('one page size per print job', () => {
  it('declares NO global @page in the shared stylesheet', () => {
    // A shared `@page` cannot be scoped to a class, so it reaches every screen in the app. The
    // A4 portrait default that lived here was imposed on the Attendance Report's landscape
    // register, and the print dialog reported the result as two pages (one of them empty).
    // Only the named registration page boxes may exist, and those belong to the reports CSS.
    const globalPageRules = [...css.matchAll(/@page\s*\{[^}]*\}/g)].map((m) => m[0].replace(/\s+/g, ' '));
    expect(globalPageRules).toEqual([]);
  });

  it('applies portrait to a worker and landscape to the batch summary, per job', () => {
    expect(page).toContain("applyPrintPageSize(scopeClass === 'print-bulk-report' ? 'bulk' : 'worker')");
  });
});

describe('every printed page identifies itself', () => {
  it('repeats worker, Employee ID and month in the table header group', () => {
    expect(page).toContain('attendance-print-caption');
    // In an `attendance-print-table` thead, so a page that the table breaks onto repeats it.
    const workerThead = page.slice(page.indexOf('attendance-print-caption'));
    expect(workerThead).toContain("monthTitle(monthKey)");
  });

  it('prints the batch summary caption with the selected month', () => {
    expect(page).toContain('Smart Attendance — Monthly Summary · {monthTitle(selectedMonth)}');
  });

  it('prints dates as 31-Dec-2026, never a bare ISO string', () => {
    expect(page).toContain('function formatPrintDate(');
    expect(page).toContain('formatPrintDate(row.Date)');
    expect(page).toContain('${day}-${label}-${year}');
  });
});

describe("a worker's report is one page per worker", () => {
  it('declares the page break AFTER the table rules, so nothing re-declares it back to auto', () => {
    // The table's `page-break-inside: auto` is the rule that used to cancel the block's
    // `page-break-after: always` by out-ordering it.
    const breakAt = css.indexOf('.attendance-print-sheet:not(.attendance-print-bulk) .attendance-print-block {');
    const tableAt = css.lastIndexOf('.attendance-print-table { page-break-inside: auto; break-inside: auto; }');
    expect(tableAt).toBeGreaterThan(-1);
    expect(breakAt).toBeGreaterThan(tableAt);
  });

  it('never lets the batch sheet force a break per block, and lets it break inside', () => {
    const blockAt = css.indexOf('.attendance-print-bulk .attendance-print-block {');
    expect(blockAt).toBeGreaterThan(-1);
    const blockRule = css.slice(blockAt, css.indexOf('}', blockAt));
    expect(blockRule).toContain('page-break-after: auto;');
    expect(blockRule).toContain('break-after: auto;');

    const tableAt = css.indexOf('.attendance-print-bulk .attendance-print-table,');
    expect(tableAt).toBeGreaterThan(blockAt);
    expect(css.slice(tableAt, css.indexOf('}', tableAt))).toContain('break-inside: auto;');
  });
});

describe("worker-month print table borders", () => {
  it('keeps every cell and No Entry row fully visible with crisp date-block borders', () => {
    const tableStyles = css.slice(
      css.indexOf("body.print-single-worker .attendance-print-sheet[data-print-active='true'] .attendance-worker-month-table {"),
      css.indexOf('/* NO GLOBAL @PAGE HERE.'),
    );
    expect(tableStyles).toContain('border-collapse: collapse !important;');
    expect(tableStyles).toContain('border: 1px solid #334155 !important;');
    expect(tableStyles).toContain('opacity: 1 !important;');
    expect(tableStyles).toContain('border-top: 2px solid #0f172a !important;');
    expect(tableStyles).toContain('border-bottom: 2px solid #0f172a !important;');
    expect(tableStyles).not.toContain('border-top-color: transparent');
  });
});
