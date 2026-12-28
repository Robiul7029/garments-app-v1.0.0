import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useData } from '../context/DataContext';
import { splitValues } from '../config/orderWorkflow';

/**
 * FINISHING PLAN — the styles in finishing, ranked by delivery urgency.
 *
 * Every figure is derived from the records the other screens already write:
 *
 *   order-model          the style, buyer, order quantity and ship date
 *   daily-production     what the sewing floor handed over (ready for finishing)
 *   finishing-production what finishing has actually completed
 *
 * Nothing is typed on this page. The plan is a READ of those three collections,
 * so it can never disagree with the production screens.
 *
 * The status is a rule, not a stored field:
 *
 *   Completed   finished quantity has reached the order quantity
 *   Delayed     the ship date has passed (or is today) and the style is not done
 *   In Progress finishing has started and the ship date is still ahead
 *   Not Started nothing finished yet and the ship date is still ahead
 */

const DAY_MS = 86400000;

/** Whole days from today to a date key (negative when the date has passed). */
function daysUntil(dateKey) {
  if (!dateKey) return null;
  const target = new Date(dateKey);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / DAY_MS);
}

/** The status of one plan row, and the tone its badge is painted in. */
export function finishingStatus({ orderQty, finishedOut, daysLeft }) {
  if (orderQty > 0 && finishedOut >= orderQty) return { key: 'completed', label: 'Completed', tone: 'success' };
  if (daysLeft !== null && daysLeft <= 0) return { key: 'delayed', label: 'Delayed', tone: 'danger' };
  if (finishedOut > 0) return { key: 'in-progress', label: 'In Progress', tone: 'info' };
  return { key: 'not-started', label: 'Not Started', tone: 'neutral' };
}

/** The percentage finished against the order quantity, capped at 100. */
export function finishedPercent(finishedOut, orderQty) {
  if (!(orderQty > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((finishedOut / orderQty) * 100)));
}

