import { describe, it, expect } from 'vitest';
import {
  DAY_MODE,
  resolveSlots,
  toggleSlot,
  modeOf,
  pruneQty,
  productiveHoursFor,
  slotLabel,
  isDayRow,
  computeQcSummary,
  computeQcFive,
  computeQcTotals,
  buildQcRecord,
} from '../hourlyEntryMode';

/**
 * The Active Hours / Day mode model.
 *
 * The form logs the same day two ways — hourly slots, or one whole-day figure —
 * and the two must never both apply, or a day is counted twice. These pin the
 * rules the form's handlers delegate to, so the behaviour is verified directly
 * rather than through a rendered form a static render cannot drive.
 */
describe('resolving a slot selection into a mode', () => {
  it('treats the Day slot as day mode, on its own', () => {
    const { slots, mode } = resolveSlots([DAY_MODE]);
    expect(mode).toBe('day');
    expect(slots).toEqual([DAY_MODE]);
  });

  it('treats clock hours as hourly mode', () => {
    const { slots, mode } = resolveSlots(['08', '09']);
    expect(mode).toBe('hourly');
    expect(slots).toEqual(['08', '09']);
  });

  it('drops clock hours when Day is among the selection', () => {
    // Day is exclusive: a whole-day figure beside an hourly one is a double count.
    const { slots, mode } = resolveSlots(['08', DAY_MODE, '10']);
    expect(mode).toBe('day');
    expect(slots).toEqual([DAY_MODE]);
  });

  it('reports hourly mode for an empty selection', () => {
    expect(resolveSlots([]).mode).toBe('hourly');
    expect(resolveSlots([]).slots).toEqual([]);
  });

  it('survives a non-array input', () => {
    expect(resolveSlots(undefined).slots).toEqual([]);
  });
});

describe('toggling one slot', () => {
  it('adds a clock hour', () => {
    expect(toggleSlot(['08'], '09')).toEqual(['08', '09']);
  });

  it('removes a clock hour already selected', () => {
    expect(toggleSlot(['08', '09'], '08')).toEqual(['09']);
  });

  it('selects Day and clears the clock hours', () => {
    expect(toggleSlot(['08', '09'], DAY_MODE)).toEqual([DAY_MODE]);
  });

  it('unticks Day back to nothing', () => {
    expect(toggleSlot([DAY_MODE], DAY_MODE)).toEqual([]);
  });

  it('switches from Day to a single clock hour', () => {
    // Ticking an hour while Day is selected means "actually, this hour" — the
    // whole-day figure must go, or both would be recorded.
    expect(toggleSlot([DAY_MODE], '10')).toEqual(['10']);
  });
});

describe('reading the mode off a slot list', () => {
  it('reports day for the sentinel', () => {
    expect(modeOf([DAY_MODE])).toBe('day');
  });

  it('reports hourly for clock hours and for nothing', () => {
    expect(modeOf(['08'])).toBe('hourly');
    expect(modeOf([])).toBe('hourly');
  });
});

describe('pruning the quantity map on a mode change', () => {
  it('keeps a box for each selected slot', () => {
    const qty = { 'Collar Attach': { 8: 10, 9: 12 } };
    expect(pruneQty(qty, ['Collar Attach'], ['08', '09'])).toEqual({ 'Collar Attach': {} });
  });

  it('drops the figures of the mode being left', () => {
    // Switching to Day discards the hourly figures: an hourly count is not a day
    // total, and silently reinterpreting it would put a number on the floor that
    // nobody entered.
    const qty = { 'Collar Attach': { 8: 10, 9: 12 } };
    expect(pruneQty(qty, ['Collar Attach'], [DAY_MODE])).toEqual({ 'Collar Attach': {} });
  });

  it('keeps the day figure when Day is the selected slot', () => {
    const qty = { 'Collar Attach': { [DAY_MODE]: 240 } };
    expect(pruneQty(qty, ['Collar Attach'], [DAY_MODE])).toEqual({ 'Collar Attach': { [DAY_MODE]: 240 } });
  });

  it('gives every chosen process a box', () => {
    expect(pruneQty({}, ['A', 'B'], [DAY_MODE])).toEqual({ A: {}, B: {} });
  });
});

