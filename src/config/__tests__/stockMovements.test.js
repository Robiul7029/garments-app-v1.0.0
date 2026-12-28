import { describe, expect, it } from 'vitest';
import { STOCK_MOVE_TYPE } from '../erpSchema';
import { buildStockMovementFromForm, stockBalanceForStore } from '../stockMovements';

const valid = {
  itemId: 'item-1',
  storeId: 'store-1',
  date: '2026-09-10',
  type: STOCK_MOVE_TYPE.GRN,
  quantity: '25',
  direction: 'in',
  reference: 'GRN-14',
  remarks: 'Cotton rolls',
};

describe('buildStockMovementFromForm', () => {
  it('creates an inbound receipt with its resulting balance', () => {
    expect(buildStockMovementFromForm(valid, 10)).toMatchObject({
      ok: true,
      record: {
        qtyIn: 25,
        qtyOut: 0,
        balanceQty: 35,
        reference: 'GRN-14',
      },
    });
  });

  it('rejects issues that exceed the available balance', () => {
    const result = buildStockMovementFromForm({ ...valid, type: STOCK_MOVE_TYPE.ISSUE, quantity: 11 }, 10);
    expect(result.ok).toBe(false);
    expect(result.errors.quantity).toContain('Only 10 units are available');
  });

  it('writes a valid issue as an outbound movement', () => {
    expect(buildStockMovementFromForm({ ...valid, type: STOCK_MOVE_TYPE.ISSUE, quantity: 4 }, 10).record)
      .toMatchObject({ qtyIn: 0, qtyOut: 4, balanceQty: 6 });
  });

  it('requires an adjustment direction', () => {
    const result = buildStockMovementFromForm({
      ...valid,
      type: STOCK_MOVE_TYPE.ADJUSTMENT,
      direction: '',
    }, 10);
    expect(result.errors.direction).toBeTruthy();
  });

  it('does not let an opening entry duplicate existing stock', () => {
    const result = buildStockMovementFromForm({ ...valid, type: STOCK_MOVE_TYPE.OPENING }, 3);
    expect(result.ok).toBe(false);
    expect(result.errors.type).toContain('current balance is zero');
  });

  it('requires a valid item, store, date and positive quantity', () => {
    const result = buildStockMovementFromForm({ ...valid, itemId: '', storeId: '', date: '', quantity: '0' });
    expect(result.errors).toMatchObject({
      itemId: 'Select an item.',
      storeId: 'Select a store.',
      date: 'Select a movement date.',
      quantity: 'Enter a quantity greater than zero.',
    });
  });
});

describe('stockBalanceForStore', () => {
  it('uses item opening quantity when there is no opening ledger entry', () => {
    expect(stockBalanceForStore(
      { id: 'item-1', storeId: 'store-1', openingQty: 40 },
      'store-1',
      [{ itemId: 'item-1', storeId: 'store-1', qtyIn: 10, qtyOut: 5 }],
    )).toBe(45);
  });

  it('uses the opening ledger entry instead of counting the item value twice', () => {
    expect(stockBalanceForStore(
      { id: 'item-1', storeId: 'store-1', openingQty: 40 },
      'store-1',
      [{ itemId: 'item-1', storeId: 'store-1', type: 'Opening', qtyIn: 30, qtyOut: 0 }],
    )).toBe(30);
  });

  it('keeps store balances separate', () => {
    expect(stockBalanceForStore(
      { id: 'item-1', storeId: 'store-1', openingQty: 40 },
      'store-2',
      [{ itemId: 'item-1', storeId: 'store-1', qtyIn: 10, qtyOut: 0 }],
    )).toBe(0);
  });
});
