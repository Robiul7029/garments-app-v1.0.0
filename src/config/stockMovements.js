import { STOCK_MOVE_TYPE } from './erpSchema';

const INBOUND_TYPES = new Set([
  STOCK_MOVE_TYPE.OPENING,
  STOCK_MOVE_TYPE.GRN,
  STOCK_MOVE_TYPE.RETURN,
]);

const SUPPORTED_TYPES = new Set([
  ...INBOUND_TYPES,
  STOCK_MOVE_TYPE.ISSUE,
  STOCK_MOVE_TYPE.ADJUSTMENT,
]);

const numeric = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Validate and map a stock movement form into the ledger's canonical in/out shape.
 * Adjustments use an explicit direction; issues cannot take the known balance below zero.
 */
export function buildStockMovementFromForm(values = {}, availableQty = 0) {
  const errors = {};
  const type = String(values.type || '');
  const qty = numeric(values.quantity);
  const direction = String(values.direction || '');

  if (!values.itemId) errors.itemId = 'Select an item.';
  if (!values.storeId) errors.storeId = 'Select a store.';
  if (!values.date) errors.date = 'Select a movement date.';
  if (!SUPPORTED_TYPES.has(type)) errors.type = 'Select a supported movement type.';
  if (!Number.isFinite(Number(values.quantity)) || qty <= 0) errors.quantity = 'Enter a quantity greater than zero.';
  if (type === STOCK_MOVE_TYPE.ADJUSTMENT && !['in', 'out'].includes(direction)) {
    errors.direction = 'Choose whether the adjustment adds or removes stock.';
  }

  const inbound = INBOUND_TYPES.has(type) || (type === STOCK_MOVE_TYPE.ADJUSTMENT && direction === 'in');
  const outbound = type === STOCK_MOVE_TYPE.ISSUE || (type === STOCK_MOVE_TYPE.ADJUSTMENT && direction === 'out');
  const available = Math.max(0, numeric(availableQty));

  if (type === STOCK_MOVE_TYPE.OPENING && available > 0) {
    errors.type = 'Opening stock can only be recorded when the current balance is zero.';
  }
  if (outbound && qty > available) {
    errors.quantity = `Only ${available.toLocaleString()} units are available in this store.`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const qtyIn = inbound ? qty : 0;
  const qtyOut = outbound ? qty : 0;
  return {
    ok: true,
    errors: {},
    record: {
      itemId: String(values.itemId),
      storeId: String(values.storeId),
      type,
      date: String(values.date),
      qtyIn,
      qtyOut,
      balanceQty: Math.max(0, available + qtyIn - qtyOut),
      reference: String(values.reference || '').trim(),
      remarks: String(values.remarks || '').trim(),
    },
  };
}

export function stockBalanceForStore(item = {}, storeId = '', ledger = []) {
  const movements = (Array.isArray(ledger) ? ledger : []).filter((entry) => (
    String(entry?.itemId || '') === String(item.id || '')
    && (String(entry.storeId || '') === String(storeId || '')
      || (!entry.storeId && String(item.storeId || '') === String(storeId || '')))
  ));
  const hasOpeningMovement = movements.some((entry) => entry.type === STOCK_MOVE_TYPE.OPENING);
  const openingQty = !hasOpeningMovement && String(item.storeId || '') === String(storeId || '')
    ? numeric(item.openingQty)
    : 0;
  const balance = movements.reduce(
    (balance, entry) => balance + numeric(entry.qtyIn) - numeric(entry.qtyOut),
    openingQty,
  );
  return Math.max(0, balance);
}
