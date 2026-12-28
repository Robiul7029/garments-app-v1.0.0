import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * Compact multi-value cell — colours and size ranges in a table row.
 *
 * A finished order can carry a dozen colours and a dozen sizes. Printing every one as a
 * chip makes the row tall and unreadable, and makes two orders impossible to compare by
 * eye because neither fits on a line. So the cell shows the first few as chips and a
 * "+N more" badge for the rest, and the full list is one click away in a dialog.
 *
 * WHAT IS SHOWN, AND WHY
 * ----------------------
 * `visible` chips, then the remainder as a single count badge. Nothing is hidden silently:
 * the badge says exactly how many are not shown, so the reader always knows the row is
 * abridged and by how much. A value that fits in `visible` items renders plainly with no
 * badge and no click target — a two-colour order should not look like it is hiding
 * something.
 *
 * ACCESSIBILITY
 * -------------
 * The whole cell is a real <button>, not a clickable <span>, so it is reachable by
 * keyboard and announced as an action. Its label spells out what opens, and the dialog
 * takes focus when it opens and returns focus to the cell when it closes.
 *
 * PORTALED TO <body>
 * ------------------
 * The cell lives in a table inside `.table-wrap`, which scrolls horizontally.
 * A scrolling box becomes the containing block of every `position: fixed`
 * descendant, so a dialog rendered in place was sized to the TABLE rather than
 * the window: its dimming sheet covered the rows (letting the colour/size chips
 * show through the panel) and the panel itself was clipped to that box. The
 * dialog is therefore rendered through a portal, outside the scroll box, where
 * `position: fixed` means the viewport again.
 */

/**
 * How many values are shown before the rest go behind the "+N more" badge.
 *
 * Three is the cap: two reads as a pair that happens to fit, while three fills the
 * cell before the badge takes over, so the row height stops growing with the size
 * range. MAX_VISIBLE bounds a caller's `visible` so a table can never ask for the
 * full list and get the tall row back.
 */
export const DEFAULT_VISIBLE = 3;
const MAX_VISIBLE = 3;

/** Opening for the dialog's accessible name; the noun differs per column. */
const NOUN = {
  color: { one: 'colour', many: 'colours', title: 'Colours' },
  size: { one: 'size', many: 'sizes', title: 'Size Range' },
};

export default function CompactValueCell({
  values = [],
  tone = 'color',
  visible = 3,
  // Name of the order this list belongs to, so the dialog says which order it is for.
  context = '',
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);

  // Normalised to ONE cap, whatever the caller passes: a stray `visible` of 0, a
  // negative number or a non-number would otherwise slice the list to nothing (or
  // print every value), which is exactly the tall, broken row this control exists
  // to prevent. Anything outside 1..MAX_VISIBLE falls back to the default.
  const requested = Number(visible);
  const cap = Number.isFinite(requested) && requested >= 1
    ? Math.min(MAX_VISIBLE, Math.trunc(requested))
    : DEFAULT_VISIBLE;

  const list = (Array.isArray(values) ? values : []).filter((v) => String(v ?? '').trim() !== '');
  const noun = NOUN[tone] || NOUN.color;
  const shown = list.slice(0, cap);
  const rest = list.length - shown.length;
  const chipTone = tone === 'size' ? ' mv-chip-size' : '';

  // A single value (or nothing) is not worth a dialog: it renders as before, so orders
  // saved before this feature look exactly as they always did.
  if (list.length === 0) return <span className="mv-empty">—</span>;
  if (list.length <= cap) {
    return (
      <span className="mv-cell">
        {list.map((value) => (
          <span key={value} className={`mv-chip${chipTone}`}>{value}</span>
        ))}
      </span>
    );
  }

  function close() {
    setOpen(false);
    // Focus goes back to the cell that opened the dialog, not to the top of the page.
    window.setTimeout(() => triggerRef.current?.focus?.(), 0);
  }

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="mv-compact"
        onClick={(event) => {
          // The cell sits inside a row that may itself be clickable; opening the list
          // must not also trigger the row's own action.
          event.stopPropagation();
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-label={`Show all ${list.length} ${list.length === 1 ? noun.one : noun.many}${context ? ` for ${context}` : ''}`}
        title={`Show all ${list.length} ${noun.many}`}
      >
        {shown.map((value) => (
          <span key={value} className={`mv-chip${chipTone}`}>{value}</span>
        ))}
        <span className="mv-more" aria-hidden="true">+{rest} more</span>
      </button>

      {open && createPortal(
        <ValueListModal
          title={noun.title}
          tone={tone}
          values={list}
          context={context}
          onClose={close}
        />,
        document.body,
      )}
    </>
  );
}

/**
 * The list dialog.
 *
 * Sizes are shown in a grid of tiles, colours as chips in a wrap — the shape each is
 * actually read in (a size runs as a short label, a colour as a swatch name). Escape and
 * a click on the backdrop both close it, and the panel stops that click from reaching the
 * backdrop so a drag that ends outside does not dismiss it by accident.
 */
function ValueListModal({ title, tone, values, context, onClose }) {
  const panelRef = useRef(null);

  // Escape closes, and focus moves into the dialog so a keyboard user is not left behind
  // on the table underneath.
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    panelRef.current?.focus?.();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isSize = tone === 'size';

  return (
    <div className="modal-backdrop mv-modal-backdrop" onClick={onClose}>
      <div
        className="mv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mv-modal-title"
        ref={panelRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mv-modal-head">
          <div>
            <h3 id="mv-modal-title" className="mv-modal-title">{title}</h3>
            <p className="mv-modal-sub">
              {context ? `${context} · ` : ''}
              {values.length} {isSize ? (values.length === 1 ? 'size' : 'sizes') : (values.length === 1 ? 'colour' : 'colours')}
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {isSize ? (
          <div className="mv-modal-sizes">
            {values.map((value) => (
              <span key={value} className="mv-size-tile">{value}</span>
            ))}
          </div>
        ) : (
          <div className="mv-modal-chips">
            {values.map((value) => (
              <span key={value} className="mv-chip">{value}</span>
            ))}
          </div>
        )}

        <footer className="mv-modal-foot">
          <span className="mv-modal-note">Full list for this order.</span>
          <button type="button" className="btn btn-outline" onClick={onClose}>Close</button>
        </footer>
      </div>
    </div>
  );
}
