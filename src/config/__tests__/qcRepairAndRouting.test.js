import { describe, it, expect } from 'vitest';
import {
  QC_CHECK_TYPES, QC_CHECK_TYPE_REPAIR, QC_DESTINATIONS, qcDestinationsForCheckType,
  qcPendingRepairPcs, qcRepairState, qcDestinationsOf, qcDestinationTotals, buildQcRecord,
} from '../hourlyEntryMode';

/**
 * The Body Reject / Repair Check and the OK-piece destination routing.
 *
 * The arithmetic and the record shape are pure, so they are tested here rather than
 * through the form: the form's own layout is covered by the render test.
 */
const row = (over) => ({
  date: '2026-10-20', order_no: 'PO-105', style: 'STY-1001', check_type: 'End Line Check', ...over,
});

describe('the Body Reject / Repair Check type', () => {
  it('keeps its own value and layout, but is not one of the three dropdown options', () => {
    // The brief fixes the Check Type list to Inline / End Line / Final QC. The
    // repair pass keeps its value so a row written before the list was narrowed
    // still re-opens on its own layout.
    expect(QC_CHECK_TYPES.map((t) => t.value)).not.toContain(QC_CHECK_TYPE_REPAIR);
    expect(QC_CHECK_TYPE_REPAIR).toBe('Body Reject / Repair Check');
  });
});

describe('the un-repaired figure fetched from earlier QC data', () => {
  it('sums the alter + defect share of earlier checks for the same order', () => {
    const rows = [
      row({ alter_pcs: 10, defect_pcs: 5 }),
      row({ alter_defect_pcs: 7 }),
      // Another order is never folded in — it is not this QC's work.
      row({ order_no: 'PO-999', alter_pcs: 40, defect_pcs: 40 }),
    ];
    expect(qcPendingRepairPcs(rows, { order_no: 'PO-105', date: '2026-10-20' })).toBe(22);
  });

  it('subtracts what a repair check has already mended', () => {
    const rows = [
      row({ alter_pcs: 10, defect_pcs: 5 }),
      row({ check_type: QC_CHECK_TYPE_REPAIR, repaired_pcs: 8 }),
    ];
    expect(qcPendingRepairPcs(rows, { order_no: 'PO-105', date: '2026-10-20' })).toBe(7);
  });

  it('never goes below zero', () => {
    const rows = [
      row({ alter_pcs: 4, defect_pcs: 0 }),
      row({ check_type: QC_CHECK_TYPE_REPAIR, repaired_pcs: 30 }),
    ];
    expect(qcPendingRepairPcs(rows, { order_no: 'PO-105', date: '2026-10-20' })).toBe(0);
  });

  it('ignores checks recorded after the repair date', () => {
    const rows = [row({ date: '2026-11-01', alter_pcs: 50, defect_pcs: 0 })];
    expect(qcPendingRepairPcs(rows, { order_no: 'PO-105', date: '2026-10-20' })).toBe(0);
  });

  it('falls back to the style when no order is known yet', () => {
    const rows = [row({ order_no: '', style: 'STY-1001', alter_pcs: 3, defect_pcs: 2 })];
    expect(qcPendingRepairPcs(rows, { style: 'STY-1001' })).toBe(5);
  });

  it('returns 0 for an empty or unrelated set', () => {
    expect(qcPendingRepairPcs([], { order_no: 'PO-105' })).toBe(0);
    expect(qcPendingRepairPcs(null, { order_no: 'PO-105' })).toBe(0);
  });
});

describe('the repair balance', () => {
  it('is pending minus repaired', () => {
    expect(qcRepairState({ pending: 20, repaired: 8 })).toEqual({ pending: 20, repaired: 8, balance: 12 });
  });

  it('is zero-safe and never negative', () => {
    expect(qcRepairState({}).balance).toBe(0);
    expect(qcRepairState({ pending: 5, repaired: 9 }).balance).toBe(0);
  });
});

