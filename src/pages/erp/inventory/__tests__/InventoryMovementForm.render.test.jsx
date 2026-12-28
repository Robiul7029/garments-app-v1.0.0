import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ErpDataContext } from '../../../../context/ErpDataContext';
import { PermissionContext } from '../../../../context/PermissionContext';
import { MODULE } from '../../../../config/erpRoles';
import InventoryMovementForm from '../InventoryMovementForm';

const ITEMS = [{ id: 'fabric-1', itemCode: 'FAB-01', name: 'Cotton', unit: 'mtr' }];
const STORES = [{ id: 'store-1', name: 'Fabric Store' }];

function render({ canCreate = true } = {}) {
  const erp = {
    rows: (key) => key === 'stores' ? STORES : [],
    save: async () => ({ ok: true }),
  };
  const permissions = {
    canCreate: (module) => module === MODULE.INVENTORY && canCreate,
  };
  return renderToStaticMarkup(
    <PermissionContext.Provider value={permissions}>
      <ErpDataContext.Provider value={erp}>
        <InventoryMovementForm items={ITEMS} ledger={[]} erp={erp} today="2026-10-17" />
      </ErpDataContext.Provider>
    </PermissionContext.Provider>,
  );
}

describe('InventoryMovementForm', () => {
  it('offers receipt, issue, return, adjustment and opening movement fields in English', () => {
    const html = render();
    ['Record Stock Movement', 'Item', 'Store', 'Movement Type', 'Movement Date', 'Quantity', 'Reference', 'Remarks']
      .forEach((label) => expect(html).toContain(label));
    ['Opening', 'GRN', 'Issue', 'Return', 'Adjustment'].forEach((type) => expect(html).toContain(`>${type}</option>`));
  });

  it('hides stock entry from a view-only user', () => {
    expect(render({ canCreate: false })).toBe('');
  });
});
