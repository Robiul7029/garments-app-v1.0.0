import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ErpDataContext } from '../../../../context/ErpDataContext';
import { PermissionContext } from '../../../../context/PermissionContext';
import CuttingPlanPanel from '../CuttingPlanPanel';

function render(report) {
  const erp = {
    subscribe: () => () => {},
    rows: (key) => (key === 'cuttingDailyReports' ? [report] : []),
    isLoading: () => false,
    errorFor: () => '',
  };
  const permissions = { can: () => true, canView: () => true };
  return renderToStaticMarkup(
    <PermissionContext.Provider value={permissions}>
      <ErpDataContext.Provider value={erp}><MemoryRouter><CuttingPlanPanel /></MemoryRouter></ErpDataContext.Provider>
    </PermissionContext.Provider>,
  );
}

describe('tomorrow cutting plan', () => {
  it('renders submitted report plan rows with balances and targets', () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const planDate = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    const html = render({
      id: 'report-1',
      status: 'Submitted',
      planDate,
      plan: [{
        orderNo: 'PO-104',
        buyer: 'H&M',
        style: 'STY-1001',
        model: 'MODEL-01',
        color: 'Navy',
        totalOrderQty: 2000,
        previousCutQty: 250,
        remainingOrderQty: 1750,
        targetQty: 500,
        plannedProcess: 'CUT',
        remarks: 'First bundle',
      }],
    });
    ['Tomorrow&#x27;s Cutting Plan', 'PO-104', 'STY-1001', 'MODEL-01', 'Navy', '1,750', '500', 'First bundle']
      .forEach((value) => expect(html).toContain(value));
  });

  it('does not expose the retired legacy plan register or its editor', () => {
    const html = render({ id: 'report-1', status: 'Draft', plan: [] });
    expect(html).not.toContain('Production Plans');
    expect(html).not.toContain('Legacy Plan Register');
    expect(html).not.toContain('Save Plan');
  });
});
