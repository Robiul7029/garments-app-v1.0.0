import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { splitValues, joinValues } from '../config/orderWorkflow';

/**
 * A searchable multi-select dropdown with checkboxes.
 *
 * The Colour and Size Range fields on Order Input both hold SEVERAL values chosen
 * from a known list, and both accept a value the list does not carry. A plain
 * text box makes a multi-value field easy to under-fill silently, and a native
 * `<select multiple>` is unusable on a factory tablet (ctrl-click to pick two).
 *
 * This control is the one shape that fits both:
 *   - a closed box that shows the first two values, then a "+N more" badge, so
 *     the box is a FIXED height however many values are chosen
 *   - a dropdown of CHECKBOXES so tapping toggles a value without losing the list
 *   - a counter badge beside the field, live with the number selected
 *   - a search box that filters as you type
 *   - a free-text row so a colour or size the list does not carry can still be
 *     added, which is what keeps the control from ever blocking a real order
 *
 * The VALUE it reports is always the stored string form ("Navy, Black"), so every
 * existing reader of `row.color` / `row.size_range` is unaffected.
 */
export default function MultiSelectDropdown({
  value = '',
  onChange,
  options = [],
  onAddOption,
  onDeleteOption,
  optionError = '',
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  addLabel = 'Add',
  id,
  ariaLabel,
  disabled = false,
  // How many chips the closed box shows before collapsing the rest into a
  // "+N more" badge. Fixed at 2 on Order Input, where the box must never wrap
  // to a second line: Colour and Size Range sit side by side in one grid row,
  // and a box that grew with the selection would break that row's height.
  maxVisibleTags = 2,
  // Styling hook so each field keeps its own tint (colour vs size).
  className = '',
  optionTone = '',
  // Titles for the full-list dialog. When `modalMode` is on, clicking the chips or the
  // "+N more" badge opens a modal listing EVERY selected value, with the same checkbox
  // list as the dropdown — so a long selection can be reviewed and edited in one place
  // instead of in a 34px-tall box that shows two chips.
  modalMode = false,
  modalTitle = 'Selected values',
  modalSubtitle = '',
}) {
  const [open, setOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [query, setQuery] = useState('');
  const boxRef = useRef(null);

  const selected = useMemo(() => splitValues(value), [value]);
  // The chips the closed box actually renders, and the remainder that collapses
  // into the overflow badge. Recomputed on every toggle, so unticking an option
  // in the menu updates the tags immediately without a re-render of anything
  // else. `hiddenCount` is never negative, so a single selection shows its own
  // chip alone and no badge.
  const visibleTags = useMemo(() => selected.slice(0, maxVisibleTags), [selected, maxVisibleTags]);
  const hiddenCount = Math.max(0, selected.length - maxVisibleTags);

  // The checkbox list is the standard options plus any selected value the list
  // does not carry, so a custom entry stays visible and removable rather than
  // disappearing the moment it is added.
  const allOptions = useMemo(() => {
    const known = new Set(options.map((o) => String(o).toLowerCase()));
    const extras = selected.filter((s) => !known.has(String(s).toLowerCase()));
    return [...options, ...extras];
  }, [options, selected]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((o) => String(o).toLowerCase().includes(q));
  }, [allOptions, query]);

  const has = (option) => selected.some((s) => String(s).toLowerCase() === String(option).toLowerCase());

  /** Toggles one value, keeping the stored string form. */
  function toggle(option) {
    if (disabled) return;
    onChange(has(option)
      ? joinValues(selected.filter((s) => String(s).toLowerCase() !== String(option).toLowerCase()))
      : joinValues([...selected, option]));
  }

  function remove(option) {
    if (disabled) return;
    onChange(joinValues(selected.filter((s) => String(s).toLowerCase() !== String(option).toLowerCase())));
  }

  /**
   * Commits whatever is typed — one value, or a comma/space separated list.
   *
   * A STABLE callback (`useCallback` over the latest props through a ref-free
   * closure is not possible here, so it is memoised on the values it reads) for a
   * reason that matters: it is handed to the dialog, whose Escape/focus effect
   * depends on it. A new function on every render re-ran that effect, which called
   * `panelRef.current.focus()` and pulled focus out of the "Add" box after a
   * single keystroke.
   */
  const addManual = useCallback((raw) => {
    const parts = splitValues(raw);
    if (parts.length === 0) return;
    parts.forEach((part) => onAddOption?.(part));
    onChange(joinValues([...selected, ...parts]));
    setQuery('');
  }, [onAddOption, onChange, selected]);

  // Close the dialog. Memoised because the dialog's Escape/focus effect depends
  // on it — see `addManual` above for why that effect must not re-run per render.
  const closeModal = useCallback(() => {
    setModalOpen(false);
    setQuery('');
  }, []);

  // Close on an outside press. `mousedown` so it runs before the page behind
  // can swallow the same gesture.
  useEffect(() => {
    if (!open) return undefined;
    function onDown(e) {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function onSearchKeyDown(e) {
    // Enter on the SEARCH box adds a custom value rather than submitting the
    // enclosing order form — one field must never save a half-built order. The
    // text comes from the event, not from component state, so a keystroke never
    // has to wait for a re-render to be read.
    if (e.key === 'Enter') {
      e.preventDefault();
      const typed = e.currentTarget.value;
      if (splitValues(typed).length > 0) {
        addManual(typed);
        e.currentTarget.value = '';
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className={`msd-wrap${disabled ? ' msd-disabled' : ''}${open ? ' msd-open-wrap' : ''} ${className}`.trim()} ref={boxRef}>
      {/* The closed control: a button so a click anywhere opens the list, with
          the chosen values shown as chips and the count as a badge beside it. */}
      <button
        type="button"
        id={id}
        className={`msd-control${open ? ' msd-open' : ''}`}
        onClick={() => {
          if (disabled) return;
          // The compact box opens the full-list MODAL when both are available, so the
          // click a reader makes on a chip leads to the complete list — the same gesture
          // as the Order List. The dropdown itself is still reachable from the modal.
          if (modalMode) { setModalOpen(true); return; }
          setOpen((o) => !o);
          setQuery('');
        }}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        {/* At most `maxVisibleTags` tags are shown; the rest collapse into the
            "+N more" badge. That is what keeps the box a FIXED height however
            many values an order carries — 2 colours and 12 colours occupy the
            same single line. */}
        <span className="msd-values">
          {selected.length === 0 && <span className="msd-placeholder">{placeholder}</span>}
          {visibleTags.map((item) => (
            <span className={`msd-chip ${optionTone}`.trim()} key={item}>
              <span className="msd-chip-label">{item}</span>
              {!disabled && (
                <span
                  className="msd-chip-remove"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${item}`}
                  onClick={(e) => { e.stopPropagation(); remove(item); }}
                >
                  ×
                </span>
              )}
            </span>
          ))}
          {hiddenCount > 0 && (
            <span
              className="msd-more"
              title={`${hiddenCount} more selected`}
            >{`+${hiddenCount} more`}</span>
          )}
        </span>
        <span className="msd-caret" aria-hidden="true">▾</span>
      </button>

      {/* The counter badge: the exact number selected, always visible next to
          the field so an under-filled order is obvious before it is saved. It
          reads `selected.length` directly, so the number moves the instant a
          checkbox is ticked or unticked in the menu. `aria-live` so the change
          is announced too, rather than being a purely visual cue. */}
      <span
        className={`msd-counter${selected.length > 0 ? ' msd-counter-on' : ''}`}
        title={`${selected.length} selected`}
        aria-live="polite"
      >
        {selected.length}
      </span>

      {open && (
        <div className="msd-menu">
          <input
            className="msd-search"
            value={query}
            placeholder={searchPlaceholder}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKeyDown}
            aria-label={`${ariaLabel} — search`}
          />

          <ul className="msd-list" role="listbox" aria-multiselectable="true">
            {filtered.length === 0 && <li className="msd-empty">No matches</li>}
            {filtered.map((option) => {
              const on = has(option);
              return (
                <li
                  key={option}
                  role="option"
                  aria-selected={on}
                  className={`msd-option${on ? ' msd-option-on' : ''} ${optionTone}`.trim()}
                  // Toggle on CLICK (not mousedown) and stop the event from
                  // reaching the enclosing control button. Toggling on mousedown
                  // re-rendered the row mid-gesture, so the browser delivered the
                  // follow-up click to the button underneath and snapped the menu
                  // shut after a single pick.
                  onClick={(e) => { e.stopPropagation(); toggle(option); }}
                >
                  <span className={`msd-checkbox${on ? ' msd-checkbox-on' : ''}`} aria-hidden="true">
                    {on ? '✓' : ''}
                  </span>
                  <span className="msd-option-label">{option}</span>
                </li>
              );
            })}
          </ul>

          {/* Manual entry, so a value the list does not carry can still be set. */}
          {!disabled && (
            <div className="msd-add">
              <ManualAddRow
                addLabel={addLabel}
                ariaLabel={`${ariaLabel} — add a custom value`}
                onAdd={addManual}
                onAddKeyDown={onSearchKeyDown}
              />
            </div>
          )}
        </div>
      )}

      {/* The full list. Every selected value is shown as a chip, and the same option list
          as the dropdown sits underneath it — tick to add, untick to remove — so a long
          colour list can be reviewed and edited in one place instead of through a 34px
          box that can only show two chips. */}
      {/* Portalled to <body>: the field is often inside a table (`.table-wrap`
          scrolls horizontally, and a scroll box is the containing block of fixed
          descendants), which would otherwise size this dialog to the TABLE rather
          than the window — the dimming sheet then let the row underneath show
          through the panel. Outside the scroll box, `position: fixed` is the
          viewport again. */}
      {modalOpen && createPortal((
        <ValueListModal
          title={modalTitle}
          subtitle={modalSubtitle}
          tone={optionTone}
          selected={selected}
          allOptions={allOptions}
          onToggle={toggle}
          onRemove={remove}
          disabled={disabled}
          searchPlaceholder={searchPlaceholder}
          addLabel={addLabel}
          onAddManual={addManual}
          options={options}
          onDeleteOption={onDeleteOption}
          optionError={optionError}
          onClose={closeModal}
        />
      ), document.body)}
    </div>
  );
}

/**
 * The "Add" row of the INLINE dropdown (search-filterable menu).
 *
 * Deliberately a MODULE-LEVEL function, not one declared inside MultiSelectDropdown's
 * body: a component defined during render is a NEW component type on every render, so
 * React unmounts the old one and mounts the new one — which destroys the <input> the
 * caret is in and loses focus after a single character. Defined once here, its identity
 * is stable and React merely re-renders it in place.
 *
 * Its own text is internal state for the same reason: typing must not round-trip
 * through the host page's state (the whole order form) before the next letter lands.
 */
function ManualAddRow({ addLabel, ariaLabel, onAdd, onAddKeyDown }) {
  const [draft, setDraft] = useState('');

  function commit() {
    if (splitValues(draft).length === 0) return;
    onAdd(draft);
    setDraft('');
  }

  return (
    <>
      <input
        className="msd-add-input"
        value={draft}
        placeholder={addLabel}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (onAddKeyDown) onAddKeyDown(e);
        }}
        aria-label={ariaLabel}
      />
      <button type="button" className="btn btn-outline btn-sm" onClick={commit}>
        Add
      </button>
    </>
  );
}

/**
 * The view-and-edit dialog.
 *
 * Rendered inside the field's own wrapper, so the outside-click handler above treats it
 * as part of the control and does not close it mid-edit. Escape closes it.
 */
function ValueListModal({
  title,
  subtitle,
  tone,
  selected,
  allOptions,
  onToggle,
  onRemove,
  disabled,
  searchPlaceholder,
  addLabel,
  onAddManual,
  options,
  onDeleteOption,
  optionError,
  onClose,
}) {
  const panelRef = useRef(null);
  const [query, setQuery] = useState('');
  // The custom value being typed lives HERE, inside the dialog, and nowhere else.
  //
  // It used to sit in MultiSelectDropdown. Every keystroke therefore re-rendered the
  // host page above this portal — on Order Input that is the whole order form — and
  // the box was recreated under the typing hand, losing the caret after one letter.
  // Keeping it local means typing here re-renders only this dialog, and the value is
  // handed to `onAddManual` on Enter / Add.
  const [draft, setDraft] = useState('');

  const addDraft = () => {
    if (splitValues(draft).length === 0) return;
    onAddManual(draft);
    setDraft('');
  };

  // Mount-only wiring. `onClose` is memoised by the parent, and NOTHING that changes
  // while the user types is a dependency — the effect used to re-run on every
  // parent render and call `panelRef.focus()`, which stole focus out of the Add box
  // after a single character.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); closeRef.current(); }
    };
    document.addEventListener('keydown', onKey);
    panelRef.current?.focus?.();
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const term = query.trim().toLowerCase();
  const filtered = term
    ? allOptions.filter((o) => String(o).toLowerCase().includes(term))
    : allOptions;
  const isSize = tone === 'msd-tone-size';
  const noun = isSize ? ['size', 'sizes'] : ['colour', 'colours'];

  return (
    <div className="modal-backdrop mv-modal-backdrop" onClick={onClose}>
      <div
        className="mv-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="msd-modal-title"
        ref={panelRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mv-modal-head">
          <div>
            <h3 id="msd-modal-title" className="mv-modal-title">{title}</h3>
            <p className="mv-modal-sub">
              {subtitle ? `${subtitle} · ` : ''}
              {selected.length} {selected.length === 1 ? noun[0] : noun[1]} selected
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {/* What is currently chosen — each chip removable, so the list can be trimmed
            without hunting for its checkbox below. */}
        {selected.length === 0 ? (
          <p className="mv-modal-note">Nothing selected yet. Tick the {noun[1]} below.</p>
        ) : (
          <div className="mv-modal-chips">
            {selected.map((item) => (
              <span key={item} className={`mv-chip${isSize ? ' mv-chip-size' : ''}`}>
                {item}
                {!disabled && (
                  <button
                    type="button"
                    className="mv-chip-x"
                    onClick={() => onRemove(item)}
                    aria-label={`Remove ${item}`}
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}

        {/* The picker. The same list as the dropdown, so the two never offer different
            things — this is the dropdown, enlarged. */}
        <input
          className="msd-search mv-modal-search"
          value={query}
          placeholder={searchPlaceholder}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={`${title} — search`}
        />

        <ul className="msd-list mv-modal-picker" role="listbox" aria-multiselectable="true">
          {filtered.length === 0 && <li className="msd-empty">No matches</li>}
          {filtered.map((option) => {
            const on = selected.some((s) => String(s).toLowerCase() === String(option).toLowerCase());
            const managed = options.some((item) => String(item).toLowerCase() === String(option).toLowerCase());
            return (
              <li
                key={option}
                role="option"
                aria-selected={on}
                className={`msd-option${on ? ' msd-option-on' : ''} ${tone}`.trim()}
                onClick={() => { if (!disabled) onToggle(option); }}
              >
                <span className={`msd-checkbox${on ? ' msd-checkbox-on' : ''}`} aria-hidden="true">
                  {on ? '✓' : ''}
                </span>
                <span className="msd-option-label">{option}</span>
                {!disabled && onDeleteOption && managed && (
                  <button
                    type="button"
                    className="msd-option-delete"
                    aria-label={`Delete ${option} from the colour list`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onDeleteOption(option);
                    }}
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        {!disabled && (
          <div className="msd-add">
            <input
              className="msd-add-input"
              value={draft}
              placeholder={addLabel}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); addDraft(); }
              }}
              aria-label={`${title} — add a custom value`}
            />
            <button type="button" className="btn btn-outline btn-sm" onClick={addDraft}>
              Add
            </button>
          </div>
        )}
        {optionError && <p className="msd-option-error" role="alert">{optionError}</p>}

        <footer className="mv-modal-foot">
          <span className="mv-modal-note">Changes apply to the order form as you tick.</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>Done</button>
        </footer>
      </div>
    </div>
  );
}
