import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ErpDataContext } from '../../../../context/ErpDataContext';
import { DataContext } from '../../../../context/DataContext';
import { PermissionContext } from '../../../../context/PermissionContext';
import { buildQcRecord } from '../../../../config/hourlyEntryMode';
import { readFileSync } from 'node:fs';
import { buildInspectionRecord, colorsForOrder, inspectionColorFigures, orderChoices, todayKey } from '../../../../config/qualityEngine';
import QualityControl, { sameQcCheck } from '../QualityControl';
import {
  applyOrderSelection, ColorMultiSelect, InlineInspectionForm, OperationMultiSelect, passRateFor,
} from '../../../../components/quality/InspectionForms';

/**
 * The Quality Management screen, rendered.
 *
 * The arithmetic is unit-tested in `config/__tests__/qualityEngine`; this pins
 * the other half — that the KPI cards, the module tabs, the tables and the
 * defect analytics actually reach the DOM, in English, from the same live rows
 * the collections hold. A static render is enough because none of this needs a
 * click to appear.
 */

function qcRow(overrides = {}) {
  return buildQcRecord({
    date: todayKey(),
    order_no: 'PO-105',
    style: 'STY-1001',
    line_no: 'Line-03',
    process: 'Collar Attach',
    ok_pcs: 300,
    alter_pcs: 25,
    defect_pcs: 12,
    defect_type: 'Skip Stitch',
    inspector: 'Rina',
    ...overrides,
  });
}

function inlineRow(overrides = {}) {
  return {
    id: 'inline-1',
    date: todayKey(),
    orderNo: 'ORD-105',
    line: 'Line-03',
    buyer: 'H&M',
    style: 'STY-1001',
    poNo: 'PO-105',
    poQty: 5000,
    modelNo: 'MODEL-105',
    modelName: 'Classic Pants',
    workType: 'Pants / Straight-leg trousers',
    operation: 'Side Seam',
    inspector: 'Rina',
    checkedQty: 200,
    defectQty: 20,
    reworkQty: 5,
    passedQty: 180,
    defects: [{ name: 'Open Seam', qty: 12, severity: 'Critical' }, { name: 'Skip Stitch', qty: 8, severity: 'Major' }],
    inspectionType: 'inline',
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function render(rows, {
  roles = ['qc'],
  search = '',
  defectCategories = [{ id: 'd1', code: 'ST-OS', name: 'Open Seam', category: 'stitching', severity: 'Critical' }],
} = {}) {
  const data = {
    qualityControl: rows.filter((r) => r.entry_type === 'qc' || r.source === 'legacy'),
    inlineQc: rows.filter((r) => r.inspectionType === 'inline'),
    endLineQc: [],
    finalInspections: [],
    defectCategories,
    reworkJobs: [],
    productionLines: [],
    buyers: [],
    purchaseOrders: [],
    orders: [],
    qualitySettings: [],
    // The legacy stores the form auto-fills from.
    'order-model': [],
    'process-breakdown': [],
    'employee-directory': [],
  };
  const erp = {
    subscribe: () => () => { },
    rows: (key) => data[key] || [],
    isLoading: () => false,
    errorFor: () => '',
    loadOne: async () => null,
    save: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    decide: async () => ({ ok: true }),
    cache: {}, status: {},
  };
  const permissions = {
    loading: false,
    record: { roles, erpRoles: roles },
    uid: 'qa',
    actorName: 'QA',
    roles,
    unknownRoles: [],
    isSuperAdmin: roles.includes('super_admin'),
    canView: () => true,
    can: () => true,
    canCreate: () => true,
    canEdit: () => true,
    canDelete: () => true,
    canUpload: () => true,
    actionsOn: () => new Set(['view', 'export', 'create', 'edit', 'delete']),
    visibleModules: ['quality'],
    hasAnyRole: () => true,
    hasErpAccess: true,
  };
  // The order book, the process sheets and the QC roster are read from the
  // legacy `DataContext` (the store Order Input, Process Sheet Upload and Line
  // Deployment write). The screen must render with that store EMPTY as well as
  // populated, so the provider is supplied here with the same rows.
  const legacy = {
    getData: (key) => data[key] || [],
    addEntry: () => { },
    updateEntry: () => { },
    deleteEntry: () => { },
    setRaw: () => { },
  };
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[search || '/erp/quality']}>
      <PermissionContext.Provider value={permissions}>
        <DataContext.Provider value={legacy}>
          <ErpDataContext.Provider value={erp}>
            <QualityControl />
          </ErpDataContext.Provider>
        </DataContext.Provider>
      </PermissionContext.Provider>
    </MemoryRouter>,
  );
}

