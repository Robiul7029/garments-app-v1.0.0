import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataContext } from '../../context/DataContext';
import { PermissionContext } from '../../context/PermissionContext';
import OrderInputPage from '../OrderInputPage';

/**
 * Order Input board — full history, serial numbering, and row actions.
 *
 * Whether those actions appear at all is decided by the ERP permission matrix
 * (via `PermissionContext`): a manager/admin holds them, a View-Only general user
 * does not. That is what these two renders below pin down.
 */
const now = new Date();
const ym = (offset) => {
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-10`;
};

const THIS_MONTH = 'THIS-Sty';
const LAST_MONTH = 'LAST-Sty';
const TWO_MONTHS = 'TWO-Sty';
const LONG_AGO = 'OLD-Sty';

const ROWS = [
  {
    id: 1, style: THIS_MONTH, order_no: 'ORD-100', po_no: 'PO-100', buyer: 'H&M', model_no: 'MODEL-100',
    model_name: 'Classic Straight', work_type: 'Pants / Straight-leg trousers',
    product_type: 'Pants', item: 'Tee', qty: 500,
    color: 'Navy', size_range: 'M', order_date: ym(0),
  },
  { id: 2, style: LAST_MONTH, order_no: 'PO-099', buyer: 'Zara', item: 'Hoodie', qty: 300, color: 'Black', size_range: 'L', order_date: ym(-1) },
  { id: 3, style: TWO_MONTHS, order_no: 'PO-098', buyer: 'H&M', item: 'Polo', qty: 200, color: 'White', size_range: 'S', order_date: ym(-2) },
  { id: 4, style: LONG_AGO, order_no: 'PO-050', buyer: 'Zara', item: 'Cap', qty: 100, color: 'Red', size_range: 'M', order_date: ym(-6) },
  { id: 5, style: 'NEWER-5', order_no: 'PO-105', buyer: 'H&M', item: 'Tee', qty: 150, order_date: ym(0) },
  { id: 6, style: 'NEWER-6', order_no: 'PO-106', buyer: 'Zara', item: 'Pants', qty: 175, order_date: ym(0) },
];

/**
 * A permission set as the ERP provider would hand it to the screen. `canWrite`
 * is the whole manager-vs-view-only distinction: read access is universal.
 */
function permissions(canWrite) {
  return {
    loading: false,
    record: canWrite ? { erpRole: 'production_manager' } : { erpRole: 'viewer' },
    uid: 'qa',
    actorName: 'QA',
    roles: canWrite ? ['production_manager'] : [],
    unknownRoles: [],
    isSuperAdmin: false,
    canView: () => true,
    can: (moduleKey, action = 'view') => action === 'view' || canWrite,
    canCreate: () => canWrite,
    canEdit: () => canWrite,
    canDelete: () => canWrite,
    actionsOn: () => new Set(),
    visibleModules: [],
    hasAnyRole: () => canWrite,
    hasErpAccess: canWrite,
    isViewOnly: !canWrite,
  };
}

function render(rows = ROWS, { canWrite = true } = {}) {
  const data = {
    getData: (key) => (key === 'order-model' ? rows : []),
    addEntry: () => {}, updateEntry: () => {}, deleteEntry: () => {}, setRaw: () => {},
  };
  return renderToStaticMarkup(
    <PermissionContext.Provider value={permissions(canWrite)}>
      <DataContext.Provider value={data}>
        <OrderInputPage
          category={{ key: 'orders', label: 'Order Management', icon: '📑' }}
          item={{ key: 'order-input', label: 'Order Input', icon: '📝' }}
        />
      </DataContext.Provider>
    </PermissionContext.Provider>,
  );
}

describe('the order input board', () => {
  it('shows all orders newest first, including older orders and more than four recent inputs', () => {
    const html = render();
    expect(html).toContain(THIS_MONTH);
    expect(html).toContain(LAST_MONTH);
    expect(html).toContain(TWO_MONTHS);
    expect(html).toContain(LONG_AGO);
    expect(html).toContain('NEWER-5');
    expect(html).toContain('NEWER-6');
    expect(html.indexOf('NEWER-6')).toBeLessThan(html.indexOf('NEWER-5'));
    expect(html).toContain('All orders · 6 orders');
    expect(html).not.toContain('last 3 months');
  });

  it('adds a leading No. column with sequential visible-row numbers', () => {
    const html = render();
    expect(html).toContain('<th class="oi-sticky-col oi-sticky-1">No.</th><th class="oi-sticky-col oi-sticky-2">Style No</th>');
    const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    const serials = [...tbody.matchAll(/<tr><td class="oi-sticky-col oi-sticky-1">(\d+)<\/td>/g)].map((match) => match[1]);
    expect(serials).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('freezes No., Style No and Model Name progressively, keeping the column order', () => {
    const html = render();
    const head = html.match(/<thead>([\s\S]*?)<\/thead>/)[1];
    const labels = [...head.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1]);
    // The board's own sequence is unchanged…
    expect(labels.slice(0, 7)).toEqual([
      'No.', 'Style No', 'Order No', 'PO Number', 'Buyer', 'Model Number', 'Model Name',
    ]);
    // …and exactly those three columns are the frozen ones.
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-1">No\./);
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-2">Style No/);
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-3">Model Name/);
    expect((head.match(/oi-sticky-col/g) || []).length).toBe(3);

    // The body freezes the same cells on every row.
    const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    expect(body).toMatch(/<td class="oi-sticky-col oi-sticky-1">1<\/td>/);
    expect(body).toContain('oi-sticky-2');
    expect(body).toContain('oi-sticky-3');

    // The fixed widths are the same ones the stylesheet's cumulative `left`s add up
    // to: No. 56, Style No 56→186, Model Name 186.
    expect(html).toContain('<col style="width:56px"/>');
    expect(html).toContain('<col style="width:130px"/>');
    expect(html).toContain('<col style="width:150px"/>');
  });

  it('offers an edit and a delete action on each row', () => {
    const html = render();
    expect(html).toContain(`Edit order ${THIS_MONTH}`);
    expect(html).toContain(`Delete order ${THIS_MONTH}`);
    expect(html).toContain(`Edit order ${TWO_MONTHS}`);
    expect(html).toContain(`Delete order ${TWO_MONTHS}`);
  });

  it('labels the last column "Actions"', () => {
    const html = render();
    expect(html).toContain('oi-actions-head');
    expect(html).toContain('Actions');
  });

  it('shows the new model and product category fields on the order board', () => {
    const html = render();
    expect(html).toContain('Order No');
    expect(html).toContain('ORD-100');
    expect(html).toContain('PO Number');
    expect(html).toContain('PO-100');
    expect(html).toContain('Model Number');
    expect(html).toContain('MODEL-100');
    expect(html).toContain('Model Name');
    expect(html).toContain('Classic Straight');
    expect(html).toContain('Work Type / Product Description');
    expect(html).toContain('Pants / Straight-leg trousers');
    expect(html).toContain('Pants Type / Product Category');
    expect(html).toContain('Pants');
  });

  it('hides the row actions from a view-only user', () => {
    const html = render(ROWS, { canWrite: false });
    expect(html).not.toContain(`Delete order ${THIS_MONTH}`);
    expect(html).not.toContain('oi-actions-head');
    // The DATA is still visible — a View-Only user reads the same board.
    expect(html).toContain(THIS_MONTH);
    expect(html).toContain(LAST_MONTH);
  });

  it('shows the empty state only when there are no orders', () => {
    const html = render([]);
    expect(html).toContain('No orders yet.');
    expect(html).toContain('colSpan="17"');
  });
});
