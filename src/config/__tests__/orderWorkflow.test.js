import { describe, expect, it } from 'vitest';
import {
  ORDER_FIELDS,
  dirtyAgainstSheet,
  findOrderBySelection,
  findOrderForRecord,
  styleSelectorOptions,
} from '../orderWorkflow';
import { C, SCHEMA } from '../erpSchema';

describe('Order Input model fields', () => {
  it('defines the distinct order, PO quantity, model, and product fields', () => {
    expect(ORDER_FIELDS.find((field) => field.name === 'po_no')).toMatchObject({
      label: 'PO Number',
      type: 'text',
    });

    describe('process sheet order identity', () => {
      it('marks a changed order ID dirty even when style and order number are unchanged', () => {
        expect(dirtyAgainstSheet(
          { style: 'STY-1', order_no: 'PO-10', order_id: 'order-b' },
          { style: 'STY-1', order_no: 'PO-10', order_id: 'order-a' },
        )).toBe(true);
      });
    });

    describe('style-first order selectors', () => {
      const orders = [
        { id: 'a', style: 'STY-1', order_no: 'PO-10' },
        { id: 'b', style: 'STY-1', order_no: 'PO-11' },
        { id: 'c', style: 'STY-2', order_no: 'PO-10' },
      ];

      it('uses unique order IDs and disambiguates duplicate style labels', () => {
        expect(styleSelectorOptions(orders).map(({ value, label }) => ({ value, label }))).toEqual([
          { value: 'a', label: 'STY-1 — PO-10' },
          { value: 'b', label: 'STY-1 — PO-11' },
          { value: 'c', label: 'STY-2' },
        ]);
      });

      it('resolves new IDs exactly and keeps legacy rows linked by Order No and Style No', () => {
        expect(findOrderBySelection(orders, 'b')).toBe(orders[1]);
        expect(findOrderForRecord(orders, { orderNo: 'PO-10', styleNo: 'STY-2' })).toBe(orders[2]);
        expect(findOrderForRecord(orders, { order_no: 'PO-10' })).toBe(orders[0]);
      });
    });
    expect(ORDER_FIELDS.find((field) => field.name === 'model_no')).toMatchObject({
      label: 'Model Number',
      type: 'text',
    });
    expect(ORDER_FIELDS.find((field) => field.name === 'model_name')).toMatchObject({
      label: 'Model Name',
      type: 'text',
    });
    expect(ORDER_FIELDS.find((field) => field.name === 'product_type')).toMatchObject({
      label: 'Pants Type / Product Category',
      type: 'select',
      options: ['Pants', 'Shorts', 'Trousers', 'Jeans', 'Leggings', 'Other'],
    });
    expect(ORDER_FIELDS.find((field) => field.name === 'work_type')).toMatchObject({
      label: 'Work Type / Product Description',
      type: 'text',
    });
    expect(ORDER_FIELDS.find((field) => field.name === 'qty')).toMatchObject({ label: 'PO Qty', type: 'number' });
    expect(ORDER_FIELDS.filter((field) => ['po_no', 'model_no', 'model_name', 'work_type', 'product_type'].includes(field.name))
      .every((field) => !field.required)).toBe(true);
  });

  it('includes the fields in the ERP order database schema', () => {
    const fields = SCHEMA[C.ORDERS].fields;
    expect(fields.find((field) => field.name === 'poNo')).toMatchObject({ label: 'PO Number', type: 'text' });
    expect(fields.find((field) => field.name === 'totalQty')).toMatchObject({ label: 'PO Qty', type: 'number' });
    expect(fields.find((field) => field.name === 'modelNo')).toMatchObject({ label: 'Model Number', type: 'text' });
    expect(fields.find((field) => field.name === 'modelName')).toMatchObject({ label: 'Model Name', type: 'text' });
    expect(fields.find((field) => field.name === 'workType')).toMatchObject({ label: 'Work Type / Product Description', type: 'text' });
    expect(fields.find((field) => field.name === 'productType')).toMatchObject({
      label: 'Pants Type / Product Category',
      type: 'select',
      options: ['Pants', 'Shorts', 'Trousers', 'Jeans', 'Leggings', 'Other'],
    });
  });
});
