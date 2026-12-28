import { describe, expect, it } from 'vitest';
import { colorTotals, colorHasFigures, colorFinishRate } from '../FinishingProductionPage';

/**
 * The colour blocks are the INPUT; every saved figure is their sum. These tests
 * pin that arithmetic, because the KPIs, the saved rows, the table and the report
 * all read it — a wrong sum would be wrong in four places at once.
 */
describe('finishing colour block arithmetic', () => {
  it('sums the six figures across every colour card', () => {
    const totals = colorTotals({
      Navy: { clean_finish: '480', iron_finish: '460', final_finish: '450', final_repair: '12', final_reject: '4', entry_rest: '20' },
      Black: { clean_finish: '200', iron_finish: '190', final_finish: '180', final_repair: '5', final_reject: '2', entry_rest: '10' },
    });
    expect(totals).toEqual({
      clean: 680, iron: 650, toper: 0, final: 630, repair: 17, reject: 6, rest: 30, packing: 0,
    });
  });

  it('ignores blank and non-numeric boxes rather than producing NaN', () => {
    expect(colorTotals({
      Navy: { clean_finish: '', iron_finish: 'abc', final_finish: '120', final_repair: '', final_reject: '', entry_rest: '' },
    })).toEqual({ clean: 0, iron: 0, toper: 0, final: 120, repair: 0, reject: 0, rest: 0, packing: 0 });
    expect(colorTotals({})).toEqual({ clean: 0, iron: 0, toper: 0, final: 0, repair: 0, reject: 0, rest: 0, packing: 0 });
  });

  it('treats a card with no figures as empty, so it never saves a phantom row', () => {
    expect(colorHasFigures({ clean_finish: '', iron_finish: '', final_finish: '', final_repair: '', final_reject: '', entry_rest: '' })).toBe(false);
    expect(colorHasFigures({ final_finish: '1' })).toBe(true);
  });

  it('reports the finish rate as final over clean, zero-safe', () => {
    expect(colorFinishRate({ clean_finish: '400', final_finish: '360' })).toBe(90);
    expect(colorFinishRate({ clean_finish: '0', final_finish: '50' })).toBe(0);
  });
});
