/**
 * QUALITY CHECK — the link between the finishing Quality Check table and the
 * master order / production data.
 *
 * The Quality Check rows are hourly checks taken in finishing. Their TARGET is
 * not typed: it is the finishing target for the style and process, taken from
 * the same order master and process sheet the production screens read. Their
 * CHECKED quantity is what the QC counted, and the difference between the two is
 * the figure the table prints.
 *
 * Keeping the join here (rather than inside the table component) means the
 * screen, the CSV export and the tests all resolve a row the same way.
 */

import { PROCESS_TARGETS } from './menuConfig';
import { operationsForOrder } from './qualityEngine';

/** The order row for a style, from the order book the Order Input screen writes. */
export function orderForStyle(orders = [], style = '') {
  const wanted = String(style || '').trim().toLowerCase();
  if (!wanted) return null;
  return (Array.isArray(orders) ? orders : [])
    .find((order) => String(order?.style || '').trim().toLowerCase() === wanted) || null;
}

/**
 * The finishing target for a style + process.
 *
 * Order of preference:
 *   1. the process's standard target (the same figure the Finishing Production
 *      form shows as "Target"), so the two screens agree;
 *   2. the order's own daily quantity, when the process is not in the table.
 *
 * The table is read directly rather than through `targetForProcess`, which
 * answers a DEFAULT for an unknown process — a default is the right answer for
 * a production entry, but here it would hide the fact that the process is not
 * one the factory runs.
 *
 * Returns 0 when neither is known — the table then shows a dash rather than a
 * made-up number.
 */
export function targetForCheck({ style = '', process = '', orders = [] } = {}) {
  const fromProcess = Number(PROCESS_TARGETS[process]) || 0;
  if (fromProcess > 0) return fromProcess;
  const order = orderForStyle(orders, style);
  return Number(order?.qty || order?.po_qty || 0) || 0;
}

/**
 * The processes a Quality Check row can name for a style: the style's process
 * sheet, so the dropdown offers the operations that style actually runs.
 */
export function processesForStyle(sheets = [], style = '') {
  return operationsForOrder(sheets, { style });
}

/**
 * A Quality Check row with its linked figures resolved.
 *
 * `target` is filled from the master data when the row does not carry one, and
 * `difference` is target − checked (positive = short, negative = over).
 */
export function resolveCheckRow(row = {}, { orders = [], sheets = [] } = {}) {
  const style = row.style || '';
  const process = row.process || '';
  const storedTarget = Number(row.target) || 0;
  const target = storedTarget > 0 ? storedTarget : targetForCheck({ style, process, orders });
  const checked = Number(row.checked) || 0;
  const order = orderForStyle(orders, style);
  return {
    ...row,
    style,
    process,
    target,
    checked,
    difference: target - checked,
    buyer: row.buyer || order?.buyer || '',
    order_no: row.order_no || order?.order_no || order?.orderNo || '',
    linked: Boolean(order || (style && processesForStyle(sheets, style).length > 0)),
  };
}

/** Every row resolved, for the table and the export. */
export function resolveCheckRows(rows = [], masters = {}) {
  return (Array.isArray(rows) ? rows : []).map((row) => resolveCheckRow(row, masters));
}