describe('destination routing', () => {
  it('maps each destination to the ledger its department already reads', () => {
    expect(QC_DESTINATIONS.map((d) => d.value)).toEqual(['wash', 'delivery', 'packing', 'warehouse']);
    expect(QC_DESTINATIONS.find((d) => d.value === 'wash').collection).toBe('send-to-washing');
    expect(QC_DESTINATIONS.find((d) => d.value === 'delivery').collection).toBe('ready-for-delivery');
    expect(QC_DESTINATIONS.find((d) => d.value === 'packing').collection).toBe('ready-for-packing');
    expect(QC_DESTINATIONS.find((d) => d.value === 'warehouse').collection).toBe('ready-for-warehouse');
  });

  it('offers the destinations that belong to the check type', () => {
    // Final QC Check routes to packing / warehouse; every other point to wash / delivery.
    expect(qcDestinationsForCheckType('Final QC Check').map((d) => d.label))
      .toEqual(['Ready to Packing', 'Ready to Warehouse']);
    ['Inline Check', 'End Line Check', 'Body Reject / Repair Check'].forEach((type) => {
      expect(qcDestinationsForCheckType(type).map((d) => d.label))
        .toEqual(['Ready for Wash', 'Ready for Delivery']);
    });
  });

  it('keeps only known destinations, from a list or a stored string', () => {
    expect(qcDestinationsOf({ qc_destinations: ['wash', 'bogus'] })).toEqual(['wash']);
    expect(qcDestinationsOf({ destinations: 'wash, delivery' })).toEqual(['wash', 'delivery']);
    expect(qcDestinationsOf({})).toEqual([]);
  });

  it('records the destinations and the OK quantity to route', () => {
    const record = buildQcRecord({
      date: '2026-10-20', order_no: 'PO-105', style: 'STY-1001',
      check_type: 'End Line Check', ok_pcs: 300, alter_pcs: 20, defect_pcs: 10,
      qc_destinations: ['wash', 'delivery'], ok_pcs_for_destination: 280,
    });
    expect(record.destinations).toEqual(['wash', 'delivery']);
    expect(record.destination_ok_pcs).toBe(280);
  });

  it('defaults the routed quantity to the OK count', () => {
    const record = buildQcRecord({
      date: '2026-10-20', order_no: 'PO-105',
      check_type: 'Inline Check', total_checked: 1000, alter_defect_pcs: 50,
      qc_destinations: ['wash'],
    });
    expect(record.destination_ok_pcs).toBe(950);
  });
});

describe('the order totals shown under the destination box', () => {
  const ROWS = [
    { id: 1, date: '2026-10-19', order_no: 'PO-105', qty_sent: 400 },
    { id: 2, date: '2026-10-20', order_no: 'PO-105', qty_sent: 100 },
    // Another order never counts towards this one.
    { id: 3, date: '2026-10-19', order_no: 'PO-999', qty_sent: 900 },
    // A row dated after the check date is not "up to today".
    { id: 4, date: '2026-11-30', order_no: 'PO-105', qty_sent: 500 },
  ];

  it('adds up what the order has routed so far and includes this check', () => {
    const totals = qcDestinationTotals({
      rows: ROWS, order_no: 'PO-105', poQty: 1000, date: '2026-10-20', include: 50,
    });
    // 400 + 100 already sent, plus this check's 50 OK pieces.
    expect(totals.routed).toBe(500);
    expect(totals.achievement).toBe(550);
    expect(totals.orderQty).toBe(1000);
    expect(totals.pending).toBe(450);
  });

  it('reads the delivery ledger\'s own quantity column', () => {
    const delivery = [{ date_ready: '2026-10-20', order_no: 'PO-105', qty: 300 }];
    const totals = qcDestinationTotals({ rows: delivery, order_no: 'PO-105', poQty: 500, include: 20 });
    expect(totals.routed).toBe(300);
    expect(totals.pending).toBe(180);
  });

  it('never reports a negative balance and is safe on an empty order', () => {
    const over = qcDestinationTotals({ rows: ROWS, order_no: 'PO-105', poQty: 100, include: 50 });
    expect(over.pending).toBe(0);
    const none = qcDestinationTotals({ rows: [], order_no: '', poQty: 0 });
    expect(none).toEqual({ routed: 0, achievement: 0, orderQty: 0, pending: 0 });
  });
});

describe('a saved repair check', () => {
  const record = buildQcRecord({
    date: '2026-10-20', order_no: 'PO-105', style: 'STY-1001', color: 'Navy',
    check_type: QC_CHECK_TYPE_REPAIR, pending_repair_pcs: 22, repaired_pcs: 8,
  });

  it('stores the three repair figures', () => {
    expect(record.check_type).toBe(QC_CHECK_TYPE_REPAIR);
    expect(record.pending_repair_pcs).toBe(22);
    expect(record.repaired_pcs).toBe(8);
    expect(record.repair_balance_pcs).toBe(14);
  });

  it('carries no repair figures on a non-repair check', () => {
    const other = buildQcRecord({ check_type: 'End Line Check', ok_pcs: 10 });
    expect(other).not.toHaveProperty('repaired_pcs');
    expect(other).not.toHaveProperty('repair_balance_pcs');
  });
});
