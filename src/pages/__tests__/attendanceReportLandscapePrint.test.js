import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pageSizeRule } from '../../utils/printPageSize';

/**
 * LANDSCAPE SUPPORT FOR THE ATTENDANCE REGISTER AND THE REPORTS HUB.
 *
 * The register prints up to 31 day columns plus Worker ID, Name, Department and four totals.
 * On a portrait sheet the right-hand columns were cut off, and the browser's Landscape choice
 * could not fix the on-screen preview because nothing told it the page was sideways until the
 * dialog opened. The orientation is therefore applied for ONE print job and the stylesheet
 * follows the same body flag, so preview and output cannot disagree.
 *
 * These are source-level assertions: `@page` and print media only take effect at print time,
 * where no DOM test runs.
 */
const css = fs.readFileSync(path.resolve(__dirname, '../../index.css'), 'utf8');
const reportsCss = fs.readFileSync(path.resolve(__dirname, '../erp/reports/ReportHub.css'), 'utf8');
const reportPage = fs.readFileSync(path.resolve(__dirname, '../AttendanceReport.jsx'), 'utf8');
const reportHub = fs.readFileSync(path.resolve(__dirname, '../erp/reports/ReportHub.jsx'), 'utf8');

describe('the reports stylesheet supports landscape printing', () => {
  it('declares the landscape rules inside a print media block', () => {
    const printBlock = reportsCss.slice(reportsCss.indexOf('@media print'));
    // The sheet is made printable there, and it is the marked landscape sheet.
    expect(printBlock).toContain('.print-register');
    expect(printBlock).toContain('.print-register-table');
    expect(printBlock).toContain('page-break-inside: avoid');
  });

  it('lets the table and its container grow to the landscape width', () => {
    expect(reportsCss).toContain('overflow: visible !important;');
    expect(reportsCss).toContain('width: 100% !important;');
    expect(reportsCss).toContain('table-layout: fixed !important;');
    // worker details keep an explicit width so the day columns share what is left.
    expect(reportsCss).toContain('.print-register-table th:nth-child(1)');
    expect(reportsCss).toContain('.print-register-table th:nth-child(2)');
  });
});

