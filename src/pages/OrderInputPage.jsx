import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { usePermissions } from '../context/PermissionContext';
import { MODULE } from '../config/erpRoles';
import {
  COLLECTIONS, ORDER_FIELDS, ORDER_FORM_GROUPS, ORDER_REQUIRED_FIELDS,
  variantsOf, splitValues, orderValue, colorsOf, sizesOf,
} from '../config/orderWorkflow';
import ColorTagInput from '../components/ColorTagInput';
import SizeRangeInput from '../components/SizeRangeInput';
import SupervisorSelect from '../components/SupervisorSelect';
import { DIRECTORY_COLLECTION, supervisorNames } from '../config/employeeDirectory';
// The widths and sticky classes of the frozen columns (`No.`, `Style No`, `Model Name`).
// Shared with the Order List tab so both order tables dock identically.
import { STICKY_WIDTHS, stickyClassFor } from '../components/OrderListTable';
import { ConfirmDialog } from '../components/erp/Primitives';
import CompactValueCell, { DEFAULT_VISIBLE } from '../components/CompactValueCell';

// How many chips the board's Colour and Size Range cells show before the rest are
// folded into the "+N more" badge — the same cap the Order List tab uses.
const VISIBLE_MULTI_VALUES = DEFAULT_VISIBLE;

/** The columns the order board below the form shows, in order. */
const BOARD_COLUMNS = [
  { name: 'style', label: 'Style No' },
  { name: 'order_no', label: 'Order No' },
  { name: 'po_no', label: 'PO Number' },
  { name: 'buyer', label: 'Buyer' },
  { name: 'model_no', label: 'Model Number' },
  { name: 'model_name', label: 'Model Name' },
  { name: 'work_type', label: 'Work Type / Product Description' },
  { name: 'product_type', label: 'Pants Type / Product Category' },
  { name: 'item', label: 'Product / Item' },
  { name: 'qty', label: 'PO Qty', type: 'number' },
  { name: 'color', label: 'Color', type: 'color-tags' },
  { name: 'size_range', label: 'Size Range', type: 'size-multi' },
  // Saved with the order, so it is shown here too — otherwise a value the user
  // picked is invisible on the very board that lists the order.
  { name: 'wash_type', label: 'Wash / Non-Wash' },
  { name: 'order_date', label: 'Order Date' },
  { name: 'ship_date', label: 'Delivery Date' },
];

function compareRecentOrders(left, right) {
  const leftDate = String(left.order_date || left.start_date || '').slice(0, 10);
  const rightDate = String(right.order_date || right.start_date || '').slice(0, 10);
  const byOrderDate = rightDate.localeCompare(leftDate);
  if (byOrderDate) return byOrderDate;

  const leftId = Number(left.id);
  const rightId = Number(right.id);
  if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
    return rightId - leftId;
  }
  return String(right.id || '').localeCompare(String(left.id || ''));
}
// Shared with Daily Production and the read-only Full Sheet, so the same stored
// value renders identically everywhere rather than three slightly different ways.

/**
 * Order Management → Order Input.
 *
 * The order master. Everything a downstream screen needs about a style is
 * captured here once — Buyer, Order No, PO Number, Style, Model, Product,
 * Color, Size Range, PO Qty, Floor, Line, Shift and Supervisor — and saved so the rest of the app can
 * reference it by style rather than have it retyped on every production entry.
 *
 * Writes to `order-model`, the collection the app already used, so the Delivery,
 * Washing, Line Status and older Order / Model screens keep resolving styles from
 * here. The added fields are additive keys on the same documents.
 *
 * A style is the natural key the floor works from, so it is required and the save
 * is refused without it — a nameless order cannot be selected on the production
 * form, which would leave the prefill with nothing to look up.
 */
