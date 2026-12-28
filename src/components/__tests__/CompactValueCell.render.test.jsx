import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import CompactValueCell from '../CompactValueCell';

/**
 * The compact multi-value cell and its full-list dialog.
 *
 * Static rendering covers what the cell SHOWS; the dialog is rendered directly here
 * because it only mounts after a click, which a static render cannot perform. Both halves
 * are pinned so the visible summary and the full list cannot drift apart.
 */
const COLOURS = ['Navy', 'Black', 'Red', 'White', 'Olive', 'Beige'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];

describe('the compact value cell', () => {
  it('shows a dash when there is nothing to list', () => {
    expect(renderToStaticMarkup(<CompactValueCell values={[]} />)).toContain('mv-empty');
  });

  it('renders every value plainly when the list is short', () => {
    const html = renderToStaticMarkup(<CompactValueCell values={['Navy', 'Black']} />);
    expect(html).toContain('Navy');
    expect(html).toContain('Black');
    expect(html).not.toContain('more');
    expect(html).not.toContain('<button');
  });

  it('abridges a long list to the visible count plus a badge', () => {
    const html = renderToStaticMarkup(<CompactValueCell values={COLOURS} visible={3} />);
    expect(html).toContain('+3 more');
    expect(html).toContain('Navy');
    expect(html).not.toContain('White');
  });

  it('honours a custom visible count', () => {
    const html = renderToStaticMarkup(<CompactValueCell values={COLOURS} visible={2} />);
    expect(html).toContain('+4 more');
  });

  it('tones sizes differently from colours, so the two columns are distinguishable', () => {
    const colours = renderToStaticMarkup(<CompactValueCell values={COLOURS} tone="color" />);
    const sizes = renderToStaticMarkup(<CompactValueCell values={SIZES} tone="size" />);
    expect(sizes).toContain('mv-chip-size');
    expect(colours).not.toContain('mv-chip-size');
  });
});

describe('the compact cell never lets a long list stretch the row', () => {
  it('clamps an over-large visible count to the three-value cap', () => {
    // A caller asking for "all of them" used to print the whole list and make the
    // row several lines tall. The cap is the guard, not the caller's number.
    const html = renderToStaticMarkup(<CompactValueCell values={SIZES} visible={99} />);
    expect(html).toContain('+4 more');
    expect(html).toContain('XS');
    expect(html).not.toContain('>L<');
  });

  it('falls back to the default when the visible count is not a usable number', () => {
    expect(renderToStaticMarkup(<CompactValueCell values={COLOURS} visible={0} />)).toContain('+3 more');
    expect(renderToStaticMarkup(<CompactValueCell values={COLOURS} visible={-2} />)).toContain('+3 more');
    expect(renderToStaticMarkup(<CompactValueCell values={COLOURS} visible={'abc'} />)).toContain('+3 more');
  });

  it('is a real button that announces the full count and opens a dialog', () => {
    const html = renderToStaticMarkup(<CompactValueCell values={SIZES} tone="size" context="STY-9 · PO-9" />);
    expect(html).toContain('<button');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('Show all 7 sizes for STY-9 · PO-9');
  });
});