/** "12 days left" / "Due today" / "3 days overdue" — the plain-English countdown. */
export function daysLeftLabel(daysLeft) {
  if (daysLeft === null) return 'No ship date';
  if (daysLeft === 0) return 'Due today';
  if (daysLeft < 0) return `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue`;
  return `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
}

/**
 * The finished / packed quantity of ONE finishing record.
 *
 * The finishing screen writes the finished figure under `packed_qty` (and its aliases
 * `final_qty` / `quantity` / `qty_completed`). Reading the same fields here keeps the
 * colour-wise breakdown in step with the Finishing Entries table and the plan itself.
 */
function finishingRecordQty(row) {
  const value = row.packed_qty ?? row.final_qty ?? row.quantity ?? row.qty_completed;
  return Number(value) || 0;
}

/** Lower-case, trimmed key for matching a colour name across records. */
function colourKey(value) {
  return String(value || '').trim().toLowerCase();
}

/**
 * One style's COLOUR-WISE breakdown for the details modal.
 *
 *   Colour          every colour the style's orders and finishing entries mention
 *   Order Qty       the order quantity for that colour (from a per-colour map when the
 *                   order carries one, else the whole order's qty), summed per colour
 *   Completed       the finishing records' finished figure for that colour
 *   Remaining       order qty − completed, clamped at 0
 *   Extra           completed over the order qty, 0 when none
 *
 * Exported for the tests.
 */
export function buildStyleColourBreakdown({ order, finishing = [] } = {}) {
  const style = String(order?.style || '').trim();
  const styleKey = style.toLowerCase();
  const records = finishing.filter((row) => String(row.style || '').trim().toLowerCase() === styleKey);

  // The colour -> order qty map, when the order carries one (`color_breakdown` /
  // `colorQuantities` / `color_qty`). Its keys decide which colours get that qty.
  const map = order?.color_breakdown || order?.colorQuantities || order?.color_qty || null;
  const qtyFor = (colour) => {
    if (map && typeof map === 'object' && !Array.isArray(map)) {
      const key = Object.keys(map).find((k) => colourKey(k) === colourKey(colour));
      if (key !== undefined) return Number(map[key]) || 0;
    }
    return 0;
  };

  // Every colour mentioned anywhere: the order's own list, the map's keys, and the
  // finishing records' colours. Order is preserved as first-seen so the list reads the
  // same way the order was written.
  const colours = [];
  const seen = new Set();
  const add = (raw) => {
    const clean = String(raw || '').trim();
    const key = colourKey(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    colours.push(clean);
  };
  splitValues(order?.color ?? order?.colors).forEach(add);
  if (map && typeof map === 'object' && !Array.isArray(map)) Object.keys(map).forEach(add);
  records.forEach((row) => splitValues(row.color).forEach(add));

  const orderTotal = Number(order?.qty || order?.po_qty || order?.poQty || 0);
  const hasMap = Boolean(map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length > 0);
  // Where the order carries NO per-colour split, the whole order qty belongs to the only
  // colour on the style. A multi-colour style without a split has no honest per-colour
  // order qty to show, so its colours carry 0 against the order qty and the completed
  // figure still reads directly — nothing is invented by dividing the total by N.
  const orderQtyForColour = (colour) => {
    if (hasMap) return qtyFor(colour);
    return colours.length === 1 ? orderTotal : 0;
  };

  const rows = colours.map((colour) => {
    const key = colourKey(colour);
    const completed = records
      .filter((row) => {
        const rowKey = colourKey(row.color);
        if (rowKey) return rowKey === key;
        return colours.length === 1;
      })
      .reduce((sum, row) => sum + finishingRecordQty(row), 0);
    const orderQty = orderQtyForColour(colour);
    const balance = Math.max(0, orderQty - completed);
    const extra = Math.max(0, completed - orderQty);
    return { colour, orderQty, completed, balance, extra };
  });

  // A style with no colour named at all still gets one row so the modal is never empty.
  if (rows.length === 0) {
    const completed = records.reduce((sum, row) => sum + finishingRecordQty(row), 0);
    const balance = Math.max(0, orderTotal - completed);
    rows.push({
      colour: '—',
      orderQty: orderTotal,
      completed,
      balance,
      extra: Math.max(0, completed - orderTotal),
    });
  }

  return {
    style: order?.style || '',
    colourCount: colours.length,
    rows,
  };
}

/** Builds the plan rows from the three collections. Exported for the tests. */
export function buildFinishingPlan({ orders = [], production = [], finishing = [] } = {}) {
  const sumBy = (rows, style) => rows
    .filter((row) => String(row.style || '').trim() === String(style || '').trim())
    .reduce((sum, row) => {
      // Finishing records write the finished figure on packed_qty / final_qty / quantity.
      const value = row.packed_qty ?? row.final_qty ?? row.quantity ?? row.qty_completed ?? row.quantity;
      return sum + (Number(value) || 0);
    }, 0);

  return orders
    .map((order) => {
      const style = order.style || '';
      const sewnOut = sumBy(production, style);
      const finishedOut = sumBy(finishing, style);
      const orderQty = Number(order.qty || order.po_qty || order.poQty || 0);
      const daysLeft = daysUntil(order.ship_date);
      const percent = finishedPercent(finishedOut, orderQty);
      return {
        ...order,
        style,
        orderQty,
        sewnOut,
        finishedOut,
        daysLeft,
        percent,
        status: finishingStatus({ orderQty, finishedOut, daysLeft }),
      };
    })
    .sort((a, b) => {
      // Overdue first, then the nearest ship date, then the least finished.
      const aDays = a.daysLeft === null ? Number.MAX_SAFE_INTEGER : a.daysLeft;
      const bDays = b.daysLeft === null ? Number.MAX_SAFE_INTEGER : b.daysLeft;
      if (aDays !== bDays) return aDays - bDays;
      return a.percent - b.percent;
    });
}

export default function FinishingPlanView() {
  const { getData } = useData();
  const orders = getData('order-model');
  const production = getData('daily-production');
  const finishing = getData('finishing-production');

  // The style whose colour-wise details are open (null = closed).
  const [detailRow, setDetailRow] = useState(null);
  const closeDetails = useCallback(() => setDetailRow(null), []);

  useEffect(() => {
    if (!detailRow) return undefined;
    function onKey(event) {
      if (event.key === 'Escape') setDetailRow(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailRow]);

  const detail = useMemo(
    () => (detailRow ? buildStyleColourBreakdown({ order: detailRow, finishing }) : null),
    [detailRow, finishing],
  );

  const rows = useMemo(
    () => buildFinishingPlan({ orders, production, finishing }),
    [orders, production, finishing],
  );

  const totals = useMemo(() => rows.reduce((acc, row) => ({
    styles: acc.styles + 1,
    orderQty: acc.orderQty + row.orderQty,
    finishedOut: acc.finishedOut + row.finishedOut,
    completed: acc.completed + (row.status.key === 'completed' ? 1 : 0),
    inProgress: acc.inProgress + (row.status.key === 'in-progress' ? 1 : 0),
    delayed: acc.delayed + (row.status.key === 'delayed' ? 1 : 0),
  }), { styles: 0, orderQty: 0, finishedOut: 0, completed: 0, inProgress: 0, delayed: 0 }), [rows]);

  const overallPercent = finishedPercent(totals.finishedOut, totals.orderQty);

  return (
    <div className="module finishing-plan">
      <div className="fp-kpis">
        <div className="fp-kpi">
          <span className="fp-kpi-label">Styles in plan</span>
          <strong className="fp-kpi-value">{totals.styles.toLocaleString()}</strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Order quantity</span>
          <strong className="fp-kpi-value">{totals.orderQty.toLocaleString()}</strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Finished</span>
          <strong className="fp-kpi-value">{totals.finishedOut.toLocaleString()}</strong>
          <span className="fp-kpi-sub">{overallPercent}% of the plan</span>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Completed</span>
          <strong className="fp-kpi-value fp-tone-success">{totals.completed.toLocaleString()}</strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">In Progress</span>
          <strong className="fp-kpi-value fp-tone-info">{totals.inProgress.toLocaleString()}</strong>
        </div>
        <div className="fp-kpi">
          <span className="fp-kpi-label">Delayed</span>
          <strong className="fp-kpi-value fp-tone-danger">{totals.delayed.toLocaleString()}</strong>
        </div>
      </div>

      <div className="table-wrap fp-plan-wrap">
        <table className="fp-table fp-plan-table">
          <thead>
            <tr>
              <th className="fp-plan-sticky-col fp-plan-corner">Style</th>
              <th>Buyer</th>
              <th>Ship Date</th>
              <th>Delivery</th>
              <th>Status</th>
              <th className="fp-num">Order Qty</th>
              <th className="fp-num">Sewn</th>
              <th className="fp-num">Finished</th>
              <th className="fp-progress-col">Progress</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="empty-row">
                  No styles yet. Add an order in Order Management → Order Input to build the finishing plan.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr
                key={row.id ?? row.style}
                className="fp-plan-row"
                onClick={() => setDetailRow(row)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setDetailRow(row);
                  }
                }}
                tabIndex={0}
                role="button"
                aria-label={`View colour-wise details for ${row.style || 'style'}`}
              >
                <td className="fp-plan-sticky-col"><strong>{row.style || '—'}</strong></td>
                <td>{row.buyer || '—'}</td>
                <td className="fp-mono">{row.ship_date || '—'}</td>
                <td className={`fp-days fp-days-${row.status.tone}`}>{daysLeftLabel(row.daysLeft)}</td>
                <td>
                  <span className={`fp-badge fp-badge-${row.status.tone}`}>
                    <span className="fp-badge-dot" aria-hidden="true" />
                    {row.status.label}
                  </span>
                </td>
                <td className="fp-num fp-mono">{row.orderQty.toLocaleString()}</td>
                <td className="fp-num fp-mono">{row.sewnOut.toLocaleString()}</td>
                <td className="fp-num fp-mono">{row.finishedOut.toLocaleString()}</td>
                <td className="fp-progress-col">
                  <div className="fp-progress">
                    <div className="fp-progress-track">
                      <div
                        className={`fp-progress-fill fp-progress-${row.status.tone}`}
                        style={{ width: `${row.percent}%` }}
                      />
                    </div>
                    <span className="fp-progress-value">{row.percent}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail && (
        <div className="erp-modal-backdrop" onClick={closeDetails}>
          <div
            className="erp-modal fp-plan-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Colour-wise details for ${detail.style || 'style'}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="fp-plan-modal-head">
              <div>
                <h3>Colour-wise details — {detail.style || '—'}</h3>
                <p>
                  Total colours: <strong>{detail.colourCount}</strong>
                  {' '}· Order Qty {detailRow.orderQty.toLocaleString()} pcs
                </p>
              </div>
              <button type="button" className="btn-icon" onClick={closeDetails} aria-label="Close colour-wise details">
                ×
              </button>
            </div>
            <div className="fp-plan-modal-body">
              <table className="fp-table fp-plan-modal-table">
                <thead>
                  <tr>
                    <th>Colour</th>
                    <th className="fp-num">Order Qty</th>
                    <th className="fp-num">Completed / Finished</th>
                    <th className="fp-num">Remaining / Balance</th>
                    <th className="fp-num">Extra</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.rows.map((line) => (
                    <tr key={line.colour}>
                      <td><strong>{line.colour}</strong></td>
                      <td className="fp-num fp-mono">{line.orderQty.toLocaleString()}</td>
                      <td className="fp-num fp-mono">{line.completed.toLocaleString()}</td>
                      <td className="fp-num fp-mono">{line.balance.toLocaleString()}</td>
                      <td className={`fp-num fp-mono${line.extra > 0 ? ' fp-plan-extra' : ''}`}>{line.extra.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