export default function OrderInputPage({ category, item }) {
  const { getData, addEntry, updateEntry, deleteEntry } = useData();
  // Role-based UI triggers, read from the ERP permission matrix rather than the
  // legacy session role. A general user holds view only, so `canCreate`,
  // `canEdit` and `canDelete` are all false and NO action control is rendered:
  // no "+ Add Order Input" button, no Edit / Delete row actions and no form. A
  // manager or admin holds the write actions and sees all of them. The data
  // table below stays visible to every role.
  const permissions = usePermissions();
  // Safe fallbacks, answered "no". A permission method that is missing (a provider
  // replaced in a preview route, a stale context shape) must render the page
  // read-only, never throw a TypeError. The fallback is deliberately FALSE, not
  // true: silently granting write access on a name-resolution error would let a
  // View-Only account edit orders.
  const canCreate = Boolean(permissions?.canCreate?.(MODULE.ORDERS));
  const canEdit = Boolean(permissions?.canEdit?.(MODULE.ORDERS));
  const canDelete = Boolean(permissions?.canDelete?.(MODULE.ORDERS));
  const canWrite = canCreate || canEdit || canDelete;

  // A missing permission method is a wiring bug, not a user error. Logged ONCE per
  // mount, in English, instead of throwing — so the page still renders and the
  // problem is visible in the console.
  useEffect(() => {
    if (typeof permissions?.canCreate === 'function' && typeof permissions?.canEdit === 'function') return;
    console.warn('[OrderInput] Permission helpers are missing from the provider; the page is rendered read-only.');
  }, [permissions]);
  const allRows = getData(COLLECTIONS.ORDERS);
  /**
   * The Supervisor dropdown's options: everyone in the Manpower Management directory whose
   * designation is "Supervisor".
   *
   * Read LIVE from the same `employee-directory` collection that screen writes, so a
   * supervisor added, re-graded or deactivated there changes this list without any second
   * copy to keep in step. An empty list is a real answer — "nobody is graded Supervisor
   * yet" — and the field says so rather than silently offering every employee.
   */
  const supervisors = useMemo(
    () => supervisorNames(getData(DIRECTORY_COLLECTION)),
    // `getData` is a new function whenever the store changes, so the list follows the
    // directory live without a second subscription of its own.
    [getData],
  );
  // Keep the full order input history visible, with the most recent order dates first.
  const rows = useMemo(
    () => [...allRows].sort(compareRecentOrders),
    [allRows],
  );

  const blank = useMemo(() => {
    const next = { order_date: new Date().toISOString().slice(0, 10), qty: '' };
    // A field that declares `defaultValue` (Wash / Non-Wash) opens on it, so the
    // box reads "Wash" until the user picks something else — and the empty row
    // in the select still lets them clear it if they do not want to decide yet.
    ORDER_FIELDS.forEach((f) => {
      if (f.defaultValue !== undefined) next[f.name] = f.defaultValue;
    });
    return next;
  }, []);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState(null);
  const [notice, setNotice] = useState('');
  // The order the delete dialog is asking about (null = no dialog). The row stays in
  // Firestore until Delete is clicked — Cancel, Escape or a backdrop click only
  // clears this, so a mis-click can never remove an order.
  const [pendingDelete, setPendingDelete] = useState(null);
  // Sequential validation state.
  //
  // ONE field is ever flagged at a time — `activeError` holds { name, message }
  // for the single field the save check stopped on, and nothing else — so the
  // form can no longer red-border every blank box at once. The flag clears the
  // moment that field is given a value, ready for the next save to check the
  // next one in the sequence.
  const [activeError, setActiveError] = useState(null);
  // The form is COLLAPSED by default. The tab opens on the order book's entry
  // button, not on an empty 13-field form: raising an order is the less common
  // action, and a form that is always open pushes the page down and invites a
  // half-filled draft. Opening it is one click, and saving closes it again so
  // the user is returned to a clean screen rather than an empty form.
  const [formOpen, setFormOpen] = useState(false);
  // A short bump counter that re-fires the popup animation on the SAME field
  // when the user presses Save again without having filled it: the value has
  // not changed, so React would keep the existing node and its animation would
  // not replay. Keying the popup on the counter restarts it.
  const [errorNonce, setErrorNonce] = useState(0);

  const buyers = useMemo(() => [...new Set(rows.map((r) => r.buyer).filter(Boolean))], [rows]);

  /**
   * The rule for one field: it has no value once trimmed. Multi-value fields
   * (Colour, Size Range) hold a comma-separated string, so they count as filled
   * only when at least one value was chosen or typed.
   */
  function isBlank(field) {
    const raw = form[field.name];
    if (field.type === 'color-tags' || field.type === 'size-multi') {
      return splitValues(raw).length === 0;
    }
    return String(raw ?? '').trim() === '';
  }

  /**
   * The FIRST required field that is still empty, walking the sequence
   * Buyer → Order No → Style → Product → Color → Size → PO Qty → Dates →
   * Floor / Line / Shift. Returns null when every one of them is filled.
   *
   * Only the first is returned, which is what makes the check sequential: the
   * user is told about one missing box, fills it, and the next save moves on to
   * the next. Showing all of them at once is exactly what this replaces.
   */
  function firstBlankField() {
    return ORDER_REQUIRED_FIELDS.find((f) => isBlank(f)) || null;
  }

  /**
   * Show the popup for one field, scroll it into view and put the cursor in it.
   *
   * Focusing the field is what makes the prompt actionable rather than merely
   * descriptive — the user is standing in the box they were asked about. It is
   * guarded because the custom colour/size controls expose an input under a
   * wrapper id, and a browser that refuses focus (hidden tab) must not break
   * the save path.
   */
  function flagField(field) {
    setActiveError({ name: field.name, message: field.errorMessage || `Please fill in the ${field.label}` });
    setErrorNonce((n) => n + 1);
    setNotice('');
    // After paint, so the element exists and is flagged before we scroll to it.
    window.setTimeout(() => {
      const el = document.getElementById(`wrap-oi-${field.name}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const control = el.querySelector('input, select, textarea, [tabindex]');
      try { control?.focus({ preventScroll: true }); } catch { /* older browsers */ }
    }, 0);
  }

  function set(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    // The single active flag clears as soon as IT is given a value — the popup
    // and border go with it, so the form is clean again and the next save
    // checks the next field in the sequence.
    setActiveError((prev) => (prev && prev.name === field ? null : prev));
  }

  /**
   * The declared default of a field that has one (Wash / Non-Wash opens on "Wash").
   * The empty row in the select still lets the user clear it, and this is what an
   * empty value is saved as.
   */
  function defaultOf(name) {
    return ORDER_FIELDS.find((f) => f.name === name)?.defaultValue;
  }

  /** Cancel / after-save: back to an empty form, with every default re-applied. */
  function reset() {
    setForm(blank);
    setEditingId(null);
    setActiveError(null);
  }

  function submit(e) {
    e.preventDefault();

    // STEP-BY-STEP CHECK. Stop at the first required field that is empty and
    // flag ONLY that one; the form is not marked up all over, and nothing is
    // saved while a required box is blank. Filling it and pressing Save again
    // re-enters here and moves on to the next empty field, so the user is walked
    // through the form one prompt at a time.
    const missing = firstBlankField();
    if (missing) {
      flagField(missing);
      return;
    }

    const style = String(form.style || '').trim();

    // A duplicate style would make the prefill ambiguous: two orders would answer
    // to the same lookup key and the production form could not know which to use.
    // It is not a blank field, so it is checked once every required box is filled
    // — and it is still raised on the Style field, in the same popup.
    // Runs against EVERY order, not just this month's, so the style stays unique
    // across the whole book.
    const clash = allRows.find(
      (r) => String(r.style || '').trim().toLowerCase() === style.toLowerCase() && r.id !== editingId,
    );
    if (clash) {
      flagField({
        name: 'style',
        label: 'Style No',
        // English only, like every other tooltip on this form.
        errorMessage: `Style "${style}" already exists on order ${clash.order_no || clash.id}. Use a different style number.`,
      });
      return;
    }

    const record = {
      ...form,
      style,
      po_no: String(form.po_no || '').trim(),
      model_no: String(form.model_no || '').trim(),
      model_name: String(form.model_name || '').trim(),
      work_type: String(form.work_type || '').trim(),
      product_type: String(form.product_type || '').trim(),
      // An untouched Wash / Non-Wash box is saved as its default (Wash) rather than
      // as an empty string, so every downstream reader gets a real value.
      wash_type: String(form.wash_type || defaultOf('wash_type') || '').trim(),
      qty: Number(form.qty) || 0,
      // Keep `start_date` in step with `order_date`: older screens read start_date.
      start_date: form.order_date || form.start_date || '',
    };

    if (editingId) {
      updateEntry(COLLECTIONS.ORDERS, editingId, record);
      setNotice(`Order ${style} updated.`);
    } else {
      addEntry(COLLECTIONS.ORDERS, record);
      setNotice(`Order ${style} saved. It is now selectable on Daily Production Entry.`);
    }
    // Clears the fields AND closes the form, so the tab returns to its resting
    // state. `reset` also drops the editing id and any active validation flag,
    // so reopening shows a genuinely blank form rather than the last attempt.
    reset();
    setFormOpen(false);
  }

  /** Opens the form empty, so "Add" never inherits a previous row's values. */
  function openNewForm() {
    reset();
    setNotice('');
    setFormOpen(true);
  }

  /**
   * Row action — edit. Loads the clicked order into the SAME form the Add button
   * uses, so there is still exactly one editing surface and one validation path.
   * Every field the form knows is copied across with the alias-aware reader, so a
   * row saved by an older screen opens with its values rather than blanks.
   */
  function editOrder(row) {
    const next = { ...blank };
    ORDER_FIELDS.forEach((f) => {
      const value = orderValue(row, f.name);
      if (value !== undefined && value !== null && value !== '') next[f.name] = value;
    });
    setForm(next);
    setEditingId(row.id);
    setActiveError(null);
    setNotice('');
    setFormOpen(true);
    // The form sits ABOVE the table, so opening it from a row far down the list
    // would otherwise populate a box the user cannot see. Bring it into view
    // after paint, once the form exists in the DOM.
    window.setTimeout(() => {
      document.getElementById('oi-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  }

  /**
   * Row action — delete.
   *
   * The row is only PARKED here and the in-app dialog is shown. window.confirm()
   * used to guard this, which froze the whole tab, could not be styled, and is
   * suppressed entirely in some browsers — so the order could be removed without
   * any question being asked. Nothing is written until `confirmRemoveOrder` runs.
   */
  function removeOrder(row) {
    setPendingDelete(row);
  }

  /** The label an order is known by in the dialog and in the confirmation notice. */
  function orderLabel(row) {
    return row.style || row.order_no || row.id;
  }

  /** Delete — the only path that writes. Mirrors to Firestore for every other device. */
  function confirmRemoveOrder() {
    const row = pendingDelete;
    setPendingDelete(null);
    if (!row) return;
    const label = orderLabel(row);
    // Writes straight to the shared `order-model` store, so the row disappears
    // from this board AND from the Order List tab on the same render — the two
    // views read one source, there is no second copy to keep in step. The store
    // removes the Firestore document too, and every other device drops the row
    // when its own onSnapshot delivers the server's version.
    deleteEntry(COLLECTIONS.ORDERS, row.id);
    // If the row being deleted is the one open in the form, close it so the user
    // is not left editing a record that no longer exists.
    if (editingId === row.id) {
      reset();
      setFormOpen(false);
    }
    setNotice(`Order ${label} deleted.`);
  }

  /** Cancel — leave the order exactly as it is. */
  function cancelRemoveOrder() {
    setPendingDelete(null);
  }

  /**
   * The order form card, MEMOISED.
   *
   * Everything it reads is listed in the dependency array below, so React re-renders it
   * only when something it SHOWS has changed. That is what stops a keystroke typed in a
   * child — the size/colour "Add" box, which keeps its text in its OWN local state —
   * from rebuilding this card: the state changes, this card's output does not, and the
   * input holding the caret stays mounted instead of being replaced under the user.
   */
  const formCard = useMemo(() => {
    // Only a role that may write ever gets the form. A View-Only user has
    // `canWrite` false, so neither this card nor the "+ Add Order Input"
    // button exists in the tree for them.
    if (!formOpen || !canWrite) return null;

    return (
      <form id="oi-form-card" className={`dp-entry-card oi-form${editingId ? ' oi-form-editing' : ''}`} onSubmit={submit}>
        <h3 className="dp-recent-title">
          {editingId ? `✏️ Edit order — ${form.style || ''}`.trim() : '+ Add Order Input'}
        </h3>
        {ORDER_FORM_GROUPS.map((group) => (
          <section key={group.key} className="dp-section">
            <h4 className="dp-section-title">{group.title}</h4>
            <div className="dp-detail-grid">
              {ORDER_FIELDS.filter((f) => f.group === group.key).map((field) => {
                const value = form[field.name] ?? '';
                // Only the ONE field the check stopped on is flagged. Every
                // other box, filled or empty, renders untouched.
                const flagged = activeError?.name === field.name;
                const message = flagged ? activeError.message : '';
                // Colour and Size Range each take TWO standard columns, so
                // their boxes match the width of the single fields above them
                // exactly (Buyer, Order No, Style No, Product). A tag row plus
                // a counter needs a little more room than a plain text input,
                // and two columns is precisely that — the grid stays uniform
                // instead of stretching them to the full form width.
                const wide = field.type === 'color-tags' || field.type === 'size-multi';
                // Shared props for the plain inputs and selects below. The two
                // custom controls (colour dropdown, size dropdown) take `value`
                // and `onChange` as a string instead of an event, so they are
                // wired separately rather than through this object.
                const common = {
                  id: `oi-${field.name}`,
                  value,
                  onChange: (e) => set(field.name, e.target.value),
                  // Only an EMPTY flagged field is aria-invalid. A duplicate
                  // style is wrong on a field that is filled, and telling a
                  // screen reader it is empty would be a lie.
                  'aria-invalid': flagged && isBlank(field) ? true : undefined,
                  'aria-describedby': flagged ? `oi-err-${field.name}` : undefined,
                };
                // The two multi-value fields hold a CLICK-driven dropdown, so
                // they must NOT sit inside a <label>: a label forwards every
                // click to its first control, which would re-toggle the menu
                // shut as soon as an option was ticked. A role="group" wrapper
                // keeps the caption association without that behaviour.
                const Wrapper = wide ? 'div' : 'label';
                const wrapperProps = wide
                  ? { role: 'group', 'aria-label': field.label, 'data-multi-field': field.name }
                  : {};
                return (
                  <Wrapper
                    {...wrapperProps}
                    id={`wrap-oi-${field.name}`}
                    // `.has-error` carries the red border while the popup is
                    // up; the popup itself is absolutely positioned so it
                    // floats over the form instead of pushing the grid rows
                    // around as it appears and disappears.
                    className={`form-field oi-field${wide ? ' oi-field-multi' : ''}${field.wrapRow ? ' oi-field-break' : ''}${flagged ? ' is-invalid has-error' : ''}`}
                    key={field.name}
                  >
                    <span>
                      {field.label}
                      {field.required && <em className="req-star"> *</em>}
                    </span>

                    {/* Colour: one order carries several. */}
                    {field.type === 'color-tags' ? (
                      <ColorTagInput
                        id={`oi-${field.name}`}
                        value={value}
                        onChange={(next) => set(field.name, next)}
                        placeholder="Select colours…"
                        ariaLabel="Colours on this order"
                      />
                    ) : field.type === 'size-multi' ? (
                      /* Size range: routinely 8–10 sizes, chosen from a
                         checkbox dropdown rather than a box that truncates. */
                      <SizeRangeInput
                        id={`oi-${field.name}`}
                        value={value}
                        onChange={(next) => set(field.name, next)}
                        ariaLabel="Size range for this order"
                      />
                    ) : field.type === 'select' ? (
                      <select {...common}>
                        {/* A field that carries its own default keeps an empty row
                            so it can be put back to no choice; every other
                            select simply reads "Select…" until one is picked. */}
                        <option value="">{field.defaultValue === undefined ? 'Select…' : '—'}</option>
                        {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : field.type === 'supervisor-select' ? (
                      /* Supervisor: a click-opened list of the people graded "Supervisor"
                         in Manpower Management — not every employee, and not a free-text
                         box that would accept a name that is nobody. */
                      <SupervisorSelect
                        id={`oi-${field.name}`}
                        value={value}
                        onChange={(next) => set(field.name, next)}
                        options={supervisors}
                        placeholder={field.placeholder || 'Select Supervisor'}
                        ariaLabel="Supervisor for this order"
                      />
                    ) : (
                      <>
                        <input
                          type={field.type === 'number' ? 'number' : field.type}
                          list={field.name === 'buyer' ? 'oi-buyers' : undefined}
                          {...common}
                          placeholder={field.placeholder || ''}
                        />
                        {field.name === 'buyer' && (
                          <datalist id="oi-buyers">{buyers.map((b) => <option key={b} value={b} />)}</datalist>
                        )}
                      </>
                    )}

                    {/* The floating prompt. Anchored to the field it is about,
                        keyed on the nonce so it replays when Save is pressed
                        again on the same unfilled field, and removed entirely
                        once the field holds a value. */}
                    {flagged && (
                      <span
                        className="oi-tooltip"
                        id={`oi-err-${field.name}`}
                        role="alert"
                        aria-live="assertive"
                        key={errorNonce}
                      >
                        <span aria-hidden="true">⚠</span>
                        {message}
                      </span>
                    )}
                  </Wrapper>
                );
              })}
            </div>
          </section>
        ))}

        {/* What the order resolves to: colours × sizes. Stated plainly because
            a multi-value field is easy to under-fill, and the count is the
            quickest check that nothing was left out. */}
        <VariantSummary form={form} />

        <div className="form-actions">
          <button type="submit" className="btn btn-primary">
            {editingId ? 'Save Changes' : 'Save Order'}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => { reset(); setFormOpen(false); }}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }, [formOpen, canWrite, form, editingId, activeError, errorNonce, supervisors, buyers]);

  return (
    <div className="module">
      {/* The heading is optional: the ERP tab host already names the screen, so
          it passes no `item` and the board starts directly under the tab bar
          rather than under a second copy of the same title. */}
      {item?.label && (
        <div className="module-header">
          <h2 style={{ margin: 0 }}>{item.icon} {item.label}</h2>
        </div>
      )}

      {notice && <div className="erp-notice erp-notice-success dp-notice">{notice}</div>}

      {/* No separate Add button up here: the board below carries it beside the
          month heading, so the action sits with the rows it adds to rather than
          floating above them on its own. The form is collapsed until it is
          clicked, and hidden while the form is open because the form carries its
          own Save/Cancel. */}
      {formCard}
      {!canWrite && (
        <div className="erp-notice erp-notice-info dp-notice">
          <span aria-hidden="true">🔒</span>
          <span>View only — your role can read the order master but not change it.</span>
        </div>
      )}
      {/* All order inputs stay visible, newest first. Every row can be edited or
          deleted from here without leaving the tab; both actions write to the
          same `order-model` store the Order List tab reads. */}
      <div className="oi-current">
        <div className="oi-list-bar">
          <span className="oi-list-count">
            All orders · {rows.length} order{rows.length === 1 ? '' : 's'}
          </span>
          {canCreate && !formOpen && (
            <div className="module-actions" style={{ margin: 0 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={openNewForm}>
                + Add Order Input
              </button>
            </div>
          )}
        </div>

        <div className="table-wrap">
          <table className="dp-table oi-table">
            <colgroup>
              {/* The frozen columns' widths, matched to the cumulative `left` offsets
                  in the stylesheet. The column ORDER is untouched. */}
              <col style={{ width: `${STICKY_WIDTHS.no}px` }} />
              {BOARD_COLUMNS.map((c) => (
                <col key={`col-${c.name}`} style={STICKY_WIDTHS[c.name] ? { width: `${STICKY_WIDTHS[c.name]}px` } : undefined} />
              ))}
              {canWrite && <col />}
            </colgroup>
            <thead>
              <tr>
                <th className="oi-sticky-col oi-sticky-1">No.</th>
                {BOARD_COLUMNS.map((c) => (
                  <th key={c.name} className={stickyClassFor(c.name)}>{c.label}</th>
                ))}
                {canWrite && <th className="oi-actions-head">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={BOARD_COLUMNS.length + (canWrite ? 1 : 0) + 1} className="empty-row">
                    No orders yet. Use “+ Add Order Input” to raise one.
                  </td>
                </tr>
              )}
              {rows.map((row, index) => (
                <tr key={row.id}>
                  <td className="oi-sticky-col oi-sticky-1">{index + 1}</td>
                  {BOARD_COLUMNS.map((c) => (
                    <td
                      key={c.name}
                      className={[c.type === 'number' ? 'mono-cell' : '', stickyClassFor(c.name)].filter(Boolean).join(' ') || undefined}
                    >
                      <BoardCell field={c} row={row} />
                    </td>
                  ))}
                  {canWrite && (
                    <td className="oi-row-actions">
                      {/* Edit and Delete are hidden independently, so a role
                          that may change a record but not remove one never
                          sees a Delete control it cannot use. */}
                      {canEdit && (
                        <button
                          type="button"
                          className="oi-act oi-act-edit"
                          title="Edit this order"
                          aria-label={`Edit order ${row.style || row.order_no || row.id}`}
                          onClick={() => editOrder(row)}
                        >
                          <PencilIcon />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="oi-act oi-act-delete"
                          title="Delete this order"
                          aria-label={`Delete order ${row.style || row.order_no || row.id}`}
                          onClick={() => removeOrder(row)}
                        >
                          <TrashIcon />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* The delete confirmation. English only, and the destructive choice is the
          only one that writes. The order is not removed until Delete is clicked. */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete Order"
        message={
          pendingDelete
            ? `Are you sure you want to delete order ${orderLabel(pendingDelete)}? This action cannot be undone.`
            : ''
        }
        confirmLabel="Yes, Delete"
        cancelLabel="Cancel"
        danger
        onConfirm={confirmRemoveOrder}
        onCancel={cancelRemoveOrder}
      />
    </div>
  );
}

/** A crisp inline pencil, drawn rather than an emoji so it takes the button's
 *  colour and stays sharp at any size. */
function PencilIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

/** The matching trash can. */
function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

/**
 * One cell of the recent-months board. The two multi-value fields render as
 * chips, matching the Order List tab, because the stored value is a CSV string
 * and printing "Navy, Black" in a cell reads as one long word.
 */
function BoardCell({ field, row }) {
  if (field.type === 'color-tags' || field.type === 'size-multi') {
    const isSize = field.type === 'size-multi';
    const parts = isSize ? sizesOf(row) : colorsOf(row);
    if (parts.length === 0) return '—';
    // THE SAME compact cell the Order List tab uses: at most three chips, then a
    // "+N more" badge that opens the full list in a dialog.
    //
    // This board used to print EVERY value, which is why a style carrying thirty
    // sizes made one row hundreds of pixels tall and pushed every other column out
    // of position. Both order tables now share one control, so the two views of the
    // same record read the same way and a long size run cannot break either of them.
    const context = [row.style, row.order_no].filter(Boolean).join(' · ');
    return (
      <CompactValueCell
        values={parts}
        tone={isSize ? 'size' : 'color'}
        visible={VISIBLE_MULTI_VALUES}
        context={context}
      />
    );
  }
  const value = orderValue(row, field.name);
  return value === undefined || value === null || String(value).trim() === '' ? '—' : String(value);
}

/**
 * The colours × sizes a multi-value order resolves to.
 *
 * Stated because it is the number a merchandiser is actually asked for, and
 * because a comma-separated field is easy to under-fill silently — the count is
 * the fastest way to notice a colour that never got added.
 */
function VariantSummary({ form }) {
  const counts = variantsOf(form);
  // Present but EMPTY rather than unmounted.
  //
  // This block sits after the two multi-value fields in the form card. Returning
  // null made it disappear the moment the first colour or size was ticked — a
  // sibling leaving the tree mid-gesture, right as the modal that ticked it was
  // open in a portal above it. Keeping the node (with its figures blank) means a
  // toggle only ever changes text, never the shape of the card the controls live in.
  const empty = counts.colors === 0 && counts.sizes === 0;
  return (
    <div className="dp-entry-metrics" style={{ marginTop: 4 }}>
      <div className="dp-metric">
        <span className="dp-metric-label">Colours</span>
        <span className="dp-metric-value">{empty ? '—' : counts.colors}</span>
      </div>
      <div className="dp-metric">
        <span className="dp-metric-label">Sizes</span>
        <span className="dp-metric-value">{empty ? '—' : counts.sizes}</span>
      </div>
      <div className="dp-metric">
        <span className="dp-metric-label">Size / colour combinations</span>
        <span className="dp-metric-value">{empty ? '—' : counts.combinations}</span>
      </div>
    </div>
  );
}
