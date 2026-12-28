import React, { Fragment, useEffect, useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
// The DAILY PRODUCTION colour control — the SAME `MultiSelectDropdown` the Daily
// Production sheet's Colour field renders (via ColorTagInput): a compact box with the
// chosen colours as chips, a "+N more" badge, and a searchable CHECKBOX list that stays
// open while several colours are ticked. Using the shared component means the two
// screens cannot drift apart in look or behaviour.
import MultiSelectDropdown from './MultiSelectDropdown';
import SearchableSelect from './SearchableSelect';
// The Process Sheet Upload module's collection, so the Process dropdown offers exactly
// the operations a merchandiser uploaded for the selected style — no second list.
import { COLLECTIONS } from '../config/orderWorkflow';
import {
  findOrderForRecord,
  styleSelectorOptions,
  colorsOf,
  joinValues,
  splitValues,
  processNamesForStyle,
} from '../config/orderWorkflow';
import {
  finishingOrderDetails,
  finishingTotalsForOrder,
  finishingNumber,
} from '../config/finishingProduction';

import { DIRECTORY_COLLECTION, supervisorNames } from '../config/employeeDirectory';
// The shared roster builder every production form uses, so the Type → Employee box
// offers the SAME complete Manpower Management list as Hourly / Daily Production.
import { employeeOptions as buildEmployeeOptions } from '../config/dailyProductionForm';
// The Cutting Report's own live sources and pure row builder, so the colour-wise cut
// quantity a colour's Rest is measured against is read from the SAME records the
// Cutting Report shows — never a second, hand-kept figure.
import { useCuttingSources } from '../hooks/useCuttingProduction';
import { useErpData } from '../context/ErpDataContext';
import { cuttingReportRows, mergeCuttingEntries } from '../config/cuttingProduction';
// The app's CSV writer, so `Export` downloads the sheet in the same format the other
// modules export.
import { downloadCSV } from '../utils/csv';

const QUANTITY_FIELDS = [
  'clean_finish',
  'clean_rest',
  'iron_finish',
  'iron_rest',
  'final_finish',
  'final_rest',
  'final_repair',
  'final_reject',
  'repair_qt',
  'warehouse_finish',
  'warehouse_rest',
];

/**
 * The figures a colour card types, in the order the card shows them.
 *
 * They keep their stored names so the report, the table and every existing reader
 * find them unchanged; a colour entry is only how they are ARRANGED on screen.
 *
 *   1 Clean Finish
 *   2 Iron Finish
 *   3 Repair
 *   4 Reject
 *   5 Final Control (the old `final_finish` figure, relabelled)
 *   6 Topper
 *   7 Rest          DERIVED — Cutting Report colour qty − Final Control (read-only)
 *   8 Packing       numeric, typed (independent of Rest)
 *
 * `Rest` is not typed: it is computed from the Cutting Report and stored under
 * `entry_rest`, so the report, the TOTAL row and every existing reader keep the key
 * they already use. See `restOf`. */
const COLOR_QUANTITY_FIELDS = [
  { field: 'clean_finish', label: 'Clean Finish', placeholder: 'e.g. 480' },
  { field: 'iron_finish', label: 'Iron Finish', placeholder: 'e.g. 460' },
  { field: 'final_repair', label: 'Repair', placeholder: 'e.g. 12' },
  { field: 'final_reject', label: 'Reject', placeholder: 'e.g. 4' },
  { field: 'final_finish', label: 'Final Control', placeholder: 'e.g. 450' },
  { field: 'toper_finish', label: 'Topper', placeholder: 'e.g. 455' },
  // Read-only: the value is cutting qty − final control (see `restOf`).
  { field: 'entry_rest', label: 'Rest', computed: true },
  { field: 'packing_qty', label: 'Packing', placeholder: 'e.g. 440' },
];

function emptyPlanRow() {
  return { line: '', style: '', model: '', color: '', target_pcs: '' };
}

function todayKey() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** One colour's six clean finishing figures, all blank. */
function emptyColorEntry() {
  return Object.fromEntries(COLOR_QUANTITY_FIELDS.map(({ field }) => [field, '']));
}

/**
 * A colour card is held as `{ color, entry }`, where `color` is the colour NAME and
 * `entry` is the six figures. The card is identified by the colour itself, so the
 * same colour can never open two blocks and removing one leaves the rest intact.
 */
function emptyEntry(date = todayKey()) {
  return {
    date,
    orderSelection: '',
    style: '',
    orderId: '',
    order_no: '',
    po_no: '',
    buyer: '',
    color: '',
    po_qty: '',
    floor: '',
    line: '',
    table: '',
    total_persons: '',
    supervisor: '',
    clean_finish: '',
    clean_rest: '',
    iron_finish: '',
    iron_rest: '',
    iron_topers: [],
    final_finish: '',
    final_rest: '',
    final_repair: '',
    final_reject: '',
    repair_qt: '',
    warehouse_finish: '',
    warehouse_rest: '',
    entry_rest: '',
    tomorrow_total_finish_target: '',
    plan_rows: [emptyPlanRow()],
    machines_need: '',
    trimmed_qty: '',
    ironed_qty: '',
    packed_qty: '',
    alter_qty: '',
    reject_qty: '',
    manpower: '',
    hours: '',
    remarks: '',
    // ---- COLOUR-WISE BLOCKS ----
    // The colours this entry covers, and one six-figure block per colour. Typed on
    // the colour cards; the single entry that is saved is the SUM of them.
    colorRows: [],
    colorEntries: {},
    // ---- TYPE → EMPLOYEE → PROCESS → PER-COLOUR OUTPUT ----
    // A parallel way to record output (see the module comment on the Type constants):
    // the Type picked, the employee (only for Type = Employee), the processes picked
    // from that style's Process Sheet, and one quantity per process per colour.
    entry_type: '',
    finishing_employee: '',
    finishing_processes: [],
    employee_outputs: {},
    // Which cards are currently open on this screen (a colour can be picked without
    // a card, and a card can be closed without losing its figures). `finishing` is
    // editing ONE saved colour row: that row's own figures are the card's.
  };
}

function displayNumber(value) {
  return Number(value || 0).toLocaleString();
}

function entryQuantity(value) {
  return value === undefined || value === null || value === '' ? '' : finishingNumber(value);
}

/** Case-insensitive, trimmed key for a colour name. */
function colorKey(name) {
  return String(name || '').trim().toLowerCase();
}

/** One colour's figures, as its own object. `rest` is the DERIVED Rest (see `restOf`). */
export function colorSum(entry = {}) {
  return {
    clean: finishingNumber(entry.clean_finish),
    iron: finishingNumber(entry.iron_finish),
    toper: finishingNumber(entry.toper_finish),
    final: finishingNumber(entry.final_finish),
    repair: finishingNumber(entry.final_repair),
    reject: finishingNumber(entry.final_reject),
    rest: finishingNumber(entry.entry_rest),
    packing: finishingNumber(entry.packing_qty),
  };
}

/**
 * A colour's REST — Cutting Report colour quantity minus Final Control.
 *
 * The Cutting Report is the source of the colour-wise quantity that entered finishing,
 * so Rest is what has not yet passed Final Control:
 *
 *     Rest = max(0, Cutting colour qty − Final Control)
 *
 * When no cutting figure is known for the colour the answer is not a guess: it is 0,
 * because there is no quantity to subtract Final Control from. The card states which
 * of the two it is (see `FinishingColorCard`), so a 0 is never mistaken for a real
 * balance. The value is STORED on the card's `entry_rest`, which is the key the report
 * and the TOTAL row already read.
 */
export function restOf(entry = {}, cuttingQty = 0) {
  const cut = finishingNumber(cuttingQty);
  const final = finishingNumber(entry.final_finish);
  return Math.max(0, cut - final);
}

/** One colour's passable share: final finish out of clean finish. */
export function colorFinishRate(entry = {}) {
  const { clean, final } = colorSum(entry);
  if (clean <= 0) return 0;
  return Math.round((final / clean) * 1000) / 10;
}

/**
 * The sums of every colour card — the figures the entry, the KPIs, the table row
 * and the report are all built from. Only cards that carry a figure are counted, so
 * an empty card never adds a phantom zero row.
 */
export function colorTotals(colorEntries = {}) {
  return Object.values(colorEntries || {}).reduce((totals, entry) => {
    const row = colorSum(entry);
    return {
      clean: totals.clean + row.clean,
      iron: totals.iron + row.iron,
      toper: totals.toper + row.toper,
      final: totals.final + row.final,
      repair: totals.repair + row.repair,
      reject: totals.reject + row.reject,
      rest: totals.rest + row.rest,
      packing: totals.packing + row.packing,
    };
  }, { clean: 0, iron: 0, toper: 0, final: 0, repair: 0, reject: 0, rest: 0, packing: 0 });
}

/** True when a colour card carries at least one figure. */
export function colorHasFigures(entry = {}) {
  return Object.values(colorSum(entry)).some((value) => value > 0);
}

function savedOrderSelection(row, options, orders) {
  const order = findOrderForRecord(orders, row);
  if (order) {
    const option = options.find((entry) => (
      String(entry.order.id ?? entry.order.orderId ?? '') === String(order.id ?? order.orderId ?? '')
      || (
        String(entry.order.order_no || entry.order.orderNo || '') === String(order.order_no || order.orderNo || '')
        && String(entry.order.style || entry.order.styleNo || '') === String(order.style || order.styleNo || '')
      )
    ));
    if (option) return option.value;
  }
  const style = row.style || row.styleNo || '';
  return style ? `saved:${style}:${row.order_no || row.orderNo || ''}` : '';
}

function reportDataFromRecord(record, order, colorRows = []) {
  const details = finishingOrderDetails(order || record);
  const read = (...keys) => {
    for (const key of keys) {
      if (record[key] !== undefined && record[key] !== null && record[key] !== '') return record[key];
    }
    return '';
  };
  const ironTopers = Array.isArray(record.iron_topers)
    ? record.iron_topers
    : (record.toper ? [{ name: record.toper, finish: '', rest: '' }] : []);
  const clientStyle = [record.buyer || details.buyer, record.style || record.styleNo || details.style].filter(Boolean).join(' / ');
  const orderNo = record.order_no || record.orderNo || details.orderNo;
  const color = record.color || details.color;
  const value = reportValue;
  const quantity = reportQuantity;
  // The FIRST value that is actually filled in. `??` is not enough here: a saved record
  // stores an unused figure as an EMPTY STRING (e.g. `repair_qt: ''`), and `'' ?? x`
  // keeps the `''` instead of falling through to the real figure. That is exactly why
  // the Repair / Topper cells came out blank even though the value was saved.
  const firstFilled = (...values) => values.find((cell) => (
    cell !== undefined && cell !== null && String(cell).trim() !== ''
  ));

  // ---- ONE ROW PER COLOUR ----
  // The report is a per-colour sheet, so every section carries a FLAT list of colours
  // (`sections.*.colours`), never one joined "Navy, Black" string. When the caller
  // supplies the saved per-colour rows (`colorRows`: one `finishing-production` record
  // per colour) each colour gets its own row with its own figures. When it does not
  // (a legacy single-colour record) the record's own colour is the one row. Either
  // way the totals (`cleanFinish`, `finalFinish`, …) are unchanged and are still read
  // from the record, so every existing reader of `data` keeps working.
  const perColor = Array.isArray(colorRows) && colorRows.length > 0 ? colorRows : null;
  const sectionColours = (pick) => (perColor ? perColor.map((row) => pick(row)) : [pick(record)]);
  // EVERY record carries a colour: a record saved without `color` falls back to its
  // style's colour, so a row is never left with an empty Colour cell. When the sheet
  // PREVIEWS the entry being built (its `color` is the order's joined list), the
  // per-colour row's own colour always wins.
  const colourCell = (row) => value((row && row.color) || (perColor ? '' : color));
  const colourOf = colourCell;
  const clientOf = (row) => value([row.buyer || details.buyer, row.style || row.styleNo || details.style].filter(Boolean).join(' / ') || clientStyle);
  const orderOf = (row) => value(row.order_no || row.orderNo || orderNo);
  const cleanColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    finish: quantity(row.clean_finish ?? row.trimmed_qty ?? row.checked_qty),
    rest: quantity(row.clean_rest),
  }));
  const ironColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    finish: quantity(row.iron_finish ?? row.ironed_qty ?? row.pressed_qty),
    rest: quantity(row.iron_rest),
  }));
  // Toper: the Topper figure typed on each colour card is stored on that colour's own
  // `toper_finish`, so the TOPER section reads it DIRECTLY, one row per colour. A legacy
  // record that kept its topers on `iron_topers` is only used when no colour carries a
  // `toper_finish` — otherwise a stale, all-blank `iron_topers` array would shadow the
  // real figures and leave the whole section empty.
  const toperFromColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    finish: quantity(firstFilled(row.toper_finish)),
    rest: quantity(firstFilled(row.toper_rest, row.iron_rest)),
  }));
  const toperFromLegacy = ironTopers
    // A toper is listed when ANY figure was entered — 0 counts, a blank does not.
    .filter((toper) => firstFilled(toper.finish, toper.rest) !== undefined)
    .map((toper) => ({
      clientStyle: value(clientStyle),
      orderNo: value(orderNo),
      colour: value(toper.name || color),
      finish: quantity(firstFilled(toper.finish)),
      rest: quantity(firstFilled(toper.rest)),
    }));
  const coloursHaveToper = (perColor || [record]).some((row) => (
    row && firstFilled(row.toper_finish) !== undefined
  ));
  const toperColours = coloursHaveToper || toperFromLegacy.length === 0
    ? toperFromColours
    : toperFromLegacy;
  const finalColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    finish: quantity(row.final_finish),
    rest: quantity(row.final_rest),
    repair: quantity(row.final_repair ?? row.alter_qty),
    reject: quantity(row.final_reject ?? row.reject_qty ?? row.reject_pcs),
  }));
  const repairColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    // The Repair figure is typed on the colour card as `final_repair`; `repair_qt` is the
    // older key, kept as a fallback. `firstFilled` (not `??`) is essential: an unused
    // `repair_qt` is saved as `''`, and `'' ?? final_repair` would blank the cell.
    qt: quantity(firstFilled(row.repair_qt, row.final_repair, row.alter_qty)),
  }));
  const warehouseColours = sectionColours((row) => ({
    clientStyle: clientOf(row), orderNo: orderOf(row), colour: colourOf(row),
    finish: quantity(row.warehouse_finish ?? row.packed_qty ?? row.final_qty ?? row.quantity),
    rest: quantity(row.warehouse_rest ?? row.entry_rest),
  }));

  return {
    date: record.date || '',
    totalPersons: read('total_persons', 'manpower'),
    supervisor: record.supervisor || '',
    clientStyle,
    orderNo,
    color,
    cleanFinish: read('clean_finish', 'trimmed_qty', 'checked_qty'),
    cleanRest: read('clean_rest'),
    ironFinish: read('iron_finish', 'ironed_qty', 'pressed_qty'),
    ironRest: read('iron_rest'),
    ironTopers,
    finalFinish: read('final_finish'),
    finalRest: read('final_rest'),
    finalRepair: read('final_repair', 'alter_qty'),
    finalReject: read('final_reject', 'reject_qty', 'reject_pcs'),
    repairQt: read('repair_qt'),
    warehouseFinish: read('warehouse_finish', 'packed_qty', 'final_qty', 'quantity'),
    warehouseRest: read('warehouse_rest'),
    tomorrowTarget: read('tomorrow_total_finish_target'),
    planRows: Array.isArray(record.plan_rows) ? record.plan_rows : [],
    machinesNeed: record.machines_need || '',
    // The per-colour rows every production section renders, one `<tr>` per colour.
    sections: {
      clean: { colours: cleanColours },
      iron: { colours: ironColours },
      toper: { colours: toperColours },
      final: { colours: finalColours },
      repair: { colours: repairColours },
      warehouse: { colours: warehouseColours },
    },
  };
}

