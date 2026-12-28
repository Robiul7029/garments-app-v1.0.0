import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AuthContext } from '../../context/AuthContext';
import { DataContext } from '../../context/DataContext';
import { RoleProvider } from '../../context/RoleContext';
import WashingPlanTabs from '../WashingPlanTabs';

const auth = {
  user: { id: 'manager', role: 'admin', status: 'approved' },
  getLiveStatus: () => 'approved',
  usersVersion: 0,
};

const order = {
  id: 'order-1',
  order_no: 'PO-10',
  style: 'STY-10',
  model_no: 'MODEL-10',
  model_name: 'Classic Fit',
  item: 'Trousers',
  product_type: 'Pants',
  qty: 644,
  color: 'Navy',
  size_range: 'XS, S, M, L, XL',
};

const data = {
  getData: (key) => ({
    'order-model': [order],
    'send-to-washing': [
      {
        id: 'ready-1',
        source: 'qc-check',
        qc_check_id: 'qc-1',
        check_type: 'End Line Check',
        order_no: 'PO-10',
        color: 'QC Source Color',
        ready_qty: 40,
      },
      {
        id: 'batch-1',
        washing_batch: true,
        source: 'washing-plan',
        order_no: 'PO-10',
        color: 'Navy, Black, White, Red',
        size_range: 'XS, S, M, L, XL',
        qty_sent: 20,
        qty_received: 0,
        ready_allocations: [{ id: 'ready-1', qty: 10 }],
      },
    ],
    'received-from-washing': [
      { id: 'receipt-1', washing_batch_id: 'batch-1', order_no: 'PO-10', qty_received: 5, date: '2026-11-20' },
    ],
    'quality-control': [{ id: 'qc-1', check_type: 'End Line Check' }],
  }[key] || []),
  addEntry: () => {},
  updateEntry: () => {},
  deleteEntry: () => {},
};

function renderWashingPlan(initialTab = 'send-to-washing', orders = [order], sentRows = null) {
  const contextData = {
    ...data,
    getData: (key) => {
      if (key === 'order-model') return orders;
      if (key === 'send-to-washing' && sentRows) return sentRows;
      return data.getData(key);
    },
  };
  return renderToStaticMarkup(
    <AuthContext.Provider value={auth}>
      <DataContext.Provider value={contextData}>
        <RoleProvider>
          <WashingPlanTabs initialTab={initialTab} />
        </RoleProvider>
      </DataContext.Provider>
    </AuthContext.Provider>,
  );
}

describe('Washing Plan entry tables', () => {
  it('keeps the Washing tab bar sticky below the pinned menu bar', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/erp.css'), 'utf8');

    expect(css).toMatch(/\.washing-tabbar\s*\{[^}]*position:\s*sticky;/s);
    expect(css).toMatch(/\.washing-tabbar\s*\{[^}]*top:\s*calc\(var\(--app-menu-bar-height,\s*61px\)\s*\+\s*10px\)/s);
  });

  it('shows Sent to Washing status and edit/delete actions for editable rows', () => {
    const html = renderWashingPlan();

    expect(html).toContain('<th>Status</th>');
    expect(html).toContain('<th>Action</th>');
    expect(html).toContain('Sent to Washing');
    expect(html).toContain('>Edit</button>');
    expect(html).toContain('>Delete</button>');
    expect(html).toContain('+1 more');
    expect(html).toContain('+2 more');
    expect(html).not.toContain('>White</span>');
    expect(html).not.toContain('QC Source Color');
  });

  it('lets managers open the receive form and shows order sizes, status, and actions below', () => {
    const html = renderWashingPlan('received-from-washing');

    expect(html).toContain('Receive from Washing Entry');
    expect(html).not.toContain('id="washing-receive-entry-form"');
    expect(html).toContain('+1 more');
    expect(html).toContain('+2 more');
    expect(html).not.toContain('>White</span>');
    expect(html).not.toContain('>XL</span>');
    expect(html).toContain('<th>Status</th>');
    expect(html).toContain('<th>Action</th>');
    expect(html).toContain('Received from Washing');
  });

  it('uses separate compact Color and Size Range values in Washing Status', () => {
    const html = renderWashingPlan('washing-status');

    expect(html).toMatch(/<h3>Received from Washing <span>1<\/span><\/h3>/);
    expect(html).toContain('+1 more');
    expect(html).toContain('+2 more');
    expect(html).not.toContain('>White</span>');
    expect(html).not.toContain('>XL</span>');
  });

  it('uses separate compact Color and Size Range values in Washing Report', () => {
    const html = renderWashingPlan('washing-report');

    expect(html).toContain('+1 more');
    expect(html).toContain('+2 more');
    expect(html).not.toContain('>White</span>');
    expect(html).not.toContain('>XL</span>');
  });

  it.each([
    ['send-to-washing', 'Sent to Washing Entries'],
    ['received-from-washing', 'Previously Received Items'],
    ['washing-status', 'Washing Status'],
    ['washing-report', 'Washing Report'],
    ['washing-plan', 'Recent Activity'],
  ])('shows matched order metadata in %s', (tab, section) => {
    const html = renderWashingPlan(tab);

    expect(html).toContain(section);
    ['Style No', 'Model Number', 'Model Name', 'Product / Item', 'Product / Pants Type', 'PO Qty', 'Sent Date'].forEach((label) => {
      expect(html).toContain(`<th>${label}</th>`);
    });

    ['STY-10', 'MODEL-10', 'Classic Fit', 'Trousers', 'Pants', '644'].forEach((value) => {
      expect(html).toContain(value);
    });
    expect(html).not.toContain('undefined');
  });

  it('resolves Summary activity metadata from trimmed, case-insensitive Order List aliases', () => {
    const aliasedOrder = {
      id: 'order-1',
      orderNo: ' po-10 ',
      styleNo: ' sty-10 ',
      modelNumber: 'MODEL-ALT',
      modelName: 'Classic Alt',
      productItem: 'Jeans',
      pantsType: 'Denim',
      orderQty: 812,
    };
    const html = renderWashingPlan('washing-plan', [aliasedOrder]);

    ['MODEL-ALT', 'Classic Alt', 'Jeans', 'Denim', '812'].forEach((value) => {
      expect(html).toContain(value);
    });
  });

  it('uses metadata already present on a washing activity when no Order List match exists', () => {
    const activityBatch = {
      id: 'batch-direct',
      washing_batch: true,
      source: 'washing-plan',
      orderNo: 'PO-DIRECT',
      styleNo: 'STY-DIRECT',
      model: 'MODEL-DIRECT',
      styleName: 'Direct Style',
      productName: 'Cargo Pants',
      workType: 'Casual',
      totalQty: 450,
      qty_sent: 12,
      qty_received: 0,
      date: '2026-11-20',
    };
    const html = renderWashingPlan('washing-plan', [], [activityBatch]);

    ['MODEL-DIRECT', 'Direct Style', 'Cargo Pants', 'Casual', '450'].forEach((value) => {
      expect(html).toContain(value);
    });
  });

  it('uses clean placeholders when legacy orders lack metadata', () => {
    const html = renderWashingPlan('washing-report', [{ order_no: 'PO-10' }]);

    expect(html).toContain('<td>-</td>');
    expect(html).not.toContain('undefined');
  });
});
