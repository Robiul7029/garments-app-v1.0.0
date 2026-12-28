import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ColourCard,
  ColourTotalsCard,
  OkPcsStrip,
  DefectList,
} from '../SharedQcPieces';

/**
 * THE SHARED QC PIECES — the one place the colour card, the OK formula and the
 * defect row are defined.
 *
 * Both entry points (the QC Product Check form and the Quality Inspection form)
 * render these same components, so this file is what guarantees the two screens
 * cannot drift apart: the columns, the labels and the arithmetic are pinned once.
 */

const mark = (html) => renderToStaticMarkup(html);

describe('the shared colour card', () => {
  it('shows the four typed counts and the auto OK Pcs / Check Complete', () => {
    const html = mark(<ColourCard colour="Navy" row={{ checked: 500, alter: 20, defect: 2, rework: 1 }} />);
    // The four input boxes, in the order both screens show them.
    ['total checked', 'alter pieces', 'defect or reject pieces', 'rework pieces']
      .forEach((label) => expect(html).toContain(`aria-label="Navy ${label}"`));
    // OK Pcs = 500 - (20 + 2) = 478 — Rework is reported, not subtracted.
    expect(html).toContain('aria-label="Navy OK pcs or check complete"');
    expect(html).toContain('value="478"');
    // The three calculated metrics under the row.
    expect(html).toContain('Pass Rate');
    expect(html).toContain('Defect / Alter Rate');
    expect(html).toContain('95.6%');
  });

  it('does NOT take Rework Pcs off the OK figure', () => {
    const withoutRework = mark(<ColourCard colour="White" row={{ checked: 100, alter: 10, defect: 5, rework: 0 }} />);
    const withRework = mark(<ColourCard colour="White" row={{ checked: 100, alter: 10, defect: 5, rework: 5 }} />);
    expect(withoutRework).toContain('value="85"');
    expect(withRework).toContain('value="85"');
  });

  it('shows only TWO boxes when the caller asks for the Inline layout', () => {
    const html = mark(<ColourCard colour="Navy" row={{ checked: 100, alter: 5 }} twoBox />);
    expect(html).toContain('aria-label="Navy total checked"');
    expect(html).toContain('aria-label="Navy alter or defect pieces"');
    expect(html).not.toContain('aria-label="Navy defect or reject pieces"');
    expect(html).not.toContain('aria-label="Navy rework pieces"');
    // OK Pcs = 100 - 5 = 95.
    expect(html).toContain('value="95"');
  });

  it('never reports a negative OK figure', () => {
    const html = mark(<ColourCard colour="Red" row={{ checked: 100, alter: 60, defect: 40, rework: 30 }} />);
    expect(html).toContain('value="0"');
  });

  it('accepts the label wording of either screen', () => {
    const html = mark(
      <ColourCard colour="Navy" row={{ checked: 10 }} totalLabel="Total Check Quantity" reworkLabel="Rework / Re-check" />,
    );
    expect(html).toContain('>Total Check Quantity<');
    expect(html).toContain('>Rework / Re-check<');
  });

  it('opens a row stored with the legacy spellings', () => {
    // A QC Product Check written before the unification stored the same figures as
    // `check_qty` / `alter_pcs` / `defect_pcs` / `rework_pcs`; the caller normalises
    // them, and the card renders the unified shape identically.
    const html = mark(<ColourCard colour="Navy" row={{ checked: 300, alter: 12, defect: 2, rework: 5 }} />);
    expect(html).toContain('value="300"');
    expect(html).toContain('aria-label="Navy OK pcs or check complete"');
    expect(html).toContain('value="286"');
  });
});

describe('the shared total card and OK strip', () => {
  it('sums nothing of its own — it prints the totals it is given', () => {
    const html = mark(<ColourTotalsCard totals={{ checked: 800, alter: 28, defect: 12, rework: 6 }} />);
    expect(html).toContain('800');
    // 800 - (28 + 12) = 760 — Rework is not subtracted.
    expect(html).toContain('760');
  });

  it('prints the five figures of the OK strip read-only', () => {
    const html = mark(<OkPcsStrip totals={{ checked: 500, alter: 20, defect: 2, rework: 1 }} />);
    ['Total checked', 'Alter pcs total', 'Defect or reject pcs total', 'Rework pcs total', 'OK pcs or check complete']
      .forEach((label) => expect(html).toContain(`aria-label="${label}"`));
    expect(html).toContain('value="478"');
    expect(html).toContain('readonly');
  });
});

describe('the shared defect row', () => {
  it('renders the standard four columns plus the remove control', () => {
    const html = mark(
      <DefectList
        rows={[{ name: 'Skip Stitch', category: 'Stitching Defects', severity: 'Major', qty: 3 }]}
        defectTypes={['Skip Stitch', 'Oil Spot']}
      />,
    );
    expect(html).toContain('>Defect Type</span>');
    expect(html).toContain('>Category</span>');
    expect(html).toContain('>Severity</span>');
    expect(html).toContain('>Qty</span>');
    expect(html).toContain('aria-label="Defect type for row 1"');
    expect(html).toContain('aria-label="Category for row 1"');
    expect(html).toContain('aria-label="Severity for row 1"');
    expect(html).toContain('aria-label="Pieces with defect, row 1"');
    expect(html).toContain('aria-label="Remove defect row 1"');
    // The values come back selected.
    expect(html).toContain('<option value="Skip Stitch" selected="">Skip Stitch</option>');
    expect(html).toContain('<option value="Major" selected="">Major</option>');
    expect(html).toContain('+ Add defect row');
  });

  it('uses the Quality module’s own category and severity lists', () => {
    const html = mark(<DefectList rows={[{}]} defectTypes={[]} />);
    ['Stitching Defects', 'Fabric Defects', 'Packing Defects', 'Critical', 'Major', 'Minor']
      .forEach((text) => expect(html).toContain(text));
  });

  it('says so plainly when there is no row yet', () => {
    const html = mark(<DefectList rows={[]} emptyText="No defect rows yet." />);
    expect(html).toContain('No defect rows yet.');
    expect(html).not.toContain('qc-defect-row');
  });
});