describe('the Quality Management dashboard', () => {
  it('shows QC Check as the default unified workspace tab', () => {
    const html = render([inlineRow()]);
    expect(html).toContain('role="tablist" aria-label="Quality Control workspace"');
    expect(html).toMatch(/id="qc-workspace-tab-check"[^>]*aria-selected="true"/);
    expect(html).toContain('>QC Check</button>');
    expect(html).toContain('>Defect Tracking</button>');
  });

  it('preselects Defect Tracking from its route and opens the defect library', () => {
    const html = render([inlineRow()], { search: '/quality-control/defect-tracking' });
    expect(html).toMatch(/id="qc-workspace-tab-defects"[^>]*aria-selected="true"/);
    expect(html).toContain('Central Defect Library');
  });

  it('links a QC mirror to its local check id and safely falls back for older QC rows', () => {
    const savedQc = qcRow({ id: 8, entry_type: 'qc', check_type: 'End Line Check' });

    expect(sameQcCheck(
      { ...savedQc, id: 'local-id' },
      { ...savedQc, sourceLocalId: 'local-id' },
    )).toBe(true);
    expect(sameQcCheck(
      { ...savedQc, id: 'erp-row' },
      { ...savedQc, id: 'other-erp-row' },
    )).toBe(true);
    expect(sameQcCheck(
      { ...savedQc, id: 'erp-row', date: '2026-01-01' },
      { ...savedQc, id: 'other-erp-row' },
    )).toBe(false);
    expect(sameQcCheck(
      { ...savedQc, entry_type: 'inspection' },
      savedQc,
    )).toBe(false);
  });

  it('shows all ten KPI cards with English labels', () => {
    const html = render([inlineRow()]);
    [
      'Total Inspected Qty', 'Total Passed Qty', 'Total Defect Qty', 'Defect Rate', 'DHU',
      'Rework Qty', 'Rejection Qty', 'First Pass Yield', 'Pending Inspection', 'Critical Defects',
    ].forEach((label) => expect(html).toContain(label));
  });

  it('names the main view "Overview" and shows the sectors as cards', () => {
    const html = render([inlineRow()]);
    expect(html).toContain('Overview');
    expect(html).not.toContain('>Dashboard<');
    // The five sectors are cards, not sub-menu buttons.
    ['Inline QC', 'End-Line QC', 'Final QC', 'Defect Library', 'Rework']
      .forEach((label) => expect(html).toContain(`aria-label="Open ${label}"`));
    expect(html).toContain('qm-sector-card');
  });

  it('no longer renders the sector sub-menu buttons in the header', () => {
    const html = render([inlineRow()]);
    const head = html.slice(html.indexOf('qm-sticky-head'), html.indexOf('qm-filters'));
    ['Inline QC', 'End-Line QC', 'Final QC', 'Defect Library', 'Rework']
      .forEach((label) => expect(head).not.toContain(`<span>${label}</span>`));
    expect(head).not.toContain('qm-tabbar');
  });

  it('no longer carries Reports, Alerts or Settings in the header', () => {
    // They moved out: Reports → the sidebar's Reports group, Alerts → the
    // notification bell, Settings → the profile menu.
    const html = render([inlineRow()]);
    const head = html.slice(html.indexOf('qm-sticky-head'), html.indexOf('qm-filters'));
    ['Reports', 'Alerts', 'Settings'].forEach((label) => expect(head).not.toContain(`<span>${label}</span>`));
  });

  it('still opens the reports view from a deep link', () => {
    // The route survives even though the tab is gone, so a bookmark works.
    const html = render([inlineRow()], { search: '/erp/quality?tab=reports' });
    expect(html).toContain('Daily Quality Report');
  });

  it('shows the analytics panels', () => {
    const html = render([inlineRow()]);
    ['Daily Quality Trend', 'Line-wise Quality Comparison', 'Defect Pareto Analysis', 'Inspection Performance', 'First Pass Yield Analysis']
      .forEach((title) => expect(html).toContain(title));
  });

  it('offers the date presets and the attribute filters', () => {
    const html = render([inlineRow()]);
    ['Today', 'Yesterday', 'Last 7 Days', 'Last 30 Days', 'This Month', 'Custom Range', 'Buyer', 'Production Line']
      .forEach((label) => expect(html).toContain(label));
  });

  it('renders the inline module with its data table', () => {
    const html = render([inlineRow()], { search: '/erp/quality?tab=inline' });
    ['Inspection ID', 'Date &amp; Time', 'Order No', 'PO Number', 'PO Qty', 'Checked Qty', 'Defect Rate', 'DHU', 'Status']
      .forEach((header) => expect(html).toContain(header));
    expect(html).toContain('ORD-105');
    expect(html).toContain('PO-105');
    expect(html).toContain('5,000');
    expect(html).toContain('Side Seam');
    expect(html).toContain('Rina');
  });

  it('renders the defect library', () => {
    const html = render([inlineRow()], { search: '/erp/quality?tab=defects' });
    expect(html).toContain('Central Defect Library');
    expect(html).toContain('Open Seam');
    expect(html).toContain('Stitching Defects');
  });

  it('keeps an empty defect library empty instead of injecting sample defects', () => {
    const html = render([], { search: '/erp/quality?tab=defects', defectCategories: [] });
    expect(html).toContain('Library Size');
    expect(html).toContain('No defects match');
    expect(html).not.toContain('Skip Stitch');
    expect(html).not.toContain('Broken Stitch');
  });

  it('does not show previously persisted auto-seed rows as user defects', () => {
    const html = render([], {
      search: '/erp/quality?tab=defects',
      defectCategories: [
        { id: 'seed-1', name: 'Skip Stitch', isSeed: true },
        { id: 'custom-1', code: 'ST-CUSTOM', name: 'User Defect', category: 'stitching', severity: 'Major' },
      ],
    });
    expect(html).toContain('User Defect');
    expect(html).not.toContain('Skip Stitch');
  });

  it('renders the reports with the ten report types and the export controls', () => {
    const html = render([inlineRow()], { search: '/erp/quality?tab=reports' });
    ['Daily Quality Report', 'Weekly Quality Report', 'Monthly Quality Report', 'Buyer-wise Report',
      'Style-wise Report', 'Line-wise Report', 'Inspector Performance Report', 'Defect Analysis Report',
      'Rework Report', 'Final Inspection Report'].forEach((label) => expect(html).toContain(label));
    expect(html).toContain('Excel');
    expect(html).toContain('PDF');
  });

  it('renders the settings thresholds', () => {
    const html = render([inlineRow()], { search: '/erp/quality?tab=settings' });
    ['Defect Rate Alert Limit', 'DHU Alert Limit', 'First Pass Yield Floor', 'Rework Overdue After', 'Default AQL Level']
      .forEach((label) => expect(html).toContain(label));
  });

  it('hides the alert content from a QC inspector', () => {
    const html = render([inlineRow()], { search: '/erp/quality?tab=alerts' });
    expect(html).toContain('Alerts are for supervisors and managers');
  });

  it('does not show a role chip in the header', () => {
    // The role chip ("Administrator", "QC Inspector"…) was removed: it repeated
    // what the profile menu already says and read as a button in the action bar.
    expect(render([inlineRow()])).not.toContain('qm-role-chip');
    expect(render([inlineRow()], { roles: ['super_admin'] })).not.toContain('qm-role-chip');
  });

  it('still reads a legacy QC Product Check', () => {
    const legacy = { ...qcRow(), entry_type: 'qc', source: 'legacy' };
    const html = render([legacy]);
    expect(html).toContain('Total Inspected Qty');
    // 337 pieces were checked, and the legacy check is counted in the KPI.
    expect(html).toContain('337');
  });
});

