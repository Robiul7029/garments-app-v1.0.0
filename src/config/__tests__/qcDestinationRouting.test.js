import { describe, it, expect } from 'vitest';
import { qcDestinationForOrder, qcDestinationsOf, QC_DESTINATIONS } from '../hourlyEntryMode';

/**
 * QC Product Check — automatic destination routing.
 *
 * The order master carries `wash_type` ("Wash" / "Non-Wash"). A wash order belongs
 * in the Washing Plan, a non-wash order goes straight to Ready for Delivery. These
 * tests pin that mapping, and pin the cases where NO default may be applied — a
 * wrong automatic tick would route pieces into a department that never touches
 * them, which is worse than no tick at all.
 */
describe('qcDestinationForOrder', () => {
  it('sends a Wash order to Ready for Wash', () => {
    expect(qcDestinationForOrder({ wash_type: 'Wash' })).toBe('wash');
  });

  it('sends a Non-Wash order to Ready for Delivery', () => {
    expect(qcDestinationForOrder({ wash_type: 'Non-Wash' })).toBe('delivery');
  });

  it('never reads "Non-Wash" as a wash order', () => {
    // "Non-Wash" contains the substring "wash"; the negative form must win.
    ['Non-Wash', 'non wash', 'NonWash', 'non_wash', 'No Wash'].forEach((value) => {
      expect(qcDestinationForOrder({ wash_type: value })).toBe('delivery');
    });
  });

  it('ignores case and surrounding spaces', () => {
    expect(qcDestinationForOrder({ wash_type: '  WASH  ' })).toBe('wash');
    expect(qcDestinationForOrder({ wash_type: 'NON-WASH ' })).toBe('delivery');
  });

  it('also reads the ERP spelling `washType`', () => {
    expect(qcDestinationForOrder({ washType: 'Wash' })).toBe('wash');
    expect(qcDestinationForOrder({ washType: 'Non-Wash' })).toBe('delivery');
  });

  it('applies no default when the order says nothing', () => {
    // No order, no value, or a value this form does not understand: no tick is
    // safer than a guessed one.
    expect(qcDestinationForOrder(null)).toBeNull();
    expect(qcDestinationForOrder({})).toBeNull();
    expect(qcDestinationForOrder({ wash_type: '' })).toBeNull();
    expect(qcDestinationForOrder({ wash_type: 'Unknown' })).toBeNull();
  });

  it('answers with a key the destination list actually carries', () => {
    const keys = QC_DESTINATIONS.map((d) => d.value);
    expect(keys).toContain(qcDestinationForOrder({ wash_type: 'Wash' }));
    expect(keys).toContain(qcDestinationForOrder({ wash_type: 'Non-Wash' }));
  });

  it('round-trips through the stored form, so a manual override survives a reload', () => {
    // What the form writes is what `qcDestinationsOf` reads back when the row is
    // re-opened for editing — including a choice that differs from the default.
    const saved = { qc_destinations: [qcDestinationForOrder({ wash_type: 'Non-Wash' })] };
    expect(qcDestinationsOf(saved)).toEqual(['delivery']);
  });
});