function reportValue(value) {
  return value === undefined || value === null || value === '' ? '—' : value;
}

function reportQuantity(value) {
  return value === undefined || value === null || value === '' ? '—' : displayNumber(value);
}

/** The sections a blank sheet always shows, whatever was entered. */
const REPORT_MIN_ROWS = 2;

/** The `3. Machines NEED` box is a fixed 2 x 5 grid — two rows, five columns. */
const MACHINES_NEED_ROWS = [0, 1];
const MACHINES_NEED_COLUMNS = [0, 1, 2, 3, 4];

/** True when a per-colour row carries a real figure (anything but a dash). */
function hasFigureRow(row) {
  return row && Object.keys(row).some((key) => {
    if (key === 'clientStyle' || key === 'orderNo' || key === 'colour' || key === 'key') return false;
    const cell = row[key];
    return cell !== '—' && cell !== undefined && cell !== null && String(cell).trim() !== '';
  });
}

/**
 * Turns ONE section's per-colour rows into the table it renders.
 *
 *  * Only colours ACTUALLY ENTERED are shown — a colour with no figure in this section
 *    is dropped, so the sheet never lists a colour nobody typed into.
 *  * The sheet always keeps its baseline of `minRows` rows (2 by default): a short
 *    section is topped up with clean blank filler rows, and it expands by itself as
 *    soon as more colours are entered.
 *  * `Client / Style` and `Order No.` are merged (`rowSpan`) across the colour rows of
 *    the SAME order/style, while Colour / Finish / Rest / Repair / Reject / QT stay in
 *    their own cell on every colour's row.
 *
 * Returns `{ spans, rows }`, where `spans[columnKey][rowIndex]` is `{ value, rowSpan }`
 * with `rowSpan: 0` meaning "covered by the cell above — render nothing".
 */
function groupSectionRows(section, columns, minRows = REPORT_MIN_ROWS) {
  // 1. Only the colours that were entered in THIS section.
  const entered = (section && Array.isArray(section.colours) ? section.colours : [])
    .filter(hasFigureRow);
  // 2. The baseline: the entered colours, topped up to the minimum with blank rows.
  const rows = entered.map((colour) => ({ ...colour, key: colour.colour }));
  while (rows.length < minRows) {
    const filler = { key: `blank-${rows.length}`, isBlank: true };
    columns.forEach((column) => { filler[column.id] = '—'; });
    rows.push(filler);
  }
  // 3. Every column starts as its OWN cell on every row; then the identifying columns
  //    are merged across a run of rows of the same order/style. A BLANK filler row is
  //    never part of a merged run — it is its own empty line, so the baseline rows stay
  //    cleanly separated from the entered colours.
  const spans = {};
  columns.forEach((column) => {
    spans[column.id] = rows.map((row) => ({ value: row[column.id], rowSpan: 1 }));
  });
  columns.filter((column) => column.merge).forEach((column) => {
    let start = 0;
    while (start < rows.length) {
      const mergeable = rows[start].isBlank !== true;
      let end = start + 1;
      while (end < rows.length && mergeable && rows[end].isBlank !== true && rows[end][column.id] === rows[start][column.id]) end += 1;
      const rowSpan = end - start;
      spans[column.id][start] = { value: rows[start][column.id], rowSpan };
      for (let index = start + 1; index < end; index += 1) {
        spans[column.id][index] = { value: '', rowSpan: 0 };
      }
      start = end;
    }
  });
  return { spans, rows };
}

/**
 * The width of a colour card's name box / the colour chip cap. Kept beside the
 * form so the picker can decide how many chips fit, exactly like the QC form.
 */
