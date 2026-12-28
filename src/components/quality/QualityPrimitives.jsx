import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

/**
 * ART BUTIQUE GARMENTS ERP — Quality Management primitives.
 *
 * The small, reusable pieces the quality screens are assembled from: a KPI
 * card, a status pill, a searchable dropdown, a segmented control, an empty /
 * loading state, a draggable-free chart frame and a confirmation dialog that a
 * destructive action can never bypass.
 *
 * Every class is namespaced `qm-` and every colour resolves through a CSS
 * variable, so the module supports light and dark mode from the stylesheet
 * without a second copy of any rule.
 */

/** A KPI card: label, value, unit, an optional trend hint and a tone. */
export function KpiCard({ label, value, unit = '', icon = '', hint = '', tone = '', onClick, active = false }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`qm-kpi${tone ? ` qm-kpi-${tone}` : ''}${onClick ? ' qm-kpi-clickable' : ''}${active ? ' qm-kpi-active' : ''}`}
    >
      <div className="qm-kpi-head">
        {icon && <span className="qm-kpi-icon" aria-hidden="true">{icon}</span>}
        <span className="qm-kpi-label">{label}</span>
      </div>
      <div className="qm-kpi-value">
        <span className="qm-kpi-number">{value}</span>
        {unit && <span className="qm-kpi-unit">{unit}</span>}
      </div>
      {hint && <div className="qm-kpi-hint">{hint}</div>}
      <span className={`qm-kpi-rail qm-tone-${tone || 'neutral'}`} aria-hidden="true" />
    </Tag>
  );
}

/** A status pill. The TEXT carries the meaning; the colour only reinforces it. */
export function StatusPill({ label = '', tone = 'neutral', dot = false }) {
  const text = String(label || '').trim();
  if (!text) return <span className="qm-pill qm-pill-empty">—</span>;
  return (
    <span className={`qm-pill qm-pill-${tone}`}>
      {dot && <span className="qm-pill-dot" aria-hidden="true" />}
      {text}
    </span>
  );
}

/** A small coloured number, for a rate that has a good/bad band. */
export function Rate({ value, suffix = '%', tone = '' }) {
  return <span className={`qm-rate${tone ? ` qm-rate-${tone}` : ''}`}>{value}{suffix}</span>;
}

/** The tone of a percentage where HIGHER is better (FPY, pass rate). */
export function goodHighTone(value, { good = 95, warn = 90 } = {}) {
  const n = Number(value) || 0;
  if (n >= good) return 'good';
  if (n >= warn) return 'warning';
  return 'danger';
}

/** The tone of a percentage where LOWER is better (defect rate). */
export function goodLowTone(value, { good = 3, warn = 6 } = {}) {
  const n = Number(value) || 0;
  if (n <= good) return 'good';
  if (n <= warn) return 'warning';
  return 'danger';
}

/**
 * A searchable dropdown.
 *
 * Type to filter; ↑ / ↓ move the highlight, Enter picks it, Escape closes.
 * A value typed that is not in the list can be accepted with "Add", which is
 * how a new operation or a new inspector joins the list without a settings
 * screen. Deliberately a listbox rather than a <select>: the factory's style
 * numbers are long enough that a native select is unusable on a phone.
 */
