import React from 'react';
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import MultiSelectDropdown from '../MultiSelectDropdown';

/**
 * Typing in the "Add" box must survive one character.
 *
 * THE BUG. In the size-range / colour dialog, one letter in the custom-value box next
 * to the Add button dropped the caret, so the user had to click the box again for
 * every character. Three things caused it, and each has a guard below:
 *
 *   1. The typed text lived in MultiSelectDropdown. Every keystroke re-rendered the
 *      host page (on Order Input, the whole order form) before the next letter landed.
 *   2. The dialog's Escape/focus effect depended on functions re-created on every
 *      render, so it re-ran and called `panelRef.focus()` — moving focus out of the box.
 *   3. The inline dropdown's Add row was declared INSIDE the component, which makes it
 *      a new component type each render, so React unmounted and recreated its input.
 *
 * This suite reads the source for those shapes (a static render cannot type), and
 * renders the component to prove the structure still mounts.
 */
const SOURCE = readFileSync(new URL('../MultiSelectDropdown.jsx', import.meta.url), 'utf8');

const SIZES = ['XS', 'S', 'M', 'L', 'XL'];

describe('the size / colour picker keeps focus while typing', () => {
  it('still renders the closed control with its count badge', () => {
    const html = renderToStaticMarkup(
      <MultiSelectDropdown value="XS, S" onChange={() => { }} options={SIZES} ariaLabel="Sizes" />,
    );
    expect(html).toContain('msd-control');
    expect(html).toContain('XS');
    expect(html).toContain('msd-counter');
  });

  it('declares the inline Add row once, at module level — never inside a render', () => {
    // A component defined inside another component's body is a new type every render,
    // which is what destroyed the <input> and its caret after a single keystroke.
    expect(SOURCE).toMatch(/\nfunction ManualAddRow\(/);
    // The dropdown's own body must not define one: no `function <Capitalized>(`
    // between the exported component and the module-level Add row that follows it.
    // (Lower-case helpers and the nested `onDown` inside an effect are fine — a new
    // plain function is not a new component type.)
    const body = SOURCE.slice(
      SOURCE.indexOf('export default function MultiSelectDropdown'),
      SOURCE.indexOf('function ManualAddRow('),
    );
    expect(body.length).toBeGreaterThan(0);
    expect(body).not.toMatch(/\n\s*function [A-Z]\w*\(/);
  });

  it('keeps the custom-value text in local state, not in the host form', () => {
    // The dialog owns its draft; the parent is only told the finished value.
    expect(SOURCE).toMatch(/function ValueListModal\([\s\S]*?const \[draft, setDraft\] = useState\(''\)/);
    // Nothing outside a child component may receive an onChange that writes a draft
    // back into the picker's own props-driven state.
    expect(SOURCE).not.toMatch(/onDraftChange/);
  });

  it('does not re-run the dialog effect (and steal focus) on parent re-renders', () => {
    // The Escape/focus effect must be mount-only: an empty dependency array.
    expect(SOURCE).toMatch(/\}, \[\]\);/);
    // And its handlers must be memoised, so the effect's dependencies are stable.
    expect(SOURCE).toMatch(/const addManual = useCallback\(/);
    expect(SOURCE).toMatch(/const closeModal = useCallback\(/);
  });

  it('does not focus the dialog panel from anything but its own mount', () => {
    // `panelRef.current.focus()` appears exactly once — in the mount effect.
    const focusCalls = SOURCE.match(/panelRef\.current\?\.focus/g) || [];
    expect(focusCalls).toHaveLength(1);
  });
});
