import { describe, expect, it } from 'vitest';
import {
  finishingOrderDetails,
  finishingCompletionPercent,
  finishingRecordMatchesOrder,
  finishingTotalsForOrder,
} from '../finishingProduction';

describe('finishing production order linking and totals', () => {
  const order = {
    id: 'order-1',
    style: 'ST-01',
    order_no: 'PO-01',
    po_no: 'BUYER-PO-01',
    buyer: 'Buyer',
    color: 'Navy',
    order_qty: 1000,
  };

  it('resolves order metadata and matches by normalized order/style when IDs differ', () => {
    expect(finishingOrderDetails(order)).toMatchObject({
      id: 'order-1',
      style: 'ST-01',
      orderNo: 'PO-01',
      poNumber: 'BUYER-PO-01',
      poQty: 1000,
    });
    expect(finishingRecordMatchesOrder({
      orderId: 'legacy-id',
      orderNo: ' po-01 ',
      styleNo: ' st-01 ',
    }, order)).toBe(true);
  });

  it('calculates cumulative balance and today totals without counting the edited row', () => {
    const rows = [
      { id: 'old', order_no: 'PO-01', style: 'ST-01', date: '2026-03-01', packed_qty: 200 },
      { id: 'today', order_no: 'PO-01', style: 'ST-01', date: '2026-03-02', packed_qty: 100 },
    ];
    expect(finishingTotalsForOrder(rows, order, {
      excludeId: 'today',
      date: '2026-03-02',
      today: '2026-03-02',
      currentQuantity: 50,
    })).toEqual({
      previousTotal: 200,
      totalFinished: 250,
      remainingBalance: 750,
      todayEntry: 50,
    });
  });

  it('uses live finishing quantity for the dashboard completion percentage', () => {
    expect(finishingCompletionPercent([
      { orderId: 'order-1', packed_qty: 250 },
    ], [order])).toBe(25);
    expect(finishingCompletionPercent([], [])).toBeNull();
  });
});
