import { describe, it, expect } from 'vitest';
import {
  QC_CHECK_TYPES,
  DEFAULT_QC_CHECK_TYPE,
  normaliseQcCheckType,
  buildQcRecord,
} from '../hourlyEntryMode';

/**
 * QC Product Check — the Check Type dropdown beside Order No.
 *
 * The brief: a check is taken either on the line or on the finishing table, so the
 * form carries the choice next to Order No and every stored check records it.
 */
describe('the QC check type options', () => {
  it('offers exactly Inline Check, End Line Check and Final QC Check', () => {
    expect(QC_CHECK_TYPES.map((t) => t.value)).toEqual([
      'Inline Check', 'End Line Check', 'Final QC Check',
    ]);
  });

  it('keeps Final QC Check as a known value', () => {
    // The last inspection before packing. It is a real option, not a typo that
    // falls back to the default.
    expect(normaliseQcCheckType('Final QC Check')).toBe('Final QC Check');
  });

  it('saves a Final QC Check with its own type', () => {
    const record = buildQcRecord({
      date: '2026-11-07', order_no: '35408', ok_pcs: 50, alter_pcs: 2, defect_pcs: 1,
      check_type: 'Final QC Check',
    });
    expect(record.check_type).toBe('Final QC Check');
  });

  it('defaults to the first option', () => {
    expect(DEFAULT_QC_CHECK_TYPE).toBe('Inline Check');
  });

  it('keeps a known value and falls back for anything else', () => {
    expect(normaliseQcCheckType('End Line Check')).toBe('End Line Check');
    expect(normaliseQcCheckType('')).toBe('Inline Check');
    expect(normaliseQcCheckType(undefined)).toBe('Inline Check');
    expect(normaliseQcCheckType('Something Else')).toBe('Inline Check');
  });
});

describe('the QC record carries the check type', () => {
  it('saves the chosen check type alongside the figures', () => {
    const record = buildQcRecord({
      date: '2026-10-31', order_no: 'PO-200', ok_pcs: 100, alter_pcs: 5, defect_pcs: 2,
      check_type: 'End Line Check',
    });
    expect(record.check_type).toBe('End Line Check');
    expect(record.order_no).toBe('PO-200');
    expect(record.ok_pcs).toBe(100);
    expect(record.alter_pcs).toBe(5);
    expect(record.defect_pcs).toBe(2);
  });

  it('accepts the camel-case form key too', () => {
    expect(buildQcRecord({ checkType: 'End Line Check' }).check_type).toBe('End Line Check');
  });

  it('writes the default when a caller omits it', () => {
    expect(buildQcRecord({ order_no: 'PO-200', ok_pcs: 1 }).check_type).toBe('Inline Check');
  });
});