describe('the inspection form colours', () => {
  // The order book stores colour in more than one shape (one string, a
  // comma-separated string, the size-matrix colour breakdown); the picker must
  // offer all of them, once each, for the selected order only.
  it('lists the selected order\'s colours from every stored shape', () => {
    const masters = {
      orders: [
        { id: 1, order_no: '35407', style: 'PUSLIA', color: 'Black, Navy' },
        { id: 2, order_no: '35408', style: 'PECINO', color_breakdown: { White: 100, Red: 50 } },
      ],
    };
    const choices = orderChoices(masters);
    const first = choices.find((c) => c.orderNo === '35407');
    const second = choices.find((c) => c.orderNo === '35408');
    expect(first.colors).toEqual(['Black', 'Navy']);
    expect(second.colors).toEqual(['White', 'Red']);
    expect(colorsForOrder(masters, first)).toEqual(['Black', 'Navy']);
  });

  it('keeps the chosen colours inside one compact box, then behind +N more', () => {
    const html = renderToStaticMarkup(
      <ColorMultiSelect
        value={['Black', 'Navy', 'White', 'Red']}
        options={['Black', 'Navy', 'White', 'Red']}
        onChange={() => { }}
      />,
    );
    // Two chips fit the default box width; the other two go behind the badge.
    expect(html).toContain('Black');
    expect(html).toContain('Navy');
    expect(html).toContain('+2 more');
    expect(html).not.toContain('4 colours selected');
  });

  it('opens a quantity box per chosen colour and totals them into the record', () => {
    const colors = ['Black', 'Navy'];

    const record = buildInspectionRecord('inline', {
      orderNo: '35407', checkedQty: 300, defectQty: 12,
      colors,
      colorQty: { Black: { checked: 200, defect: 8 }, Navy: { checked: 100, defect: 4 } },
    });
    expect(record.colors).toEqual(['Black', 'Navy']);
    expect(record.color).toBe('Black, Navy');
    // `alter` and `rework` ride alongside the defect count, so a colour's own OK
    // figure can be re-derived from the stored row.
    expect(record.colorQty).toEqual([
      { name: 'Black', checked: 200, alter: 0, defect: 8, rework: 0, ok_pcs: 192 },
      { name: 'Navy', checked: 100, alter: 0, defect: 4, rework: 0, ok_pcs: 96 },
    ]);
  });
});