export function SearchSelect({
  label, value = '', options = [], onChange, placeholder = 'Select…', allowAdd = false,
  addLabel = 'Add', id, disabled = false, hint = '', emptyMessage = '',
}) {
  const reactId = useId();
  const inputId = id || `qm-select-${reactId}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef(null);

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = (Array.isArray(options) ? options : [])
      .map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
      .filter((o) => o && o.value !== undefined);
    if (!needle) return rows;
    return rows.filter((o) => String(o.label ?? o.value).toLowerCase().includes(needle));
  }, [options, query]);

  const canAdd = allowAdd && query.trim() && !(Array.isArray(options) ? options : [])
    .some((o) => String(typeof o === 'string' ? o : o.value).toLowerCase() === query.trim().toLowerCase());

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function choose(next) {
    onChange?.(next);
    setOpen(false);
    setQuery('');
  }

  function onKeyDown(event) {
    if (!open && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((h) => Math.min(h + 1, list.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (canAdd && highlight >= list.length) choose(query.trim());
      else if (list[highlight]) choose(String(list[highlight].value));
    } else if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
    }
  }

  return (
    <div className={`qm-field${disabled ? ' qm-disabled' : ''}`} ref={wrapRef}>
      {label && <label className="qm-label" htmlFor={inputId}>{label}</label>}
      <div className="qm-select-control">
        <input
          id={inputId}
          className="qm-input"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={open ? query : value}
          placeholder={open ? (value || placeholder) : (value || placeholder)}
          onFocus={() => { setOpen(true); setHighlight(0); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setHighlight(0); }}
          onKeyDown={onKeyDown}
        />
        {value && !disabled && (
          <button
            type="button"
            className="qm-select-clear"
            aria-label="Clear selection"
            onClick={() => choose('')}
          >×</button>
        )}
        <span className="qm-select-chevron" aria-hidden="true">▾</span>
      </div>
      {open && (
        <ul className="qm-select-menu" role="listbox">
          {list.length === 0 && !canAdd && (
            <li className="qm-select-empty">
              {/* An empty SOURCE and an empty SEARCH are different problems, and
                  the user needs to be told which one they are looking at. */}
              {emptyMessage && (Array.isArray(options) ? options : []).length === 0
                ? emptyMessage
                : 'No match'}
            </li>
          )}
          {list.map((option, index) => (
            <li key={`${option.value}-${index}`} role="option" aria-selected={String(option.value) === String(value)}>
              <button
                type="button"
                className={`qm-select-option${index === highlight ? ' qm-select-option-active' : ''}`}
                onMouseEnter={() => setHighlight(index)}
                onClick={() => choose(String(option.value))}
              >
                <span>{option.label ?? option.value}</span>
                {option.hint && <span className="qm-select-hint">{option.hint}</span>}
              </button>
            </li>
          ))}
          {canAdd && (
            <li role="option" aria-selected={false}>
              <button
                type="button"
                className={`qm-select-option qm-select-add${highlight >= list.length ? ' qm-select-option-active' : ''}`}
                onClick={() => choose(query.trim())}
              >
                + {addLabel} “{query.trim()}”
              </button>
            </li>
          )}
        </ul>
      )}
      {hint && <span className="qm-hint">{hint}</span>}
    </div>
  );
}

/** A labelled text / number / date / select / textarea input. */
export function Field({ label, hint, error, children, span = 1, required = false }) {
  return (
    <div className={`qm-field qm-span-${span}`}>
      {label && <span className="qm-label">{label}{required && <span className="qm-req"> *</span>}</span>}
      {children}
      {error && <span className="qm-field-error" role="alert">{error}</span>}
      {!error && hint && <span className="qm-hint">{hint}</span>}
    </div>
  );
}

/** The plain inputs, so a form does not repeat the same className six times. */
export function TextInput({ error, className = '', ...props }) {
  return <input className={`qm-input${error ? ' qm-input-error' : ''}${className ? ` ${className}` : ''}`} {...props} />;
}

export function NumberInput({ error, ...props }) {
  return <input type="number" min="0" className={`qm-input qm-num${error ? ' qm-input-error' : ''}`} {...props} />;
}

export function TextArea({ error, ...props }) {
  return <textarea className={`qm-input qm-textarea${error ? ' qm-input-error' : ''}`} rows={3} {...props} />;
}

export function NativeSelect({ error, options = [], ...props }) {
  return (
    <select className={`qm-input${error ? ' qm-input-error' : ''}`} {...props}>
      {options.map((o) => {
        const value = typeof o === 'string' ? o : o.value;
        const label = typeof o === 'string' ? o : o.label;
        return <option key={value} value={value}>{label}</option>;
      })}
    </select>
  );
}

/** A segmented control — the module's tab bar and the metric switches. */
export function Segmented({ items = [], value, onChange, ariaLabel = 'View' }) {
  return (
    <div className="qm-segmented" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={item.key === value}
          className={`qm-segment${item.key === value ? ' qm-segment-active' : ''}`}
          onClick={() => onChange?.(item.key)}
        >
          {item.icon && <span aria-hidden="true">{item.icon}</span>} {item.label}
          {item.badge !== undefined && item.badge !== null && (
            <span className="qm-segment-badge">{item.badge}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** A panel with an optional title, subtitle and right-hand actions. */
export function Panel({ title, subtitle, actions, children, className = '', id }) {
  return (
    <section className={`qm-panel ${className}`} id={id}>
      {(title || actions) && (
        <header className="qm-panel-head">
          <div>
            {title && <h2 className="qm-panel-title">{title}</h2>}
            {subtitle && <p className="qm-panel-sub">{subtitle}</p>}
          </div>
          {actions && <div className="qm-panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** Empty state: says what is missing and what to do next. */
export function EmptyState({ icon = '📭', title = 'Nothing here yet', message, action }) {
  return (
    <div className="qm-state">
      <div className="qm-state-icon" aria-hidden="true">{icon}</div>
      <h3>{title}</h3>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

/** Loading state: a spinner and the label of what is loading. */
export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="qm-state" role="status" aria-live="polite">
      <div className="qm-spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

/** Error state: the message and the one action that helps. */
export function ErrorState({ message = 'Something went wrong.', onRetry }) {
  return (
    <div className="qm-state qm-state-error" role="alert">
      <div className="qm-state-icon" aria-hidden="true">⚠️</div>
      <h3>Could not load this</h3>
      <p>{message}</p>
      {onRetry && <button type="button" className="qm-btn qm-btn-outline" onClick={onRetry}>Try again</button>}
    </div>
  );
}

/** A transient notice after a save or a refusal. */
export function Notice({ kind = 'success', children, onDismiss }) {
  if (!children) return null;
  return (
    <div className={`qm-notice qm-notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span aria-hidden="true">{kind === 'success' ? '✅' : kind === 'error' ? '⛔' : 'ℹ️'}</span>
      <span className="qm-notice-text">{children}</span>
      {onDismiss && (
        <button type="button" className="qm-notice-close" onClick={onDismiss} aria-label="Dismiss">×</button>
      )}
    </div>
  );
}

