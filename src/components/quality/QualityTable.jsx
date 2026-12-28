import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StatusPill, Rate, EmptyState, Modal, goodLowTone, goodHighTone } from './QualityPrimitives';

/**
 * ART BUTIQUE GARMENTS ERP — the advanced inspection data table.
 *
 * One table component serves all three inspection modules, because the columns
 * differ only in WHICH figures they show — the behaviour (global search,
 * sorting, pagination, column visibility, row selection, bulk export, history)
 * is identical and therefore written once.
 *
 * Pagination is client-side over the rows the screen already holds. The data
 * layer reads each collection under a bounded page size (see useQualitySources),
 * so a table never pulls an unbounded collection into memory; the table then
 * paginates what it has, which is what keeps a 500-row page snappy on a phone.
 */

/**
 * @param {object[]} rows      normalised inspection rows, already filtered
 * @param {object[]} columns   { key, label, render?, align?, sortable?, hideByDefault? }
 * @param {object}   actions   { canEdit, canDelete, onView, onEdit, onDelete, onHistory }
 * @param {string}   search    the global search termcontrolled by the screen)
 */
export function InspectionTable({
  rows = [], columns = [], actions = {}, search = '', onSearchChange,
  pageSize: initialPageSize = 10, onBulkExport, emptyTitle = 'No inspections match these filters',
  emptyMessage = 'Widen the date range or clear a filter to see more.', toolbar = null, idPrefix = 'qm',
}) {
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [hidden, setHidden] = useState(() => new Set(columns.filter((c) => c.hideByDefault).map((c) => c.key)));
  const [selected, setSelected] = useState(() => new Set());
  const [showColumns, setShowColumns] = useState(false);
  const columnsRef = useRef(null);

  // A new filter term starts again at page 1, and a row that has scrolled out of
  // the selection cannot be bulk-acted on invisibly.
  useEffect(() => { setPage(1); }, [search, rows.length]);

  useEffect(() => {
    if (!showColumns) return undefined;
    const onDoc = (event) => {
      if (columnsRef.current && !columnsRef.current.contains(event.target)) setShowColumns(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [showColumns]);

  const visibleColumns = useMemo(
    () => columns.filter((c) => !hidden.has(c.key)),
    [columns, hidden],
  );

  const sorted = useMemo(() => {
    const list = [...rows];
    const { key, dir } = sort;
    const column = columns.find((c) => c.key === key);
    const valueOf = (row) => (column?.sortValue ? column.sortValue(row) : row[key]);
    list.sort((a, b) => {
      const left = valueOf(a);
      const right = valueOf(b);
      if (left === right) return 0;
      if (left === undefined || left === null || left === '') return 1;
      if (right === undefined || right === null || right === '') return -1;
      if (typeof left === 'number' && typeof right === 'number') return (left - right) * (dir === 'asc' ? 1 : -1);
      return String(left).localeCompare(String(right)) * (dir === 'asc' ? 1 : -1);
    });
    return list;
  }, [rows, sort, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * pageSize;
  const pageRows = sorted.slice(start, start + pageSize);

  const allOnPageSelected = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const selectedRows = sorted.filter((row) => selected.has(row.id));

  function toggleSort(key) {
    const column = columns.find((c) => c.key === key);
    if (column && column.sortable === false) return;
    setSort((prev) => (prev.key === key
      ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      : { key, dir: 'desc' }));
  }

  function toggleRow(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) pageRows.forEach((r) => next.delete(r.id));
      else pageRows.forEach((r) => next.add(r.id));
      return next;
    });
  }

  const { canEdit, canDelete, canView, onView, onEdit, onDelete, onHistory } = actions;

  return (
    <div className="qm-table-panel">
      <div className="qm-table-toolbar">
        <div className="qm-table-search">
          <span aria-hidden="true">⌕</span>
          <input
            className="qm-input qm-search-input"
            type="search"
            placeholder="Search ID, buyer, style, PO, line, operation, inspector…"
            value={search}
            onChange={(e) => onSearchChange?.(e.target.value)}
            aria-label="Search inspections"
          />
        </div>
        {toolbar}
        <div className="qm-table-columns" ref={columnsRef}>
          <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => setShowColumns((v) => !v)} aria-expanded={showColumns}>
            ☰ Columns
          </button>
          {showColumns && (
            <div className="qm-column-menu">
              <p className="qm-column-title">Visible columns</p>
              {columns.map((c) => (
                <label key={c.key} className="qm-column-item">
                  <input
                    type="checkbox"
                    checked={!hidden.has(c.key)}
                    onChange={() => setHidden((prev) => {
                      const next = new Set(prev);
                      if (next.has(c.key)) next.delete(c.key);
                      else next.add(c.key);
                      return next;
                    })}
                  />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {selectedRows.length > 0 && (
        <div className="qm-bulk-bar">
          <strong>{selectedRows.length} selected</strong>
          {onBulkExport && (
            <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => onBulkExport(selectedRows)}>
              ⬇ Export selection
            </button>
          )}
          <button type="button" className="qm-btn qm-btn-ghost qm-btn-sm" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>
      )}

      {rows.length === 0 ? (
        <EmptyState icon="🔍" title={emptyTitle} message={emptyMessage} />
      ) : (
        <>
          <div className="qm-table-scroll">
            <table className="qm-table">
              <thead>
                <tr>
                  <th className="qm-th-check">
                    <input type="checkbox" checked={allOnPageSelected} onChange={togglePage} aria-label="Select all rows on this page" />
                  </th>
                  {visibleColumns.map((c) => (
                    <th key={c.key} className={`${c.align === 'right' ? 'right' : ''}${sort.key === c.key ? ' qm-th-sorted' : ''}`}>
                      {c.sortable === false ? c.label : (
                        <button type="button" className="qm-th-sort" onClick={() => toggleSort(c.key)}>
                          {c.label}
                          <span className="qm-sort-arrow" aria-hidden="true">
                            {sort.key === c.key ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
                          </span>
                        </button>
                      )}
                    </th>
                  ))}
                  <th className="qm-th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.id} className={selected.has(row.id) ? 'qm-tr-selected' : ''}>
                    <td className="qm-td-check">
                      <input type="checkbox" checked={selected.has(row.id)} onChange={() => toggleRow(row.id)} aria-label={`Select ${row.id}`} />
                    </td>
                    {visibleColumns.map((c) => (
                      <td key={c.key} className={c.align === 'right' ? 'right' : ''}>
                        {c.render ? c.render(row) : (row[c.key] || '—')}
                      </td>
                    ))}
                    <td className="qm-td-actions">
                      {canView && <button type="button" className="qm-icon-btn" title="View details" onClick={() => onView?.(row)}>👁</button>}
                      {canEdit && <button type="button" className="qm-icon-btn" title="Edit" onClick={() => onEdit?.(row)}>✏️</button>}
                      {onHistory && <button type="button" className="qm-icon-btn" title="Inspection history" onClick={() => onHistory(row)}>🕘</button>}
                      {canDelete && <button type="button" className="qm-icon-btn qm-icon-danger" title="Delete" onClick={() => onDelete?.(row)}>🗑</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="qm-table-foot">
            <span className="qm-table-count">
              Showing {start + 1}–{Math.min(start + pageSize, sorted.length)} of {sorted.length}
            </span>
            <div className="qm-pager">
              <select
                className="qm-input qm-page-size"
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                aria-label="Rows per page"
              >
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </select>
              <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => setPage(1)} disabled={currentPage === 1}>« First</button>
              <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1}>‹ Prev</button>
              {buildPageNumbers(currentPage, totalPages).map((n) => (
                <button
                  key={`${idPrefix}-page-${n}`}
                  type="button"
                  className={`qm-btn qm-btn-sm ${n === currentPage ? 'qm-btn-primary' : 'qm-btn-outline'}`}
                  onClick={() => setPage(n)}
                  aria-current={n === currentPage ? 'page' : undefined}
                >
                  {n}
                </button>
              ))}
              <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => setPage(currentPage + 1)} disabled={currentPage === totalPages}>Next ›</button>
              <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={() => setPage(totalPages)} disabled={currentPage === totalPages}>Last »</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * A PROCESS / LINE OUTPUT cell that stays ONE line tall.
 *
 * A check can cover many processes, and printing them all as a comma-separated
 * block made the row several lines high and pushed every other column out of
 * alignment. The cell therefore shows the first few as tags and folds the rest
 * behind a "+N more" badge; the badge opens a dialog listing every process for
 * that row, closed with Done.
 *
 * `value` is the stored comma-separated string (see `joinOperations`), so a row
 * written before the multi-select existed — a single operation — reads the same.
 */
export function ProcessCell({ value, max = 2, title = 'Processes' }) {
  const [open, setOpen] = useState(false);
  const items = useMemo(
    () => String(value || '').split(/[,;/|]+/).map((part) => part.trim()).filter(Boolean),
    [value],
  );
  if (items.length === 0) return '—';
  const visible = items.slice(0, max);
  const hidden = items.length - visible.length;
  return (
    <span className="qm-process-cell">
      {visible.map((name) => (
        <span key={name} className="qm-process-tag" title={name}>{name}</span>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className="qm-process-more"
          onClick={(event) => { event.stopPropagation(); setOpen(true); }}
          aria-haspopup="dialog"
          aria-label={`Show all ${items.length} processes`}
        >
          +{hidden} more
        </button>
      )}
      {open && (
        <Modal
          open
          title={title}
          subtitle={`${items.length} process${items.length === 1 ? '' : 'es'} on this inspection.`}
          onClose={() => setOpen(false)}
          footer={<button type="button" className="qm-btn qm-btn-primary" onClick={() => setOpen(false)}>Done</button>}
        >
          <ul className="qm-process-list">
            {items.map((name) => (
              <li key={name} className="qm-process-list-item">{name}</li>
            ))}
          </ul>
        </Modal>
      )}
    </span>
  );
}

/** A compact page window: first, last and a couple either side of the current. */
function buildPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current, current - 1, current + 1]);
  return [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
}

/**
 * The standard columns every inspection table shares. A module appends its own
 * type-specific columns in between (see the page).
 */
export function baseInspectionColumns() {
  return [
    {
      key: 'id',
      label: 'Inspection ID',
      render: (row) => <span className="qm-mono qm-strong">{row.id ? String(row.id).slice(-10) : '—'}</span>,
      sortValue: (row) => String(row.id || ''),
    },
    {
      key: 'date',
      label: 'Date & Time',
      render: (row) => (
        <span className="qm-nowrap">
          <span className="qm-mono">{row.date || '—'}</span>
          {row.time && <span className="qm-sub">{formatTime(row.time)}</span>}
        </span>
      ),
      sortValue: (row) => `${row.date} ${row.time || ''}`,
    },
    { key: 'buyer', label: 'Buyer', render: (row) => row.buyer || '—' },
    { key: 'style', label: 'Style', render: (row) => row.style || '—' },
    { key: 'orderNo', label: 'Order No', render: (row) => <span className="qm-mono">{row.orderNo || '—'}</span> },
    { key: 'poNo', label: 'PO Number', render: (row) => <span className="qm-mono">{row.poNo || '—'}</span> },
    { key: 'poQty', label: 'PO Qty', align: 'right', render: (row) => <span className="qm-mono">{fmt(row.poQty)}</span> },
    { key: 'line', label: 'Production Line', render: (row) => row.line || '—' },
    {
      key: 'type',
      label: 'Inspection Type',
      render: (row) => <span className="qm-type-chip">{typeLabel(row.type)}</span>,
    },
    { key: 'operation', label: 'Operation', render: (row) => row.operation || '—' },
    {
      key: 'checked',
      label: 'Checked Qty',
      align: 'right',
      render: (row) => <span className="qm-mono">{fmt(row.checked)}</span>,
      sortValue: (row) => row.checked,
    },
    {
      key: 'passed',
      label: 'Passed Qty',
      align: 'right',
      render: (row) => <span className="qm-mono">{fmt(row.passed)}</span>,
      sortValue: (row) => row.passed,
    },
    {
      key: 'defective',
      label: 'Defect Qty',
      align: 'right',
      render: (row) => <span className="qm-mono">{fmt(row.defective)}</span>,
      sortValue: (row) => row.defective,
    },
    {
      key: 'defectRate',
      label: 'Defect Rate',
      align: 'right',
      render: (row) => <Rate value={row.metrics.defectRate} tone={goodLowTone(row.metrics.defectRate)} />,
      sortValue: (row) => row.metrics.defectRate,
    },
    {
      key: 'dhu',
      label: 'DHU',
      align: 'right',
      render: (row) => <span className="qm-mono">{row.metrics.dhu}</span>,
      sortValue: (row) => row.metrics.dhu,
    },
    {
      key: 'fpy',
      label: 'FPY',
      align: 'right',
      render: (row) => <Rate value={row.metrics.fpy} tone={goodHighTone(row.metrics.fpy)} />,
      sortValue: (row) => row.metrics.fpy,
      hideByDefault: true,
    },
    { key: 'inspector', label: 'Inspector', render: (row) => row.inspector || '—' },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusPill label={row.statusLabel} tone={row.statusTone} dot />,
      sortValue: (row) => row.statusLabel,
    },
  ];
}

export function typeLabel(type) {
  if (type === 'inline') return 'Inline';
  if (type === 'endline') return 'End-Line';
  if (type === 'final') return 'Final';
  return type || '—';
}

export function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmt(n) {
  return (Number(n) || 0).toLocaleString();
}
