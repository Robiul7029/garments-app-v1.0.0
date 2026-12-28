import { useEffect, useMemo, useState } from 'react';
import { usePermissions } from '../../../context/PermissionContext';
import { C, STOCK_MOVE_TYPE } from '../../../config/erpSchema';
import { MODULE } from '../../../config/erpRoles';
import { buildStockMovementFromForm, stockBalanceForStore } from '../../../config/stockMovements';
import { Notice } from '../../../components/erp/Primitives';
import { formatNumber } from '../../../components/erp/Charts';
import './InventoryMovementForm.css';

const MOVEMENT_OPTIONS = [
  STOCK_MOVE_TYPE.OPENING,
  STOCK_MOVE_TYPE.GRN,
  STOCK_MOVE_TYPE.ISSUE,
  STOCK_MOVE_TYPE.RETURN,
  STOCK_MOVE_TYPE.ADJUSTMENT,
];

export default function InventoryMovementForm({ items = [], ledger = [], erp, today }) {
  const permissions = usePermissions();
  const canCreate = permissions.canCreate(MODULE.INVENTORY);
  const stores = erp.rows('stores') || [];
  const [values, setValues] = useState({
    itemId: '',
    storeId: '',
    type: STOCK_MOVE_TYPE.GRN,
    date: today,
    quantity: '',
    direction: 'in',
    reference: '',
    remarks: '',
  });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const selectedItem = items.find((item) => String(item.id) === String(values.itemId));
  useEffect(() => {
    if (!canCreate || !values.itemId) return undefined;
    return erp.subscribe('selectedItemStock', {
      collection: C.STOCK_LEDGER,
      where: [{ field: 'itemId', op: '==', value: values.itemId }],
      pageSize: 200,
    });
  }, [canCreate, erp.subscribe, values.itemId]);

  const selectedItemLedger = values.itemId ? erp.rows('selectedItemStock') : ledger;
  const balanceLoading = Boolean(values.itemId && erp.isLoading('selectedItemStock'));
  const balanceError = values.itemId ? erp.errorFor('selectedItemStock') : '';
  const outboundMovement = values.type === STOCK_MOVE_TYPE.ISSUE
    || (values.type === STOCK_MOVE_TYPE.ADJUSTMENT && values.direction === 'out');
  const balanceLimitReached = Boolean(values.itemId && selectedItemLedger.length >= 200);
  const availableQty = useMemo(
    () => stockBalanceForStore(selectedItem || {}, values.storeId, selectedItemLedger),
    [selectedItem, values.storeId, selectedItemLedger],
  );
  const availableStores = stores;

  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] ? { ...current, [field]: '' } : current));
  }

  async function submit(event) {
    event.preventDefault();
    if (!canCreate || busy) return;
    if (balanceLoading || balanceError) {
      setNotice({
        kind: 'error',
        text: balanceError || 'Wait for the selected item balance to finish loading before saving.',
      });
      return;
    }
    if (outboundMovement && balanceLimitReached) {
      setNotice({
        kind: 'error',
        text: 'The item has reached the 200-movement validation limit. Reconcile its balance before issuing stock.',
      });
      return;
    }
    const result = buildStockMovementFromForm(values, availableQty);
    setErrors(result.errors || {});
    if (!result.ok) {
      setNotice({ kind: 'error', text: 'Correct the highlighted stock movement fields.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    const saved = await erp.save(C.STOCK_LEDGER, result.record, { module: MODULE.INVENTORY });
    setBusy(false);
    if (!saved?.ok) {
      setNotice({ kind: 'error', text: saved?.error || 'Could not save this stock movement.' });
      return;
    }
    setNotice({ kind: 'success', text: `${result.record.type} movement saved to the stock ledger.` });
    setValues((current) => ({
      ...current,
      quantity: '',
      reference: '',
      remarks: '',
    }));
    setErrors({});
  }

  if (!canCreate) return null;

  return (
    <section className="im-panel" aria-label="Record stock movement">
      <header className="im-heading">
        <div>
          <h2>Record Stock Movement</h2>
          <p>Receipts, issues, returns and adjustments update the stock ledger.</p>
        </div>
      </header>
      {notice && <Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      {balanceError && <Notice kind="error">{balanceError}</Notice>}
      {outboundMovement && balanceLimitReached && (
        <Notice kind="error">The item has reached the 200-movement validation limit. Reconcile its balance before issuing stock.</Notice>
      )}
      {items.length === 0 || availableStores.length === 0 ? (
        <p className="im-empty">
          Add at least one item and one store before recording stock movements.
        </p>
      ) : (
        <form className="im-form" onSubmit={submit} noValidate>
          <label className="form-field">
            <span>Item</span>
            <select
              value={values.itemId}
              onChange={(event) => {
                const item = items.find((row) => String(row.id) === event.target.value);
                setValues((current) => ({
                  ...current,
                  itemId: event.target.value,
                  storeId: item?.storeId ? String(item.storeId) : current.storeId,
                }));
              }}
              aria-invalid={Boolean(errors.itemId)}
            >
              <option value="">Select an item</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {[item.itemCode, item.name].filter(Boolean).join(' — ')}
                </option>
              ))}
            </select>
            {errors.itemId && <small className="im-error">{errors.itemId}</small>}
          </label>

          <label className="form-field">
            <span>Store</span>
            <select
              value={values.storeId}
              onChange={(event) => update('storeId', event.target.value)}
              aria-invalid={Boolean(errors.storeId)}
            >
              <option value="">Select a store</option>
              {availableStores.map((store) => <option key={store.id} value={store.id}>{store.name || store.id}</option>)}
            </select>
            {errors.storeId && <small className="im-error">{errors.storeId}</small>}
          </label>

          <label className="form-field">
            <span>Movement Type</span>
            <select
              value={values.type}
              onChange={(event) => {
                const type = event.target.value;
                update('type', type);
                if (type !== STOCK_MOVE_TYPE.ADJUSTMENT) {
                  update('direction', type === STOCK_MOVE_TYPE.ISSUE ? 'out' : 'in');
                }
              }}
              aria-invalid={Boolean(errors.type)}
            >
              {MOVEMENT_OPTIONS.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            {errors.type && <small className="im-error">{errors.type}</small>}
          </label>

          <label className="form-field">
            <span>Movement Date</span>
            <input type="date" value={values.date} onChange={(event) => update('date', event.target.value)} />
            {errors.date && <small className="im-error">{errors.date}</small>}
          </label>

          {values.type === STOCK_MOVE_TYPE.ADJUSTMENT && (
            <label className="form-field">
              <span>Adjustment Direction</span>
              <select value={values.direction} onChange={(event) => update('direction', event.target.value)}>
                <option value="in">Increase stock</option>
                <option value="out">Decrease stock</option>
              </select>
              {errors.direction && <small className="im-error">{errors.direction}</small>}
            </label>
          )}

          <label className="form-field">
            <span>Quantity {selectedItem?.unit ? `(${selectedItem.unit})` : ''}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={values.quantity}
              onChange={(event) => update('quantity', event.target.value)}
              aria-invalid={Boolean(errors.quantity)}
            />
            {errors.quantity && <small className="im-error">{errors.quantity}</small>}
          </label>

          <label className="form-field">
            <span>Reference</span>
            <input value={values.reference} onChange={(event) => update('reference', event.target.value)} />
          </label>

          <label className="form-field im-remarks">
            <span>Remarks</span>
            <input value={values.remarks} onChange={(event) => update('remarks', event.target.value)} />
          </label>

          <div className="im-balance">
            <span>{balanceLoading ? 'Loading item balance' : 'Available Balance'}</span>
            <strong>
              {balanceLoading ? 'Loading…' : `${formatNumber(availableQty)}${selectedItem?.unit ? ` ${selectedItem.unit}` : ''}`}
            </strong>
          </div>
          <div className="im-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || balanceLoading || Boolean(balanceError) || (outboundMovement && balanceLimitReached)}
            >
              {busy ? 'Saving…' : 'Save Movement'}
            </button>
          </div>
        </form>
      )}
      <p className="im-footnote">
        Issue and decrease movements are blocked above the selected item’s loaded store balance. Item history is capped at 200 movements per live query; outbound movements require manual reconciliation at that limit.
      </p>
    </section>
  );
}