describe('the landscape page size is applied per job', () => {
  it('resolves the register to an A3 landscape sheet, without touching other jobs', () => {
    expect(pageSizeRule('register')).toContain('A3 landscape');
    expect(pageSizeRule('bulk')).toContain('A4 landscape');
    expect(pageSizeRule('worker')).toContain('A4 portrait');
    expect(pageSizeRule()).toContain('portrait');
  });

  it('keeps no unconditional @page rule in the shared stylesheet', () => {
    // A static @page wins for EVERY screen, not just the one being printed. The portrait
    // default that lived in the shared sheet reached the register's landscape job and made
    // Chrome lay the sheet out twice — "Total: 2 pages", the second one empty.
    const staticPages = [...css.matchAll(/@page\s*\{\s*size:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(staticPages).toEqual([]);
  });

  it('prints the register through the layout the preview is showing', () => {
    expect(reportPage).toContain("import { runPrintJob } from '../utils/printPageSize';");
    // The layout drives the sheet class; the PAGE SIZE is left to the print dialog.
    expect(reportPage).toContain('runPrintJob({ bodyClass: activeLayout.bodyClass })');;
    const start = reportPage.lastIndexOf('<button', reportPage.indexOf('Print / PDF Register'));
    const button = reportPage.slice(start, reportPage.indexOf('</button>', start));
    expect(button).toContain('runPrintJob(');
    expect(button).not.toContain('window.print();');
  });

  it('offers a live Portrait / Landscape preview', () => {
    expect(reportPage).toContain('REGISTER_LAYOUTS');
    expect(reportPage).toContain('setLayout(key)');
    expect(reportPage).toContain('is-${activeLayout.orientation}');
    // The app never overrides the dialog's own Portrait / Landscape choice.
    expect(reportPage).not.toContain('applyPrintPageSize(activeLayout.orientation)');
  });

  it('prints the report roll-up tables in landscape as well', () => {
    expect(reportHub).toContain("runPrintJob({ bodyClass: 'print-landscape', scope: 'bulk' })");
  });

  it('declares no named page box for the register', () => {
    // A named A3 page box drove the blank second page when the dialog was set to Portrait.
    expect(reportsCss).not.toContain('@page register-landscape');
    expect(reportsCss).not.toContain('page: register-landscape');
  });
});

/**
 * ONE PAGE, NO SECOND SUMMARY, NO BLANK SHEET.
 *
 * The register is ONE document: heading, day grid, its TOTAL row, the month totals and the
 * signatures. A second "Monthly Summary" table listing the same workers again was removed —
 * it duplicated page 1 and pushed the register onto a second sheet nobody asked for.
 *
 * Verified against the real paginator with a full-factory shape (51 workers x 31 days): the
 * PDF written from this markup is 1 page in landscape and 1 page in portrait.
 */
describe('the register is one page, with no second summary and no blank sheet', () => {
  // Bounded to THIS block: from its heading to the next top-level print block, so the Smart
  // Attendance page breaks further down the shared stylesheet are not read as the register's.
  const blockStart = css.indexOf('ONE DOCUMENT, AND NO PAGE NOBODY ASKED FOR');
  const nextBlock = css.indexOf('ATTENDANCE DETAIL — Export Excel / Print', blockStart);
  const printBlock = css.slice(blockStart, nextBlock > blockStart ? nextBlock : undefined);
  const reportsPrintBlock = reportsCss.slice(reportsCss.lastIndexOf('ON PAPER: ONE PAGE'));

  it('declares no page break of its own', () => {
    // Only the register's own print rules: the Smart Attendance block further down the sheet
    // legitimately breaks a page per worker, and that is a different job.
    expect(printBlock).not.toMatch(/page-break-after:\s*always/);
    expect(printBlock).not.toMatch(/break-after:\s*page/);
    expect(reportsPrintBlock).not.toMatch(/page-break-before:\s*always/);
    expect(reportsPrintBlock).not.toMatch(/break-before:\s*page/);
  });

  it('starts no block on a page of its own', () => {
    expect(printBlock).toContain('.print-register-table-wrap,');
    expect(printBlock).toContain('page-break-before: auto; break-before: auto;');
  });

  it('keeps the sheet and its wrappers from opening an empty sheet', () => {
    expect(printBlock).toContain('.print-register { page-break-after: avoid !important; break-after: avoid !important; }');
    expect(printBlock).toContain('.app-shell { page-break-after: avoid !important; break-after: avoid !important; }');
  });

  it('renders NO second table after the day grid — the summary is not a page-2 appendix', () => {
    // A "Monthly Summary" block used to follow the grid and started a second sheet. The month
    // totals now sit directly under the grid, on the same page.
    expect(reportPage).not.toContain('Monthly Summary —');
    expect(reportPage).toContain('Attendance Rate: {attendanceRate}%');
    expect(reportPage).toContain('className="print-register-meta"');
  });

  it('prints a real SUMMARY table in Portrait, where 30 day columns cannot fit', () => {
    // 190mm of portrait paper gives each of 31 day columns ~2mm — measured as "101112131415…",
    // unreadable. Portrait therefore prints one row per worker; the day grid is Landscape.
    expect(reportPage).toContain("activeLayout.orientation === 'portrait'");
    expect(reportPage).toContain('print-register-table print-register-summary-table');
    expect(reportPage).toContain('Present + Late %');
    // The day grid is still rendered for the landscape branch.
    expect(reportPage).toContain('Daily Status (P = Present, A = Absent, L = Leave)');
  });

  it('fits a full month to one page with a compact row, not a tiny font', () => {
    // A ~7pt cell in a ~3.9mm row: 51 workers and 30 day columns still fit one page, and the
    // day codes stay readable on paper (6.5pt over a half-scale sheet gave 2.8mm rows).
    expect(reportsCss).toContain('font-size: 7pt !important;');
    expect(reportsCss).toContain('padding: 0.4mm 0.6mm !important;');
    expect(reportsCss).toContain('line-height: 1.05 !important;');
  });

  it('leaves the page size to the print dialog, with no global @page anywhere', () => {
    // Reproduced in the real dialog: a forced page size (A3 landscape from this module, A4
    // portrait from the shared stylesheet) made Chrome lay the sheet out twice — "Total: 2
    // pages", the second one empty.
    expect(reportsCss).not.toMatch(/@page\s*\{[^}]*size:/);
    expect(css).not.toMatch(/@page\s*\{[^}]*size:/);
    expect(reportPage).not.toContain('applyPrintPageSize(');
    expect(reportPage).toContain('runPrintJob({ bodyClass: activeLayout.bodyClass })');
  });

  it('never splits a signature block across the break', () => {
    expect(printBlock).toContain('.print-register-footer {');
    expect(printBlock).toContain('page-break-inside: avoid');
  });

  it('is not a flex container on paper — a flex box cannot be paginated', () => {
    // The flex column was the reason a sheet that overflowed was pushed WHOLE to page 2.
    expect(reportsPrintBlock).toContain('display: block !important;');
  });

  it('drops the screen page height on paper — 297mm is taller than an A4 portrait page', () => {
    // Measured on the live report: with `min-height: 297mm` the sheet was 323mm tall on paper
    // offering 257mm, so the browser opened a second page for the remainder — blank.
    expect(reportsPrintBlock).toContain('min-height: 0 !important;');
    expect(reportsPrintBlock).toContain('height: auto !important;');
  });
});
