import React, { useEffect } from 'react';
import { useData } from '../context/DataContext';
import { PROCESS_MAP, COLOR_LIST } from '../config/menuConfig';
import { SHIFT_OPTIONS, FLOOR_OPTIONS, SELECT_PROCESS_LABEL, employeeOptions } from '../config/dailyProductionForm';
import { operationsForOrder } from '../config/qualityEngine';
import { styleSelectorOptions } from '../config/orderWorkflow';
import SearchableSelect from './SearchableSelect';

export default function FieldInput({ field, value, formValues, onChange }) {
  const { getData } = useData();

  const label = (
    <span>
      {field.label}
      {field.autoNote && <em className="auto-note"> (auto)</em>}
    </span>
  );

  // Plain select with a fixed option list
  if (field.type === 'select') {
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select…</option>
          {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'textarea') {
    return (
      <label className="form-field" style={{ gridColumn: '1 / -1' }}>
        {label}
        <textarea rows={3} value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="Write details here…" />
      </label>
    );
  }

  if (field.type === 'employee-select') {
    // Manpower Management → Line Deployment is the employee master: it writes both
    // `employee-directory` (the ID'd records) and `employees` (the plain name
    // list). Both are read and merged, so people added there appear in this box
    // immediately and nobody is lost to a cloud round-trip that only landed in one
    // of the two collections.
    const options = employeeOptions(
      getData('employee-directory'),
      getData('employees'),
      value,
    );

    // A SEARCHABLE dropdown, not a native <select>: with the full roster the list
    // is long, so typing filters it live (by name, and by Employee ID or
    // department through the option's hint).
    return (
      <div className="form-field dp-employee-field">
        {label}
        <SearchableSelect
          id={`field-${field.name}`}
          value={value || ''}
          onChange={onChange}
          options={options}
          placeholder="Select Employee"
          emptyMessage="No employees match — check Manpower Management → Line Deployment"
          ariaLabel="Search and select the employee"
        />
      </div>
    );
  }

  if (field.type === 'style-select') {
    const styles = [...new Set(getData('order-model').map((o) => o.style).filter(Boolean))];
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select style…</option>
          {styles.length === 0 && <option disabled>No styles yet — add one in Order / Model</option>}
          {styles.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    );
  }

  // The style's own operations, from the process sheet the Process Sheet Upload
  // screen saved for it. Used by the Finishing Production form so the process
  // list is the style's real operations rather than the whole factory's.
  if (field.type === 'style-process-select') {
    const style = String(formValues?.style || '').trim();
    const sheetOperations = style
      ? operationsForOrder(getData('process-breakdown'), { style })
      : [];
    const options = sheetOperations.length > 0
      ? sheetOperations
      : [...new Set(Object.values(PROCESS_MAP).flat())];
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>{SELECT_PROCESS_LABEL}</option>
          {options.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        {style && sheetOperations.length === 0 && (
          <em className="auto-note">No process sheet for this style — showing the standard operations.</em>
        )}
      </label>
    );
  }

  if (field.type === 'department-select') {
    const departments = Object.keys(PROCESS_MAP);
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select department…</option>
          {departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'locked-department') {
    // Always Finishing here — the field exists so the layout matches
    // the Sewing form, but only Finishing shows, nothing else can be picked.
    useEffect(() => {
      if (value !== 'Finishing') onChange('Finishing');
    }, [value]);
    return (
      <label className="form-field">
        {label}
        <input value="Finishing" disabled />
      </label>
    );
  }

  if (field.type === 'process-select') {
    // The Operation / Process field of the production forms.
    //
    // The options come from the style's uploaded process sheet, handed in by the
    // caller as `field.options`. When that sheet lists nothing (no style picked
    // yet, or no sheet uploaded) the app's standard operation list stands in, so
    // the box is never a dead control.
    //
    // The UNSELECTED / preset state always reads exactly "Select Process" — the
    // one label every caller shows, from SELECT_PROCESS_LABEL.
    const sheetOptions = Array.isArray(field.options) ? field.options : [];
    const options = sheetOptions.length > 0
      ? sheetOptions
      : [...new Set(Object.values(PROCESS_MAP).flat())];

    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>{SELECT_PROCESS_LABEL}</option>
          {options.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'process-select-all') {
    const all = [...new Set(Object.values(PROCESS_MAP).flat())];
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>{SELECT_PROCESS_LABEL}</option>
          {all.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
    );
  }

  // Buyer is free text historically, so the list is built from the orders that
  // already exist and falls back to the same plain input when none do.
  if (field.type === 'buyer-select') {
    const buyers = [...new Set(getData('order-model').map((o) => o.buyer).filter(Boolean))];
    if (buyers.length === 0) {
      return (
        <label className="form-field">
          {label}
          <input value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="Buyer name" />
        </label>
      );
    }
    return (
      <label className="form-field">
        {label}
        <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select buyer…</option>
          {buyers.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </label>
    );
  }

  // Use the style as the visible selector and the master record ID as its value.
  if (field.type === 'order-select') {
    const orders = getData('order-model');
    const options = styleSelectorOptions(orders);
    if (options.length === 0) {
      return (
        <label className="form-field">
          {label}
          <input value={value || ''} onChange={(e) => onChange(e.target.value)} placeholder="Style No" />
        </label>
      );
    }
    const savedOrderId = formValues?.orderId ?? formValues?.order_id;
    const selected = options.find((option) => (
      savedOrderId !== undefined && savedOrderId !== null
      && String(option.value) === String(savedOrderId)
    )) || options.find((option) => (
      String(option.order?.order_no || option.order?.orderNo || '') === String(value || '')
      && (!formValues?.style || String(option.order?.style || option.order?.styleNo || '') === String(formValues.style))
    )) || options.find((option) => String(option.order?.style || option.order?.styleNo || '') === String(value || ''));
    return (
      <label className="form-field">
        {label}
        <select
          value={selected?.value || ''}
          onChange={(e) => {
            const option = options.find((entry) => entry.value === e.target.value);
            onChange(option?.order?.order_no || option?.order?.orderNo || '', option?.order || null);
          }}
        >
          <option value="">Select style...</option>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'shift-select') {
    return (
      <label className="form-field">
        {label}
        <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select shift…</option>
          {SHIFT_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'floor-select') {
    return (
      <label className="form-field">
        {label}
        <select value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select floor…</option>
          {FLOOR_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
    );
  }

  if (field.type === 'color-select') {
    return (
      <label className="form-field">
        {label}
        <select required value={value || ''} onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled>Select color…</option>
          {COLOR_LIST.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.code})</option>)}
        </select>
      </label>
    );
  }

  // default: text / number / date / time
  return (
    <label className="form-field">
      {label}
      <input
        // A `computed` field is derived from other inputs, so it is neither
        // required nor typed — an empty box is a normal state mid-entry, and
        // marking it required would block the save on a field the user is not
        // meant to fill in. Its value is supplied by the caller.
        required={!field.computed}
        readOnly={field.computed}
        disabled={field.computed}
        type={field.type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