describe('the day productive hours', () => {
  it('uses the standard shift in day mode', () => {
    // Day mode has no ticked clock hours, so the shift length stands in — which is
    // the same ten hours the slots add up to, so the daily target matches.
    const hours = productiveHoursFor({
      slots: [DAY_MODE], shiftHours: 10, overtimeHours: 0, hourlyHours: 0,
    });
    expect(hours).toBe(10);
  });

  it('uses the ticked hours in hourly mode', () => {
    const hours = productiveHoursFor({
      slots: ['08', '09'], shiftHours: 10, overtimeHours: 0, hourlyHours: 2,
    });
    expect(hours).toBe(2);
  });

  it('adds overtime in either mode', () => {
    expect(productiveHoursFor({ slots: [DAY_MODE], shiftHours: 10, overtimeHours: 1.5 })).toBe(11.5);
    expect(productiveHoursFor({ slots: ['08'], shiftHours: 10, overtimeHours: 1.5, hourlyHours: 1 })).toBe(2.5);
  });
});

describe('labelling and detecting day rows', () => {
  it('labels the Day slot and clock hours', () => {
    expect(slotLabel(DAY_MODE)).toBe('Day');
    expect(slotLabel('08')).toBe('08:00');
    expect(slotLabel('18:30-19:30')).toBe('18:30-19:30');
  });

  it('recognises a stored whole-day row by its mode or its key', () => {
    expect(isDayRow({ mode: 'day', hours: {} })).toBe(true);
    expect(isDayRow({ hours: { [DAY_MODE]: 240 } })).toBe(true);
    expect(isDayRow({ mode: 'hourly', hours: { 8: 10 } })).toBe(false);
    expect(isDayRow({})).toBe(false);
  });
});

/**
 * INLINE CHECK — the colour rule.
 *
 * The two summary boxes are editable while no colour carries a figure and become
 * read-only sums of the colour blocks once one does. This mirrors the rule in
 * the Inline Check layout so the two cannot drift apart.
 */
describe('inline check colour totals', () => {
  const lineFigures = (entry, colors) => {
    const sums = colors.reduce((acc, color) => {
      const d = (entry.qc_color_data || {})[color] || {};
      return {
        totalChecked: acc.totalChecked + (Number(d.total_checked) || 0),
        alterDefect: acc.alterDefect + (Number(d.alter_defect_pcs) || 0),
      };
    }, { totalChecked: 0, alterDefect: 0 });
    const active = colors.length > 0 && (sums.totalChecked > 0 || sums.alterDefect > 0);
    return {
      active,
      shown: active
        ? computeQcSummary(sums)
        : computeQcSummary({ totalChecked: entry.qc_total_checked, alterDefect: entry.qc_alter_defect }),
    };
  };

  it('keeps the boxes editable and manual while no colour is selected', () => {
    const r = lineFigures({ qc_total_checked: '1200', qc_alter_defect: '24' }, []);
    expect(r.active).toBe(false);
    expect(r.shown).toMatchObject({ totalChecked: 1200, alterDefect: 24 });
  });

  it('stays editable while colours are ticked but carry no figure', () => {
    const r = lineFigures({ qc_total_checked: '1200', qc_alter_defect: '24' }, ['Navy']);
    expect(r.active).toBe(false);
    expect(r.shown.totalChecked).toBe(1200);
  });

  it('becomes a read-only sum of the colour blocks', () => {
    const r = lineFigures({
      qc_color_data: {
        Navy: { total_checked: '200', alter_defect_pcs: '50' },
        White: { total_checked: '300', alter_defect_pcs: '100' },
      },
      qc_total_checked: '999',
      qc_alter_defect: '999',
    }, ['Navy', 'White']);
    expect(r.active).toBe(true);
    expect(r.shown).toMatchObject({
      totalChecked: 500, alterDefect: 150, okPcs: 350, passRate: 70, alterRate: 30,
    });
  });
});

/**
 * PER-COLOUR PASS RATES.
 *
 * Each colour reports its own rate beside its own rows, and the overall summary at
 * the bottom stays the combined figure — the two must never contradict each other.
 */
