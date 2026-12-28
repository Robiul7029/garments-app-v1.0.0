import React from 'react';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataContext } from '../../context/DataContext';
import OrderListTable, { STICKY_WIDTHS } from '../OrderListTable';

/**
 * The Order List month filter.
 *
 * It used to offer only the months that already had orders behind them, which
 * means an empty March was indistinguishable from a March the user failed to
 * look at. It now offers the full calendar — all twelve months — with "All
 * Months" as the default selection, so the whole order book is one option away.
 */
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function render(rows) {
  const data = {
    getData: (key) => (key === 'order-model' ? rows : []),
    addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { }, setRaw: () => { },
  };
  return renderToStaticMarkup(
    <DataContext.Provider value={data}>
      <OrderListTable />
    </DataContext.Provider>,
  );
}

const ORDER = {
  id: 1, style: 'STY-1', order_no: 'PO-1', buyer: 'H&M', item: 'Tee',
  qty: 100, color: 'Navy', size_range: 'M', order_date: '2026-03-15',
};

describe('the order list month filter', () => {
  it('adds a leading No. column with sequential numbers for visible rows', () => {
    const html = render([ORDER, { ...ORDER, id: 2, style: 'STY-2', order_no: 'PO-2' }]);
    // `No.` is a FROZEN column (see the sticky suite below), so it carries its dock
    // class — but it is still the first column, immediately followed by Buyer.
    expect(html).toMatch(/<th class="oi-sticky-col oi-sticky-1">No\.<\/th><th>Buyer<\/th>/);
    const tbody = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    const serials = [...tbody.matchAll(/<tr><td class="oi-sticky-col oi-sticky-1">(\d+)<\/td>/g)].map((match) => match[1]);
    expect(serials).toEqual(['1', '2']);
  });

  it('freezes No., Style No and Model Name progressively without reordering columns', () => {
    const html = render([ORDER]);
    const head = html.match(/<thead>([\s\S]*?)<\/thead>/)[1];
    const labels = [...head.matchAll(/<th[^>]*>(.*?)<\/th>/g)].map((m) => m[1]);
    // The ORIGINAL sequence is untouched…
    expect(labels.slice(0, 7)).toEqual([
      'No.', 'Buyer', 'Order No', 'PO Number', 'Style No', 'Model Number', 'Model Name',
    ]);
    // …and exactly those three are the frozen ones, in docking order.
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-1">No\./);
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-2">Style No/);
    expect(head).toMatch(/<th class="oi-sticky-col oi-sticky-3">Model Name/);
    expect((head.match(/oi-sticky-col/g) || []).length).toBe(3);

    // Real rows freeze the same three cells, No. keep its serial number.
    const body = html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    expect(body).toMatch(/<td class="oi-sticky-col oi-sticky-1">1<\/td>/);
    expect(body).toContain('oi-sticky-2');
    expect(body).toContain('oi-sticky-3');

    // The widths in the DOM and in the stylesheet agree, which is what makes the
    // cumulative `left` offsets land the columns edge to edge.
    const css = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.oi-table \.oi-sticky-1 \{ left: 0; min-width: 56px/);
    expect(css).toMatch(/\.oi-table \.oi-sticky-2 \{ left: 56px; min-width: 130px/);
    expect(css).toMatch(/\.oi-table \.oi-sticky-3 \{[^}]*left: 186px/);
    expect(STICKY_WIDTHS.no + STICKY_WIDTHS.style).toBe(186);

    // Solid fills and the header/body layering: 30 over 20 over 0.
    expect(css).toMatch(/\.oi-table thead \.oi-sticky-col \{[^}]*z-index: 30[^}]*background: #11161d/);
    expect(css).toMatch(/\.oi-table tbody \.oi-sticky-col \{[^}]*z-index: 20[^}]*background: #11161d/);
    expect(css).toMatch(/\.table-wrap tbody td, \.oi-table tbody td, \.dp-table tbody td \{ position: relative; z-index: 0; \}/);
    expect(html).toContain('<col style="width:56px"/>');

    // THE HEADER FREEZES WITH THE BODY: `th` gets its own `position: sticky` plus the
    // SAME cumulative `left` offsets, and it must outrank the shared header rule so a
    // horizontally scrolled header cannot slide away or be hidden behind the body.
    expect(css).toMatch(/\.oi-table thead th\.oi-sticky-col \{[^}]*position: sticky;[^}]*top: 0;[^}]*z-index: 30/);
    expect(css).toMatch(/\.oi-table thead th\.oi-sticky-1 \{ left: 0; \}/);
    expect(css).toMatch(/\.oi-table thead th\.oi-sticky-2 \{ left: 56px; \}/);
    expect(css).toMatch(/\.oi-table thead th\.oi-sticky-3 \{ left: 186px; \}/);
    // The scroll box scrolls both ways and is never clipped by an `overflow: hidden`.
    expect(css).toMatch(/\.oi-current \.table-wrap \{[^}]*overflow-x: auto;[^}]*overflow-y: auto;/);
  });

  it('offers all twelve calendar months', () => {
    const html = render([ORDER]);
    MONTHS.forEach((m) => expect(html).toContain(`>${m}</option>`));
  });

  it('defaults to "All Months"', () => {
    const html = render([ORDER]);
    expect(html).toContain('>All Months</option>');
    // The default option is the one marked selected in the markup.
    expect(html).toMatch(/<option[^>]*value="all"[^>]*selected/);
  });

  it('keeps older orders visible when no month filter is applied', () => {
    const oldOrder = { ...ORDER, id: 2, style: 'STY-OLD', order_date: '2020-03-15' };
    expect(render([ORDER, oldOrder])).toContain('STY-OLD');
  });

  it('still offers every month when there are no orders at all', () => {
    const html = render([]);
    MONTHS.forEach((m) => expect(html).toContain(`>${m}</option>`));
  });
});

