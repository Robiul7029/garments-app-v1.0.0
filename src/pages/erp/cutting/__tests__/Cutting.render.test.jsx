import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DataContext } from '../../../../context/DataContext';
import { ErpDataContext } from '../../../../context/ErpDataContext';
import { PermissionContext } from '../../../../context/PermissionContext';
import { MODULE } from '../../../../config/erpRoles';
import CuttingEntry from '../CuttingEntry';
import CuttingDailyReport from '../CuttingDailyReport';
import CuttingPlanPanel from '../CuttingPlanPanel';

const tomorrow = new Date();
const today = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const TODAY = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const PLAN_DATE = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const REPORT = {
  id: 'report-1',
  reportNo: 'CUT-20261106-RT001',
  date: TODAY,
  planDate: PLAN_DATE,
  factory: 'Robiul Garments',
  department: 'Cutting',
  total_persons: 24,
  supervisor: 'Md Robiul Islam',
  preparedBy: 'QA',
  status: 'Submitted',
  approvalStatus: 'Pending',
  results: ['CUT', 'PRESS', 'NUMBERING', 'SEPARATE'].map((process) => ({
    process,
    orderId: 'order-1',
    orderNo: 'PO-104',
    poNo: 'PO-104',
    buyer: 'H&M',
    styleId: 'style-1',
    style: 'STY-1001',
    color: 'Navy',
    colorId: 'navy',
    batchId: 'BATCH-01',
    completedQty: process === 'CUT' ? 100 : process === 'SEPARATE' ? 70 : 80,
    openingBalance: 200,
    remainingQty: 100,
  })),
  plan: [{
    orderNo: 'PO-104',
    poNo: 'PO-104',
    buyer: 'H&M',
    style: 'STY-1001',
    model: 'MODEL-01',
    color: 'Navy',
    totalOrderQty: 2000,
    previousCutQty: 480,
    remainingOrderQty: 1520,
    targetQty: 500,
    plannedProcess: 'CUT',
    remarks: 'Next bundle',
  }],
};

function render(Component, { canWrite = true, canApprove = false } = {}) {
  const rows = {
    cuttingEntries: [],
    lineInputs: [],
    orders: [{
      id: 'order-1',
      orderNo: 'PO-104',
      buyer: 'H&M',
      style: 'STY-1001',
      modelNo: 'MODEL-01',
      totalQty: 2000,
      color: 'Navy',
    }],
    purchaseOrders: [],
    poLines: [],
    styles: [],
    colors: [],
    buyers: [],
    cuttingDailyReports: [REPORT],
    cuttingPlans: [],
  };
  const erp = {
    subscribe: () => () => {},
    rows: (key) => rows[key] || [],
    isLoading: () => false,
    errorFor: () => '',
    loadOne: async () => null,
    save: async () => ({ ok: true }),
    remove: async () => ({ ok: true }),
    decide: async () => ({ ok: true }),
    saveCuttingDailyReport: async () => ({ ok: true, row: REPORT }),
    decideCuttingDailyReport: async () => ({ ok: true, row: REPORT }),
    cache: {},
    status: {},
  };
  const permissions = {
    loading: false,
    record: { erpRole: canWrite ? 'cutting' : 'viewer' },
    uid: 'qa',
    actorName: 'QA',
    roles: canWrite ? ['cutting'] : [],
    unknownRoles: [],
    isSuperAdmin: canApprove,
    canView: () => true,
    can: (module, action = 'view') => (
      module !== MODULE.PRODUCTION_CUTTING
        ? true
        : action === 'view' || (action === 'approve' ? canApprove : canWrite)
    ),
    canCreate: () => canWrite,
    canEdit: () => canWrite,
    canDelete: () => canWrite,
    canUpload: () => canWrite,
    actionsOn: () => new Set(),
    visibleModules: [],
    hasAnyRole: () => canApprove,
    hasErpAccess: canWrite || canApprove,
    isViewOnly: !canWrite,
  };
  const data = { getData: (key) => (key === 'order-model' ? [] : []) };
  return renderToStaticMarkup(
    <PermissionContext.Provider value={permissions}>
      <ErpDataContext.Provider value={erp}>
        <DataContext.Provider value={data}>
          <MemoryRouter><Component /></MemoryRouter>
        </DataContext.Provider>
      </ErpDataContext.Provider>
    </PermissionContext.Provider>,
  );
}

describe('cutting management entry', () => {
  it('renders general information, process rows and an order-backed plan', () => {
    const html = render(CuttingEntry);
    [
      'Production Date', 'Factory / Department', 'Shift', 'Total Persons', 'Cutting Supervisor',
      'Prepared By', 'Working Hours', 'General Remarks', 'CUT', 'PRESS', 'NUMBERING', 'SEPARATE',
      'Opening Pending', 'Today&#x27;s Finish', 'Tomorrow&#x27;s Date', 'Order Balance',
      'Ready for Production Preview', 'PO-104', 'Save Draft', 'Submit Entry',
    ].forEach((label) => expect(html).toContain(label));
  });

  it('keeps reports readable but hides mutation controls for view-only users', () => {
    const html = render(CuttingEntry, { canWrite: false });
    expect(html).toContain('Recent Cutting Reports');
    expect(html).not.toContain('Save Draft');
    expect(html).not.toContain('Submit Entry');
  });
});

describe('automatic cutting production report', () => {
  it('renders process dashboard and intersection-based ready quantity', () => {
    const html = render(CuttingDailyReport, { canApprove: true });
    [
      'Daily Cutting Production Report', 'CUT Qty', 'PRESS', 'NUMBERING', 'SEPARATE',
      'Ready for Production', 'Order Number', 'Ready', 'Pending', 'Approve',
      'Preview / Print / PDF', 'Export Excel',
    ].forEach((label) => expect(html).toContain(label));
    expect(html).toContain('70');
  });
});

describe('tomorrow cutting plan', () => {
  it('renders submitted next-day order and colour targets', () => {
    const html = render(CuttingPlanPanel);
    expect(html).toContain('Tomorrow&#x27;s Cutting Plan');
    expect(html).toContain('PO-104');
    expect(html).toContain('STY-1001');
    expect(html).toContain('MODEL-01');
    expect(html).toContain('Navy');
    expect(html).toContain('500');
    expect(html).toContain('Create / Update Plan');
  });
});
