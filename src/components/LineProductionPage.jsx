import React, { useEffect, useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
import { downloadCSV } from '../utils/csv';
import { ConfirmDialog } from './erp/Primitives';
import { dateKey } from '../config/productionAggregation';
import { COLLECTIONS, styleSelectorOptions } from '../config/orderWorkflow';
import './LineProductionDashboard.css';
import {
  monthlyCollectionFor,
  applyAutoLineOutput,
  autoLineTooltip,
  isAutoLineRecord,
  lineOutputDailyRow,
  orderDetailsFor,
  monthlyDueByLine,
  dueOf,
  EMPTY_CELL,
} from '../config/monthlyLineOutput';

/**
 * ROBIUL GARMENTS ERP — Line Production.
 *
 * The day's line-by-line output, in one table: what each line made, where the figure
 * came from, and the two actions a supervisor needs (Edit, Delete).
 *
 * WHERE THE ROWS COME FROM
 * ------------------------
 * Two sources, and the table says which is which on every row:
 *
 *   SUBMITTED  a Total Line Output entry a supervisor signed off. Their figure, and
 *              it wins — the fallback never overwrites it.
 *   AUTO       derived by summing the day's individual employee entries for that
 *              line, because nobody submitted a total. See `applyAutoLineOutput`.
 *
 * The auto rows are not a display trick: they are WRITTEN into the same monthly
 * `line-output-YYYY-MM` collection a hand entry goes into, so the day's line
 * production is never zero while employee entries exist, and every other reader of
 * that collection (the monthly sheet, the summary cards, an export) sees the same
 * figures without knowing the fallback exists.
 *
 * The sync runs whenever the day or the underlying rows change, so a corrected
 * employee entry flows into the line total without a button to press.
 *
 * ORDER DETAILS ARE JOINED, NOT COPIED
 * ------------------------------------
 * A line row stores the Order No it was booked to and nothing else about the order.
 * Buyer, Style No, Product / Item, PO Qty and Color live on the Master Order record
 * Order Management maintains, so they are joined here at read time — the table always
 * shows what the order currently says, and correcting the order needs no back-fill.
 *
 * DUE, DAILY AND MONTHLY
 * ----------------------
 * `Daily Due` is how far short of the day's target the line finished; `Monthly Due`
 * accumulates that over the month's rows for the same line. Both are derived from the
 * stored targets and output, never stored themselves, so a corrected figure moves them
 * without a migration.
 */

const todayKey = () => new Date().toISOString().slice(0, 10);
const numberOf = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function uniqueValues(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function poNumberOf(order) {
  return String(order?.po_no ?? order?.poNo ?? order?.po_number ?? '').trim();
}

function matchesSelectedOrder(row, details, order) {
  if (!order) return true;
  const selectedId = String(order.id || order.orderId || '');
  const rowId = String(row.orderId || row.order_id || '');
  if (selectedId && rowId) return selectedId === rowId;
  const selectedNo = String(order.order_no || order.orderNo || '');
  const rowNo = String(row.order_no || row.orderNo || '');
  if (selectedNo && selectedNo !== rowNo) return false;
  const selectedStyle = String(order.style || order.styleNo || '');
  const rowStyle = String(details?.style || row.style || row.styleNo || '');
  return !selectedStyle || !rowStyle || selectedStyle === rowStyle;
}

function hourlyValue(row) {
  const hours = row?.hours;
  if (hours && typeof hours === 'object' && !Array.isArray(hours)) {
    const values = Object.entries(hours)
      .filter(([key]) => key !== 'day' && key !== 'DAY' && key !== '__day__')
      .map(([, value]) => Number(value));
    if (values.some(Number.isFinite)) {
      return values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
    }
  }
  return numberOf(row?.output ?? row?.quantity ?? row?.actual ?? row?.dailyTotal);
}

function hourlySlotValues(rows) {
  const slots = new Map();
  rows.forEach((row) => {
    const hours = row?.hours;
    if (hours && typeof hours === 'object' && !Array.isArray(hours)) {
      Object.entries(hours).forEach(([slot, quantity]) => {
        if (slot === 'day' || slot === 'DAY' || slot === '__day__') return;
        const value = Number(quantity);
        if (!Number.isFinite(value) || value <= 0) return;
        slots.set(slot, (slots.get(slot) || 0) + value);
      });
      return;
    }
    const slot = String(row?.hourSlot || row?.hour || '').trim();
    const value = hourlyValue(row);
    if (slot && value > 0) slots.set(slot, (slots.get(slot) || 0) + value);
  });
  return [...slots.entries()]
    .map(([slot, output]) => ({ slot, output }))
    .sort((a, b) => a.slot.localeCompare(b.slot, undefined, { numeric: true }));
}

export default function LineProductionPage() {
  const { getData, setRaw } = useData();
  const { isAdmin } = useRole();

  const [date, setDate] = useState(todayKey());
  const [query, setQuery] = useState('');
  const [lineFilter, setLineFilter] = useState('');
  const [selectedLine, setSelectedLine] = useState('');
  const [buyerFilter, setBuyerFilter] = useState('');
  const [orderFilter, setOrderFilter] = useState('');
  const [styleFilter, setStyleFilter] = useState('');
  const [poFilter, setPoFilter] = useState('');
  const [supervisorFilter, setSupervisorFilter] = useState('');
  const [notice, setNotice] = useState('');
  // The row a delete confirmation is asking about. Nothing is removed until YES.
  const [pendingDelete, setPendingDelete] = useState(null);
  // The row being edited in place, and the draft of the two figures that may change.
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({ achievement: '', line_no: '', supervisor: '' });
  const [rowError, setRowError] = useState('');

  const hourlyRows = getData('hourly-timesheet-rows');
  // The Master Order records the order details are joined from. Read once, here, so
  // the join is a lookup rather than a per-row scan of storage.
  const orders = getData(COLLECTIONS.ORDERS);
  const orderOptions = useMemo(() => styleSelectorOptions(orders), [orders]);
  const selectedOrderOption = orderOptions.find((option) => option.value === orderFilter) || null;
  const collection = monthlyCollectionFor(date);
  const monthlyRows = getData(collection);

  /**
   * Fills in every line that has employee output but no submitted total.
   *
   * Runs as an effect rather than during render because it WRITES: a render must not
   * have a side effect on storage. It is safe to run repeatedly — `applyAutoLineOutput`
   * is idempotent (one row per date + line), so re-running refreshes the derived
   * figures instead of adding to them.
   *
   * The write only happens when the result actually differs, so a steady state costs
   * nothing and cannot loop: `setRaw` with an equal list would re-render, re-run this
   * effect and write again forever.
   */
  useEffect(() => {
    if (!collection) return;
    const { records, added, replaced } = applyAutoLineOutput(monthlyRows, hourlyRows, date);
    const changed = added.length > 0 || replaced.length > 0
      || records.length !== monthlyRows.length;
    if (!changed) return;
    setRaw(collection, records);
    if (added.length > 0) {
      setNotice(
        `${added.length} line${added.length === 1 ? '' : 's'} had no submitted total — `
        + `calculated automatically from employee entries.`,
      );
    }
    // `monthlyRows` is intentionally not a dependency: this effect WRITES it, and
    // depending on it would re-run on its own output. `collection` and `date` change
    // together, and `hourlyRows` is the input that can actually make the result stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection, date, hourlyRows, setRaw]);

  /**
   * The day's rows, each enriched with its order details and its two due figures.
   *
   * Enriched in ONE pass here rather than re-joining inside the render: the table body,
   * the CSV export and the search all read the same derived row, so a column can never
   * show one order while the export writes another.
   */
  const dayRows = useMemo(() => {
    const day = dateKey(date);
    // The month's dues are computed across EVERY row of the month, not just the day's,
    // because "monthly due" is by definition a month-wide figure.
    const monthlyDue = monthlyDueByLine(monthlyRows);
    return (Array.isArray(monthlyRows) ? monthlyRows : [])
      .filter((r) => r && dateKey(r.date) === day)
      .map((r) => {
        const details = orderDetailsFor(r, orders);
        return {
          ...r,
          details,
          dailyDue: dueOf(r),
          monthlyDue: monthlyDue.get(String(r.line_no || '').trim().toLowerCase()) || 0,
        };
      })
      .sort((a, b) => Number(b.achievement || b.output || 0) - Number(a.achievement || a.output || 0));
  }, [monthlyRows, orders, date]);

  /** The search filter: line, order, supervisor, style, buyer or product. */
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return dayRows.filter((r) => {
      if (lineFilter && String(r.line_no || '').toLowerCase() !== lineFilter.toLowerCase()) return false;
      if (buyerFilter && r.details?.buyer !== buyerFilter) return false;
      if (orderFilter && !matchesSelectedOrder(r, r.details, selectedOrderOption?.order)) return false;
      if (styleFilter && r.details?.style !== styleFilter) return false;
      if (poFilter && poNumberOf(r.details?.order) !== poFilter) return false;
      if (supervisorFilter && String(r.supervisor || '') !== supervisorFilter) return false;
      if (!q) return true;
      return [
      r.line_no, r.order_no, r.supervisor, r.employee, r.style, r.process,
      // The joined order details are searchable too, so "H&M" or "Basic Tee" finds the
      // line without the reader having to know its order number.
      r.details?.buyer, r.details?.style, r.details?.item, r.details?.color,
      ].some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [dayRows, query, lineFilter, buyerFilter, orderFilter, selectedOrderOption, styleFilter, poFilter, supervisorFilter]);

  const lineOptions = useMemo(() => uniqueValues([
    ...dayRows.map((row) => row.line_no),
    ...hourlyRows.filter((row) => dateKey(row?.date) === dateKey(date)).map((row) => row.line_no || row.line),
  ]), [dayRows, hourlyRows, date]);
  const buyerOptions = useMemo(() => uniqueValues(dayRows.map((row) => row.details?.buyer)), [dayRows]);
  const styleOptions = useMemo(() => uniqueValues(dayRows.map((row) => row.details?.style)), [dayRows]);
  const poOptions = useMemo(() => uniqueValues(dayRows.map((row) => poNumberOf(row.details?.order))), [dayRows]);
  const supervisorOptions = useMemo(() => uniqueValues(dayRows.map((row) => row.supervisor)), [dayRows]);

  const hourlyDayRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hourlyRows.filter((row) => {
      if (!row || dateKey(row.date) !== dateKey(date) || String(row.entry_type || '') === 'line') return false;
      if (lineFilter && String(row.line_no || row.line || '').toLowerCase() !== lineFilter.toLowerCase()) return false;
      if (selectedLine && String(row.line_no || row.line || '').toLowerCase() !== selectedLine.toLowerCase()) return false;
      const details = orderDetailsFor(row, orders);
      if (buyerFilter && details.buyer !== buyerFilter) return false;
      if (orderFilter && !matchesSelectedOrder(row, details, selectedOrderOption?.order)) return false;
      if (styleFilter && details.style !== styleFilter) return false;
      if (poFilter && poNumberOf(details.order) !== poFilter) return false;
      if (supervisorFilter && String(row.supervisor || '') !== supervisorFilter) return false;
      if (!q) return true;
      return [
        row.line_no, row.line, row.order_no, row.style, row.employee, row.process,
        details.buyer, details.style, details.item,
      ].some((value) => String(value || '').toLowerCase().includes(q));
    });
  }, [
    hourlyRows, date, lineFilter, selectedLine, query, orders,
    buyerFilter, orderFilter, selectedOrderOption, styleFilter, poFilter, supervisorFilter,
  ]);

  const hourlySlots = useMemo(() => hourlySlotValues(hourlyDayRows), [hourlyDayRows]);
  const lineOverview = useMemo(
    () => filtered.map((row) => ({
      ...row,
      output: numberOf(row.achievement ?? row.output),
      target: numberOf(row.dailyTarget),
      achievementPercent: numberOf(row.achievementPercent),
      status: numberOf(row.dailyTarget) <= 0
        ? 'Target not set'
        : numberOf(row.achievement ?? row.output) > numberOf(row.dailyTarget)
          ? 'Above Target'
          : numberOf(row.achievement ?? row.output) >= numberOf(row.dailyTarget)
            ? 'On Target'
            : 'Below Target',
      operators: uniqueValues(hourlyDayRows
        .filter((entry) => String(entry.line_no || entry.line || '').toLowerCase() === String(row.line_no || '').toLowerCase())
        .map((entry) => entry.employee)),
    })).sort((a, b) => b.output - a.output),
    [filtered, hourlyDayRows],
  );
  const totalOperators = uniqueValues(hourlyDayRows.map((row) => row.employee)).length;
  const monthlyOutput = monthlyRows
    .filter((row) => {
      if (!row || String(row.date || '').slice(0, 7) !== date.slice(0, 7)) return false;
      if (lineFilter && String(row.line_no || '').toLowerCase() !== lineFilter.toLowerCase()) return false;
      const details = orderDetailsFor(row, orders);
      if (buyerFilter && details.buyer !== buyerFilter) return false;
      if (orderFilter && !matchesSelectedOrder(row, details, selectedOrderOption?.order)) return false;
      if (styleFilter && details.style !== styleFilter) return false;
      if (poFilter && poNumberOf(details.order) !== poFilter) return false;
      if (supervisorFilter && String(row.supervisor || '') !== supervisorFilter) return false;
      const q = query.trim().toLowerCase();
      return !q || [
        row.line_no, row.order_no, row.supervisor, row.style, row.process,
        ...Object.values(details || {}),
      ].some((value) => String(value || '').toLowerCase().includes(q));
    })
    .reduce((sum, row) => sum + numberOf(row.achievement ?? row.output ?? row.quantity), 0);

  /** The day's totals, across every row shown. */
  const totals = useMemo(() => {
    const output = filtered.reduce((sum, r) => sum + Number(r.achievement || r.output || 0), 0);
    const target = filtered.reduce((sum, r) => sum + Number(r.dailyTarget || 0), 0);
    const autoCount = filtered.filter(isAutoLineRecord).length;
    return {
      output,
      target,
      autoCount,
      dailyDue: filtered.reduce((sum, r) => sum + r.dailyDue, 0),
      monthlyDue: filtered.reduce((sum, r) => sum + r.monthlyDue, 0),
      achievement: target > 0 ? Math.round((output / target) * 1000) / 10 : 0,
    };
  }, [filtered]);

  /** Writes the month's rows back, and keeps the day-level row in step. */
  function saveMonth(nextRows, message) {
    if (!collection) return;
    setRaw(collection, nextRows);
    // The Overall Summary and the KPI cards read `daily-production`, so the day's
    // rows are re-derived there too. Without this an edited or deleted line would
    // keep its old figure on the summary until something else rewrote that day.
    syncDayRows(nextRows);
    if (message) setNotice(message);
  }

  /**
   * Rebuilds the day's `daily-production` rows from the month's line records.
   *
   * Only the rows this screen owns are touched (`source: 'line-output'`), so a row
   * another module wrote for the same day is left exactly as it was.
   */
  function syncDayRows(nextRows) {
    const day = dateKey(date);
    const dailyRows = getData('daily-production');
    const others = (Array.isArray(dailyRows) ? dailyRows : []).filter(
      (r) => !(r && r.source === 'line-output' && dateKey(r.date) === day),
    );
    const mine = (Array.isArray(nextRows) ? nextRows : [])
      .filter((r) => r && dateKey(r.date) === day)
      .map(lineOutputDailyRow);
    setRaw('daily-production', [...others, ...mine]);
  }

  /** Opens one row for in-place editing. Nothing is written until Save. */
  function startEdit(row) {
    setEditingId(row.id);
    setDraft({
      achievement: String(row.achievement ?? row.output ?? ''),
      line_no: String(row.line_no || ''),
      supervisor: String(row.supervisor || ''),
    });
    setRowError('');
    setNotice('');
  }

  /**
   * Saves the edited row.
   *
   * A row edited by hand stops being an auto row: the supervisor has now stated the
   * figure themselves, so it is marked as submitted and the fallback will leave it
   * alone from then on — otherwise the next sync would overwrite the correction with
   * the sum it was derived from.
   */
  function commitEdit(row) {
    const output = Number(draft.achievement);
    if (!Number.isFinite(output) || output < 0) {
      setRowError('The output must be a number of pieces, 0 or more.');
      return;
    }
    const target = Number(row.dailyTarget || 0);
    const next = monthlyRows.map((r) => (r.id === row.id ? {
      ...r,
      achievement: output,
      quantity: output,
      output,
      line_no: draft.line_no.trim(),
      supervisor: draft.supervisor.trim(),
      // Naming a supervisor makes it a submitted entry; the fallback marker goes.
      source: draft.supervisor.trim() ? undefined : AUTO_LINE_SOURCE,
      achievementPercent: target > 0 ? Math.round((output / target) * 1000) / 10 : 0,
      savedAt: new Date().toISOString(),
    } : r));
    saveMonth(next, `${row.line_no || 'Line'} updated to ${output.toLocaleString()} pcs.`);
    setEditingId(null);
    setDraft({ achievement: '', line_no: '', supervisor: '' });
    setRowError('');
  }

  /** Removes one row from the month. Confirmed first — there is no undo. */
  function confirmRemove() {
    const row = pendingDelete;
    setPendingDelete(null);
    if (!row) return;
    const next = monthlyRows.filter((r) => r.id !== row.id);
    saveMonth(next, `${row.line_no || 'Line'} removed from ${date}.`);
    // The row is gone, so the fallback may legitimately re-derive it on the next
    // effect run — which is correct: if employees really did record that line's
    // output, the derived figure belongs on the table. Say so, rather than leaving
    // the reader thinking a delete silently came back.
    if (isAutoLineRecord(row)) {
      setNotice((prev) => `${prev} It was a calculated row, so it will reappear if employee entries still cover that line.`);
    }
  }

  function exportRows() {
    if (filtered.length === 0) {
      window.alert('No line production records to export for the selected day.');
      return;
    }
    downloadCSV(`line-production-${date}.csv`, filtered.map((r) => ({
      date: r.date,
      line_no: r.line_no,
      order_no: r.order_no,
      // The joined order details, written from the SAME derived row the table renders,
      // so the export can never disagree with the screen.
      buyer: r.details?.buyer || '',
      style: r.details?.style || r.style || '',
      item: r.details?.item || '',
      po_qty: r.details?.po_qty === '' ? '' : r.details?.po_qty,
      color: r.details?.color || '',
      supervisor: r.supervisor,
      source: isAutoLineRecord(r) ? 'Auto (from employee entries)' : 'Submitted',
      achievement: r.achievement ?? r.output,
      dailyTarget: r.dailyTarget,
      achievementPercent: r.achievementPercent,
      dailyDue: r.dailyDue,
      monthlyDue: r.monthlyDue,
    })), [
      { name: 'date', label: 'Date' },
      { name: 'line_no', label: 'Line' },
      { name: 'order_no', label: 'Order No' },
      { name: 'buyer', label: 'Buyer' },
      { name: 'style', label: 'Style No' },
      { name: 'item', label: 'Product / Item' },
      { name: 'po_qty', label: 'PO Qty' },
      { name: 'color', label: 'Color' },
      { name: 'supervisor', label: 'Supervisor' },
      { name: 'source', label: 'Source' },
      { name: 'achievement', label: 'Line Output' },
      { name: 'dailyTarget', label: 'Daily Target' },
      { name: 'achievementPercent', label: 'Achievement %' },
      { name: 'dailyDue', label: 'Daily Due' },
      { name: 'monthlyDue', label: 'Monthly Due' },
    ]);
  }

  return (
    <div className="module">
      {notice && <div className="erp-notice erp-notice-success dp-notice">{notice}</div>}
      {rowError && (
        <div className="erp-notice erp-notice-error dp-notice" role="alert">{rowError}</div>
      )}

      <div className="lp-bar">
        <label className="form-field">
          <span>Working Day</span>
          <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setNotice(''); }} />
        </label>
        <label className="form-field lp-search">
          <span>Search</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search line, order, buyer or product…"
            aria-label="Search line production"
          />
        </label>
        <label className="form-field">
          <span>Production Line</span>
          <select value={lineFilter} onChange={(e) => setLineFilter(e.target.value)} aria-label="Filter by production line">
            <option value="">All Lines</option>
            {lineOptions.map((line) => <option key={line} value={line}>{line}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Buyer</span>
          <select value={buyerFilter} onChange={(e) => setBuyerFilter(e.target.value)} aria-label="Filter by buyer">
            <option value="">All Buyers</option>
            {buyerOptions.map((buyer) => <option key={buyer} value={buyer}>{buyer}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Style No</span>
          <select value={orderFilter} onChange={(e) => setOrderFilter(e.target.value)} aria-label="Filter by style">
            <option value="">All styles</option>
            {orderOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>PO No</span>
          <select value={poFilter} onChange={(e) => setPoFilter(e.target.value)} aria-label="Filter by purchase order number">
            <option value="">All POs</option>
            {poOptions.map((po) => <option key={po} value={po}>{po}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Style</span>
          <select value={styleFilter} onChange={(e) => setStyleFilter(e.target.value)} aria-label="Filter by style">
            <option value="">All Styles</option>
            {styleOptions.map((style) => <option key={style} value={style}>{style}</option>)}
          </select>
        </label>
        <label className="form-field">
          <span>Supervisor</span>
          <select
            value={supervisorFilter}
            onChange={(e) => setSupervisorFilter(e.target.value)}
            aria-label="Filter by supervisor"
          >
            <option value="">All Supervisors</option>
            {supervisorOptions.map((supervisor) => <option key={supervisor} value={supervisor}>{supervisor}</option>)}
          </select>
        </label>
        <button
          type="button"
          className="btn btn-outline"
          onClick={exportRows}
          disabled={filtered.length === 0}
        >
          ⬇ Export
        </button>
      </div>

      <div className="lp-kpis">
        <div className="lp-kpi">
          <span className="lp-kpi-label">Line Output</span>
          <strong>{totals.output.toLocaleString()} pcs</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Daily Target</span>
          <strong>{totals.target.toLocaleString()} pcs</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Achievement</span>
          <strong>{totals.target > 0 ? `${totals.achievement}%` : '—'}</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Lines</span>
          <strong>{filtered.length}</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Active Operators</span>
          <strong>{totalOperators}</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Calculated</span>
          <strong>{totals.autoCount}</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Daily Due</span>
          <strong>{totals.dailyDue.toLocaleString()} pcs</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Monthly Due</span>
          <strong>{totals.monthlyDue.toLocaleString()} pcs</strong>
        </div>
        <div className="lp-kpi">
          <span className="lp-kpi-label">Monthly Production</span>
          <strong>{monthlyOutput.toLocaleString()} pcs</strong>
        </div>
      </div>

      <section className="lp-dashboard-section" aria-label="Line production overview">
        <div className="lp-section-heading">
          <div>
            <h3>Production Line Overview</h3>
            <p>Daily output and target status by line.</p>
          </div>
          {selectedLine && (
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedLine('')}>
              Clear line selection
            </button>
          )}
        </div>
        {lineOverview.length === 0 ? (
          <p className="lp-dashboard-empty">No line production is available for this date and filter.</p>
        ) : (
          <div className="lp-line-cards">
            {lineOverview.map((line) => (
              <button
                type="button"
                key={line.id}
                className={`lp-line-card${selectedLine === line.line_no ? ' is-selected' : ''}`}
                onClick={() => setSelectedLine((current) => current === line.line_no ? '' : line.line_no)}
                aria-pressed={selectedLine === line.line_no}
              >
                <span className="lp-line-card-head">
                  <strong>{line.line_no || 'Unassigned Line'}</strong>
                  <span className={`lp-status lp-status-${line.status.toLowerCase().replaceAll(' ', '-')}`}>{line.status}</span>
                </span>
                <span className="lp-line-card-order">
                  {[line.details?.buyer, line.order_no, line.details?.style].filter(Boolean).join(' · ') || 'Order details unavailable'}
                </span>
                <span className="lp-line-card-metrics">
                  <span><small>Output</small><strong>{line.output.toLocaleString()} pcs</strong></span>
                  <span><small>Target</small><strong>{line.target ? `${line.target.toLocaleString()} pcs` : 'Not set'}</strong></span>
                </span>
                <span className="lp-progress-track" aria-label={`Achievement ${line.achievementPercent}%`}>
                  <span style={{ width: `${Math.min(100, Math.max(0, line.achievementPercent))}%` }} />
                </span>
                <span className="lp-line-card-foot">
                  <span>{line.target ? `${line.achievementPercent}% achievement` : 'Achievement unavailable'}</span>
                  <span>{line.operators.length} operators</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="lp-dashboard-section lp-hourly-panel" aria-label="Hourly production">
        <div className="lp-section-heading">
          <div>
            <h3>Hourly Production</h3>
            <p>{selectedLine ? `Output by hour for ${selectedLine}.` : 'Output by hour from employee production entries.'}</p>
          </div>
          <strong>{hourlyDayRows.reduce((sum, row) => sum + hourlyValue(row), 0).toLocaleString()} pcs</strong>
        </div>
        {hourlySlots.length === 0 ? (
          <p className="lp-dashboard-empty">No hourly production entries are available for this date and filter.</p>
        ) : (
          <div className="lp-hourly-chart" role="img" aria-label="Hourly production output chart">
            {hourlySlots.map((slot) => {
              const max = Math.max(...hourlySlots.map((entry) => entry.output), 1);
              const height = Math.max(4, Math.round((slot.output / max) * 100));
              return (
                <div className="lp-hourly-bar-group" key={slot.slot}>
                  <span className="lp-hourly-value">{slot.output.toLocaleString()}</span>
                  <span className="lp-hourly-bar" style={{ height: `${height}%` }} />
                  <span className="lp-hourly-label">{slot.slot}</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="table-wrap lp-table-wrap">
        <table className="dp-table lp-table">
          <thead>
            {/* The order-detail columns sit between Order No and Supervisor, because
                they are the order's own attributes: a reader scans left to right as
                "which line, which order, and what is that order". */}
            <tr className="lp-thead-row sticky top-0 z-10 bg-surface">
              <th style={{ width: 100 }}>Line</th>
              <th style={{ width: 120 }}>Order No</th>
              <th style={{ width: 110 }}>Buyer</th>
              <th style={{ width: 120 }}>Style No</th>
              <th style={{ width: 150 }}>Product / Item</th>
              <th style={{ width: 100 }}>PO Qty</th>
              <th style={{ width: 130 }}>Color</th>
              <th style={{ width: 140 }}>Supervisor</th>
              <th style={{ width: 120 }}>Source</th>
              <th style={{ width: 120 }}>Line Output</th>
              <th style={{ width: 120 }}>Daily Target</th>
              <th style={{ width: 110 }}>Achievement</th>
              <th style={{ width: 110 }}>Daily Due</th>
              <th style={{ width: 120 }}>Monthly Due</th>
              {isAdmin && <th style={{ width: 120 }}>Action</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={isAdmin ? 15 : 14} className="empty-row">
                  {dayRows.length === 0
                    ? 'No line output recorded for this day yet — record employee work on Hourly Production and the line totals are calculated automatically.'
                    : 'No line matches that search.'}
                </td>
              </tr>
            )}
            {filtered.map((row) => {
              const isEditing = editingId === row.id;
              const auto = isAutoLineRecord(row);
              return (
                <tr key={row.id} className={isEditing ? 'dp-row-editing' : undefined}>
                  <td className="dp-strong">
                    {isEditing ? (
                      <input
                        className="dp-remark-input"
                        value={draft.line_no}
                        onChange={(e) => setDraft((d) => ({ ...d, line_no: e.target.value }))}
                        aria-label={`Line for ${row.line_no || 'this row'}`}
                      />
                    ) : (row.line_no || '—')}
                  </td>
                  <td>{row.order_no || EMPTY_CELL}</td>
                  {/* The order details, joined from the Master Order record. Each cell
                      states WHERE its value came from when the join found nothing, so
                      a dash is never ambiguous. */}
                  <td>{row.details?.buyer || <span className="lp-missing" title="No Master Order record matches this order number.">{EMPTY_CELL}</span>}</td>
                  <td>{row.details?.style || <span className="lp-missing" title="No style on the Master Order record.">{EMPTY_CELL}</span>}</td>
                  <td>{row.details?.item || <span className="lp-missing" title="No product name on the Master Order record.">{EMPTY_CELL}</span>}</td>
                  <td className="mono-cell">
                    {row.details?.po_qty === '' || row.details?.po_qty === undefined
                      ? <span className="lp-missing" title="No PO quantity on the Master Order record.">{EMPTY_CELL}</span>
                      : Number(row.details.po_qty).toLocaleString()}
                  </td>
                  <td>{row.details?.color || <span className="lp-missing" title="No colour on the Master Order record.">{EMPTY_CELL}</span>}</td>
                  <td>
                    {isEditing ? (
                      <input
                        className="dp-remark-input"
                        value={draft.supervisor}
                        onChange={(e) => setDraft((d) => ({ ...d, supervisor: e.target.value }))}
                        placeholder="Supervisor name"
                        aria-label="Supervisor for this line"
                      />
                    ) : (row.supervisor || (auto ? '—' : row.employee || '—'))}
                  </td>
                  <td>
                    {/* Where the figure came from, stated on every row. The tooltip on
                        a calculated row says exactly what was summed, so an
                        unexplained number never appears on the table. */}
                    {auto ? (
                      <span className="lp-badge lp-badge-auto" title={autoLineTooltip(row)}>
                        Calculated
                      </span>
                    ) : (
                      <span className="lp-badge lp-badge-manual" title="Submitted as a Total Line Output entry.">
                        Submitted
                      </span>
                    )}
                  </td>
                  <td className="mono-cell">
                    {isEditing ? (
                      <input
                        className="dp-remark-input"
                        type="number"
                        min="0"
                        value={draft.achievement}
                        onChange={(e) => setDraft((d) => ({ ...d, achievement: e.target.value }))}
                        aria-label="Line output pieces"
                      />
                    ) : (
                      <span className="dp-strong">{Number(row.achievement || row.output || 0).toLocaleString()}</span>
                    )}
                  </td>
                  <td className="mono-cell">{Number(row.dailyTarget || 0).toLocaleString()}</td>
                  <td className="mono-cell">
                    {Number(row.dailyTarget || 0) > 0 ? `${row.achievementPercent}%` : EMPTY_CELL}
                  </td>
                  {/* How far short of the day's target the line finished. Zero is
                      stated as "Met" rather than 0, so a line that hit its plan is
                      never confused with a line that has no target at all. */}
                  <td className="mono-cell">
                    {row.dailyDue > 0
                      ? <span className="lp-due" title={`${row.dailyDue.toLocaleString()} pcs short of the day's target.`}>{row.dailyDue.toLocaleString()}</span>
                      : <span className="lp-met" title="The day's target was met.">Met</span>}
                  </td>
                  {/* The same shortfall accumulated over the month's rows for this line. */}
                  <td className="mono-cell">
                    {row.monthlyDue > 0
                      ? <span className="lp-due" title={`${row.monthlyDue.toLocaleString()} pcs short across this month's entries for ${row.line_no || 'this line'}.`}>{row.monthlyDue.toLocaleString()}</span>
                      : <span className="lp-met" title="No shortfall recorded this month.">Met</span>}
                  </td>
                  {isAdmin && (
                    <td className="row-actions">
                      {isEditing ? (
                        <>
                          <button className="btn btn-outline btn-sm" onClick={() => commitEdit(row)}>Save</button>
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() => { setEditingId(null); setDraft({ achievement: '', line_no: '', supervisor: '' }); setRowError(''); }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="btn-icon"
                            title={`Edit ${row.line_no || 'this line'}`}
                            aria-label={`Edit ${row.line_no || 'this line'}`}
                            onClick={() => startEdit(row)}
                          >
                            ✏️
                          </button>
                          <button
                            className="btn-icon"
                            title={`Delete ${row.line_no || 'this line'}`}
                            aria-label={`Delete ${row.line_no || 'this line'}`}
                            onClick={() => setPendingDelete(row)}
                          >
                            🗑️
                          </button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this line record?"
        message={pendingDelete
          ? `${pendingDelete.line_no || 'This line'} — ${Number(pendingDelete.achievement || pendingDelete.output || 0).toLocaleString()} pcs on ${date}. `
            + (isAutoLineRecord(pendingDelete)
              ? 'It was calculated from employee entries, so it will be recalculated if those entries still cover this line.'
              : 'This removes the submitted figure from the month.')
          : ''}
        confirmLabel="Delete"
        danger
        onConfirm={confirmRemove}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
