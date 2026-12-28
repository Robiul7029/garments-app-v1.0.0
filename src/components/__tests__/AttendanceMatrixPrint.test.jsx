import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { pageSizeRule } from '../../utils/printPageSize';

/**
 * The Monthly Attendance Sheet's print, and where its export buttons live.
 *
 * THE BUG THIS FIXES: the matrix job injected `@page { size: A4 landscape }`. A `size`
 * declaration pins the ORIENTATION as well as the paper, so choosing "Portrait" in the
 * print dialog was silently overruled — the sheet stayed sideways and spilled onto a second
 * page. The matrix scope must therefore declare NO size at all, and the sheet's own layout
 * must follow whichever orientation the dialog is set to.
 */
const CSS = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
const MATRIX_PRINT_START = CSS.indexOf('.att-matrix-print-table {');
const MATRIX_PRINT_END = CSS.indexOf('DAILY PRODUCTION — Excel-template', MATRIX_PRINT_START);
const MATRIX_PRINT_CSS = CSS.slice(MATRIX_PRINT_START, MATRIX_PRINT_END);

describe('the matrix print job leaves orientation to the print dialog', () => {
  it('declares no @page size for the matrix — Portrait and Landscape both work', () => {
    expect(pageSizeRule('matrix')).toBeNull();
  });

  it('still sizes the reports that genuinely need one', () => {
    expect(pageSizeRule('portrait')).toContain('A4 portrait');
    expect(pageSizeRule('bulk')).toContain('landscape');
  });
});

describe('the print sheet is laid out for the orientation that was chosen', () => {
  it('has a portrait layout, narrower than the landscape one', () => {
    expect(CSS).toContain('.att-matrix-print-table.att-print-portrait');
    // The portrait block must shrink the name and total columns, or 31 days cannot fit.
    expect(CSS).toMatch(/\.att-print-portrait \.att-print-name \{[^}]*width: 16mm/);
    expect(CSS).toMatch(/\.att-print-portrait \.att-print-total \{[^}]*width: 9mm/);
  });

  it('swaps the long total headings for short ones only on portrait', () => {
    expect(CSS).toContain('.att-print-short { display: none; }');
    expect(CSS).toContain('.att-matrix-print-table.att-print-portrait .att-print-short { display: inline; }');
    expect(CSS).toContain('.att-matrix-print-table.att-print-portrait .att-print-full { display: none; }');
  });

  it('lets employee names and attendance cell contents wrap instead of clipping', () => {
    expect(MATRIX_PRINT_CSS).toMatch(/\.att-matrix-print-table th,\s*\.att-matrix-print-table td\s*\{[^}]*height: auto;[^}]*white-space: normal;[^}]*word-break: break-word;/s);
    expect(MATRIX_PRINT_CSS).toMatch(/overflow-wrap: anywhere;/);
    expect(MATRIX_PRINT_CSS).not.toMatch(/overflow:\s*hidden|text-overflow:\s*ellipsis|white-space:\s*nowrap/);
    expect(MATRIX_PRINT_CSS).toMatch(/\.att-matrix-print-table\.att-print-portrait \.att-print-name\s*\{[^}]*height: auto;/);
  });

  it('keeps the print table within the page width with compact cells and readable type', () => {
    expect(MATRIX_PRINT_CSS).toMatch(/\.att-matrix-print-table\s*\{[^}]*width: 100%;[^}]*max-width: 100%;[^}]*font-size: 7pt;/);
    expect(MATRIX_PRINT_CSS).toMatch(/padding: 0\.6px;/);
  });

  it('prints only the report — the buttons and the app chrome never reach paper', () => {
    expect(CSS).toContain('body.print-att-matrix * { visibility: hidden !important;');
    expect(CSS).toContain('body.print-att-matrix .att-matrix-print-sheet * { visibility: visible !important; }');
    // The toolbar holding the buttons must not be revealed by any print rule.
    expect(CSS).not.toMatch(/body\.print-att-matrix \.att-sheet-toolbar[^{]*\{[^}]*visibility: visible/);
  });
});

describe('the export buttons belong to the sheet, in its toolbar', () => {
  it('the toolbar styling puts the actions hard right, flush with the sheet', () => {
    expect(CSS).toMatch(/\.att-export-actions \{[^}]*margin-left: auto/);
  });

  it('the matrix table renders under a toolbar that is not in the top header', () => {
    // Static markup of the dashboard needs a Router/context, so this pins the SOURCE shape
    // instead: the toolbar is a sibling placed just before the matrix in the same section.
    const source = readFileSync(new URL('../AttendanceSummaryDashboard.jsx', import.meta.url), 'utf8');
    const toolbarAt = source.indexOf('className="att-sheet-toolbar"');
    const gridAt = source.indexOf('<AttendanceMatrixGrid');
    const headAt = source.indexOf('className="att-dash-head"');
    expect(toolbarAt).toBeGreaterThan(-1);
    expect(gridAt).toBeGreaterThan(-1);
    expect(toolbarAt).toBeLessThan(gridAt);
    // …and that it is NOT inside the top header block that precedes it.
    expect(toolbarAt).toBeGreaterThan(headAt);
  });

  it('the print sheet carries both headings and the totals columns', () => {
    const source = readFileSync(new URL('../AttendanceSummaryDashboard.jsx', import.meta.url), 'utf8');
    expect(source).toContain('att-print-full');
    expect(source).toContain('att-print-short');
    expect(source).toContain('`att-matrix-print-table att-print-${printOrientation}`');
  });
});