function FinishingDailyReport({ data, onPrint }) {
  // Every group of the paper sheet is its own BORDERED block, in the same order the
  // paper form prints them: the header metadata, then 1. PRODUCTION RESULTS, then
  // 2. PLAN FOR TOMORROW, then 3. Machines NEED, then the Supervisor / Signature box.
  // Nothing is merged or crowded: the boxes are `<div>`s (NOT `<section>`s) so the
  // report stays one `<section class="fp-daily-report">` and its existing readers and
  // the print rules keep working unchanged.
  //
  // ONE COLOUR = ONE ROW. The report figures come from `data`, which carries BOTH the
  // entry totals and a FLAT per-colour list (`data.colors`). Every section table below
  // renders one `<tr>` per colour, never a joined "Navy, Black" cell, so the screen and
  // the print sheet stay aligned colour by colour with the saved finishing data.
  const cleanColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'finish', label: 'Finish' },
    { id: 'rest', label: 'Rest' },
  ];
  const ironColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'finish', label: 'Finish' },
    { id: 'rest', label: 'Rest' },
  ];
  const toperColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'finish', label: 'Finish' },
    { id: 'rest', label: 'Rest' },
  ];
  const finalColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'finish', label: 'Finish' },
    { id: 'rest', label: 'Rest' },
    { id: 'repair', label: 'Repair' },
    { id: 'reject', label: 'Reject' },
  ];
  const repairColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'qt', label: 'QT' },
  ];
  const warehouseColumns = [
    { id: 'clientStyle', label: 'Client / Style', merge: true },
    { id: 'orderNo', label: 'Order No.', merge: true },
    { id: 'colour', label: 'Colour' },
    { id: 'finish', label: 'Finish' },
    { id: 'rest', label: 'Rest' },
  ];
  const sections = [
    { key: 'clean', title: 'Clean', columns: cleanColumns, table: groupSectionRows(data.sections.clean, cleanColumns) },
    { key: 'iron', title: 'Iron', columns: ironColumns, table: groupSectionRows(data.sections.iron, ironColumns) },
    { key: 'toper', title: 'Toper', columns: toperColumns, table: groupSectionRows(data.sections.toper, toperColumns) },
    { key: 'final', title: 'Final control', columns: finalColumns, table: groupSectionRows(data.sections.final, finalColumns) },
    { key: 'repair', title: 'Repair', columns: repairColumns, table: groupSectionRows(data.sections.repair, repairColumns) },
    { key: 'warehouse', title: 'Warehouse', columns: warehouseColumns, table: groupSectionRows(data.sections.warehouse, warehouseColumns) },
  ];
  return (
    <section className="fp-daily-report" aria-label="Daily Finishing Report preview">
      <div className="fp-report-toolbar fp-no-print">
        <h3>Daily Finishing Report / Print View</h3>
        <button type="button" className="btn btn-outline" onClick={onPrint}>Print Report</button>
      </div>

      {/* ---- GROUP 0 — HEADER METADATA ---- */}
      <div className="fp-report-group fp-report-group-meta">
        <header className="fp-report-title">
          <h1>DAILY PRODUCTION REPORT — FINISHING</h1>
        </header>
        <table className="fp-report-meta-table">
          <tbody>
            <tr>
              <th>Date</th><td>{reportValue(data.date)}</td>
              <th>Total persons</th><td>{reportValue(data.totalPersons)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* ---- GROUP 1 — PRODUCTION RESULTS ----
          The six section boxes STACK VERTICALLY, full width, one below another (a
          single 1fr column) — not a side-by-side grid. Each box holds its full
          standard columns and one row per colour (see `sectionRows`). */}
      <div className="fp-report-group fp-report-group-results">
        <h2>1. PRODUCTION RESULTS</h2>
        <div className="fp-report-subgroups">
          {sections.map((section) => (
            <div className="fp-report-subgroup" key={`fp-section-${section.key}`}>
              <h3>{section.title}</h3>
              <table className="fp-report-results">
                <thead>
                  <tr>{section.columns.map((column) => <th key={column.id}>{column.label}</th>)}</tr>
                </thead>
                <tbody>
                  {section.table.rows.map((row, rowIndex) => (
                    <tr key={`${section.key}-row-${rowIndex}`}>
                      {section.columns.map((column) => {
                        const span = section.table.spans[column.id][rowIndex];
                        if (span.rowSpan === 0) return null;
                        return (
                          <td
                            key={`${section.key}-${rowIndex}-${column.id}`}
                            rowSpan={span.rowSpan > 1 ? span.rowSpan : undefined}
                            className={column.merge && span.rowSpan > 1 ? 'fp-report-merged' : undefined}
                          >
                            {span.value}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      </div>

      {/* ---- GROUP 2 — PLAN FOR TOMORROW ---- */}
      <div className="fp-report-group fp-report-group-plan">
        <h2>2. PLAN FOR TOMORROW</h2>
        <p className="fp-report-target">
          Tomorrow&apos;s total production target FINISH: <strong>{reportQuantity(data.tomorrowTarget)}</strong> pcs
        </p>
        <table className="fp-report-plan">
          <thead>
            <tr><th>Line</th><th>Style</th><th>Model</th><th>Colour</th><th>Target pcs</th></tr>
          </thead>
          <tbody>
            {data.planRows.length ? data.planRows.map((row, index) => (
              <tr key={`plan-${index}`}>
                <td>{reportValue(row.line)}</td><td>{reportValue(row.style)}</td>
                <td>{reportValue(row.model)}</td><td>{reportValue(row.color)}</td>
                <td>{reportQuantity(row.target_pcs)}</td>
              </tr>
            )) : (
              <tr><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ---- GROUP 3 — MACHINES NEED ----
          A clean 2 x 5 grid: exactly TWO horizontal rows, FIVE side-by-side columns
          per row. It always renders both rows (blank ruled slots included), so the
          box keeps the paper form's fixed shape whatever is entered. */}
      <div className="fp-report-group fp-report-group-machines">
        <h2>3. Machines NEED</h2>
        <table className="fp-report-machines">
          <tbody>
            {MACHINES_NEED_ROWS.map((rowIndex) => (
              <tr key={`machines-${rowIndex}`}>
                {MACHINES_NEED_COLUMNS.map((columnIndex) => (
                  <td key={`machines-${rowIndex}-${columnIndex}`}>
                    {rowIndex === 0 && columnIndex === 0 ? reportValue(data.machinesNeed) : '\u00a0'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ---- GROUP 4 — SUPERVISOR & SIGNATURE ---- */}
      <div className="fp-report-group fp-report-group-sign">
        <table className="fp-report-signatures">
          <tbody>
            <tr>
              <th>Supervisor</th><td>{reportValue(data.supervisor)}</td>
              <th>Signature</th><td><span className="fp-signature-rule" /></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * ONE COLOUR'S CARD — the clean finishing block for a single colour.
 *
 * The same shape as the colour card on the Daily Production / QC screen
 * (`qc-color-data`): a tinted name band with the colour chip and its order / colour
 * quantity reference, then the figures in TWO ROWS OF FOUR boxes, then the larger
 * calculated panel (`FINISHED PCS`, `FINISH RATE`, `ORDER BALANCE`) beside them.
 *
 * Fields: Clean Finish, Iron Finish, Repair, Reject (row 1) then Final Control,
 * Topper, Rest, Packing (row 2). `Rest` is DISPLAYED, not typed — it is the Cutting
 * Report colour qty minus Final Control (see `restOf`).
 */
function FinishingColorCard({
  color, entry, orderQty, finishingTarget, cuttingQty, onChange, onRemove, disabled,
}) {
  const figures = colorSum(entry);
  const finishRate = colorFinishRate(entry);
  // The read-only Rest the card shows — the same figure stored on `entry_rest`.
  const rest = restOf(entry, cuttingQty);
  const hasCuttingQty = finishingNumber(cuttingQty) > 0;
  return (
    <div className="qc-color-data" data-colour={color}>
      <div className="qc-color-data-head fp-color-card-head">
        <span className="qc-color-data-name">{color}</span>
        <span className="fp-color-card-ref">
          {hasCuttingQty
            ? `Cutting Qty ${displayNumber(cuttingQty)}`
            : (orderQty > 0 ? `Order/Color Qty ${displayNumber(orderQty)}` : 'Order qty not set')}
        </span>
        <button
          type="button"
          className="fp-color-card-remove"
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remove ${color} finishing block`}
          title={`Remove the ${color} block`}
        >
          ×
        </button>
      </div>
      <div className="fp-color-card-body">
        {/* TWO ROWS OF FOUR: the eight figures in `COLOR_QUANTITY_FIELDS` order, four
            per row. `minmax(0, 1fr)` lets the boxes shrink evenly on a narrow screen
            and the labels stay on one line (see `.fp-color-fields` in index.css). */}
        <div className="fp-color-fields">
          {COLOR_QUANTITY_FIELDS.map(({ field, label, placeholder, computed }) => (
            <label className={`form-field qc-cell${computed ? ' fp-cell-computed' : ''}`} key={field}>
              <span>{label}{computed && <em className="auto-note"> (auto)</em>}</span>
              {computed ? (
                // REST is DERIVED, so it is shown, not typed: `cutting qty − final control`.
                <input
                  type="number"
                  value={rest}
                  readOnly
                  disabled
                  tabIndex={-1}
                  aria-label={`${color} ${label.toLowerCase()} (calculated)`}
                  title={hasCuttingQty
                    ? `Rest = Cutting Qty ${displayNumber(cuttingQty)} − Final Control ${displayNumber(figures.final)}`
                    : 'No cutting quantity recorded for this colour yet'}
                />
              ) : (
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={entry[field] ?? ''}
                  disabled={disabled}
                  placeholder={placeholder}
                  aria-label={`${color} ${label.toLowerCase()}`}
                  onChange={(event) => onChange(field, event.target.value)}
                />
              )}
            </label>
          ))}
        </div>
        {/* The larger calculated panel beside the two rows. Numbers and formulas are
            unchanged: Finished Pcs = Final Control, Finish Rate = final/clean, Order
            Balance = order qty − finished − what was finished before this entry. */}
        <div className="qc-color-metrics fp-color-metrics" aria-label={`${color} calculated figures`}>
          <div className="qc-color-metric">
            <span>Finished Pcs</span>
            <strong className={figures.final > 0 ? 'dp-good' : 'qc-metric-idle'}>
              {displayNumber(figures.final)}
            </strong>
          </div>
          <div className="qc-color-metric">
            <span>Finish Rate</span>
            <strong className={figures.clean <= 0 ? 'qc-metric-idle' : (finishRate >= 90 ? 'dp-good' : 'dp-bad')}>
              {finishRate}%
            </strong>
          </div>
          <div className="qc-color-metric">
            <span>Order Balance</span>
            <strong className={finishingTarget > 0 && orderQty > 0 ? '' : 'qc-metric-idle'}>
              {orderQty > 0 ? displayNumber(Math.max(0, orderQty - figures.final - finishingTarget)) : '—'}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A finishing colour's value in the stored string form.
 *
 * The finishing colour control works in the same "Navy, Black" string an order
 * carries in its `color` field, so the selected colours are exactly what the order
 * gave — split on its separators for the picker, joined back for the record.
 */
function colorValueOf(rows) {
  return joinValues(Array.isArray(rows) ? rows : []);
}

/**
 * THE TYPE → EMPLOYEE → PROCESS OUTPUT FIGURES.
 *
 * A third way to record a finishing entry, alongside the per-colour blocks above:
 *
 *   Type       Finish Output | Employee
 *   Employee   (Type = Employee only) the worker who did the work
 *   Process    (Type = Employee only) SEVERAL processes from the Process Sheet
 *   Output     one quantity box PER TICKED COLOUR
 *
 * `outputs` is `{ [process]: { [colour]: quantity } }`, so every process of the
 * selected employee can carry a figure for every colour brought forward from the
 * Colour name box. Finish Output carries a single process label; Employee carries the
 * chosen processes — all share the same per-colour shape, so they read, total and save
 * identically.
 *
 * The figures are stored in their OWN keys on the record (`finishing_type`,
 * `employee`, `processes`, `employee_outputs`), so every existing reader of
 * `clean_finish` / `iron_finish` / `packed_qty` keeps working exactly as before.
 */
const TYPE_FINISH_OUTPUT = 'Finish Output';
const TYPE_EMPLOYEE = 'Employee';
// The single process label the output boxes of a non-Employee type use (Finish Output).
const OUTPUT_PROCESS_LABEL = {
  [TYPE_FINISH_OUTPUT]: 'Finish Output',
};

/** The Default option of the Type dropdown. */
const SELECT_TYPE_LABEL = 'Select Type';

/** The Default option of the Employee dropdown. */
const SELECT_EMPLOYEE_LABEL = 'Select Employee';

/** Every quantity typed for one process, summed across the colours. */
function processOutputTotal(outputs = {}, process) {
  return Object.values(outputs?.[process] || {})
    .reduce((sum, value) => sum + finishingNumber(value), 0);
}

/** The whole output — every process of the entry, in the order they were picked. */
function entryOutputTotal(outputs = {}, processes = []) {
  return (Array.isArray(processes) ? processes : [])
    .reduce((sum, process) => sum + processOutputTotal(outputs, process), 0);
}

/** True when at least one per-colour output box carries a figure. */
function hasOutputFigures(outputs = {}, processes = []) {
  return (Array.isArray(processes) ? processes : []).some(
    (process) => processOutputTotal(outputs, process) > 0,
  );
}

/**
 * The COLOUR-WISE CUT QUANTITY for a style, read from the Cutting Report.
 *
 * The Cutting Report's rows are one lay each, carrying a `style`, a `color` and the
 * `cutQty` that lay produced. Summing them per colour gives the quantity that entered
 * finishing in that colour — the figure Rest is measured against (see `restOf`).
 *
 * Both sources are read, exactly as the Cutting Report itself reads them: the live
 * `cuttingEntries` collection (matched on style or order number) and the legacy rows
 * migrated into the same shape. Returns a Map of lowercase colour → total cut qty.
 *
 * @param {Array} entries    live `cuttingEntries` rows
 * @param {Array} legacyRows legacy `cutting-production` rows
 * @param {Array} orders     the order master, for style resolution on legacy rows
 * @param {object} when      { style, orderNo } — the entry being recorded
 */
export function cuttingQtyByColor(entries = [], legacyRows = [], orders = [], when = {}) {
  const style = String(when.style || '').trim().toLowerCase();
  const orderNo = String(when.orderNo || '').trim().toLowerCase();
  const merged = mergeCuttingEntries(entries, legacyRows, orders);
  const totals = new Map();
  if (!style && !orderNo) return totals;
  cuttingReportRows(merged).forEach((row) => {
    const rowStyle = String(row.style || '').trim().toLowerCase();
    const rowOrder = String(row.order_no || '').trim().toLowerCase();
    const matches = (style && rowStyle === style) || (orderNo && rowOrder === orderNo);
    if (!matches) return;
    const key = colorKey(row.color);
    if (!key) return;
    totals.set(key, (totals.get(key) || 0) + (Number(row.cutQty) || 0));
  });
  return totals;
}

export default function FinishingProductionPage() {
  const { getData, addEntry, updateEntry, deleteEntry } = useData();
  const { isAdmin } = useRole();
  const today = todayKey();
  const orders = getData('order-model');
  const rows = getData('finishing-production');
  // The supervisor options come from Manpower Management → Line Deployment only, and
  // only from people designated supervisor — the same filtered list the line-output
  // form offers. Nobody outside Manpower is ever added as a fallback.
  const directory = getData(DIRECTORY_COLLECTION);
  const employees = getData('employees');
  // The Cutting Report's own live sources (the categorized `cuttingEntries` and the
  // legacy rows), so a colour's Rest is measured against the SAME cutting figures the
  // Cutting Report shows. The hook is safe outside the ERP providers (returns []).
  const erp = useErpData();
  useCuttingSources();
  const cuttingEntries = erp.rows('cuttingEntries');
  const legacyCuttingRows = getData('cutting-production');
  const supervisorOptions = useMemo(
    () => supervisorNames(directory, employees),
    [directory, employees],
  );
  const orderOptions = useMemo(() => styleSelectorOptions(orders), [orders]);
  const [form, setForm] = useState(() => emptyEntry(today));
  const [editingId, setEditingId] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [printEntry, setPrintEntry] = useState(null);

  useEffect(() => {
    function finishPrint() {
      document.body.classList.remove('fp-printing');
      setPrintEntry(null);
    }
    window.addEventListener('afterprint', finishPrint);
    return () => {
      window.removeEventListener('afterprint', finishPrint);
      document.body.classList.remove('fp-printing');
    };
  }, []);

  const selectedOrder = useMemo(
    () => orderOptions.find((option) => option.value === form.orderSelection)?.order || null,
    [orderOptions, form.orderSelection],
  );
  const selectedDetails = finishingOrderDetails(selectedOrder || {});
  const orderReference = {
    ...selectedDetails,
    id: selectedDetails.id || form.orderId,
    style: form.style || selectedDetails.style,
    orderNo: form.order_no || selectedDetails.orderNo,
    poNumber: form.po_no || selectedDetails.poNumber,
    buyer: form.buyer || selectedDetails.buyer,
    color: form.color || selectedDetails.color,
    poQty: finishingNumber(form.po_qty) || selectedDetails.poQty,
  };

  // ---- THE COLOUR-WISE FIGURES ARE THE INPUT ----
  // Every saved figure is the SUM of the colour cards. The single, already-saved
  // figures in `form` are only the mirror that the record builder reads, so nothing
  // downstream (shipment, warehouse, reports) has to know about colour blocks.
  const colorRows = form.colorRows;
  // The Cutting Report's colour-wise cut quantity for this style — the figure each
  // colour's Rest is measured against (`restOf`: cutting qty − Final Control).
  const cuttingByColor = useMemo(
    () => cuttingQtyByColor(cuttingEntries, legacyCuttingRows, orders, {
      style: orderReference.style,
      orderNo: orderReference.orderNo,
    }),
    [cuttingEntries, legacyCuttingRows, orders, orderReference.style, orderReference.orderNo],
  );
  /** A colour's cutting quantity, 0 when the report carries none for it. */
  function cuttingQtyFor(color) {
    return cuttingByColor.get(colorKey(color)) || 0;
  }
  const totalsByColor = useMemo(() => colorTotals(form.colorEntries), [form.colorEntries]);
  const colorDriven = colorRows.length > 0;
  const packedQty = colorDriven ? totalsByColor.final : finishingNumber(form.final_finish);
  // ---- TYPE → EMPLOYEE → PROCESS ----
  // The processes a figure is typed against: the ticked ones for an Employee entry,
  // or the type's single label for Finish Output.
  const outputProcesses = form.entry_type === TYPE_EMPLOYEE
    ? form.finishing_processes
    : (OUTPUT_PROCESS_LABEL[form.entry_type] ? [OUTPUT_PROCESS_LABEL[form.entry_type]] : []);
  // What the KPIs / progress / balance read as "finished this entry". Only the types
  // that type their own output contribute it; Finish Output counts its colour cards.
  const typedOutput = entryOutputTotal(form.employee_outputs, outputProcesses);
  const usesTypedOutput = form.entry_type === TYPE_EMPLOYEE;
  const summaryQuantity = usesTypedOutput && typedOutput > 0 ? typedOutput : packedQty;
  const totals = finishingTotalsForOrder(rows, orderReference.style ? orderReference : null, {
    excludeId: editingId,
    date: form.date,
    today,
    currentQuantity: summaryQuantity,
  });
  const percent = orderReference.poQty > 0
    ? Math.round((totals.totalFinished / orderReference.poQty) * 100)
    : 0;
  const progressWidth = Math.max(0, Math.min(100, percent));
  const remainingBeforeEntry = orderReference.poQty - totals.previousTotal;
  const exceedsBalance = summaryQuantity > remainingBeforeEntry && summaryQuantity > 0;

  // The colours the selected order carries; the picker offers exactly these.
  const orderColors = useMemo(() => (selectedOrder ? colorsOf(selectedOrder) : []), [selectedOrder]);
  // One in every colour has an order-level quantity (the PO is per order, so each
  // colour card shows the same reference figure) — kept as a single value rather
  // than a per-colour guess.
  const orderColorQty = finishingNumber(form.po_qty) || selectedDetails.poQty;

  // ---- TYPE → EMPLOYEE → PROCESS ----
  // The Employee dropdown is the Manpower Management roster (Line Deployment), read
  // through the SAME shared builder Hourly / Daily Production use, so the list is
  // complete and never drifts from the rest of the app.
  const employeePickerOptions = useMemo(
    () => buildEmployeeOptions(directory, employees, form.finishing_employee),
    [directory, employees, form.finishing_employee],
  );
  // The processes offered are the selected style's own Process Sheet Upload
  // operations — the same collection Hourly Production reads — plus anything already
  // ticked on an edited row (so a saved entry re-opens with its selection intact).
  const processSheets = getData(COLLECTIONS.PROCESS_SHEETS);
  const processOptions = useMemo(() => {
    const names = orderReference.style
      ? processNamesForStyle(processSheets, { style: orderReference.style, order_no: orderReference.orderNo })
      : [];
    const seen = new Set(names.map((name) => name.toLowerCase()));
    (form.finishing_processes || []).forEach((name) => {
      const clean = String(name || '').trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        names.push(clean);
      }
    });
    return names.map((name) => ({ value: name, label: name }));
  }, [processSheets, orderReference.style, orderReference.orderNo, form.finishing_processes]);

  // The output boxes are the per-colour figures for the chosen process(es), so they
  // still appear only once an employee, at least one process and at least one colour
  // are chosen — the Employee Name and Process controls themselves open together.
  const typeFlowActive = Boolean(form.entry_type);
  const employeeChosen = form.entry_type !== TYPE_EMPLOYEE || Boolean(form.finishing_employee);
  const outputVisible = typeFlowActive
    && employeeChosen
    && colorRows.length > 0
    && (form.entry_type !== TYPE_EMPLOYEE || form.finishing_processes.length > 0);

  function setEntryOutput(process, color, value) {
    setForm((current) => ({
      ...current,
      employee_outputs: {
        ...current.employee_outputs,
        [process]: { ...(current.employee_outputs[process] || {}), [color]: value },
      },
    }));
  }

  /**
   * Changes the Type. Each type brings its own fields, so switching CLEARS what the
   * previous type had half-filled (employee, processes, their figures) while the
   * colours already ticked are kept — they describe the day, not the type.
   */
  function setEntryType(value) {
    setForm((current) => ({
      ...current,
      entry_type: value,
      finishing_employee: '',
      finishing_processes: [],
      employee_outputs: {},
    }));
  }

  function setFinishingEmployee(name) {
    setForm((current) => ({
      ...current,
      finishing_employee: name,
      // A different employee is a different set of processes and figures.
      finishing_processes: [],
      employee_outputs: {},
    }));
  }

  function setFinishingProcesses(next) {
    setForm((current) => {
      const outputs = {};
      (Array.isArray(next) ? next : []).forEach((process) => {
        outputs[process] = { ...(current.employee_outputs[process] || {}) };
      });
      return { ...current, finishing_processes: next, employee_outputs: outputs };
    });
  }

  /** The six figures of one colour, from state (blank for a colour with no card yet). */
  function colorEntryFor(color) {
    return form.colorEntries[color] || emptyColorEntry();
  }

  /**
   * Writes one field of one colour card.
   *
   * Editing Final Control re-derives that colour's REST at the same time (cutting qty −
   * Final Control, see `restOf`), so the stored `entry_rest` — which the card shows, the
   * TOTAL row sums and the record/report save — can never disagree with the figures on
   * screen. The Rest box is read-only, so it is never typed over.
   */
  function setColorValue(color, field, value) {
    setForm((current) => {
      const nextEntry = { ...(current.colorEntries[color] || emptyColorEntry()), [field]: value };
      if (field === 'final_finish') {
        nextEntry.entry_rest = restOf(nextEntry, cuttingQtyFor(color));
      }
      return {
        ...current,
        colorEntries: { ...current.colorEntries, [color]: nextEntry },
      };
    });
  }

  /**
   * Adds or removes a colour. Adding opens its card at once; removing drops both the
   * tick and the card's figures, so a removed colour cannot leave a phantom total.
   */
  function setColorSelection(next) {
    const cleaned = [];
    const seen = new Set();
    (Array.isArray(next) ? next : []).forEach((name) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = colorKey(clean);
      if (seen.has(key)) return;
      seen.add(key);
      cleaned.push(clean);
    });
    setForm((current) => {
      const kept = {};
      cleaned.forEach((name) => {
        // Keep the existing card's figures; a newly ticked colour opens with blanks.
        kept[name] = current.colorEntries[name] || emptyColorEntry();
      });
      // A removed colour must not leave a phantom figure behind in the Type flow's
      // per-colour output boxes either — only the ticked colours keep a box.
      const outputs = {};
      Object.entries(current.employee_outputs || {}).forEach(([process, byColor]) => {
        outputs[process] = {};
        cleaned.forEach((name) => {
          if (byColor[name] !== undefined) outputs[process][name] = byColor[name];
        });
      });
      return { ...current, colorRows: cleaned, colorEntries: kept, employee_outputs: outputs };
    });
  }

  function setColorCardField(color, field, value) {
    setColorValue(color, field, value);
  }

  function removeColorCard(color) {
    setColorSelection(colorRows.filter((name) => colorKey(name) !== colorKey(color)));
  }

  function selectOrder(selection) {
    if (!selection) {
      setForm((current) => emptyEntry(current.date));
      setError('');
      setNotice('');
      return;
    }
    const option = orderOptions.find((entry) => entry.value === selection);
    if (!option) {
      setForm((current) => ({ ...current, orderSelection: selection }));
      return;
    }
    const details = finishingOrderDetails(option.order);
    setForm((current) => {
      const sameOrder = current.orderSelection === selection;
      return {
        ...current,
        ...(sameOrder ? {} : {
          ...Object.fromEntries(QUANTITY_FIELDS.map((field) => [field, ''])),
          entry_rest: '',
          total_persons: '',
          supervisor: '',
          iron_topers: [],
          tomorrow_total_finish_target: '',
          plan_rows: [emptyPlanRow()],
          machines_need: '',
          trimmed_qty: '',
          ironed_qty: '',
          packed_qty: '',
          alter_qty: '',
          reject_qty: '',
          manpower: '',
          hours: '',
          remarks: '',
          // Moving to a different style clears the Type flow's employee/processes too:
          // the processes offered belong to the style being left.
          entry_type: '',
          finishing_employee: '',
          finishing_processes: [],
          employee_outputs: {},
        }),
        orderSelection: selection,
        style: details.style,
        orderId: details.id,
        order_no: details.orderNo,
        po_no: details.poNumber,
        buyer: details.buyer,
        color: details.color,
        po_qty: details.poQty || '',
        floor: details.floor || (sameOrder ? current.floor : ''),
        line: details.line || (sameOrder ? current.line : ''),
        table: details.table || (sameOrder ? current.table : ''),
        // A different order means a different colour set. The picker starts EMPTY
        // for the new style — exactly like the QC colour picker — so no card is
        // pre-opened and no previous order's figures can carry across.
        colorRows: sameOrder ? current.colorRows : [],
        colorEntries: sameOrder ? current.colorEntries : {},
        // The Type flow's processes belong to the style too, so a new style starts
        // them empty; the per-colour figures keep theirs (they are keyed by colour).
        finishing_processes: sameOrder ? current.finishing_processes : [],
      };
    });
    setError('');
    setNotice('');
  }

  function openEdit(row) {
    const details = finishingOrderDetails(findOrderForRecord(orders, row) || {});
    const colorName = String(row.color || details.color || '').trim();
    // An edited row re-opens as ONE colour card holding exactly the figures it was
    // saved with, so Edit changes that colour's row rather than inventing a second.
    const entryFigures = {
      clean_finish: row.clean_finish ?? row.trimmed_qty ?? row.checked_qty ?? '',
      iron_finish: row.iron_finish ?? row.ironed_qty ?? row.pressed_qty ?? '',
      toper_finish: row.toper_finish ?? '',
      packing_qty: row.packing_qty ?? '',
      final_finish: row.final_finish ?? row.warehouse_finish ?? row.packed_qty ?? row.final_qty ?? row.quantity ?? '',
      final_repair: row.final_repair ?? row.alter_qty ?? '',
      final_reject: row.final_reject ?? row.reject_qty ?? row.reject_pcs ?? '',
      entry_rest: row.entry_rest ?? row.warehouse_rest ?? '',
    };
    setForm({
      ...emptyEntry(today),
      ...row,
      date: String(row.date || today).slice(0, 10),
      orderSelection: savedOrderSelection(row, orderOptions, orders),
      orderId: row.orderId ?? row.order_id ?? details.id,
      style: row.style || row.styleNo || details.style,
      order_no: row.order_no || row.orderNo || details.orderNo,
      po_no: row.po_no || row.poNo || details.poNumber,
      buyer: row.buyer || details.buyer,
      color: colorName || details.color,
      po_qty: row.po_qty ?? row.poQty ?? details.poQty ?? '',
      line: row.line || row.line_no || details.line,
      floor: row.floor || details.floor,
      table: row.table || row.table_no || details.table,
      total_persons: row.total_persons ?? row.manpower ?? '',
      supervisor: row.supervisor ?? '',
      clean_finish: row.clean_finish ?? row.trimmed_qty ?? row.checked_qty ?? '',
      clean_rest: row.clean_rest ?? '',
      iron_finish: row.iron_finish ?? row.ironed_qty ?? row.pressed_qty ?? '',
      iron_rest: row.iron_rest ?? '',
      iron_topers: Array.isArray(row.iron_topers) && row.iron_topers.length
        ? row.iron_topers.map((toper) => ({ name: '', finish: '', rest: '', ...toper }))
        : [],
      final_finish: entryFigures.final_finish,
      final_rest: row.final_rest ?? '',
      final_repair: entryFigures.final_repair,
      final_reject: entryFigures.final_reject,
      repair_qt: row.repair_qt ?? '',
      warehouse_finish: row.warehouse_finish ?? row.packed_qty ?? row.final_qty ?? row.quantity ?? '',
      warehouse_rest: row.warehouse_rest ?? '',
      entry_rest: entryFigures.entry_rest,
      tomorrow_total_finish_target: row.tomorrow_total_finish_target ?? '',
      plan_rows: Array.isArray(row.plan_rows) && row.plan_rows.length
        ? row.plan_rows.map((planRow) => ({ ...emptyPlanRow(), ...planRow }))
        : [emptyPlanRow()],
      machines_need: row.machines_need ?? '',
      trimmed_qty: row.trimmed_qty ?? row.checked_qty ?? '',
      ironed_qty: row.ironed_qty ?? row.pressed_qty ?? '',
      packed_qty: row.packed_qty ?? row.final_qty ?? row.quantity ?? '',
      alter_qty: row.alter_qty ?? '',
      reject_qty: row.reject_qty ?? row.reject_pcs ?? '',
      hours: row.hours ?? '',
      remarks: row.remarks || '',
      colorRows: colorName ? [colorName] : [],
      colorEntries: colorName ? { [colorName]: entryFigures } : {},
      // A row saved from the Type flow re-opens with its type, employee, processes and
      // per-colour figures intact (see `buildRecord`), so Edit changes that entry.
      entry_type: row.finishing_type || '',
      finishing_employee: row.finishing_type ? (row.employee || '') : '',
      finishing_processes: Array.isArray(row.processes)
        ? row.processes
        : (row.process ? [row.process] : []),
      employee_outputs: row.employee_outputs && typeof row.employee_outputs === 'object'
        ? Object.fromEntries(Object.entries(row.employee_outputs).map(([process, byColor]) => [
          process,
          byColor && typeof byColor === 'object' ? { ...byColor } : {},
        ]))
        : {},
    });
    setEditingId(row.id);
    setError('');
    setNotice('');
  }

  function resetForm() {
    setForm(emptyEntry(today));
    setEditingId(null);
    setError('');
    setNotice('');
  }

  function submitEntry(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!form.date || !form.style) {
      setError('Select a Date and Style No before saving.');
      return;
    }
    if (colorRows.length === 0) {
      setError('Select at least one colour before saving.');
      return;
    }
    // ---- WHAT THE ENTRY RECORDS ----
    // Two ways in, and exactly one applies:
    //   an Employee entry types one figure per colour against the chosen process(es);
    //   Finish Output (and no Type at all) records the colour cards' six figures —
    //   which is the original path, unchanged.
    const usingTypeFlow = form.entry_type === TYPE_EMPLOYEE;
    if (usingTypeFlow && form.entry_type === TYPE_EMPLOYEE && !form.finishing_employee) {
      setError('Select an employee for this entry.');
      return;
    }
    if (usingTypeFlow && form.entry_type === TYPE_EMPLOYEE && form.finishing_processes.length === 0) {
      setError('Select at least one process for this entry.');
      return;
    }
    if (usingTypeFlow && !hasOutputFigures(form.employee_outputs, outputProcesses)) {
      setError('Enter an output quantity for at least one colour.');
      return;
    }
    const populated = colorRows.filter((color) => colorHasFigures(colorEntryFor(color)));
    if (!usingTypeFlow && populated.length === 0) {
      setError('Enter a quantity for at least one colour block.');
      return;
    }
    const invalid = colorRows
      .flatMap((color) => COLOR_QUANTITY_FIELDS.map(({ field }) => [color, field, colorEntryFor(color)[field]]))
      .find(([, , value]) => value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0));
    const invalidOutput = (usingTypeFlow ? outputProcesses : [])
      .flatMap((process) => colorRows.map((color) => form.employee_outputs?.[process]?.[color]))
      .find((value) => value !== undefined && value !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0));
    if (invalid || invalidOutput !== undefined) {
      setError('Quantities must be valid non-negative numbers.');
      return;
    }

    // ---- ONE ROW PER COLOUR ----
    // Each colour's card becomes its own `finishing-production` row, keeping the
    // existing stored shape (clean_finish / iron_finish / final_finish / …) so the
    // table, the report and every existing reader keep working unchanged. The rows
    // share a `batch_id` so a later edit can find the group again.
    const batchId = editingId !== null ? (form.batch_id || `fp-batch-${editingId}`) : `fp-batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const buildRecord = (color, entry) => {
      const figures = colorSum(entry);
      const read = (field) => entryQuantity(entry[field]);
      // The Type flow's figure for THIS colour, summed across the chosen processes.
      const colorOutput = usingTypeFlow
        ? outputProcesses.reduce((sum, process) => (
          sum + finishingNumber(form.employee_outputs?.[process]?.[color])
        ), 0)
        : 0;
      // The type is always recorded so an edited entry re-opens on the same Type
      // (Finish Output → detailed cards, Employee → output boxes). The
      // employee / processes / per-colour figures belong to the output types only.
      const typeFields = {
        finishing_type: form.entry_type || '',
        entry_type: form.entry_type || '',
        employee: usingTypeFlow && form.entry_type === TYPE_EMPLOYEE
          ? String(form.finishing_employee || '').trim()
          : '',
        processes: usingTypeFlow ? [...outputProcesses] : [],
        // The per-colour figures, keyed by process then colour, so an edit re-opens
        // exactly what was typed.
        employee_outputs: usingTypeFlow
          ? Object.fromEntries(outputProcesses.map((process) => [
            process,
            { ...(form.employee_outputs?.[process] || {}) },
          ]))
          : {},
      };
      return {
        date: form.date,
        batch_id: batchId,
        orderId: orderReference.id || '',
        order_id: orderReference.id || '',
        style: orderReference.style,
        styleNo: orderReference.style,
        order_no: orderReference.orderNo,
        orderNo: orderReference.orderNo,
        po_no: orderReference.poNumber,
        poNo: orderReference.poNumber,
        buyer: orderReference.buyer,
        color,
        po_qty: orderReference.poQty,
        floor: String(form.floor || '').trim(),
        line: String(form.line || '').trim(),
        table: String(form.table || '').trim(),
        total_persons: form.total_persons === '' ? '' : finishingNumber(form.total_persons),
        supervisor: String(form.supervisor || '').trim(),
        clean_finish: read('clean_finish'),
        clean_rest: read('clean_rest'),
        iron_finish: read('iron_finish'),
        iron_rest: read('iron_rest'),
        // The Topper figure of this colour (new; kept under its own key so every
        // existing reader of clean/iron/final is untouched).
        toper_finish: read('toper_finish'),
        // Packing is typed per colour; its own key, so no existing reader is affected.
        packing_qty: read('packing_qty'),
        ...typeFields,
        iron_topers: form.iron_topers.map((toper) => ({
          name: String(toper.name || '').trim(),
          finish: entryQuantity(toper.finish),
          rest: entryQuantity(toper.rest),
        })),
        final_finish: usingTypeFlow ? colorOutput : figures.final,
        final_rest: entryQuantity(form.final_rest),
        final_repair: read('final_repair'),
        final_reject: read('final_reject'),
        repair_qt: entryQuantity(form.repair_qt),
        warehouse_finish: usingTypeFlow ? colorOutput : figures.final,
        warehouse_rest: read('entry_rest'),
        // Rest is the DERIVED figure: cutting colour qty − Final Control (clamped at 0).
        // Stored under `entry_rest` — the key the report and warehouse already read —
        // and re-derived at save time so a stale box can never overwrite it.
        entry_rest: usingTypeFlow ? read('entry_rest') : restOf(entry, cuttingQtyFor(color)),
        tomorrow_total_finish_target: entryQuantity(form.tomorrow_total_finish_target),
        plan_rows: form.plan_rows.map((planRow) => ({
          line: String(planRow.line || '').trim(),
          style: String(planRow.style || '').trim(),
          model: String(planRow.model || '').trim(),
          color: String(planRow.color || '').trim(),
          target_pcs: entryQuantity(planRow.target_pcs),
        })),
        machines_need: String(form.machines_need || '').trim(),
        remaining_balance: totals.remainingBalance,
        trimmed_qty: read('clean_finish'),
        ironed_qty: read('iron_finish'),
        packed_qty: usingTypeFlow ? colorOutput : figures.final,
        final_qty: usingTypeFlow ? colorOutput : figures.final,
        quantity: usingTypeFlow ? colorOutput : figures.final,
        alter_qty: read('final_repair'),
        reject_qty: read('final_reject'),
        reject_pcs: read('final_reject'),
        manpower: form.total_persons === '' ? '' : finishingNumber(form.total_persons),
        hours: form.hours === '' ? '' : finishingNumber(form.hours),
        remarks: String(form.remarks || '').trim(),
        qty_received: read('clean_finish'),
        qty_completed: usingTypeFlow ? colorOutput : figures.final,
        process: usingTypeFlow
          ? (form.entry_type === TYPE_EMPLOYEE ? [...outputProcesses].join(', ') : 'Finishing')
          : 'Finishing',
        // The colour block's own six figures, kept together so the card can be
        // re-opened exactly as it was typed without re-deriving them.
        color_entry: {
          clean_finish: read('clean_finish'),
          iron_finish: read('iron_finish'),
          final_finish: usingTypeFlow ? colorOutput : figures.final,
          final_repair: read('final_repair'),
          final_reject: read('final_reject'),
          entry_rest: read('entry_rest'),
        },
      };
    };

    if (editingId !== null) {
      const existing = rows.find((row) => String(row.id) === String(editingId));
      if (existing) {
        // A Type entry may carry a figure for several colours at once; the row it was
        // opened from is the one colour written back, with its own figure.
        const updated = buildRecord(populated[0] || colorRows[0], colorEntryFor(populated[0] || colorRows[0]));
        updateEntry('finishing-production', editingId, updated);
      }
      setNotice('Finishing entry updated.');
    } else {
      const toWrite = usingTypeFlow ? colorRows : populated;
      toWrite.forEach((color) => {
        addEntry('finishing-production', buildRecord(color, colorEntryFor(color)));
      });
      setNotice(toWrite.length === 1
        ? 'Finishing entry saved.'
        : `Finishing entry saved for ${toWrite.length} colours.`);
      return replaceAfterSave();
    }

    replaceAfterSave();
  }

  /**
   * The blank form the next entry starts from: ONLY the Date is kept, so a run of
   * entries for the same day does not re-enter it. Everything else — Style No, the
   * order details, colours, Type / Employee / Process, figures — goes back to its
   * empty default. (Split out of `submitEntry` so both save paths reset identically.)
   */
  function replaceAfterSave() {
    setForm(emptyEntry(form.date));
    setEditingId(null);
  }

  /** The style's model name, read from the order master when the row has none. */
  const modelNameFor = (row) => {
    const own = row.model_name || row.modelName || row.model_no || row.modelNo || row.model;
    if (own) return String(own).trim();
    const order = findOrderForRecord(orders, row);
    if (!order) return '';
    return String(order.model_name || order.modelName || order.model_no || order.modelNo || order.model || '').trim();
  };

  /**
   * The `Finishing Entries` table, GROUPED into per-style blocks.
   *
   * Ordering is DATE first (newest first), then STYLE, MODEL and ORDER NUMBER, so all
   * rows of one style on one date are contiguous. The rows are then grouped by
   * CONTIGUOUS RUNS of `Date + Style No + Model Name + Order No`:
   *
   *   • a new date ALWAYS starts a new block — two dates are never merged;
   *   • within a date, a different Style No / Model Name / Order No starts its own
   *     block — two styles are never merged;
   *   • inside one block the repeated identifying cells (Date, Style No, Model Name,
   *     Order No, PO Number, Buyer, Floor/Line/Table) are merged with `rowSpan` and
   *     vertically centred, while every colour keeps its OWN row and quantities;
   *   • a SUBTOTAL row closes each block with that style's summed quantities.
   */
  /**
   * Groups a list of rows into per-style blocks (see the doc comment above).
   * Shared by the output table and the employee sheet, so both read identically:
   * DATE first, then style/model/order, then CONTIGUOUS runs of Date + Style No +
   * Model Name + Order No, with each block's summed quantities attached.
   */
  const groupByStyleBlock = (sourceRows) => {
    // 1. A deterministic order: date, then style/model/order, then id — so one style's
    //    colours are always adjacent and two styles can never interleave.
    const ordered = [...sourceRows].sort((a, b) => (
      String(b.date || '').localeCompare(String(a.date || ''))
      || String(a.style || a.styleNo || '').localeCompare(String(b.style || b.styleNo || ''))
      || String(modelNameFor(a)).localeCompare(String(modelNameFor(b)))
      || String(a.order_no || a.orderNo || '').localeCompare(String(b.order_no || b.orderNo || ''))
      || String(a.id || '').localeCompare(String(b.id || ''))
    ));
    // 2. Group CONTIGUOUS runs. A run ends the moment the block identity changes, so a
    //    date change or a style/model/order change always opens a fresh block.
    const groups = [];
    let current = null;
    ordered.forEach((row) => {
      const model = modelNameFor(row);
      const blockKey = [
        row.date || '',
        row.style || row.styleNo || '',
        model,
        row.order_no || row.orderNo || '',
      ].join('|');
      if (!current || current.blockKey !== blockKey) {
        current = {
          blockKey,
          // A unique key per rendered block (the same block identity can only occur once
          // because the sort keeps its rows adjacent, but the counter guarantees it).
          key: `${blockKey}#${groups.length}`,
          fields: {
            date: row.date || '',
            style: row.style || row.styleNo || '',
            model,
            orderNo: row.order_no || row.orderNo || '',
            poNo: row.po_no || row.poNo || '',
            buyer: row.buyer || '',
            floorLine: [row.floor, row.line || row.line_no, row.table || row.table_no].filter(Boolean).join(' / '),
          },
          rows: [],
        };
        groups.push(current);
      }
      current.rows.push({ row, model });
    });
    // 3. Each block's summed figures, for its subtotal line.
    const sumOf = (list, read) => list.reduce((total, { row }) => total + (Number(read(row)) || 0), 0);
    return groups.map((group) => ({
      ...group,
      totals: {
        poQty: sumOf(group.rows, (row) => row.po_qty ?? row.poQty),
        trimmed: sumOf(group.rows, (row) => row.trimmed_qty ?? row.checked_qty),
        ironed: sumOf(group.rows, (row) => row.ironed_qty ?? row.pressed_qty),
        packed: sumOf(group.rows, (row) => row.packed_qty ?? row.final_qty ?? row.quantity),
        alter: sumOf(group.rows, (row) => row.alter_qty),
        reject: sumOf(group.rows, (row) => row.reject_qty ?? row.reject_pcs),
      },
    }));
  };

  // ---- THE TWO SHEETS ----
  // A `Type === 'Employee'` entry records a WORKER's output (Employee Name + Process),
  // so it belongs in its own sheet. The main output table keeps only the output entries.
  // Neither sheet ever shows the other's rows.
  const employeeRows = useMemo(
    () => rows.filter((row) => String(row.finishing_type || row.entry_type || '') === TYPE_EMPLOYEE),
    [rows],
  );
  const outputRows = useMemo(
    () => rows.filter((row) => String(row.finishing_type || row.entry_type || '') !== TYPE_EMPLOYEE),
    [rows],
  );
  const groupedRows = useMemo(() => groupByStyleBlock(outputRows), [outputRows, orders]);
  const employeeGroups = useMemo(() => groupByStyleBlock(employeeRows), [employeeRows, orders]);

  function remainingBalanceForRow(row) {
    const storedBalance = Number(row.remaining_balance);
    if (row.remaining_balance !== undefined && row.remaining_balance !== null && row.remaining_balance !== '' && Number.isFinite(storedBalance)) {
      return storedBalance;
    }
    const order = findOrderForRecord(orders, row) || {
      id: row.orderId ?? row.order_id,
      style: row.style || row.styleNo,
      order_no: row.order_no || row.orderNo,
      po_no: row.po_no || row.poNo,
      qty: row.po_qty ?? row.poQty,
    };
    return finishingTotalsForOrder(rows, order).remainingBalance;
  }

  function printReport(record) {
    setPrintEntry(record);
    window.setTimeout(() => {
      document.body.classList.add('fp-printing');
      window.print();
    }, 0);
  }

  /**
   * `Export` — the Finishing Entries sheet as a CSV.
   *
   * The OUTPUT entries are written one line per colour with every column the table
   * shows, and each style block's subtotal row is written too, so the download totals
   * exactly what the sheet totals. Employee entries live on their own sheet, so they
   * are exported separately (see `exportEmployeeSessions`).
   */
  function exportEntries() {
    const columns = [
      { name: 'date', label: 'Date' },
      { name: 'style', label: 'Style No' },
      { name: 'model', label: 'Model Name' },
      { name: 'order_no', label: 'Order No' },
      { name: 'po_no', label: 'PO Number' },
      { name: 'buyer', label: 'Buyer' },
      { name: 'color', label: 'Color' },
      { name: 'po_qty', label: 'PO Qty' },
      { name: 'floor_line', label: 'Floor / Line / Table' },
      { name: 'trimmed', label: 'Trimmed' },
      { name: 'ironed', label: 'Ironed' },
      { name: 'packed', label: 'Packed / Final' },
      { name: 'alter', label: 'Alter' },
      { name: 'reject', label: 'Reject' },
      { name: 'manpower', label: 'Manpower' },
      { name: 'hours', label: 'Hours' },
      { name: 'balance', label: 'Remaining Balance' },
      { name: 'remarks', label: 'Remarks' },
    ];
    const exported = [];
    groupedRows.forEach((group) => {
      group.rows.forEach(({ row, model }) => {
        exported.push({
          date: row.date || '',
          style: row.style || row.styleNo || '',
          model: model || '',
          order_no: row.order_no || row.orderNo || '',
          po_no: row.po_no || row.poNo || '',
          buyer: row.buyer || '',
          color: row.color || '',
          po_qty: displayNumber(row.po_qty ?? row.poQty),
          floor_line: group.fields.floorLine,
          trimmed: displayNumber(row.trimmed_qty ?? row.checked_qty),
          ironed: displayNumber(row.ironed_qty ?? row.pressed_qty),
          packed: displayNumber(row.packed_qty ?? row.final_qty ?? row.quantity),
          alter: displayNumber(row.alter_qty),
          reject: displayNumber(row.reject_qty ?? row.reject_pcs),
          manpower: row.manpower || '',
          hours: row.hours || '',
          balance: displayNumber(remainingBalanceForRow(row)),
          remarks: row.remarks || '',
        });
      });
      // The style's subtotal line, so the download agrees with the sheet.
      exported.push({
        date: group.fields.date,
        style: group.fields.style,
        model: group.fields.model,
        order_no: group.fields.orderNo,
        po_no: group.fields.poNo,
        buyer: group.fields.buyer,
        color: `Subtotal (${group.rows.length} ${group.rows.length === 1 ? 'colour' : 'colours'})`,
        po_qty: displayNumber(group.totals.poQty),
        floor_line: group.fields.floorLine,
        trimmed: displayNumber(group.totals.trimmed),
        ironed: displayNumber(group.totals.ironed),
        packed: displayNumber(group.totals.packed),
        alter: displayNumber(group.totals.alter),
        reject: displayNumber(group.totals.reject),
        manpower: '', hours: '', balance: '', remarks: '',
      });
    });
    downloadCSV(`finishing-entries-${today}.csv`, exported, columns);
  }

  /** `Export` for the employee sheet — one line per employee / process / colour. */
  function exportEmployeeEntries() {
    const columns = [
      { name: 'date', label: 'Date' },
      { name: 'style', label: 'Style No' },
      { name: 'model', label: 'Model Name' },
      { name: 'order_no', label: 'Order No' },
      { name: 'employee', label: 'Employee Name' },
      { name: 'process', label: 'Process' },
      { name: 'color', label: 'Color' },
      { name: 'output', label: 'Output' },
      { name: 'supervisor', label: 'Supervisor' },
      { name: 'remarks', label: 'Remarks' },
    ];
    const exported = [];
    employeeGroups.forEach((group) => {
      group.rows.forEach(({ row, model }) => {
        const processes = Array.isArray(row.processes) ? row.processes : [];
        exported.push({
          date: row.date || '',
          style: row.style || row.styleNo || '',
          model: model || '',
          order_no: row.order_no || row.orderNo || '',
          employee: row.employee || '',
          process: processes.join(', '),
          color: row.color || '',
          output: displayNumber(row.packed_qty ?? row.final_qty ?? row.quantity ?? row.qty_completed),
          supervisor: row.supervisor || '',
          remarks: row.remarks || '',
        });
      });
    });
    downloadCSV(`finishing-employee-entries-${today}.csv`, exported, columns);
  }

  /**
   * `PDF / Print View` — the whole DAILY PRODUCTION REPORT sheet goes to the browser's
   * print dialog, where "Save as PDF" produces the PDF. It prints the CURRENT report
   * (no `printEntry`), so every style on the sheet is included.
   */
  function openPrintView() {
    setPrintEntry(null);
    window.setTimeout(() => {
      document.body.classList.add('fp-printing');
      window.print();
    }, 0);
  }

  // The report prints the SUMS of the colour blocks, so the printed sheet agrees
  // with the KPIs and the table regardless of how many colours were entered.
  const reportEntrySums = {
    clean_finish: colorDriven ? totalsByColor.clean : form.clean_finish,
    iron_finish: colorDriven ? totalsByColor.iron : form.iron_finish,
    final_finish: colorDriven ? totalsByColor.final : form.final_finish,
    final_repair: colorDriven ? totalsByColor.repair : form.final_repair,
    final_reject: colorDriven ? totalsByColor.reject : form.final_reject,
    entry_rest: colorDriven ? totalsByColor.rest : form.entry_rest,
  };
  const reportRecord = printEntry || {
    ...form,
    ...reportEntrySums,
    buyer: orderReference.buyer,
    style: orderReference.style,
    order_no: orderReference.orderNo,
    po_no: orderReference.poNumber,
    color: orderReference.color,
    po_qty: orderReference.poQty,
    warehouse_finish: reportEntrySums.final_finish,
    warehouse_rest: reportEntrySums.entry_rest,
    packed_qty: reportEntrySums.final_finish,
  };
  const reportOrder = printEntry ? findOrderForRecord(orders, printEntry) : selectedOrder || orderReference;
  // The per-colour rows the report expands into one `<tr>` per colour.
  //   • printing a SAVED row  → every saved row of the same batch (one per colour);
  //   • the on-screen preview → one record built per colour card, so the preview
  //     shows each colour on its own row before anything is saved.
  // ONLY THE COLOURS THAT WERE ACTUALLY ENTERED reach the sheet: a colour card left
  // blank, or a saved row with no figure at all, is never listed.
  const rowHasAnyFigure = (row) => Boolean(row) && [
    row.clean_finish, row.trimmed_qty, row.checked_qty,
    row.iron_finish, row.ironed_qty, row.pressed_qty,
    row.final_finish, row.final_repair, row.alter_qty, row.final_reject, row.reject_qty, row.reject_pcs,
    row.repair_qt, row.packing_qty, row.toper_finish,
    row.warehouse_finish, row.packed_qty, row.final_qty, row.quantity,
  ].some((value) => value !== undefined && value !== null && value !== '' && Number(value) > 0);
  const reportColorRows = (() => {
    if (printEntry) {
      const batchId = printEntry.batch_id;
      let sameBatch = [printEntry];
      if (batchId) {
        const inBatch = rows.filter((row) => row.batch_id === batchId);
        if (inBatch.length > 1) sameBatch = inBatch;
      }
      return sameBatch.filter(rowHasAnyFigure);
    }
    // The on-screen preview: the colour cards that carry a figure, one record per colour.
    const enteredCards = colorRows.map((color) => color)
      .map((color) => ({ color, entry: colorEntryFor(color) }))
      .filter(({ entry }) => colorHasFigures(entry));
    if (enteredCards.length > 0) {
      return enteredCards.map(({ color, entry }) => {
        const figures = colorSum(entry);
        return {
          ...reportRecord,
          color,
          clean_finish: entry.clean_finish,
          iron_finish: entry.iron_finish,
          toper_finish: entry.toper_finish,
          final_finish: entry.final_finish,
          final_repair: entry.final_repair,
          final_reject: entry.final_reject,
          // Warehouse / Packing read the colour's own final figure, and its Rest is the
          // cutting-derived figure the colour card shows — never a stale box.
          warehouse_finish: figures.final,
          warehouse_rest: restOf(entry, cuttingQtyFor(color)),
        };
      });
    }
    // No colour card carries a figure yet: flatten the SAVED finishing entries by
    // colour, one row per saved colour that actually has a figure — never one joined
    // row. The report's own style/order wins, so a fresh form (no style chosen) still
    // previews every saved colour.
    const reportStyle = String(reportOrder.style || '').trim();
    const reportOrderNo = String(reportOrder.orderNo || '').trim();
    return rows
      .filter((row) => {
        if (!reportStyle && !reportOrderNo) return true;
        const rowStyle = String(row.style || row.styleNo || '').trim();
        const rowOrderNo = String(row.order_no || row.orderNo || '').trim();
        return (reportStyle && rowStyle === reportStyle) || (reportOrderNo && rowOrderNo === reportOrderNo);
      })
      .filter(rowHasAnyFigure);
  })();
  const reportData = reportDataFromRecord(reportRecord, reportOrder, reportColorRows);

  // The Total card's per-figure values, keyed by the same field names the colour
  // card's boxes use, so the two render from one list (`COLOR_QUANTITY_FIELDS`).
  // `entry_rest` is the SUM of the cards' cutting-derived Rest figures, so the TOTAL
  // row agrees with what each colour card shows.
  const COLOR_TOTAL_KEYS = {
    clean_finish: totalsByColor.clean,
    iron_finish: totalsByColor.iron,
    toper_finish: totalsByColor.toper,
    final_finish: totalsByColor.final,
    final_repair: totalsByColor.repair,
    final_reject: totalsByColor.reject,
    entry_rest: totalsByColor.rest,
    packing_qty: totalsByColor.packing,
  };

  return (
    <div className="module fp-production-page">
      <div className="fp-kpis fp-production-summary" aria-label="Finishing production summary">
        <div className="fp-kpi">
          <span className="fp-kpi-label">PO Qty</span>
          <strong className="fp-kpi-value">{orderReference.style ? displayNumber(orderReference.poQty) : '—'}</strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Total Finished</span>
          <strong className="fp-kpi-value">{orderReference.style ? displayNumber(totals.totalFinished) : '—'}</strong>
          <span className="fp-kpi-sub">{orderReference.style ? `${percent}% complete` : 'Select a Style No'}</span>
          <div className="fp-progress-track" aria-hidden="true">
            <div className="fp-progress-fill fp-progress-info" style={{ width: `${progressWidth}%` }} />
          </div>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Remaining Balance</span>
          <strong className={`fp-kpi-value${totals.remainingBalance < 0 ? ' fp-tone-danger' : ''}`}>
            {orderReference.style ? displayNumber(totals.remainingBalance) : '—'}
          </strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Today&apos;s Entry</span>
          <strong className="fp-kpi-value">{orderReference.style ? displayNumber(totals.todayEntry) : '—'}</strong>
        </div>
      </div>

      {notice && <div className="fp-production-notice" role="status">{notice}</div>}
      {error && <div className="fp-production-error" role="alert">{error}</div>}

      <form className="dp-entry-card fp-production-form" onSubmit={submitEntry}>
        <div className="fp-production-form-head">
          <h3>{editingId !== null ? 'Edit Finishing Entry' : 'New Finishing Entry'}</h3>
          {!isAdmin && <span className="badge badge-amber">View Only</span>}
        </div>

        {/* ---- GROUP 1 — HEADER METADATA ----
            Its own bordered block, matching the header band of the paper DAILY
            PRODUCTION REPORT: Date / Style No / Supervisor, then the Type → Colour
            name → Total persons / Employee / Process flow. `fp-entry-meta-grid` still
            lays the fields out inside it. */}
        <div className="fp-form-group fp-form-group-meta">
          <div className="fp-form-group-head">
            <h4>Report details</h4>
            <span>Date · Style · Supervisor · Type</span>
          </div>
          <div className="fp-entry-meta-grid">
            <label className="form-field">
              <span>Date</span>
              <input type="date" value={form.date} disabled={!isAdmin} onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))} />
            </label>
            <label className="form-field">
              <span>Style No</span>
              <select
                value={form.orderSelection}
                onChange={(event) => selectOrder(event.target.value)}
                disabled={!isAdmin}
              >
                <option value="">Select Style No…</option>
                {form.style && !orderOptions.some((option) => option.value === form.orderSelection) && (
                  <option value={form.orderSelection}>{form.style}{form.order_no ? ` — Order ${form.order_no}` : ''} (saved reference)</option>
                )}
                {orderOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            {/* Supervisors come STRICTLY from Manpower Management → Line Deployment,
                filtered on the supervisor designation. If nobody there is a supervisor
                the dropdown holds only the placeholder — never a name from elsewhere. */}
            <label className="form-field">
              <span>Supervisor</span>
              <select
                value={supervisorOptions.includes(form.supervisor) || !form.supervisor ? form.supervisor : ''}
                disabled={!isAdmin}
                onChange={(event) => setForm((current) => ({ ...current, supervisor: event.target.value }))}
              >
                <option value="">Select Supervisor</option>
                {form.supervisor && !supervisorOptions.includes(form.supervisor) && (
                  <option value={form.supervisor}>{form.supervisor} (saved reference)</option>
                )}
                {supervisorOptions.map((name) => (
                  <option key={`sup-${name}`} value={name}>{name}</option>
                ))}
              </select>
            </label>
          {/* ---- COLOUR NAME + TYPE + (EMPLOYEE / PROCESS) ----
              The Colour name box is compact; the Type dropdown sits right beside it
              (`Select Type` by default: Packing / Finish Output / Employee). Choosing
              Employee opens the Employee box beside it (Manpower Management roster),
              and picking a person opens the Process multi-select (that style's Process
              Sheet Upload operations). Every piece appears only once the one before it
              is answered, so an incomplete flow adds no empty space to the form. */}
          <div className="fp-colour-row fp-colour-flow">
            <label className="form-field fp-type-field">
              <span>Type</span>
              <select
                value={form.entry_type}
                disabled={!isAdmin}
                onChange={(event) => setEntryType(event.target.value)}
                aria-label="Type of finishing entry"
              >
                <option value="">{SELECT_TYPE_LABEL}</option>
                <option value={TYPE_FINISH_OUTPUT}>{TYPE_FINISH_OUTPUT}</option>
                <option value={TYPE_EMPLOYEE}>{TYPE_EMPLOYEE}</option>
              </select>
            </label>
            <div className="form-field fp-colour-name-field" role="group" aria-label="Colour name">
              <span>Colour name</span>
              <MultiSelectDropdown
                id="fp-field-color"
                value={colorValueOf(colorRows)}
                onChange={(next) => setColorSelection(splitValues(next))}
                options={orderColors}
                placeholder={form.style ? 'Select colour(s)' : 'Select a Style No first'}
                searchPlaceholder="Search colours…"
                addLabel="Add a colour…"
                ariaLabel="Colours this finishing entry covers"
                disabled={!isAdmin || !form.style}
                maxVisibleTags={3}
                // The Daily Production colour field's own tint, so the two controls
                // read as the same thing (chips, checkbox, "+N more" badge).
                optionTone="msd-tone-color"
                className="fp-colour-tags"
              />
            </div>
            {/* Total persons belongs to Finish Output only, so it is rendered for that
                Type alone — for Packing / Employee / no Type it is absent entirely. */}
            {form.entry_type === TYPE_FINISH_OUTPUT && (
              <label className="form-field fp-total-persons-field">
                <span>Total persons</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.total_persons}
                  disabled={!isAdmin}
                  onChange={(event) => setForm((current) => ({ ...current, total_persons: event.target.value }))}
                />
              </label>
            )}
            {form.entry_type === TYPE_EMPLOYEE && (
              <div className="form-field fp-employee-field">
                <span>Employee Name</span>
                <SearchableSelect
                  value={form.finishing_employee || SELECT_EMPLOYEE_LABEL}
                  onChange={(name) => setFinishingEmployee(name === SELECT_EMPLOYEE_LABEL ? '' : name)}
                  options={[{ value: SELECT_EMPLOYEE_LABEL, label: SELECT_EMPLOYEE_LABEL }, ...employeePickerOptions]}
                  placeholder="Search employee name or ID…"
                  emptyMessage="No employee found — check Manpower Management → Line Deployment"
                  ariaLabel="Select the employee for this finishing entry"
                  disabled={!isAdmin}
                />
              </div>
            )}
            {/* Process opens TOGETHER with Employee Name the moment Type is Employee —
                not after an employee is picked — so both controls are on screen as one
                pair. Switching Type away hides both. */}
            {form.entry_type === TYPE_EMPLOYEE && (
              <div className="form-field fp-process-field">
                <span>Process</span>
                <SearchableSelect
                  multiple
                  value={form.finishing_processes}
                  onChange={setFinishingProcesses}
                  options={processOptions}
                  maxChips={2}
                  moreTitle="Selected processes"
                  placeholder="Select process(es)…"
                  emptyMessage={form.style
                    ? 'No processes found — upload the style’s process sheet first'
                    : 'Select a Style No first'}
                  ariaLabel="Select one or more processes this entry covers"
                  disabled={!isAdmin}
                />
              </div>
            )}
          </div>
          </div>
        </div>

        {/* ---- WHAT OPENS BELOW THE META BLOCK DEPENDS ON THE TYPE ----
            Finish Output → the detailed per-colour horizontal rows (Clean Finish,
            Iron Finish, Final Finish, Repair, Reject, Rest + their right-side summary
            metrics). Employee / Packing → the per-colour OUTPUT boxes for the chosen
            process(es). Any other state renders NOTHING, so the card is exactly as tall
            as its content — no leftover empty gap when switching types. */}
        {form.entry_type === TYPE_FINISH_OUTPUT && colorRows.length > 0 && (
          <div className="fp-form-group fp-form-group-results">
            <div className="fp-form-group-head">
              <h4>1. Production results</h4>
              <span>Clean · Iron · Topper · Final control · Repair · Warehouse</span>
            </div>
            <div className="qc-color-data-list fp-color-card-list">
            {colorRows.map((color) => (
              <FinishingColorCard
                key={`fp-color-${color}`}
                color={color}
                entry={colorEntryFor(color)}
                orderQty={orderColorQty}
                finishingTarget={totals.previousTotal}
                cuttingQty={cuttingQtyFor(color)}
                onChange={(field, value) => setColorCardField(color, field, value)}
                onRemove={() => removeColorCard(color)}
                disabled={!isAdmin}
              />
            ))}
            <div className="qc-color-data qc-color-data-total fp-color-total-card">
              <div className="qc-color-data-head">
                <span className="qc-color-data-name">Total</span>
              </div>
              {/* The TOTAL block reuses the colour card's EXACT responsive layout: the
                  same two-track body (two rows of four boxes + a fluid summary column
                  on the right), the same four-column field grid and the same fluid
                  clamp()/nowrap type (see `.fp-color-total-*` in index.css). The
                  figures and formulas are unchanged — only the arrangement. */}
              <div className="fp-color-card-body fp-color-total-body">
                <div className="fp-color-fields fp-color-total-fields">
                  {COLOR_QUANTITY_FIELDS.map(({ field, label, computed }) => (
                    <div className="qc-color-total-cell" key={`total-${field}`}>
                      <span>{label}{computed && <em className="auto-note"> (auto)</em>}</span>
                      <strong>{displayNumber(COLOR_TOTAL_KEYS[field])}</strong>
                    </div>
                  ))}
                </div>
                <div className="qc-color-metrics fp-color-metrics" aria-label="Combined calculated figures">
                  <div className="qc-color-metric">
                    <span>Finished Pcs</span>
                    <strong>{displayNumber(totalsByColor.final)}</strong>
                  </div>
                  <div className="qc-color-metric">
                    <span>Finish Rate</span>
                    <strong>
                      {totalsByColor.clean > 0 ? `${Math.round((totalsByColor.final / totalsByColor.clean) * 1000) / 10}%` : '0%'}
                    </strong>
                  </div>
                  <div className="qc-color-metric">
                    <span>Rest</span>
                    <strong>{displayNumber(totalsByColor.rest)}</strong>
                  </div>
                </div>
              </div>
            </div>
            </div>
          </div>
        )}

        {form.entry_type === TYPE_EMPLOYEE && outputVisible && (
          <div className="fp-form-group fp-form-group-output">
            <div className="fp-form-group-head">
              <h4>Production output</h4>
              <span>Per process · per colour</span>
            </div>
            {/* ---- THE OUTPUT BOXES (Employee) ----
                Rendered in this OWN bordered block, one box per TICKED COLOUR per
                chosen process — so a figure is entered against the colour it was made
                in. Shown only once the employee and process(es) are chosen
                (`outputVisible`), so an incomplete flow never leaves an empty block. */}
            <div className="fp-output-section">
              {outputProcesses.map((process) => (
                <div className="fp-output-card" key={`fp-output-${process}`}>
                  <div className="fp-output-head">
                    <span className="fp-output-title">{process}</span>
                    <span className="fp-output-sub">Output per colour</span>
                  </div>
                  <div className="fp-output-grid">
                    {colorRows.map((color) => (
                      <label className="form-field fp-output-cell" key={`${process}-${color}`}>
                        <span>{color}</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={form.employee_outputs?.[process]?.[color] ?? ''}
                          disabled={!isAdmin}
                          placeholder="e.g. 480"
                          aria-label={`${process} output for ${color}`}
                          onChange={(event) => setEntryOutput(process, color, event.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {exceedsBalance && (
          <p className="fp-production-warning" role="status">
            Final Finish exceeds the remaining PO balance. You can still save this entry.
          </p>
        )}
        {isAdmin && (
          <div className="fp-production-actions fp-production-actions-end">
            {editingId !== null && <button type="button" className="btn btn-outline" onClick={resetForm}>Cancel Edit</button>}
            <button type="submit" className="btn btn-primary" disabled={!form.style || colorRows.length === 0}>
              {editingId !== null ? 'Update Finishing Entry' : 'Save Finishing Entry'}
            </button>
          </div>
        )}
      </form>

      <section className="fp-recent">
        <div className="fp-recent-head">
          <h3>Finishing Entries</h3>
          <span>{rows.length} {rows.length === 1 ? 'entry' : 'entries'}</span>
          {/* The two sheet actions, pushed to the RIGHT of the header bar, opposite the
              title. Export downloads the entries as CSV; PDF / Print View opens the
              DAILY PRODUCTION REPORT in the print dialog ("Save as PDF" gives the PDF). */}
          <div className="fp-recent-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={exportEntries}>Export</button>
            <button type="button" className="btn btn-outline btn-sm" onClick={openPrintView}>PDF / Print View</button>
          </div>
        </div>
        {/* ---- THE TRACKED TABLE ----
            Grouped so a style's colours read as one block: the repeated identifying
            cells (Date, Style No, Model Name, Order No, PO Number, Buyer, Floor/Line/
            Table) are merged with `rowSpan` and vertically centred, every colour keeps
            its own row and quantities, and a SUBTOTAL row closes each style group.
            Date / Style No / Model Name are PROGRESSIVELY LEFT-DOCKED sticky columns
            (see `.fp-entries-sticky-*` in index.css), so they stay frozen while the
            other columns scroll underneath. */}
        <div className="table-wrap fp-entries-wrap">
          <table className="fp-table fp-production-table fp-entries-table">
            <colgroup>
              <col className="fp-col-sticky-1" />
              <col className="fp-col-sticky-2" />
              <col className="fp-col-sticky-3" />
            </colgroup>
            <thead>
              <tr>
                <th className="fp-entries-sticky fp-entries-sticky-1">Date</th>
                <th className="fp-entries-sticky fp-entries-sticky-2">Style No</th>
                <th className="fp-entries-sticky fp-entries-sticky-3">Model Name</th>
                <th>Order No</th><th>PO Number</th><th>Buyer</th><th>Color</th><th>PO Qty</th>
                <th>Floor / Line / Table</th><th>Trimmed</th><th>Ironed</th><th>Packed / Final</th>
                <th>Alter</th><th>Reject</th><th>Manpower</th><th>Hours</th><th>Remaining Balance</th><th>Remarks</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!groupedRows.length && (
                <tr><td colSpan={19} className="empty-row">No finishing entries yet.</td></tr>
              )}
              {groupedRows.map((group) => (
                <Fragment key={`fp-group-${group.key}`}>
                  {group.rows.map(({ row, model }, index) => {
                    // The repeated cells merge across the group's colour rows; the
                    // merged block is vertically centred, so it reads as one value.
                    const merged = index === 0 ? { rowSpan: group.rows.length } : { rowSpan: 1 };
                    const isFirst = index === 0;
                    return (
                      <tr key={row.id} className={editingId !== null && String(editingId) === String(row.id) ? 'dp-row-editing' : undefined}>
                        {isFirst && (
                          <>
                            <td rowSpan={merged.rowSpan} className="fp-mono fp-entries-sticky fp-entries-sticky-1 fp-entries-merged">{group.fields.date || '—'}</td>
                            <td rowSpan={merged.rowSpan} className="fp-entries-sticky fp-entries-sticky-2 fp-entries-merged"><strong>{group.fields.style || '—'}</strong></td>
                            <td rowSpan={merged.rowSpan} className="fp-entries-sticky fp-entries-sticky-3 fp-entries-merged" title={model || group.fields.model || ''}>{group.fields.model || '—'}</td>
                            <td rowSpan={merged.rowSpan} className="fp-entries-merged">{group.fields.orderNo || '—'}</td>
                            <td rowSpan={merged.rowSpan} className="fp-entries-merged">{group.fields.poNo || '—'}</td>
                            <td rowSpan={merged.rowSpan} className="fp-entries-merged">{row.buyer || '—'}</td>
                          </>
                        )}
                        <td><strong>{row.color || '—'}</strong></td>
                        <td className="fp-num fp-mono">{displayNumber(row.po_qty ?? row.poQty)}</td>
                        <td>{group.fields.floorLine || '—'}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.trimmed_qty ?? row.checked_qty)}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.ironed_qty ?? row.pressed_qty)}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.packed_qty ?? row.final_qty ?? row.quantity)}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.alter_qty)}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.reject_qty ?? row.reject_pcs)}</td>
                        <td className="fp-num fp-mono">{row.manpower || '—'}</td>
                        <td className="fp-num fp-mono">{row.hours || '—'}</td>
                        <td className="fp-num fp-mono">{displayNumber(remainingBalanceForRow(row))}</td>
                        <td>{row.remarks || '—'}</td>
                        <td className="fp-production-actions-cell">
                          {isAdmin && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => openEdit(row)}>Edit</button>
                          )}
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => printReport(row)}>Print</button>
                          {isAdmin && (
                            <button type="button" className="btn-icon" aria-label={`Delete finishing entry for ${row.style || row.styleNo || 'style'}`} onClick={() => deleteEntry('finishing-production', row.id)}>🗑️</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* The style's subtotal: the summed quantities of its colours. */}
                  <tr className="fp-entries-subtotal">
                    <td colSpan={7} className="fp-entries-subtotal-label">
                      Subtotal — {group.fields.style || 'style'}{group.fields.model ? ` · ${group.fields.model}` : ''}
                      {group.fields.date ? ` · ${group.fields.date}` : ''}
                      {' '}({group.rows.length} {group.rows.length === 1 ? 'colour' : 'colours'})
                    </td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.poQty)}</td>
                    <td className="fp-entries-subtotal-blank">—</td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.trimmed)}</td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.ironed)}</td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.packed)}</td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.alter)}</td>
                    <td className="fp-num fp-mono">{displayNumber(group.totals.reject)}</td>
                    <td colSpan={5} className="fp-entries-subtotal-blank">—</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---- THE EMPLOYEE SHEET (its own, separate table) ----
          A `Type = Employee` entry records a WORKER's output, so it is kept in its own
          sheet containing ONLY employee finishing data (Employee Name, Process, Date,
          Style No, Supervisor, …). The output entries above never mix into it, and it
          never appears in the output table. */}
      <section className="fp-recent fp-employee-sheet">
        <div className="fp-recent-head">
          <h3>Employee Finishing Entries</h3>
          <span>{employeeRows.length} {employeeRows.length === 1 ? 'entry' : 'entries'}</span>
          <div className="fp-recent-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={exportEmployeeEntries}>Export</button>
          </div>
        </div>
        <div className="table-wrap fp-entries-wrap">
          <table className="fp-table fp-production-table fp-entries-table fp-employee-table">
            <colgroup>
              <col className="fp-col-sticky-1" />
              <col className="fp-col-sticky-2" />
              <col className="fp-col-sticky-3" />
            </colgroup>
            <thead>
              <tr>
                <th className="fp-entries-sticky fp-entries-sticky-1">Date</th>
                <th className="fp-entries-sticky fp-entries-sticky-2">Style No</th>
                <th className="fp-entries-sticky fp-entries-sticky-3">Model Name</th>
                <th>Order No</th><th>Employee Name</th><th>Process</th><th>Color</th>
                <th>Output</th><th>Supervisor</th><th>Manpower</th><th>Hours</th><th>Remarks</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!employeeGroups.length && (
                <tr><td colSpan={13} className="empty-row">No employee finishing entries yet.</td></tr>
              )}
              {employeeGroups.map((group) => (
                <Fragment key={`fp-emp-${group.key}`}>
                  {group.rows.map(({ row, model }, index) => {
                    const isFirst = index === 0;
                    const rowSpan = isFirst ? group.rows.length : 1;
                    const processes = Array.isArray(row.processes) ? row.processes : [];
                    return (
                      <tr key={row.id} className={editingId !== null && String(editingId) === String(row.id) ? 'dp-row-editing' : undefined}>
                        {isFirst && (
                          <>
                            <td rowSpan={rowSpan} className="fp-mono fp-entries-sticky fp-entries-sticky-1 fp-entries-merged">{group.fields.date || '—'}</td>
                            <td rowSpan={rowSpan} className="fp-entries-sticky fp-entries-sticky-2 fp-entries-merged"><strong>{group.fields.style || '—'}</strong></td>
                            <td rowSpan={rowSpan} className="fp-entries-sticky fp-entries-sticky-3 fp-entries-merged" title={model || ''}>{group.fields.model || '—'}</td>
                            <td rowSpan={rowSpan} className="fp-entries-merged">{group.fields.orderNo || '—'}</td>
                          </>
                        )}
                        <td><strong>{row.employee || '—'}</strong></td>
                        <td>{processes.length ? processes.join(', ') : '—'}</td>
                        <td>{row.color || '—'}</td>
                        <td className="fp-num fp-mono">{displayNumber(row.packed_qty ?? row.final_qty ?? row.quantity ?? row.qty_completed)}</td>
                        <td>{row.supervisor || '—'}</td>
                        <td className="fp-num fp-mono">{row.manpower || '—'}</td>
                        <td className="fp-num fp-mono">{row.hours || '—'}</td>
                        <td>{row.remarks || '—'}</td>
                        <td className="fp-production-actions-cell">
                          {isAdmin && (
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => openEdit(row)}>Edit</button>
                          )}
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => printReport(row)}>Print</button>
                          {isAdmin && (
                            <button type="button" className="btn-icon" aria-label={`Delete employee entry for ${row.employee || row.style || 'entry'}`} onClick={() => deleteEntry('finishing-production', row.id)}>🗑️</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* The block's total output. */}
                  <tr className="fp-entries-subtotal">
                    <td colSpan={7} className="fp-entries-subtotal-label">
                      Subtotal — {group.fields.style || 'style'}{group.fields.model ? ` · ${group.fields.model}` : ''}
                      {group.fields.date ? ` · ${group.fields.date}` : ''}
                      {' '}({group.rows.length} {group.rows.length === 1 ? 'entry' : 'entries'})
                    </td>
                    <td className="fp-num fp-mono">
                      {displayNumber(group.rows.reduce((total, { row }) => (
                        total + (Number(row.packed_qty ?? row.final_qty ?? row.quantity ?? row.qty_completed) || 0)
                      ), 0))}
                    </td>
                    <td colSpan={5} className="fp-entries-subtotal-blank">—</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <FinishingDailyReport data={reportData} onPrint={() => printReport(reportRecord)} />
    </div>
  );
}