describe('the inspection form dropdowns', () => {
  // The operations sit INSIDE the box as chips — the same compact shape as the
  // Colour field — and only the overflow goes behind "+N more".
  it('shows the operations inside one compact box, then behind +N more', () => {
    const html = renderToStaticMarkup(
      <OperationMultiSelect
        value={['Side Seam', 'Collar Attach', 'Bottom Hem']}
        options={['Side Seam', 'Collar Attach', 'Bottom Hem']}
        onChange={() => { }}
      />,
    );
    expect(html).toContain('qm-color-control-values');
    ['Side Seam', 'Collar Attach', 'Bottom Hem'].forEach((name) => expect(html).toContain(name));
    expect(html).not.toContain('more</span>');
    expect(html).toContain('Modify');

    const overflow = renderToStaticMarkup(
      <OperationMultiSelect
        value={['Side Seam', 'Collar Attach', 'Bottom Hem', 'Sleeve Attach']}
        options={['Side Seam', 'Collar Attach', 'Bottom Hem', 'Sleeve Attach']}
        onChange={() => { }}
      />,
    );
    expect(overflow).toContain('+1 more');
    expect(overflow).not.toContain('Sleeve Attach<');
  });

  it('renders the order dropdown instead of crashing on its empty-list hint', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    expect(html).toContain('Select style...');
    expect(html).toContain('Select QC Inspector');
  });

  it('shows only essential Inline QC order and production fields', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    // Four boxes on one row: date, shift, style, QC.
    ['Inspection Date', 'Shift', 'Style No', 'QC Inspector', 'Production Line',
      'Process Name', 'Color', 'Checked Qty (pcs)', 'Defect Qty (pcs)',
      'Rework Pcs', 'Reject Qty (pcs)']
      .forEach((label) => expect(html).toContain(label));
    // Department is no longer typed on the inline form — it follows the order.
    expect(html).not.toContain('class="qm-label">Department');
    [
      'PO Number', 'PO Qty (pcs)', 'Model Number', 'Model Name',
      'Work Type / Product Description', 'Pants Type / Product Category',
      'Buyer', 'Style Number', 'Operator / Inspector ID',
    ].forEach((label) => expect(html).not.toContain(`class="qm-label">${label}`));
    expect(html).not.toContain('Use Style No');
  });

  // Inline and End-Line used to be two dialogs; they are now ONE form whose
  // headline switches between the two inspection points.
  it('carries the inspection-type switch in its headline', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    expect(html).toContain('qm-form-type-switch');
    expect(html).toContain('aria-pressed="true">Quality Inspection</button>');
    expect(html).toContain('aria-pressed="false">End-Line Quality Inspection</button>');
    expect(html).not.toContain('New Inline Quality Inspection');
    expect(html).not.toContain('Select the style');
  });

  it('opens the same form on End-Line when it is asked for', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="endline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    expect(html).toContain('aria-pressed="false">Quality Inspection</button>');
    expect(html).toContain('aria-pressed="true">End-Line Quality Inspection</button>');
  });

  it('labels the operation picker "Process Name" and drops its helper text', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    expect(html).toContain('Process Name');
    expect(html).not.toContain('Operation Name');
    expect(html).not.toContain('Click to choose one or more operations');
  });

  it('keeps the Inline form free of field helper text', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    [
      'From the order', 'Filled from the selected order', 'QC-designated staff from Manpower',
      'Pieces the QC actually inspected', 'Pieces carrying at least one defect',
      'Pieces sent back for repair', 'Pieces refused',
      'Defect Rate counts defective pieces',
    ].forEach((text) => expect(html).not.toContain(text));
  });

  it('labels the Inline save button simply "Save"', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="inline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    expect(html).toContain('>Save</button>');
    expect(html).not.toContain('Save inspection');
  });

  it('binds selected order metadata and leaves process-sheet operations unchecked', () => {
    const order = {
      value: 'ORD-105',
      buyer: 'Northstar',
      style: 'STY-105',
      poNo: 'PO-105',
      poNumbers: ['PO-105'],
      poNoExplicit: true,
      orderQty: 2400,
      modelNo: 'MODEL-105',
      modelName: 'Classic Trouser',
      workType: 'Bottoms',
      productType: 'Pants',
      line: 'Line 4',
      department: 'Sewing',
      operations: ['Side Seam', 'Waistband'],
    };
    const selected = applyOrderSelection({}, order);
    expect(selected).toMatchObject({
      orderNo: 'ORD-105',
      buyer: 'Northstar',
      style: 'STY-105',
      poNo: 'PO-105',
      poQty: 2400,
      modelNo: 'MODEL-105',
      modelName: 'Classic Trouser',
      workType: 'Bottoms',
      productType: 'Pants',
      line: 'Line 4',
      department: 'Sewing',
      operations: [],
    });

    const record = buildInspectionRecord('inline', {
      ...selected,
      date: '2026-11-06',
      inspector: 'Rina',
      operatorId: 'EMP-004',
      checkedQty: 100,
      defectQty: 2,
    });
    expect(record).toMatchObject({
      orderNo: 'ORD-105',
      buyer: 'Northstar',
      style: 'STY-105',
      poNo: 'PO-105',
      poQty: 2400,
      modelNo: 'MODEL-105',
      modelName: 'Classic Trouser',
      workType: 'Bottoms',
      productType: 'Pants',
      line: 'Line 4',
      department: 'Sewing',
      operatorId: 'EMP-004',
      operations: [],
    });
  });

  it('keeps End-Line inspection order detail fields available', () => {
    const html = renderToStaticMarkup(
      <InlineInspectionForm open type="endline" masters={{}} onClose={() => { }} onSave={() => { }} />,
    );
    ['Style No', 'PO Number', 'Buyer', 'Style Number', 'PO Qty (pcs)', 'Model Number', 'Model Name']
      .forEach((label) => expect(html).toContain(`class="qm-label">${label}`));
  });
});

