import React from 'react';
import { DATE_PRESETS, hasActiveFilters, describeFilters } from '../../config/qualityEngine';
import { Field, TextInput, SearchSelect, NativeSelect } from './QualityPrimitives';

/**
 * ART BUTIQUE GARMENTS ERP — the dashboard filters.
 *
 * One filter bar drives EVERY panel on the screen: the KPI cards, the charts,
 * the tables and the exports. It is rendered from data (`DATE_PRESETS`) rather
 * than hand-written buttons so adding a range is a one-line change, and the
 * "clear" control only appears when something is actually set.
 */
export default function QualityFilters({
  filters, onChange, onClear, options = {}, showType = true, departmentAlways = false, compact = false,
}) {
  const set = (patch) => onChange({ ...filters, ...patch });
  const active = hasActiveFilters(filters);
  const selectedStyle = (options.styles || []).find((option) => (
    String(typeof option === 'string' ? option : option.value) === String(filters.orderId || '')
  ));
  const summaryFilters = selectedStyle
    ? { ...filters, style: selectedStyle.label || selectedStyle.style || '', orderId: '' }
    : filters;

  return (
    <section className={`qm-filters${compact ? ' qm-filters-compact' : ''}`} aria-label="Quality filters">
      <div className="qm-filter-presets" role="group" aria-label="Date range">
        {DATE_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className={`qm-preset${filters.preset === preset.key ? ' qm-preset-active' : ''}`}
            onClick={() => onChange({ ...filters, preset: preset.key })}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="qm-filter-grid">
        {filters.preset === 'custom' && (
          <>
            <Field label="From">
              <TextInput type="date" value={filters.from || ''} onChange={(e) => set({ from: e.target.value, date: '', preset: 'custom' })} />
            </Field>
            <Field label="To">
              <TextInput type="date" value={filters.to || ''} onChange={(e) => set({ to: e.target.value, date: '', preset: 'custom' })} />
            </Field>
          </>
        )}
        <Field label="Buyer">
          <SearchSelect value={filters.buyer || ''} options={options.buyers || []} onChange={(v) => set({ buyer: v })} placeholder="All buyers" />
        </Field>
        <Field label="Style No">
        <SearchSelect value={filters.orderId || ''} options={options.styles || []} onChange={(v) => set({ orderId: v })} placeholder="All styles" />
        </Field>
        <Field label="PO Number">
          <SearchSelect value={filters.po || ''} options={options.pos || []} onChange={(v) => set({ po: v })} placeholder="All orders" />
        </Field>
        <Field label="Production Line">
          <SearchSelect value={filters.line || ''} options={options.lines || []} onChange={(v) => set({ line: v })} placeholder="All lines" />
        </Field>
        {(departmentAlways || filters.department) && (
          <Field label="Department">
            <SearchSelect value={filters.department || ''} options={options.departments || []} onChange={(v) => set({ department: v })} placeholder="All departments" />
          </Field>
        )}
        {showType && (
          <Field label="Inspection Type">
            <NativeSelect
              value={filters.type || ''}
              options={[
                { value: '', label: 'All types' },
                { value: 'inline', label: 'Inline Inspection' },
                { value: 'endline', label: 'End-Line Inspection' },
                { value: 'final', label: 'Final Inspection' },
              ]}
              onChange={(e) => set({ type: e.target.value })}
            />
          </Field>
        )}
        <Field label="QC Inspector">
          <SearchSelect value={filters.inspector || ''} options={options.inspectors || []} onChange={(v) => set({ inspector: v })} placeholder="All inspectors" />
        </Field>
      </div>

      <div className="qm-filter-foot">
        <span className="qm-filter-summary">{describeFilters(summaryFilters)}</span>
        {active && (
          <button type="button" className="qm-btn qm-btn-ghost qm-btn-sm" onClick={onClear}>✕ Clear filters</button>
        )}
      </div>
    </section>
  );
}