/**
 * Confirmation dialog for a destructive action.
 * The action is only reached through an explicit click on the confirm button.
 */
export function ConfirmDialog({
  open, title = 'Are you sure?', message, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  danger = false, busy = false, onConfirm, onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onCancel?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);
  if (!open) return null;
  return (
    <div className="qm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="qm-confirm-title" onClick={onCancel}>
      <div className="qm-modal qm-modal-sm" onClick={(e) => e.stopPropagation()}>
        <h3 id="qm-confirm-title">{danger ? '⚠️ ' : ''}{title}</h3>
        {message && <p>{message}</p>}
        <div className="qm-modal-actions">
          <button type="button" className="qm-btn qm-btn-outline" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={`qm-btn ${danger ? 'qm-btn-danger' : 'qm-btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A wide dialog used by the inspection forms. */
export function Modal({ open, title, subtitle, onClose, children, footer, wide = false, closeOnEscape = true }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') onClose?.(); };
    if (closeOnEscape) document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      if (closeOnEscape) document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, closeOnEscape]);
  if (!open) return null;
  return (
    <div className="qm-modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className={`qm-modal${wide ? ' qm-modal-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <header className="qm-modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="qm-modal-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="qm-modal-body">{children}</div>
        {footer && <footer className="qm-modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/** A horizontal bar, for a share of a whole. `value` is a percentage. */
export function Bar({ value = 0, tone = 'accent', label, height = 8 }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="qm-bar-wrap" title={label}>
      <div className={`qm-bar qm-bar-${tone}`} style={{ width: `${pct}%`, height }} />
    </div>
  );
}

/** A sparkline drawn as SVG — no chart dependency, and it prints. */
export function Sparkline({ points = [], height = 40, tone = 'accent', ariaLabel = '' }) {
  if (!points.length) return <div className="qm-sparkline-empty" style={{ height }} />;
  const width = 240;
  const max = Math.max(...points, 1);
  const step = points.length > 1 ? width / (points.length - 1) : width;
  const coords = points.map((p, i) => `${(i * step).toFixed(1)},${(height - (p / max) * (height - 4) - 2).toFixed(1)}`);
  return (
    <svg className={`qm-sparkline qm-sparkline-${tone}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={ariaLabel}>
      <polyline fill="none" strokeWidth="2" points={coords.join(' ')} />
    </svg>
  );
}

/** A safe `window.confirm` replacement that works in a render test. */
export function useConfirm() {
  const [pending, setPending] = useState(null);
  return {
    pending,
    ask: (config) => setPending(config),
    cancel: () => setPending(null),
    dialog: (props = {}) => (
      <ConfirmDialog
        open={Boolean(pending)}
        title={pending?.title}
        message={pending?.message}
        confirmLabel={pending?.confirmLabel}
        danger={pending?.danger}
        onCancel={() => setPending(null)}
        onConfirm={() => { const run = pending?.onConfirm; setPending(null); run?.(); }}
        {...props}
      />
    ),
  };
}
/**
 * A multi-select dropdown.
 *
 * The same searchable list as `SearchSelect`, but a pick ADDS a chip instead of
 * replacing the value — which is what an inspection needs when one check covers
 * several operations (a line running three operations at once produces a defect
 * at more than one of them).
 *
 * The value is an ARRAY of strings. The stored record keeps it as the
 * comma-separated string every existing reader prints (see `joinList` in
 * config/hourlyEntryMode), so widening the INPUT does not widen the column.
 */
export function MultiSelect({
  label, value = [], options = [], onChange, placeholder = 'Select…', id, disabled = false, hint = '',
  emptyMessage = '',
}) {
  const reactId = useId();
  const inputId = id || `qm-multi-${reactId}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef(null);

  const selected = Array.isArray(value) ? value : (value ? [String(value)] : []);
  const selectedKeys = new Set(selected.map((v) => String(v).toLowerCase()));

  const list = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (Array.isArray(options) ? options : [])
      .map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
      .filter((o) => o && o.value !== undefined)
      .filter((o) => !needle || String(o.label ?? o.value).toLowerCase().includes(needle));
  }, [options, query]);

  const canAdd = query.trim() && !(Array.isArray(options) ? options : [])
    .some((o) => String(typeof o === 'string' ? o : o.value).toLowerCase() === query.trim().toLowerCase());

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function toggle(next) {
    const clean = String(next || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const without = selected.filter((v) => String(v).toLowerCase() !== key);
    onChange?.(selectedKeys.has(key) ? without : [...selected, clean]);
  }

  function onKeyDown(event) {
    if (!open && (event.key === 'ArrowDown' || event.key === 'Enter')) {
      setOpen(true);
      return;
    }
    if (!open) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((h) => Math.min(h + 1, list.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (canAdd && highlight >= list.length) toggle(query.trim());
      else if (list[highlight]) toggle(String(list[highlight].value));
    } else if (event.key === 'Escape') {
      setOpen(false);
      setQuery('');
    } else if (event.key === 'Backspace' && !query && selected.length > 0) {
      onChange?.(selected.slice(0, -1));
    }
  }

  return (
    <div className={`qm-field${disabled ? ' qm-disabled' : ''}`} ref={wrapRef}>
      {label && <label className="qm-label" htmlFor={inputId}>{label}</label>}
      <div className="qm-select-control">
        <input
          id={inputId}
          className="qm-input"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={query}
          placeholder={selected.length === 0 ? placeholder : 'Add another…'}
          onFocus={() => { setOpen(true); setHighlight(0); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setHighlight(0); }}
          onKeyDown={onKeyDown}
        />
        <span className="qm-select-chevron" aria-hidden="true">▾</span>
      </div>
      {selected.length > 0 && (
        <div className="qm-chip-row">
          {selected.map((item) => (
            <span className="qm-chip" key={item}>
              {item}
              <button
                type="button"
                className="qm-chip-remove"
                aria-label={`Remove ${item}`}
                onClick={() => toggle(item)}
                disabled={disabled}
              >×</button>
            </span>
          ))}
        </div>
      )}
      {open && (
        <ul className="qm-select-menu" role="listbox" aria-multiselectable="true">
          {list.length === 0 && !canAdd && (
            <li className="qm-select-empty">
              {emptyMessage && (Array.isArray(options) ? options : []).length === 0
                ? emptyMessage
                : 'No match'}
            </li>
          )}
          {list.map((option, index) => {
            const isOn = selectedKeys.has(String(option.value).toLowerCase());
            return (
              <li key={`${option.value}-${index}`} role="option" aria-selected={isOn}>
                <button
                  type="button"
                  className={`qm-select-option${index === highlight ? ' qm-select-option-active' : ''}${isOn ? ' qm-select-option-on' : ''}`}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => toggle(String(option.value))}
                >
                  <span>{isOn ? '✓ ' : ''}{option.label ?? option.value}</span>
                  {option.hint && <span className="qm-select-hint">{option.hint}</span>}
                </button>
              </li>
            );
          })}
          {canAdd && (
            <li role="option" aria-selected={false}>
              <button
                type="button"
                className={`qm-select-option qm-select-add${highlight >= list.length ? ' qm-select-option-active' : ''}`}
                onClick={() => { toggle(query.trim()); setQuery(''); }}
              >
                + Add “{query.trim()}”
              </button>
            </li>
          )}
        </ul>
      )}
      {hint && <span className="qm-hint">{hint}</span>}
    </div>
  );
}