/**
 * COLOR-WISE QUANTITIES.
 *
 * The form has one entry point for its figures: either the main quantity boxes
 * (no colour chosen) or one row per selected colour (colour chosen), which then
 * drives the main boxes. These pin the rule that decides which of the two is
 * live, and what the saved record carries.
 */
describe('the color-wise quantities of an inspection', () => {
  const colored = {
    type: 'inline',
    date: '2026-11-09',
    shift: 'Day',
    orderNo: 'ORD-105',
    line: 'Line-03',
    inspector: 'Rina',
    checkedQty: 560,
    defectQty: 8,
    colors: ['Black', 'Navy'],
    colorQty: { Black: { checked: 200, defect: 8 }, Navy: { checked: 100, defect: 4 } },
  };

  // The form no longer opens a figure box under the colour picker: the ONLY
  // colour figures are the rows in the Quantities section.
  it('has no quantity boxes beside the colour picker', () => {
    const source = readFileSync(new URL('../../../../components/quality/InspectionForms.jsx', import.meta.url), 'utf8');
    expect(source).not.toContain('qm-color-inline-qty');
    expect(source).not.toContain('qm-color-mini');
  });

  it('counts a color row as the input as soon as one figure is entered', () => {
    expect(inspectionColorFigures(colored)).toEqual({ checked: 300, defect: 12, passed: 0 });
    // Colours picked, nothing typed yet — the main boxes are still the input.
    expect(inspectionColorFigures({ colors: ['Black', 'Navy'], colorQty: {} }))
      .toEqual({ checked: 0, defect: 0, passed: 0 });
  });

  it('sums the colour rows into the stored record, ignoring the stale main figure', () => {
    const record = buildInspectionRecord('inline', {
      ...colored,
      // A figure typed before the colours were picked must not survive.
      checkedQty: 999,
      defectQty: 99,
    });
    expect(record.checkedQty).toBe(300);
    expect(record.defectQty).toBe(12);
    // `alter` and `rework` ride alongside the defect count, so a colour's own OK
    // figure can be re-derived from the stored row.
    expect(record.colorQty).toEqual([
      { name: 'Black', checked: 200, alter: 0, defect: 8, rework: 0, ok_pcs: 192 },
      { name: 'Navy', checked: 100, alter: 0, defect: 4, rework: 0, ok_pcs: 96 },
    ]);
  });

  it('keeps a colour row that has been emptied out of the sum', () => {
    const record = buildInspectionRecord('inline', {
      ...colored,
      colorQty: { Black: { checked: 200, defect: 8 }, Navy: {} },
    });
    expect(record.checkedQty).toBe(200);
    expect(record.defectQty).toBe(8);
  });

  it('gives each colour its own pass rate, and the total a combined one', () => {
    // The formula the form shows: (Checked − Defect) / Checked.
    expect(passRateFor({ checked: 200, defect: 50 })).toBe(75);
    expect(passRateFor({ checked: 300, defect: 100 })).toBe(66.7);
    expect(passRateFor({ checked: '120', defect: '0' })).toBe(100);
    // Decimal-safe and never NaN or negative.
    expect(passRateFor({ checked: '1000', defect: '333' })).toBe(66.7);
    expect(passRateFor({})).toBe(0);
    expect(passRateFor({ checked: 0, defect: 0 })).toBe(0);
    expect(passRateFor({ checked: 100, defect: 150 })).toBe(0);
  });

  it('falls back to the typed main figure when no colour row is filled', () => {
    const record = buildInspectionRecord('inline', {
      ...colored,
      colors: [],
      colorQty: {},
      checkedQty: 250,
      defectQty: 5,
    });
    expect(record.checkedQty).toBe(250);
    expect(record.defectQty).toBe(5);
  });

  it('sums the colour rows for an End-Line check as well', () => {
    const record = buildInspectionRecord('endline', {
      date: '2026-11-09',
      orderNo: 'ORD-105',
      colors: ['Black', 'Navy'],
      colorQty: {
        Black: { checked: 200, passed: 190, defect: 10 },
        Navy: { checked: 100, passed: 100, defect: 0 },
      },
      checkedQty: 999,
      passedQty: 999,
    });
    expect(record.checkedQty).toBe(300);
    expect(record.passedQty).toBe(290);
    expect(record.defectQty).toBe(10);
  });
});
