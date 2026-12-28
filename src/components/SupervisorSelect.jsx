import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * The Supervisor field — a searchable dropdown fed from Manpower Management.
 *
 * WHAT IT OFFERS
 * --------------
 * Only people whose designation is "Supervisor" in the employee directory (see
 * `supervisorNames`). The list is re-derived whenever the directory changes, so a
 * supervisor added, re-graded or deactivated on the Manpower Management screen appears
 * here — or disappears — without a reload and without a second list to maintain.
 *
 * WHY NOT A NATIVE DATALIST
 * -------------------------
 * The brief asks for a box that FETCHES AND DISPLAYS the list when it is clicked. A
 * datalist cannot do that reliably — Safari and Firefox show nothing until typing, and
 * none of them let us say "nobody is graded Supervisor yet". This opens a real list on
 * focus/click, filters as the user types, and can state its own empty case.
 *
 * KEEPING A STORED VALUE
 * ----------------------
 * An order saved before a supervisor was deactivated still holds that person's name. The
 * value is shown as-is — the form must never silently rewrite an existing order — but the
 * option is marked so the reader knows the person is no longer in the active list.
 */

export default function SupervisorSelect({
  id,
  value = '',
  onChange,
  options = [],
  placeholder = 'Select Supervisor',
  emptyMessage = 'No employee is graded "Supervisor" in Manpower Management yet.',
  ariaLabel = 'Supervisor for this order',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  // A click anywhere else closes the list, so the box never sits open behind another
  // dialog. Registered only while open, so a closed field adds no listener.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const term = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!term) return options;
    return options.filter((name) => String(name).toLowerCase().includes(term));
  }, [options, term]);

  // A saved value that is no longer an active supervisor. It stays selectable so the
  // order is not quietly changed, but the list says so.
  const valueIsStale = Boolean(value) && options.length > 0
    && !options.some((name) => String(name).toLowerCase() === String(value).toLowerCase());

  function choose(name) {
    onChange?.(name);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  }

  function clear() {
    onChange?.('');
    setQuery('');
    setOpen(false);
    inputRef.current?.focus();
  }

  return (
    <div className={`sup-wrap${open ? ' is-open' : ''}`} ref={wrapRef}>
      <div className="sup-box">
        <span className="sup-icon" aria-hidden="true">👤</span>
        <input
          id={id}
          ref={inputRef}
          type="text"
          className="sup-input"
          // While the list is open the box is a SEARCH box, so typing filters rather than
          // overwriting the saved name. Once closed it shows the chosen name again.
          value={open ? query : (value || '')}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
            if (e.key === 'Enter' && open && matches.length === 1) { e.preventDefault(); choose(matches[0]); }
            if (e.key === 'Escape' && open) { e.preventDefault(); setQuery(''); setOpen(false); }
          }}
        />
        {value && !open && !disabled && (
          <button
            type="button"
            className="sup-clear"
            onClick={clear}
            aria-label="Clear the selected supervisor"
            title="Clear the selected supervisor"
          >
            ×
          </button>
        )}
        <span className="sup-caret" aria-hidden="true">▾</span>
      </div>

      {open && (
        <ul className="sup-list" role="listbox" aria-label="Supervisors">
          {options.length === 0 && (
            <li className="sup-empty" role="option" aria-selected="false" aria-disabled="true">
              {emptyMessage}
            </li>
          )}
          {options.length > 0 && matches.length === 0 && (
            <li className="sup-empty" role="option" aria-selected="false" aria-disabled="true">
              No supervisor matches “{query.trim()}”.
            </li>
          )}
          {matches.map((name) => {
            const selected = String(value).toLowerCase() === String(name).toLowerCase();
            return (
              <li key={name}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`sup-option${selected ? ' is-selected' : ''}`}
                  // `onMouseDown` is prevented so the input does not blur (and close the
                  // list) before the click lands on the option.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(name)}
                >
                  <span className="sup-option-name">{name}</span>
                  {selected && <span className="sup-check" aria-hidden="true">✓</span>}
                </button>
              </li>
            );
          })}
          {valueIsStale && !term && (
            <li className="sup-stale" aria-live="polite">
              {value} is no longer graded Supervisor in Manpower Management.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