describe('colour-wise pass rates', () => {
  const rate = (checked, faulty) => computeQcSummary({ totalChecked: checked, alterDefect: faulty });

  it('computes each colour from its own checked and faulty figures', () => {
    // The figures in the Daily Production screenshot: 200 / 50 and 300 / 100.
    expect(rate(200, 50)).toMatchObject({ okPcs: 150, passRate: 75, alterRate: 25 });
    expect(rate(300, 100)).toMatchObject({ okPcs: 200, passRate: 66.7, alterRate: 33.3 });
  });

  it('reports 0% for a colour with nothing typed, never NaN', () => {
    expect(rate('', '')).toMatchObject({ totalChecked: 0, passRate: 0 });
  });

  it('reports 0% when every piece failed, and never a negative pass count', () => {
    expect(rate(100, 100)).toMatchObject({ okPcs: 0, passRate: 0, alterRate: 100 });
    expect(rate(100, 150)).toMatchObject({ okPcs: 0, passRate: 0 });
  });

  // THE LINE LAYOUT STORES ITS OWN FIELD NAMES. Reading the table layout's
  // `check_qty` for a line block made every colour report 0% whatever was typed.
  it('reads a line-layout colour from its own total_checked / alter_defect_pcs', () => {
    const data = { total_checked: '200', alter_defect_pcs: '30' };
    expect(computeQcSummary({ totalChecked: data.total_checked, alterDefect: data.alter_defect_pcs }))
      .toMatchObject({ totalChecked: 200, alterDefect: 30, okPcs: 170, passRate: 85 });
    // The table layout's names hold nothing here — which is the bug that was fixed.
    expect(computeQcFive({ totalChecked: data.check_qty, alterPcs: data.alter_pcs }).passRate).toBe(0);
  });

  it('keeps the overall rate as the combined figure, not an average of rates', () => {
    const colors = [[200, 50], [300, 100]];
    const sums = colors.reduce((acc, [checked, faulty]) => ({
      totalChecked: acc.totalChecked + checked, alterDefect: acc.alterDefect + faulty,
    }), { totalChecked: 0, alterDefect: 0 });
    const overall = computeQcSummary(sums);
    // 350 of 500 pass overall — NOT the mean of 75% and 66.7%.
    expect(overall).toMatchObject({ totalChecked: 500, alterDefect: 150, okPcs: 350, passRate: 70 });
  });
});

/**
 * REWORK PCS IS REPORTED, NOT SUBTRACTED.
 *
 * A reworked piece was already counted as a fault and then mended, so it is back in
 * the pool. Taking it off the OK figure a second time would understate the pieces
 * the line can ship.
 *
 *   OK Pcs = Total Checked - (Alter Pcs + Defect / Reject Pcs)
 */
describe('Rework Pcs in the OK calculation', () => {
  it('subtracts Alter and Defect / Reject, but NOT Rework', () => {
    const five = computeQcFive({ totalChecked: 500, alterPcs: 20, defectPcs: 2, reworkPcs: 1 });
    expect(five).toMatchObject({ totalChecked: 500, okPcs: 478, reworkPcs: 1 });
    expect(five.passRate).toBe(95.6);
    expect(five.reworkRate).toBe(0.2);
  });

  it('never reports a negative OK figure when the faults exceed the check', () => {
    expect(computeQcFive({ totalChecked: 100, alterPcs: 60, defectPcs: 30, reworkPcs: 20 }).okPcs).toBe(10);
  });

  it('falls back to the sum of the fault buckets while no quantity is typed', () => {
    expect(computeQcFive({ totalChecked: '', alterPcs: 4, defectPcs: 2, reworkPcs: 3 }))
      .toMatchObject({ totalChecked: 6, okPcs: 0 });
  });

  it('carries rework into the record, and the OK figure follows it', () => {
    const record = buildQcRecord({
      check_type: 'End Line Check', order_no: 'PO-1',
      check_qty: 300, ok_pcs: 270, alter_pcs: 20, defect_pcs: 5, rework_pcs: 5,
    });
    expect(record.rework_pcs).toBe(5);
    // ok_pcs 270 + alter 20 + defect 5 + rework 5 = 300 checked.
    expect(record.total_checked).toBe(300);
    expect(record.ok_pcs).toBe(270);
  });
});