/**
 * Compact Colour and Size Range columns.
 *
 * A finished order can carry a dozen colours and a dozen sizes. Rendering every one as a
 * chip made the row several lines tall, so two orders could not be compared by eye. The
 * cell now shows the first three and a "+N more" badge, which opens the full list.
 *
 * Nothing may be hidden silently: the badge states the exact remainder, and an order that
 * fits in three values is left exactly as it was (no badge, no click target).
 */
describe('the compact colour and size columns', () => {
  const MANY = {
    ...ORDER,
    id: 2,
    style: 'STY-9',
    order_no: 'PO-9',
    color: 'Navy, Black, Red, White, Olive, Beige',
    size_range: 'XS, S, M, L, XL, XXL, 3XL',
  };

  it('shows the first three values and a "+N more" badge', () => {
    const html = render([MANY]);
    expect(html).toContain('Navy');
    expect(html).toContain('Black');
    expect(html).toContain('Red');
    // Six colours: three shown, three behind the badge.
    expect(html).toContain('+3 more');
  });

  it('hides the remaining values until the list is opened', () => {
    const html = render([MANY]);
    // The fourth colour and beyond are not in the closed cell's markup.
    expect(html).not.toContain('>White<');
    expect(html).not.toContain('>Olive<');
    expect(html).not.toContain('>Beige<');
  });

  it('counts sizes independently of colours', () => {
    const html = render([MANY]);
    // Seven sizes: three shown, four behind the badge.
    expect(html).toContain('+4 more');
  });

  it('makes the cell a button that opens a dialog', () => {
    const html = render([MANY]);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('class="mv-compact"');
    // The accessible name says what will open, and for which order.
    expect(html).toContain('Show all 6 colours for STY-9 · PO-9');
    expect(html).toContain('Show all 7 sizes for STY-9 · PO-9');
  });

  it('leaves a short order unchanged — no badge, no button', () => {
    const short = { ...ORDER, id: 3, color: 'Navy, Black', size_range: 'M, L' };
    const html = render([short]);
    expect(html).not.toContain('more</span>');
    expect(html).not.toContain('mv-compact');
    expect(html).toContain('Navy');
    expect(html).toContain('Black');
  });

  it('keeps every label in English', () => {
    const html = render([MANY]);
    expect(/[\u0980-\u09FF]/.test(html)).toBe(false);
    expect(html).toContain('+3 more');
  });
});
