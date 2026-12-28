import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({ getData: vi.fn() }));

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getData: mocks.getData,
    addEntry: vi.fn(),
    updateEntry: vi.fn(),
    deleteEntry: vi.fn(),
  }),
}));

vi.mock('../../context/RoleContext', () => ({
  useRole: () => ({ isAdmin: true }),
}));

import FinishingProductionPage, { restOf, colorTotals, colorSum, cuttingQtyByColor } from '../FinishingProductionPage';

const SOURCE = readFileSync(new URL('../FinishingProductionPage.jsx', import.meta.url), 'utf8');

function fixtures() {
  return {
    'order-model': [{
      id: 'order-1', style: 'ST-100', order_no: 'ORD-10', po_no: 'PO-10', buyer: 'Buyer A',
      color: 'Navy, Black', qty: 500,
    }],
    'finishing-production': [],
    employees: [],
    'employee-directory': [],
    // A cutting report entry: Navy cut 500, Black cut 300.
    'cutting-production': [
      { id: 'cut-1', date: '2026-12-10', style: 'ST-100', color: 'Navy', quantity: 500 },
      { id: 'cut-2', date: '2026-12-10', style: 'ST-100', color: 'Black', quantity: 300 },
    ],
  };
}

describe('Finish Output colour rows — fields, order and the Rest calculation', () => {
  it('renders the fields in the exact order: Clean Finish, Iron Finish, Repair, Reject, Final Control, Topper, Rest', () => {
    mocks.getData.mockImplementation((key) => fixtures()[key] || []);
    const html = renderToStaticMarkup(<FinishingProductionPage />);
    // The field list is the one source of both the colour card and the TOTAL row.
    const order = ['Clean Finish', 'Iron Finish', 'Repair', 'Reject', 'Final Control', 'Topper', 'Rest', 'Packing']
      .map((label) => SOURCE.indexOf(`label: '${label}'`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Final Finish is gone as a label; the stored `final_finish` key is kept.
    expect(SOURCE).not.toContain("label: 'Final Finish'");
    expect(SOURCE).toContain("field: 'final_finish', label: 'Final Control'");
    // Topper is a real typed box on its own key, placed right before Rest.
    expect(SOURCE).toContain("field: 'toper_finish', label: 'Topper'");
    expect(SOURCE.indexOf("label: 'Final Control'")).toBeLessThan(SOURCE.indexOf("label: 'Topper'"));
    expect(SOURCE.indexOf("label: 'Topper'")).toBeLessThan(SOURCE.indexOf("label: 'Rest'"));
    // Packing is the last box, right after Rest, and it is typed.
    expect(SOURCE.indexOf("label: 'Rest'")).toBeLessThan(SOURCE.indexOf("label: 'Packing'"));
    expect(SOURCE).toContain("field: 'packing_qty', label: 'Packing'");
    // Rest is derived (read-only), never typed.
    expect(SOURCE).toContain("field: 'entry_rest', label: 'Rest', computed: true");
    // Sanity: the page still mounts.
    expect(html).toContain('New Finishing Entry');
  });

  it('computes Rest as Cutting colour qty − Final Control, clamped at 0', () => {
    expect(restOf({ final_finish: 450 }, 500)).toBe(50);
    expect(restOf({ final_finish: '480' }, '500')).toBe(20);
    // More final control than was cut can never produce a negative balance.
    expect(restOf({ final_finish: 600 }, 500)).toBe(0);
    // No cutting figure for the colour → no balance to show.
    expect(restOf({ final_finish: 100 }, 0)).toBe(0);
    // A blank Final Control leaves the whole cut quantity resting.
    expect(restOf({ final_finish: '' }, 500)).toBe(500);
  });

  it('sums the per-colour Rest and Packing into the TOTAL row', () => {
    const totals = colorTotals({
      Navy: { clean_finish: 500, iron_finish: 490, toper_finish: 485, final_finish: 450, final_repair: 10, final_reject: 2, entry_rest: 50, packing_qty: 440 },
      Black: { clean_finish: 300, iron_finish: 295, toper_finish: 290, final_finish: 280, final_repair: 4, final_reject: 1, entry_rest: 20, packing_qty: 275 },
    });
    expect(totals.toper).toBe(485 + 290);
    expect(totals.final).toBe(450 + 280);
    expect(totals.rest).toBe(50 + 20);
    expect(totals.packing).toBe(440 + 275);
    expect(colorSum({ toper_finish: '12', packing_qty: '7' }).packing).toBe(7);
  });

  it('reads colour-wise cut quantities from the Cutting Report for the selected style', () => {
    const byColor = cuttingQtyByColor(
      [{ id: 'c1', date: '2026-12-10', style: 'ST-100', color: 'Navy', cutQty: 200 }],
      fixtures()['cutting-production'],
      [],
      { style: 'ST-100', orderNo: 'ORD-10' },
    );
    // The live entry (200) plus the legacy row (500) for Navy, and Black's 300.
    expect(byColor.get('navy')).toBe(700);
    expect(byColor.get('black')).toBe(300);
    // A different style contributes nothing.
    expect(cuttingQtyByColor([], fixtures()['cutting-production'], [], { style: 'OTHER' }).size).toBe(0);
  });

  it('re-derives and stores Rest on save and keeps every existing key', () => {
    // Final Control re-derives entry_rest on the card…
    expect(SOURCE).toMatch(/if \(field === 'final_finish'\)[\s\S]*?entry_rest = restOf\(nextEntry, cuttingQtyFor\(color\)\)/);
    // …and the record writes the derived Rest, plus the new Topper figure.
    expect(SOURCE).toMatch(/entry_rest: usingTypeFlow \? read\('entry_rest'\) : restOf\(entry, cuttingQtyFor\(color\)\)/);
    expect(SOURCE).toMatch(/toper_finish: read\('toper_finish'\)/);
    // The stored names every existing reader uses are untouched.
    expect(SOURCE).toMatch(/final_finish: usingTypeFlow \? colorOutput : figures\.final/);
    expect(SOURCE).toMatch(/packed_qty: usingTypeFlow \? colorOutput : figures\.final/);
  });
});
