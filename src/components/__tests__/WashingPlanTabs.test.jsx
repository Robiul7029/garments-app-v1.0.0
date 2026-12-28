import { describe, expect, it } from 'vitest';
import {
  buildWashingData,
  washingColorsForItem,
  washingColorsForOrder,
  washingBalanceForOrder,
  washingOrdersInProcessing,
  washingOrderAvailableQuantity,
  washingOrderNumbers,
  washingOrderQuantity,
  washingReadyBalanceForOrder,
  washingSizesForOrder,
  WASHING_TABS,
} from '../WashingPlanTabs';

describe('Washing Plan workflow', () => {
  it('shows the five requested sections in order', () => {
    expect(WASHING_TABS.map((tab) => tab.label)).toEqual([
      'Summary',
      'Send to Washing',
      'Received from Washing',
      'Washing Status',
      'Washing Report',
    ]);
  });

  it('lists unique colors from active washing items and narrows them to the selected batch', () => {
    const processing = [
      { id: 1, color: 'Navy, Black' },
      { id: 2, color: 'Black, White' },
      { id: 3, color: '' },
    ];

    expect(washingColorsForItem(processing)).toEqual(['Black', 'Navy', 'White']);
    expect(washingColorsForItem(processing, 1)).toEqual(['Black', 'Navy']);
    expect(washingColorsForItem(processing, 3)).toEqual([]);
  });

  it('lists each active washing order once', () => {
    expect(washingOrdersInProcessing([
      { order_no: 'PO-10' },
      { order_no: 'PO-09' },
      { order_no: 'PO-10' },
      { order_no: '' },
    ])).toEqual(['PO-09', 'PO-10']);
  });

  it('merges ready-to-wash and Order List order numbers without duplicates', () => {
    expect(washingOrderNumbers(
      [{ order_no: 'PO-10' }, { orderNo: 'PO-11' }, { order_no: 'PO-10' }],
      [{ order_no: 'PO-11' }, { order_no: 'PO-12' }, { order_no: 'PO-10' }],
    )).toEqual(['PO-10', 'PO-11', 'PO-12']);
  });

  it('reads order quantity aliases and falls back to ready-to-wash quantity', () => {
    expect(washingOrderQuantity({ qty: 5000 }, 25)).toBe(5000);
    expect(washingOrderQuantity({ poQty: '3200' }, 25)).toBe(3200);
    expect(washingOrderQuantity({ totalQty: 1800 }, 25)).toBe(1800);
    expect(washingOrderQuantity({ quantity: 900 }, 25)).toBe(900);
    expect(washingOrderQuantity({}, 25)).toBe(25);
    expect(washingOrderQuantity({}, 0)).toBe(0);
  });

  it('uses the Order List quantity less prior washing sends as the available limit', () => {
    expect(washingOrderAvailableQuantity(
      { order_no: 'PO-10', qty: 644 },
      [],
      'PO-10',
      12,
    )).toBe(644);
    expect(washingOrderAvailableQuantity(
      { order_no: 'PO-10', qty: 644 },
      [
        { order_no: 'PO-10', sent_qty: 120 },
        { order_no: 'PO-11', sent_qty: 300 },
        { order_no: 'PO-10', qty_sent: 80 },
      ],
      'PO-10',
      12,
    )).toBe(444);
    expect(washingOrderAvailableQuantity(
      { order_no: 'PO-10', totalQty: 100 },
      [{ order_no: 'PO-10', sent_qty: 125 }],
      'PO-10',
      12,
    )).toBe(0);
    expect(washingOrderAvailableQuantity({}, [], 'PO-12', 37)).toBe(37);
  });

  it('totals the available washing balance for an order', () => {
    expect(washingBalanceForOrder([
      { order_no: 'PO-10', balance_qty: 35 },
      { order_no: 'PO-10', balance_qty: 10 },
      { order_no: 'PO-11', balance_qty: 20 },
    ], 'PO-10')).toBe(45);
    expect(washingBalanceForOrder([], 'PO-10')).toBe(0);
  });

  it('totals ready-to-wash quantity for the selected order', () => {
    expect(washingReadyBalanceForOrder([
      { order_no: 'PO-10', available_qty: 35 },
      { order_no: 'PO-10', available_qty: 10 },
      { order_no: 'PO-11', available_qty: 20 },
    ], 'PO-10')).toBe(45);
    expect(washingReadyBalanceForOrder([], 'PO-10')).toBe(0);
  });

  it('lists unique colors from ready and order records for the selected order', () => {
    const ready = [
      { order_no: 'PO-10', color: 'Navy, Black' },
      { order_no: 'PO-10', color: 'Black, White' },
      { order_no: 'PO-11', color: 'Red' },
      { order_no: 'PO-10', color: '' },
    ];
    const orders = [
      { order_no: 'PO-10', color: 'White, Green' },
      { order_no: 'PO-11', color: 'Red, Blue' },
    ];

    expect(washingColorsForOrder(ready)).toEqual([]);
    expect(washingColorsForOrder(ready, 'PO-10', orders)).toEqual(['Black', 'Green', 'Navy', 'White']);
    expect(washingColorsForOrder(ready, 'PO-11', orders)).toEqual(['Blue', 'Red']);
  });

  it('keeps washing selection scoped to the selected style when Order No is shared', () => {
    const orders = [
      { id: 'style-a', order_no: 'PO-10', style: 'STY-A', color: 'Navy' },
      { id: 'style-b', order_no: 'PO-10', style: 'STY-B', color: 'Red' },
    ];
    const ready = [
      { order_no: 'PO-10', style: 'STY-A', color: 'Navy', available_qty: 30 },
      { order_no: 'PO-10', order_id: 'style-b', style: 'STY-B', color: 'Red', available_qty: 40 },
    ];
    const selection = { orderId: 'style-b', orderNo: 'PO-10', style: 'STY-B' };
    expect(washingColorsForOrder(ready, selection, orders)).toEqual(['Red']);
    expect(washingReadyBalanceForOrder(ready, selection)).toBe(40);
    expect(washingOrderAvailableQuantity(
      { id: 'style-b', order_no: 'PO-10', style: 'STY-B', qty: 100 },
      [
        { order_no: 'PO-10', style: 'STY-A', sent_qty: 30 },
        { order_no: 'PO-10', order_id: 'style-b', style: 'STY-B', sent_qty: 20 },
      ],
      selection,
    )).toBe(80);
  });

  it('lists unique size ranges from ready and order records for the selected order', () => {
    const ready = [
      { order_no: 'PO-10', size_range: 'S, M, L' },
      { order_no: 'PO-10', size_range: 'M, XL' },
      { order_no: 'PO-11', size_range: 'XS, S' },
    ];
    const orders = [
      { order_no: 'PO-10', size_range: '2XL, L' },
      { order_no: 'PO-11', size_range: 'S, M' },
    ];

    expect(washingSizesForOrder(ready)).toEqual([]);
    expect(washingSizesForOrder(ready, 'PO-10', orders)).toEqual(['2XL', 'L', 'M', 'S', 'XL']);
    expect(washingSizesForOrder(ready, 'PO-11', orders)).toEqual(['M', 'S', 'XS']);
  });

  it('subtracts sent and received quantities from ready and processing balances', () => {
    const data = buildWashingData({
      qcRows: [{ id: 'qc-1', check_type: 'End Line Check' }],
      sentRows: [
        {
          id: 1,
          source: 'qc-check',
          qc_check_id: 'qc-1',
          check_type: 'End Line Check',
          order_no: 'PO-10',
          color: 'Navy',
          qty_sent: 100,
          date: '2026-11-01',
        },
        {
          id: 2,
          washing_batch: true,
          source: 'washing-plan',
          order_no: 'PO-10',
          color: 'Navy',
          qty_sent: 60,
          date: '2026-11-02',
          ready_allocations: [{ id: '1', qty: 60 }],
        },
        {
          id: 3,
          washing_batch: true,
          source: 'washing-plan',
          order_no: 'PO-09',
          qty_sent: 20,
          date: '2026-10-30',
          ready_allocations: [],
        },
      ],
      receivedRows: [
        { id: 4, washing_batch_id: '2', order_no: 'PO-10', qty_received: 25, date: '2026-11-03' },
        { id: 5, washing_batch_id: 3, order_no: 'PO-09', qty_received: 20, date: '2026-11-02' },
      ],
    });

    expect(data.ready).toHaveLength(1);
    expect(data.ready[0].available_qty).toBe(40);
    expect(data.processing).toHaveLength(1);
    expect(data.processing[0]).toMatchObject({ order_no: 'PO-10', sent_qty: 60, received_qty: 25, balance_qty: 35 });
    expect(data.complete).toHaveLength(1);
    expect(data.complete[0]).toMatchObject({ order_no: 'PO-09', balance_qty: 0 });
    expect(data.totals).toMatchObject({
      readyQty: 40,
      processingQty: 35,
      sentQty: 80,
      receivedQty: 45,
    });

    expect(data.report.find((row) => row.id === 1)).toMatchObject({
      status: 'Pending to Washing',
      sent_qty: 0,
      balance_qty: 40,
    });
  });

  it('only lists wash-ready quantities from a saved End Line QC check', () => {
    const data = buildWashingData({
      qcRows: [
        { id: 'qc-endline', check_type: 'End Line Check' },
        { id: 'qc-inline', check_type: 'Inline Check' },
      ],
      sentRows: [
        {
          id: 'ready-endline',
          source: 'qc-check',
          qc_check_id: 'qc-endline',
          check_type: 'End Line Check',
          order_no: 'PO-10',
          qty_sent: 12,
        },
        {
          id: 'ready-inline',
          source: 'qc-check',
          qc_check_id: 'qc-inline',
          check_type: 'Inline Check',
          order_no: 'PO-10',
          qty_sent: 20,
        },
        {
          id: 'orphan-endline',
          source: 'qc-check',
          qc_check_id: 'deleted-qc',
          check_type: 'End Line Check',
          order_no: 'PO-10',
          qty_sent: 30,
        },
      ],
    });

    expect(data.ready.map((row) => row.id)).toEqual(['ready-endline']);
    expect(data.ready[0].available_qty).toBe(12);
  });

  it('enriches washing and receipt records with matching Order List details', () => {
    const data = buildWashingData({
      orders: [{
        order_no: 'PO-10',
        style: 'STY-10',
        model_no: 'MODEL-10',
        model_name: 'Classic Fit',
        item: 'Trousers',
        product_type: 'Pants',
        qty: 644,
        color: 'Navy',
        size_range: 'M, L',
      }],
      sentRows: [{
        id: 'batch-1',
        washing_batch: true,
        source: 'washing-plan',
        order_no: 'PO-10',
        color: 'Navy',
        size_range: 'M',
        qty_sent: 20,
        date: '2026-11-18',
      }],
      receivedRows: [{
        id: 'receipt-1',
        washing_batch_id: 'batch-1',
        order_no: 'PO-10',
        qty_received: 5,
        date: '2026-11-20',
      }],
    });

    const expectedDetails = {
      style: 'STY-10',
      model_no: 'MODEL-10',
      model_name: 'Classic Fit',
      item: 'Trousers',
      product_type: 'Pants',
      po_qty: 644,
    };
    expect(data.batches[0]).toMatchObject(expectedDetails);
    expect(data.report[0]).toMatchObject({ ...expectedDetails, sent_date: '2026-11-18' });
    expect(data.received[0]).toMatchObject({ ...expectedDetails, sent_date: '2026-11-18' });
    expect(data.recentActivity[0]).toMatchObject({
      ...expectedDetails,
      order_no: 'PO-10',
      sent_date: '2026-11-18',
      activity: 'Received 5 pcs from washing',
    });
  });
});
