import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({ getData: vi.fn() }));

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getData: mocks.getData,
    addEntry: vi.fn(),
    updateEntry: vi.fn(),
    deleteEntry: vi.fn(),
  }),
}));

vi.mock('../../context/RoleContext', () => ({
  useRole: () => ({ isAdmin: true }),
}));

import FinishingProductionPage from '../FinishingProductionPage';

function orderRows() {
  return [{
    id: 'order-1',
    style: 'ST-100',
    order_no: 'ORD-10',
    po_no: 'PO-10',
    buyer: 'Buyer A',
    color: 'Navy, Black',
    qty: 500,
    floor: 'Floor 2',
    line_no: 'Line 3',
    table_no: 'Table 4',
  }];
}

function finishingRows() {
  return [{
    id: 'entry-1',
    date: '2026-12-11',
    orderId: 'order-1',
    style: 'ST-100',
    order_no: 'ORD-10',
    po_no: 'PO-10',
    buyer: 'Buyer A',
    color: 'Navy',
    po_qty: 500,
    packed_qty: 250,
    remaining_balance: 250,
  }];
}

describe('FinishingProductionPage', () => {
  it('orders the fields Date, Style No, Supervisor and Colour name, and drops the add-colour row and duplicate header', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return finishingRows();
      if (collection === 'employee-directory') {
        return [
          { id: 'e1', employeeId: 'EMP-001', name: 'Karim Ahmed', designation: 'Supervisor', status: 'active' },
          { id: 'e2', employeeId: 'EMP-002', name: 'Rafiq Hasan', designation: 'Operator', status: 'active' },
          { id: 'e3', employeeId: 'EMP-003', name: 'Karim Ahmed', designation: 'Supervisor', status: 'active' },
          { id: 'e4', employeeId: 'EMP-004', name: 'Jalal Uddin', designation: 'Supervisor', status: 'inactive' },
        ];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const formHtml = html.match(/<form[\s\S]*?<\/form>/)[0];
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');

    // 1) No duplicate title/sub-header — the top bar already names the page.
    expect(html).not.toContain('Finishing Department');
    expect(html).not.toContain('module-header');
    expect(formHtml).toContain('New Finishing Entry');

    // 4) Exact field order: Date → Style No → Supervisor → Type → Colour name.
    const head = ['Date', 'Style No', 'Supervisor'].map((label) => formHtml.indexOf(`<span>${label}</span>`));
    expect(head.every((index) => index >= 0)).toBe(true);
    expect([...head].sort((a, b) => a - b)).toEqual(head);

    // 3) Supervisor comes strictly from Manpower supervisors, deduplicated, active
    //    only and without any general worker; the placeholder is the default.
    const supervisorSelect = formHtml.match(/<span>Supervisor<\/span><select[\s\S]*?<\/select>/)[0];
    expect(supervisorSelect).toContain('Select Supervisor');
    expect(supervisorSelect).toContain('Karim Ahmed');
    expect(supervisorSelect).not.toContain('Rafiq Hasan');
    expect(supervisorSelect).not.toContain('Jalal Uddin');
    expect((supervisorSelect.match(/<option[^>]*>Karim Ahmed<\/option>/g) || []).length).toBe(1);

    // 4) The separate "+ Add Color Entry" control is gone.
    expect(formHtml).not.toContain('+ Add Color Entry');
    expect(formHtml).not.toContain('fp-color-add-row');

    // 4b) The Type flow: Type FIRST, Colour name right after it. Total persons is
    //     rendered ONLY for Type = Finish Output, so on a fresh form it is absent.
    const colourRowStart = formHtml.indexOf('<div class="fp-colour-row fp-colour-flow">');
    expect(colourRowStart).toBeGreaterThanOrEqual(0);
    // The row holds Type then Colour name; the meta grid closes after it.
    const colourRow = formHtml.slice(colourRowStart, formHtml.indexOf('fp-color-card-list') > 0
      ? formHtml.indexOf('fp-color-card-list')
      : colourRowStart + 4000);
    expect(colourRow).toContain('<span>Type</span>');
    expect(colourRow).toContain('<span>Colour name</span>');
    expect(colourRow.indexOf('>Type<')).toBeLessThan(colourRow.indexOf('Colour name'));
    const typeSelect = colourRow.match(/<span>Type<\/span><select[\s\S]*?<\/select>/)[0];
    expect(typeSelect).toContain('Select Type');
    // Packing is gone from the Type dropdown — only Finish Output and Employee remain.
    expect(typeSelect).not.toContain('>Packing<');
    expect(typeSelect).toContain('Finish Output');
    expect(typeSelect).toContain('Employee');
    // Total persons is hidden until Type = Finish Output, and every other conditional
    // box (Total persons, Employee, Process) is absent on a fresh form — no empty gap.
    expect(formHtml).not.toContain('<span>Total persons</span>');
    expect(formHtml).not.toContain('<span>Process</span>');
    expect(source).toMatch(/form\.entry_type === TYPE_FINISH_OUTPUT && \([\s\S]*?<span>Total persons<\/span>/);
    expect(source).toMatch(/form\.entry_type === TYPE_EMPLOYEE && \(/);
    // Employee Name and Process open TOGETHER on Type === Employee — the Process box is
    // never gated on a chosen employee.
    expect(source).not.toMatch(/form\.finishing_employee && \(/);
    // The DETAILED per-colour rows (Clean Finish … Rest + metrics) open ONLY for
    // Finish Output — never for Employee / Packing / no Type.
    expect(source).toMatch(/form\.entry_type === TYPE_FINISH_OUTPUT && colorRows\.length > 0 && \(/);
    expect(source).toMatch(/<FinishingColorCard/);
    // Employee instead opens the per-colour OUTPUT boxes, one per ticked colour.
    expect(source).toMatch(/form\.entry_type === TYPE_EMPLOYEE && outputVisible && \(/);
    expect(source).toMatch(/colorRows\.map\(\(color\) => \(\s*<label className="form-field fp-output-cell"/);

    // 4c) The Save button sits at the opposite (right) side of the form.
    const actions = formHtml.match(/<div class="fp-production-actions[^"]*">[\s\S]*?<\/div>/)[0];
    expect(actions).toContain('fp-production-actions-end');
    expect(actions).toContain('Save Finishing Entry');

    // 5) The colour blocks stack in a flex column, each card's fields on one row.
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.fp-color-card-list\s*{[^}]*flex-direction:\s*column/);
    expect(css).toMatch(/\.fp-color-card-grid\.qc-color-card-horizontal\s*{[^}]*repeat\(4, minmax\(0, 1fr\)\) max-content/);
    // …the eight figures sit in two rows of four, and the labels never wrap…
    expect(css).toMatch(/\.fp-color-fields\s*{[^}]*repeat\(4, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.fp-color-fields \.qc-cell > span\s*{[^}]*white-space:\s*nowrap/);
    // …every size is fluid (clamp), so text scales and never clips. The baseline is a
    // comfortable normal size and the cap is generous, so a standard or large screen
    // reads clearly instead of tiny — it only scales DOWN as the viewport narrows.
    expect(css).toMatch(/\.fp-color-fields \.qc-cell > span\s*{[^}]*font-size:\s*clamp\(10\.5px, 0\.85vw \+ 7\.5px, 17px\)/);
    expect(css).toMatch(/\.fp-color-fields \.qc-cell input\s*{[^}]*font-size:\s*clamp\(13\.5px, 0\.65vw \+ 10\.5px, 21px\)/);
    expect(css).toMatch(/\.fp-color-metrics \.qc-color-metric > span\s*{[^}]*font-size:\s*clamp\(10px, 0\.45vw \+ 7\.5px, 15px\)/);
    expect(css).toMatch(/\.fp-color-metrics \.qc-color-metric > strong\s*{[^}]*font-size:\s*clamp\(15px, 0\.9vw \+ 10px, 30px\)/);
    // …and the summary panel stays on the RIGHT at every width: the body keeps a
    // proportional two-track split (≈3.6 : 1) and no breakpoint collapses it to one.
    expect(css).toMatch(/\.fp-color-card-body\s*{[^}]*grid-template-columns:\s*minmax\(0, 3\.6fr\) minmax\(74px, 1fr\)/);
    expect(css).not.toMatch(/\.fp-color-card-body\s*{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);?\s*}/);
    // The panel has no large fixed pixel width any more.
    expect(css).not.toMatch(/\.fp-color-card-body\s*{[^}]*minmax\(120px, 165px\)/);
    // …the colour + type row is one flexible wrapping line…
    expect(css).toMatch(/\.fp-colour-row\s*{[^}]*display:\s*flex[^}]*flex-wrap:\s*wrap/);
    expect(css).toMatch(/\.fp-colour-row \.fp-colour-name-field\s*{[^}]*max-width:\s*360px/);
    // …and nothing in the card fixes its height.
    expect(css).toMatch(/\.fp-production-form\s*{[^}]*height: auto[^}]*min-height: 0/);
    expect(css).toMatch(/\.fp-production-actions-end\s*{[^}]*justify-content:\s*flex-end/);
    expect(css).not.toMatch(/\.fp-production-form\s*{[^}]*min-height:\s*[1-9]/);
  });

  it('lays the TOTAL block out exactly like a colour card: 4x2 boxes + fluid right summary, no wrapping', () => {
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

    // The TOTAL card renders the SAME body a colour card uses: the two-track
    // `.fp-color-card-body` (rows of boxes + the summary on the right), the eight
    // figures inside `.fp-color-fields`, and the summary panel beside them. It no
    // longer goes through the stacking `.qc-color-data-stack` grid.
    expect(source).toMatch(/<div className="fp-color-card-body fp-color-total-body">/);
    expect(source).toMatch(/<div className="fp-color-fields fp-color-total-fields">/);
    expect(source).toMatch(/fp-color-card-body fp-color-total-body">[\s\S]*?<div className="qc-color-metrics fp-color-metrics"/);
    expect(source).not.toMatch(/qc-color-data\s+qc-color-data-total[\s\S]{0,400}qc-color-data-stack/);

    // Two rows of four in the TOTAL block, with `min-width: 0` so boxes shrink evenly.
    expect(css).toMatch(/\.fp-color-total-fields\s*{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.fp-color-total-fields\s*{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.fp-color-total-fields \.qc-color-total-cell\s*{[^}]*min-width:\s*0/);

    // The summary stays in a fluid proportional column on the RIGHT at every width.
    expect(css).toMatch(/\.fp-color-total-card \.fp-color-total-body\s*{[^}]*grid-template-columns:\s*minmax\(0, 3\.6fr\) minmax\(74px, 1fr\)/);

    // Zero line breaks: every TOTAL label / figure and the right-side summary text is
    // nowrap with a fluid clamp() size.
    expect(css).toMatch(/\.fp-color-total-fields \.qc-color-total-cell > span\s*{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.fp-color-total-fields \.qc-color-total-cell > span\s*{[^}]*font-size:\s*clamp\(/);
    expect(css).toMatch(/\.fp-color-total-fields \.qc-color-total-cell > strong\s*{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.fp-color-total-fields \.qc-color-total-cell > strong\s*{[^}]*font-size:\s*clamp\(/);
    expect(css).toMatch(/\.fp-color-total-body > \.qc-color-metrics\.fp-color-metrics \.qc-color-metric > span\s*{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.fp-color-total-body > \.qc-color-metrics\.fp-color-metrics \.qc-color-metric > span\s*{[^}]*font-size:\s*clamp\(/);
    expect(css).toMatch(/\.fp-color-total-body > \.qc-color-metrics\.fp-color-metrics \.qc-color-metric > strong\s*{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.fp-color-total-body > \.qc-color-metrics\.fp-color-metrics \.qc-color-metric > strong\s*{[^}]*font-size:\s*clamp\(/);
  });

  it('renders each group of the paper form as its own bordered block, and syncs from the same data', () => {
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');

    // ---- THE REPORT: one bordered group box per section of the paper sheet ----
    // Header metadata, then 1. PRODUCTION RESULTS (a sub-box per group), then
    // 2. PLAN FOR TOMORROW, 3. Machines NEED, then the Supervisor / Signature box.
    expect(source).toMatch(/className="fp-report-group fp-report-group-meta"/);
    expect(source).toMatch(/className="fp-report-group fp-report-group-results"/);
    expect(source).toMatch(/className="fp-report-group fp-report-group-plan"/);
    expect(source).toMatch(/className="fp-report-group fp-report-group-machines"/);
    expect(source).toMatch(/className="fp-report-group fp-report-group-sign"/);
    // The six production sections are each their own box, in paper order. The titles
    // are data-driven now (one section list), so the order is asserted on the list.
    const sectionOrder = ['clean', 'iron', 'toper', 'final', 'repair', 'warehouse']
      .map((key) => source.indexOf(`{ key: '${key}',`));
    expect(sectionOrder.every((index) => index >= 0)).toBe(true);
    expect([...sectionOrder].sort((a, b) => a - b)).toEqual(sectionOrder);
    // One bordered sub-box per production section, rendered from the section list.
    expect(source).toMatch(/<div className="fp-report-subgroup" key=\{`fp-section-\$\{section\.key\}`\}>/);
    expect(source).toMatch(/section\.table\.rows\.map\(\(row, rowIndex\) =>/);
    // The groups nest as plain <div>s, so the report stays ONE <section class="fp-daily-report">
    // and the print rules keep matching it.
    expect(source).toMatch(/<section className="fp-daily-report"/);
    expect(source).not.toMatch(/<section className="fp-report-group/);

    // ---- ONE ROW PER COLOUR — never one joined cell ----
    // No section joins the colours into a single cell any more.
    expect(source).not.toMatch(/\.map\(\(row\) => row\.name\)\.filter\(Boolean\)\.join\(', '\)/);
    // Every section carries a FLAT per-colour list, built from the saved per-colour rows.
    expect(source).toMatch(/sections: \{[\s\S]*?clean: \{ colours: cleanColours \}/);
    expect(source).toMatch(/final: \{ colours: finalColours \}/);
    // A section with no colour gets ONE clean blank filler row.
    expect(source).toMatch(/function groupSectionRows\(section, columns, minRows = REPORT_MIN_ROWS\)/);
    expect(source).toMatch(/const REPORT_MIN_ROWS = 2;/);
    expect(source).toMatch(/column\.merge && span\.rowSpan > 1/);
    // Each box carries its full standard columns.
    ['Client / Style', 'Order No.', 'Colour', 'Finish', 'Rest'].forEach((label) => {
      expect(source).toContain(`label: '${label}'`);
    });
    expect(source).toContain("label: 'QT'");
    expect(source).toContain("label: 'Repair'");
    expect(source).toContain("label: 'Reject'");

    // ---- THE FORM: the header block and the production block are separate groups ----
    expect(source).toMatch(/className="fp-form-group fp-form-group-meta"/);
    expect(source).toMatch(/className="fp-form-group fp-form-group-results"/);
    expect(source).toMatch(/className="fp-form-group fp-form-group-output"/);
    // Each group carries its own heading, so they read as separate sections.
    expect(source).toMatch(/<h4>Report details<\/h4>/);
    expect(source).toMatch(/<h4>1\. Production results<\/h4>/);

    // ---- BORDERS + SPACING ----
    // A crisp border and radius on the report groups, and a clear gap between them.
    expect(css).toMatch(/\.fp-daily-report\s*{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*gap:\s*14px/);
    expect(css).toMatch(/\.fp-report-group\s*{[^}]*border:\s*1px solid/);
    expect(css).toMatch(/\.fp-report-group\s*{[^}]*border-radius:\s*8px/);
    expect(css).toMatch(/\.fp-report-subgroups\s*{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    // …and the form's groups get the same treatment on the dark theme.
    expect(css).toMatch(/\.fp-form-group\s*{[^}]*background:\s*#0e141b/);
    expect(css).toMatch(/\.fp-form-group\s*{[^}]*border:\s*1px solid #1c2530/);
    expect(css).toMatch(/\.fp-form-group\s*{[^}]*border-radius:\s*12px/);
    expect(css).toMatch(/\.fp-production-form\s*{[^}]*gap:\s*14px/);
    expect(css).toMatch(/\.fp-form-group-head\s*{[^}]*border-bottom:\s*1px solid #1c2530/);

    // The groups print as bordered boxes in ink, not as merged runs of tables.
    expect(css).toMatch(/body\.fp-printing \.fp-report-group\s*{[^}]*border:\s*1px solid #111827 !important/);
    expect(css).toMatch(/body\.fp-printing \.fp-report-subgroup\s*{[^}]*border:\s*1px solid #111827 !important/);
  });

  it('opens the SAME checkbox colour dropdown Daily Production uses', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return finishingRows();
      return [];
    });
    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');

    // The Daily Production control (MultiSelectDropdown) IS the picker: its closed box,
    // its checkbox menu and its "+N more" badge are the same component.
    expect(source).toMatch(/import MultiSelectDropdown from '\.\/MultiSelectDropdown'/);
    expect(source).toMatch(/<MultiSelectDropdown[\s\S]*?value=\{colorValueOf\(colorRows\)\}/);
    expect(source).toMatch(/<MultiSelectDropdown[\s\S]*?onChange=\{\(next\) => setColorSelection\(splitValues\(next\)\)\}/);
    // The colours offered are the selected style's own list.
    expect(source).toMatch(/<MultiSelectDropdown[\s\S]*?options=\{orderColors\}/);
    // The old in-house popover is gone — one colour control, not two.
    expect(source).not.toContain('FinishingColorPicker');

    // The Daily Production colour control itself is a checkbox multi-select that keeps its
    // menu open while several rows are ticked, and closes on an outside press.
    const msd = readFileSync(new URL('../MultiSelectDropdown.jsx', import.meta.url), 'utf8');
    expect(msd).toMatch(/msd-checkbox/);
    expect(msd).toMatch(/\.addEventListener\('mousedown', onDown\)/);
    expect(msd).toMatch(/\+\$\{hiddenCount\} more/);
    const tag = readFileSync(new URL('../ColorTagInput.jsx', import.meta.url), 'utf8');
    expect(tag).toMatch(/<MultiSelectDropdown/);
    // …and finishing renders that same component, so the two cannot drift.
    expect(source).toMatch(/<MultiSelectDropdown[\s\S]*?optionTone="msd-tone-color"/);
  });

  it('keeps the form compact while retaining the complete report and tracked table', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return finishingRows();
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const formHtml = html.match(/<form[\s\S]*?<\/form>/)[0];
    const tableHtml = html.match(/<table class="fp-table fp-production-table fp-entries-table">[\s\S]*?<\/table>/)[0];
    const reportHtml = html.match(/<section class="fp-daily-report"[\s\S]*?<\/section>/)[0];

    expect(formHtml).toContain('Date');
    expect(formHtml).toContain('Supervisor');
    expect(formHtml).toContain('Style No');
    // The colour-wise blocks: the colour-name multi-select control, the same one the
    // Daily Production sheet uses.
    expect(formHtml).toContain('Colour name');
    expect(formHtml).toContain('msd-control');
    expect(formHtml).toContain('msd-values');
    // The six clean finishing figures are typed INSIDE a colour card, so they only
    // appear once a colour is opened — never as bulky order boxes at the top.
    expect(formHtml).not.toContain('Toper');
    expect(formHtml).not.toContain('Warehouse');
    expect(formHtml).not.toContain('PLAN FOR TOMORROW');
    expect(formHtml).not.toContain('Machines NEED');
    expect(formHtml).not.toContain('Buyer');
    expect(formHtml).not.toContain('Order No');
    expect(formHtml).not.toContain('readOnly');

    expect(tableHtml).toContain('PO Number');
    expect(tableHtml).toContain('Buyer');
    expect(tableHtml).toContain('Color');
    expect(tableHtml).toContain('PO Qty');
    expect(tableHtml).toContain('Remaining Balance');
    expect(tableHtml).toContain('PO-10');
    expect(tableHtml).toContain('250');

    expect(reportHtml).toContain('DAILY PRODUCTION REPORT — FINISHING');
    expect(reportHtml).toContain('Toper');
    expect(reportHtml).toContain('1. PRODUCTION RESULTS');
    expect(reportHtml).toContain('2. PLAN FOR TOMORROW');
    expect(reportHtml).toContain('3. Machines NEED');
    expect(reportHtml).toContain('Signature');
  });

  it('stacks each section full width, shows only entered colours, and merges Client/Order across colours', () => {
    // Two colours, so a joined "Navy, Black" cell would be visible if it slipped back in.
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') {
        return [
          { ...finishingRows()[0], id: 'entry-navy', color: 'Navy', batch_id: 'b1', clean_finish: 300, final_finish: 280, final_repair: 5, final_reject: 2, repair_qt: 7, warehouse_finish: 280 },
          { ...finishingRows()[0], id: 'entry-black', color: 'Black', batch_id: 'b1', clean_finish: 200, final_finish: 190, final_repair: 3, final_reject: 1, repair_qt: 4, warehouse_finish: 190 },
          // A colour with NO figure at all must never reach the sheet.
          { ...finishingRows()[0], id: 'entry-red', color: 'Red', batch_id: 'b1' },
        ];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const reportHtml = html.match(/<section class="fp-daily-report"[\s\S]*?<\/section>/)[0];

    // The six production sections, each in its own bordered box, in paper order.
    const titles = [...reportHtml.matchAll(/<div class="fp-report-subgroup"[^>]*><h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
    expect(titles).toEqual(['Clean', 'Iron', 'Toper', 'Final control', 'Repair', 'Warehouse']);
    expect((reportHtml.match(/class="fp-report-subgroup"/g) || []).length).toBe(6);

    // The CLEAN box holds a header with the full standard columns…
    const cleanBox = reportHtml.match(/<div class="fp-report-subgroup"[^>]*><h3>Clean<\/h3>([\s\S]*?)<\/table><\/div>/)[1];
    const cleanHeaders = [...cleanBox.matchAll(/<th>([^<]+)<\/th>/g)].map((m) => m[1]);
    expect(cleanHeaders).toEqual(['Client / Style', 'Order No.', 'Colour', 'Finish', 'Rest']);
    // …and ONE <tr> PER ENTERED COLOUR — Navy, then Black. Red was never entered, so it
    // is NOT listed.
    const cleanBody = cleanBox.match(/<tbody>([\s\S]*)<\/tbody>/)[1];
    const cleanRows = [...cleanBody.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
    expect(cleanRows.length).toBe(2);
    expect(cleanRows[0]).toContain('Navy');
    expect(cleanRows[1]).toContain('Black');
    expect(cleanBody).not.toContain('Red');
    // Each row carries its OWN figures in dedicated cells.
    expect(cleanRows[0]).toContain('300');
    expect(cleanRows[1]).toContain('200');
    // Client / Style and Order No. are MERGED (rowSpan) across the two colours…
    expect(cleanRows[0]).toMatch(/<td rowspan="2" class="fp-report-merged">[^<]*ST-100[^<]*<\/td>/);
    expect(cleanRows[0]).toMatch(/<td rowspan="2" class="fp-report-merged">ORD-10<\/td>/);
    // …and the second colour's row does NOT repeat them — its first cell is Colour.
    const secondCells = [...cleanRows[1].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1]);
    expect(secondCells).toEqual(['Black', '200', '—']);
    // No cell ever holds both colours at once.
    expect(reportHtml).not.toMatch(/<td[^>]*>[^<]*Navy[^<]*Black[^<]*<\/td>/);

    // FINAL CONTROL keeps Repair & Reject; REPAIR keeps QT.
    const finalBox = reportHtml.match(/<h3>Final control<\/h3>([\s\S]*?)<\/table>/)[1];
    expect([...finalBox.matchAll(/<th>([^<]+)<\/th>/g)].map((m) => m[1]))
      .toEqual(['Client / Style', 'Order No.', 'Colour', 'Finish', 'Rest', 'Repair', 'Reject']);
    expect((finalBox.match(/<tr>/g) || []).length).toBe(3); // header + Navy + Black
    const repairBox = reportHtml.match(/<h3>Repair<\/h3>([\s\S]*?)<\/table>/)[1];
    expect([...repairBox.matchAll(/<th>([^<]+)<\/th>/g)].map((m) => m[1]))
      .toEqual(['Client / Style', 'Order No.', 'Colour', 'QT']);

    // 3. Machines NEED is a clean 2 x 5 grid: two rows, five cells per row.
    const machines = reportHtml.match(/<table class="fp-report-machines">([\s\S]*?)<\/table>/)[1];
    const machineRows = [...machines.matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .map((m) => (m[1].match(/<td[^>]*>/g) || []).length);
    expect(machineRows).toEqual([5, 5]);
  });

  it('keeps a baseline of two rows per section and expands as colours are entered', () => {
    // Nothing entered: every section still shows its two clean blank rows.
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return [];
      return [];
    });
    const emptyHtml = renderToStaticMarkup(<FinishingProductionPage />);
    const emptyReport = emptyHtml.match(/<section class="fp-daily-report"[\s\S]*?<\/section>/)[0];
    const emptyClean = emptyReport.match(/<h3>Clean<\/h3>([\s\S]*?)<\/table>/)[1];
    const emptyBody = emptyClean.match(/<tbody>([\s\S]*)<\/tbody>/)[1];
    expect((emptyBody.match(/<tr>/g) || []).length).toBe(2);
    // A blank filler row fills every cell with the dash, and the two blank rows are not
    // merged into one another, so every cell of every row is present.
    expect((emptyBody.match(/<td>—<\/td>/g) || []).length).toBe(10);

    // Four entered colours expand that same section to four rows.
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') {
        return ['Navy', 'Black', 'Red', 'White'].map((color, index) => ({
          ...finishingRows()[0], id: `entry-${index}`, color, batch_id: 'b2', clean_finish: 100 + index,
        }));
      }
      return [];
    });
    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const report = html.match(/<section class="fp-daily-report"[\s\S]*?<\/section>/)[0];
    const clean = report.match(/<h3>Clean<\/h3>([\s\S]*?)<\/table>/)[1];
    const body = clean.match(/<tbody>([\s\S]*)<\/tbody>/)[1];
    expect((body.match(/<tr>/g) || []).length).toBe(4);
    // …and Client / Style + Order No. span ALL FOUR rows as one merged block.
    expect(clean).toContain('rowspan="4"');
  });

  it('groups the Finishing Entries table by style: merged cells, per-colour rows, subtotal, frozen columns', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') {
        return [{ ...orderRows()[0], model_name: 'Basic Tee' }];
      }
      if (collection === 'finishing-production') {
        return [
          { ...finishingRows()[0], id: 'a', color: 'Navy', trimmed_qty: 300, ironed_qty: 290, packed_qty: 280, alter_qty: 5, reject_qty: 2 },
          { ...finishingRows()[0], id: 'b', color: 'Black', trimmed_qty: 200, ironed_qty: 195, packed_qty: 190, alter_qty: 3, reject_qty: 1 },
        ];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const table = html.match(/<table class="fp-table fp-production-table fp-entries-table">[\s\S]*?<\/table>/)[0];
    const head = table.match(/<thead>([\s\S]*?)<\/thead>/)[1];
    const headers = [...head.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map((m) => m[1]);

    // Model Name sits right beside Style No.
    expect(headers.indexOf('Model Name')).toBe(headers.indexOf('Style No') + 1);
    expect(headers).toContain('Order No');

    // The repeated identifying cells are merged (rowSpan=2 across both colours).
    expect(table).toMatch(/<td rowspan="2" class="fp-mono fp-entries-sticky fp-entries-sticky-1 fp-entries-merged">2026-12-11<\/td>/);
    expect(table).toMatch(/<td rowspan="2" class="fp-entries-sticky fp-entries-sticky-2 fp-entries-merged"><strong>ST-100<\/strong><\/td>/);
    expect(table).toMatch(/<td rowspan="2" class="fp-entries-sticky fp-entries-sticky-3 fp-entries-merged"[^>]*>Basic Tee<\/td>/);
    expect(table).toMatch(/<td rowspan="2" class="fp-entries-merged">ORD-10<\/td>/);

    // Each colour keeps its own row.
    expect(table).toContain('<strong>Navy</strong>');
    expect(table).toContain('<strong>Black</strong>');

    // A subtotal row closes the style group with the summed figures.
    const subtotal = table.match(/<tr class="fp-entries-subtotal">([\s\S]*?)<\/tr>/)[1];
    expect(subtotal).toContain('Subtotal');
    expect(subtotal).toContain('2 colours');
    expect(subtotal).toContain('500');   // 300 + 200 trimmed
    expect(subtotal).toContain('485');   // 290 + 195 ironed
    expect(subtotal).toContain('470');   // 280 + 190 packed

    // The three frozen columns are in the header and every one is sticky.
    expect(head).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-1">Date<\/th>/);
    expect(head).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-2">Style No<\/th>/);
    expect(head).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-3">Model Name<\/th>/);
    // …with a colgroup pinning their widths.
    expect(table).toMatch(/<colgroup>[\s\S]*?fp-col-sticky-1[\s\S]*?fp-col-sticky-2[\s\S]*?fp-col-sticky-3[\s\S]*?<\/colgroup>/);

    // The CSS docks them progressively and centres merged cells.
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.fp-entries-table \.fp-entries-sticky\s*{[^}]*position:\s*sticky/);
    expect(css).toMatch(/\.fp-entries-table \.fp-entries-sticky-1\s*{[^}]*left:\s*0/);
    expect(css).toMatch(/\.fp-entries-table \.fp-entries-sticky-2\s*{[^}]*left:\s*104px/);
    expect(css).toMatch(/\.fp-entries-table \.fp-entries-sticky-3\s*{[^}]*left:\s*236px/);
    expect(css).toMatch(/\.fp-entries-table td,\s*\.fp-entries-table th\s*{[^}]*vertical-align:\s*middle/);
  });

  it('separates styles into their own blocks per date, never merging across dates or styles', () => {
    // Deliberately INTERLEAVED rows: two dates, two styles on one date, one on the other.
    // The ids are chosen so a plain id sort would keep them apart — the grouping must sort.
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') {
        return [
          { id: 'o1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A', color: 'Navy', qty: 500, model_name: 'Basic Tee' },
          { id: 'o2', style: 'ST-200', order_no: 'ORD-20', po_no: 'PO-20', buyer: 'Buyer B', color: 'White', qty: 300, model_name: 'Polo' },
        ];
      }
      if (collection === 'finishing-production') {
        return [
          { id: 'a', date: '2026-12-13', orderId: 'o1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A', color: 'Navy', trimmed_qty: 300 },
          { id: 'b', date: '2026-12-13', orderId: 'o2', style: 'ST-200', order_no: 'ORD-20', po_no: 'PO-20', buyer: 'Buyer B', color: 'White', trimmed_qty: 200 },
          { id: 'c', date: '2026-12-13', orderId: 'o1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A', color: 'Black', trimmed_qty: 100 },
          { id: 'd', date: '2026-12-12', orderId: 'o1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A', color: 'Navy', trimmed_qty: 50 },
        ];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const table = html.match(/<table class="fp-table fp-production-table fp-entries-table">[\s\S]*?<\/table>/)[0];
    const body = table.match(/<tbody>([\s\S]*)<\/tbody>/)[1];

    // Three blocks: (13th, ST-100), (13th, ST-200), (12th, ST-100).
    const subtotals = [...body.matchAll(/fp-entries-subtotal-label">([^<]*)</g)].map((m) => m[1].trim());
    expect(subtotals.length).toBe(3);
    expect(subtotals[0]).toContain('ST-100');
    expect(subtotals[0]).toContain('2 colours');
    expect(subtotals[1]).toContain('ST-200');
    expect(subtotals[1]).toContain('1 colour');
    expect(subtotals[2]).toContain('ST-100');
    expect(subtotals[2]).toContain('2026-12-12');

    // ST-100's two colours on the 13th are merged across exactly 2 rows — never with ST-200.
    expect(body).toContain('<td rowspan="2" class="fp-mono fp-entries-sticky fp-entries-sticky-1 fp-entries-merged">2026-12-13</td>');
    expect(body).toContain('<td rowspan="2" class="fp-entries-sticky fp-entries-sticky-2 fp-entries-merged"><strong>ST-100</strong></td>');
    // ST-200 and the 12th's single colour are their own 1-row blocks (rowspan absent).
    expect(body).toContain('<strong>ST-200</strong>');
    expect(body).toContain('<strong>White</strong>');

    // The subtotals carry the right sums: 300+100 = 400 for ST-100 on the 13th.
    const firstSub = body.match(/<tr class="fp-entries-subtotal">([\s\S]*?)<\/tr>/)[1];
    expect(firstSub).toContain('400');
    // …and the 12th's own block (50) is a separate subtotal row.
    expect(body).toMatch(/2026-12-12[\s\S]{0,2000}?Subtotal — ST-100/);
  });

  it('puts Export and PDF / Print View opposite the Finishing Entries title', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return finishingRows();
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const head = html.match(/<div class="fp-recent-head">([\s\S]*?)<div class="table-wrap/)[1];
    expect(head).toContain('<h3>Finishing Entries</h3>');
    // Both buttons live in the header bar's action group, after the title (so they sit
    // on the right, opposite it), inside that same bar.
    expect(head).toContain('class="fp-recent-actions"');
    expect(head).toContain('>Export</button>');
    expect(head).toContain('>PDF / Print View</button>');
    expect(head.indexOf('Finishing Entries')).toBeLessThan(head.indexOf('>Export</button>'));
    expect(head.indexOf('>Export</button>')).toBeLessThan(head.indexOf('>PDF / Print View</button>'));

    const source = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');
    // Export writes a CSV of the sheet…
    expect(source).toMatch(/import \{ downloadCSV \} from '\.\.\/utils\/csv'/);
    expect(source).toMatch(/downloadCSV\(`finishing-entries-\$\{today\}\.csv`/);
    // …and PDF / Print View opens the print dialog for the whole report.
    expect(source).toMatch(/function openPrintView\(\) \{[\s\S]*?document\.body\.classList\.add\('fp-printing'\)[\s\S]*?window\.print\(\)/);

    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.fp-recent-head\s*{[^}]*display:\s*flex/);
    expect(css).toMatch(/\.fp-recent-actions\s*{[^}]*margin-left:\s*auto/);
  });

  it('keeps Employee entries in their own separate sheet, apart from the output table', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') {
        return [
          // One ordinary output entry…
          { ...finishingRows()[0], id: 'out-1', color: 'Navy', trimmed_qty: 300 },
          // …and one Type = Employee entry.
          {
            ...finishingRows()[0], id: 'emp-1', color: 'Black', finishing_type: 'Employee', entry_type: 'Employee',
            employee: 'Karim Ahmed', processes: ['Iron', 'Fold'], packed_qty: 120, supervisor: 'Rafiq Hasan',
          },
        ];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const outputBody = html.match(/<table class="fp-table fp-production-table fp-entries-table">[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)[1];
    const employeeSheet = html.match(/<section class="fp-recent fp-employee-sheet">([\s\S]*?)<\/section>/)[1];

    // The output table never carries the employee entry's data…
    expect(outputBody).not.toContain('Karim Ahmed');
    expect(outputBody).not.toContain('Iron, Fold');
    expect(outputBody).toContain('Navy');

    // …and the employee sheet holds ONLY it, with its own employee columns.
    expect(employeeSheet).toContain('Employee Finishing Entries');
    expect(employeeSheet).toContain('Employee Name');
    expect(employeeSheet).toContain('Process');
    expect(employeeSheet).toContain('Supervisor');
    expect(employeeSheet).toContain('Karim Ahmed');
    expect(employeeSheet).toContain('Iron, Fold');
    expect(employeeSheet).toContain('>120<');
    // The output-only colour must not leak into the employee sheet.
    expect(employeeSheet).not.toContain('>Navy<');

    // The employee sheet keeps its own sticky Date / Style No / Model Name columns.
    expect(employeeSheet).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-1">Date<\/th>/);
    expect(employeeSheet).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-2">Style No<\/th>/);
    expect(employeeSheet).toMatch(/<th class="fp-entries-sticky fp-entries-sticky-3">Model Name<\/th>/);
  });

  it('places the Finishing Entries table first and the full report sheet below it', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') return finishingRows();
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const entriesAt = html.indexOf('<section class="fp-recent">');
    const reportAt = html.indexOf('<section class="fp-daily-report"');
    expect(entriesAt).toBeGreaterThanOrEqual(0);
    expect(reportAt).toBeGreaterThanOrEqual(0);
    // Finishing Entries comes FIRST, the whole report sheet sits beneath it.
    expect(entriesAt).toBeLessThan(reportAt);
  });

  it('renders entered Topper and Repair figures in the TOPER and REPAIR sections', () => {
    mocks.getData.mockImplementation((collection) => {
      if (collection === 'order-model') return orderRows();
      if (collection === 'finishing-production') {
        // A SAVED record whose unused keys are saved as EMPTY STRINGS — the exact shape
        // that used to blank the Repair / Topper cells (a `??` fallback kept the `''`).
        return [{
          ...finishingRows()[0],
          clean_finish: 300,
          iron_finish: 290,
          toper_finish: 275,
          final_finish: 260,
          final_repair: 18,
          repair_qt: '',
          alter_qty: '',
          iron_topers: [],
        }];
      }
      return [];
    });

    const html = renderToStaticMarkup(<FinishingProductionPage />);
    const toperBox = html.match(/<div class="fp-report-subgroup"[^>]*><h3>Toper<\/h3>([\s\S]*?)<\/table><\/div>/)[1];
    const repairBox = html.match(/<div class="fp-report-subgroup"[^>]*><h3>Repair<\/h3>([\s\S]*?)<\/table><\/div>/)[1];

    // TOPER — the entered Topper figure sits in the Finish column, with its colour.
    expect(toperBox).toContain('Navy');
    expect(toperBox).toMatch(/<td>275<\/td>/);

    // REPAIR — the entered Repair figure sits in the QT column, with its colour.
    expect(repairBox).toContain('Navy');
    expect(repairBox).toMatch(/<td>18<\/td>/);
  });

  it('prints the report sheet at readable point sizes, never the tiny screen sizes', () => {
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    // The print block no longer prints at 8px / 9px: it states its sizes in points.
    const printBlock = css.slice(css.indexOf('@media print {'));
    expect(printBlock.length).toBeGreaterThan(0);
    // The report title is a real heading size on paper.
    expect(printBlock).toMatch(/\.fp-report-title h1\s*{[^}]*font-size:\s*18pt !important/);
    // Section headings, table headers and body cells are all readable points.
    expect(printBlock).toMatch(/\.fp-report-subgroup > h3\s*{[^}]*font-size:\s*11\.5pt !important/);
    expect(printBlock).toMatch(/body\.fp-printing \.fp-daily-report th,\s*body\.fp-printing \.fp-daily-report td\s*{[^}]*font-size:\s*10\.5pt !important/);
    expect(printBlock).toMatch(/body\.fp-printing \.fp-report-subgroup \.fp-report-results th,\s*body\.fp-printing \.fp-report-subgroup \.fp-report-results td\s*{[^}]*font-size:\s*10pt !important/);
    // Clean padding, sharp dark ink, white cells.
    expect(printBlock).toMatch(/body\.fp-printing \.fp-daily-report th,\s*body\.fp-printing \.fp-daily-report td\s*{[^}]*padding:\s*4px 6px !important/);
    expect(printBlock).toMatch(/body\.fp-printing \.fp-daily-report th,\s*body\.fp-printing \.fp-daily-report td\s*{[^}]*color:\s*#111827 !important/);
    // No microscopic px font sizes are left in the print block.
    expect(printBlock).not.toMatch(/font-size:\s*(8|9)px !important/);
    // The old tiny padding is gone too.
    expect(printBlock).not.toMatch(/padding:\s*2px 3px !important/);
  });
});
