import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
import { downloadCSV } from '../utils/csv';
import { ConfirmDialog } from './erp/Primitives';
import { styleSelectorOptions } from '../config/orderWorkflow';
import { QC_CHECK_TYPE_TABLE } from '../config/hourlyEntryMode';

export const WASHING_TABS = [
  { key: 'washing-plan', label: 'Summary' },
  { key: 'send-to-washing', label: 'Send to Washing' },
  { key: 'received-from-washing', label: 'Received from Washing' },
  { key: 'washing-status', label: 'Washing Status' },
  { key: 'washing-report', label: 'Washing Report' },
];

const ORDER_DETAIL_COLUMNS = [
  { name: 'style', label: 'Style No', render: (row) => displayWashingValue(row.style) },
  { name: 'model_no', label: 'Model Number', render: (row) => displayWashingValue(row.model_no) },
  { name: 'model_name', label: 'Model Name', render: (row) => displayWashingValue(row.model_name) },
  { name: 'item', label: 'Product / Item', render: (row) => displayWashingValue(row.item) },
  { name: 'product_type', label: 'Product / Pants Type', render: (row) => displayWashingValue(row.product_type) },
  { name: 'po_qty', label: 'PO Qty', render: (row) => displayWashingValue(row.po_qty) },
];

const REPORT_COLUMNS = [
  { name: 'order_no', label: 'Order No', render: (row) => displayWashingValue(row.order_no) },
  ...ORDER_DETAIL_COLUMNS,
  { name: 'color', label: 'Color' },
  { name: 'size_range', label: 'Size Range' },
  { name: 'sent_qty', label: 'Sent Qty' },
  { name: 'received_qty', label: 'Received Qty' },
  { name: 'balance_qty', label: 'Balance Qty' },
  { name: 'sent_date', label: 'Sent Date', render: (row) => displayWashingValue(row.sent_date) },
  { name: 'received_date', label: 'Received Date', render: (row) => displayWashingValue(row.received_date) },
  { name: 'status', label: 'Status' },
];

const RECEIVED_COLUMNS = [
  { name: 'date', label: 'Date', render: (row) => displayWashingValue(row.date) },
  { name: 'order_no', label: 'Order No', render: (row) => displayWashingValue(row.order_no) },
  ...ORDER_DETAIL_COLUMNS,
  { name: 'color', label: 'Color' },
  { name: 'size_range', label: 'Size Range' },
  { name: 'sent_date', label: 'Sent Date', render: (row) => displayWashingValue(row.sent_date) },
  { name: 'qty_received', label: 'Received Qty' },
];

const ACTIVITY_COLUMNS = [
  { name: 'date', label: 'Date', render: (row) => displayWashingValue(row.date) },
  { name: 'order_no', label: 'Order No', render: (row) => displayWashingValue(row.order_no) },
  ...ORDER_DETAIL_COLUMNS,
  { name: 'color', label: 'Color', render: (row) => <WashingValuesCell row={row} field="color" /> },
  { name: 'size_range', label: 'Size Range', render: (row) => <WashingValuesCell row={row} field="size_range" /> },
  { name: 'sent_date', label: 'Sent Date', render: (row) => displayWashingValue(row.sent_date) },
  { name: 'activity', label: 'Activity' },
];

const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const normalizedKey = (value) => String(value ?? '').trim().toLowerCase();
const orderNumber = (row) => String(firstValue(row?.order_no, row?.orderNo, row?.orderNumber, row?.order_number));
const orderStyle = (row) => String(firstValue(row?.style, row?.style_no, row?.styleNo, row?.style_number));
const orderId = (row) => String(firstValue(row?.orderId, row?.order_id, row?.id));
const colorName = (row) => String(row?.color || '').trim();
const quantity = (value) => Math.max(0, Number(value) || 0);
const isWashingBatch = (row) => row?.washing_batch === true || row?.source === 'washing-plan';

function displayWashingValue(value) {
  return value === undefined || value === null || String(value).trim() === '' ? '-' : value;
}

function washingOrderRef(selection, orders = []) {
  if (selection && typeof selection === 'object') {
    const record = selection.order || selection;
    return {
      orderId: orderId(record),
      orderNo: orderNumber(record),
      style: orderStyle(record),
    };
  }
  const orderNo = String(selection || '').trim();
  const order = orders.find((row) => normalizedKey(orderNumber(row)) === normalizedKey(orderNo));
  return {
    orderId: orderId(order),
    orderNo,
    style: orderStyle(order),
  };
}

function matchesWashingOrder(row, selection, orders = []) {
  const ref = washingOrderRef(selection, orders);
  if (!ref.orderId && !ref.orderNo && !ref.style) return false;
  const rowId = orderId(row);
  if (ref.orderId && rowId && normalizedKey(rowId) === normalizedKey(ref.orderId)) return true;
  const rowOrderNo = normalizedKey(orderNumber(row));
  const rowStyle = normalizedKey(orderStyle(row));
  const refOrderNo = normalizedKey(ref.orderNo);
  const refStyle = normalizedKey(ref.style);
  if (refOrderNo && rowOrderNo && refOrderNo === rowOrderNo && (!refStyle || !rowStyle || refStyle === rowStyle)) return true;
  return Boolean(refStyle && rowStyle && refStyle === rowStyle);
}

function processingStyleOptions(processing = [], orders = []) {
  const choices = styleSelectorOptions(orders);
  const included = choices.filter((choice) => processing.some((row) => (
    matchesWashingOrder(row, choice.order, orders)
  )));
  const known = new Set(included.map((choice) => `${orderNumber(choice.order)}|${orderStyle(choice.order)}`));
  processing.forEach((row, index) => {
    const refKey = `${orderNumber(row)}|${orderStyle(row)}`;
    if (!orderNumber(row) || known.has(refKey)) return;
    included.push({
      value: orderId(row) || `legacy:${orderNumber(row)}:${orderStyle(row)}:${index}`,
      label: orderStyle(row)
        ? `${orderStyle(row)} — ${orderNumber(row)}`
        : orderNumber(row),
      hint: '',
      order: { ...row, id: undefined, order_id: orderId(row), order_no: orderNumber(row) },
    });
    known.add(refKey);
  });
  return included;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && String(value).trim() !== '') ?? '';
}

function orderMetadata(row, order, batch) {
  const valueFrom = (source, fields) => firstValue(...fields.map((field) => source?.[field]));
  const detail = (fields) => firstValue(valueFrom(order, fields), valueFrom(row, fields));

  return {
    style: detail(['style', 'style_no', 'styleNo', 'style_number']),
    model_no: detail(['modelNumber', 'modelNo', 'model_number', 'model_no', 'model']),
    model_name: detail(['modelName', 'model_name', 'styleName']),
    item: detail(['productItem', 'product_item', 'product', 'item', 'productName', 'product_name']),
    product_type: detail(['pantsType', 'pants_type', 'productType', 'product_type', 'productCategory', 'product_category', 'category', 'workType']),
    po_qty: detail(['poQty', 'po_qty', 'orderQty', 'order_qty', 'totalQty', 'total_qty', 'quantity', 'qty']),
    color: firstValue(row?.color, order?.color, order?.colors),
    size_range: firstValue(row?.size_range, row?.sizeRange, order?.size_range, order?.sizeRange, order?.sizes),
    sent_date: firstValue(row?.sent_date, batch?.date, isWashingBatch(row) ? row?.date : ''),
  };
}

function optionValues(values) {
  return [...new Set(values.flatMap((value) => String(value || '').split(/[,/]/).map((part) => part.trim()).filter(Boolean)))].sort();
}

export function washingColorsForItem(processing, batchId = '') {
  const rows = batchId
    ? processing.filter((row) => String(row.id) === String(batchId))
    : processing;
  return optionValues(rows.map((row) => row.color));
}

export function washingColorsForOrder(ready, selectedOrder = '', orders = []) {
  const ref = washingOrderRef(selectedOrder, orders);
  if (!ref.orderNo && !ref.orderId && !ref.style) return [];
  return optionValues(
    [...ready, ...orders]
      .filter((row) => matchesWashingOrder(row, ref, orders))
      .map((row) => row.color),
  );
}

export function washingSizesForOrder(ready, selectedOrder = '', orders = []) {
  const ref = washingOrderRef(selectedOrder, orders);
  if (!ref.orderNo && !ref.orderId && !ref.style) return [];
  return optionValues(
    [...ready, ...orders]
      .filter((row) => matchesWashingOrder(row, ref, orders))
      .map((row) => row.size_range),
  );
}

export function washingOrdersInProcessing(processing) {
  return [...new Set(processing.map(orderNumber).filter(Boolean))].sort();
}

export function washingOrderNumbers(ready = [], orders = []) {
  const found = new Set();
  [...ready, ...orders].map(orderNumber).filter(Boolean).forEach((value) => {
    found.add(value);
  });
  return [...found].sort((left, right) => left.localeCompare(right));
}

export function washingOrderQuantity(order = {}, fallback = 0) {
  const quantityFields = [
    'qty',
    'po_qty',
    'poQty',
    'total_qty',
    'totalQty',
    'order_qty',
    'orderQuantity',
    'order_quantity',
    'quantity',
  ];
  for (const field of quantityFields) {
    const value = Number(order?.[field]);
    if (Number.isFinite(value) && value > 0) return value;
  }
  return quantity(fallback);
}

export function washingOrderAvailableQuantity(order, batches = [], selectedOrder = '', fallback = 0) {
  const orderQuantity = washingOrderQuantity(order);
  if (orderQuantity <= 0) return quantity(fallback);
  const ref = washingOrderRef(selectedOrder || order, [order].filter(Boolean));
  const previouslySent = batches
    .filter((batch) => matchesWashingOrder(batch, ref))
    .reduce((total, batch) => total + quantity(batch.sent_qty ?? batch.qty_sent), 0);
  return Math.max(0, orderQuantity - previouslySent);
}

export function washingBalanceForOrder(processing, selectedOrder = '') {
  const ref = washingOrderRef(selectedOrder);
  if (!ref.orderNo && !ref.orderId && !ref.style) return 0;
  return processing
    .filter((row) => matchesWashingOrder(row, ref))
    .reduce((total, row) => total + quantity(row.balance_qty), 0);
}

export function washingReadyBalanceForOrder(ready, selectedOrder = '') {
  const ref = washingOrderRef(selectedOrder);
  if (!ref.orderNo && !ref.orderId && !ref.style) return 0;
  return ready
    .filter((row) => matchesWashingOrder(row, ref))
    .reduce((total, row) => total + quantity(row.available_qty), 0);
}

/**
 * QC destination rows are the ready-to-wash pool. Washing batches link their
 * sent quantity back to that pool; receipts then reduce each batch's balance.
 */
export function buildWashingData({ orders = [], sentRows = [], receivedRows = [], qcRows = [] } = {}) {
  const batches = sentRows.filter(isWashingBatch);
  const completedQcById = new Map(
    qcRows
      .filter((row) => row?.check_type === QC_CHECK_TYPE_TABLE)
      .map((row) => [String(row.id), row]),
  );
  // Inline checks are still in Sewing; only a saved End Line check is the
  // workflow's completion signal for sewing plus QC before washing.
  const readySources = sentRows.filter((row) => (
    !isWashingBatch(row)
    && row?.source === 'qc-check'
    && row?.check_type === QC_CHECK_TYPE_TABLE
    && row?.qc_check_id !== undefined
    && row?.qc_check_id !== null
    && completedQcById.has(String(row.qc_check_id))
  ));
  const allocatedBySource = new Map();
  batches.forEach((batch) => {
    (Array.isArray(batch.ready_allocations) ? batch.ready_allocations : []).forEach((allocation) => {
      if (allocation.id === undefined || allocation.id === null) return;
      const sourceId = String(allocation.id);
      allocatedBySource.set(
        sourceId,
        (allocatedBySource.get(sourceId) || 0) + quantity(allocation.qty),
      );
    });
  });

  const ready = readySources.map((row) => ({
    ...row,
    available_qty: Math.max(0, quantity(row.ready_qty ?? row.qty_sent) - (allocatedBySource.get(String(row.id)) || 0)),
  })).filter((row) => row.available_qty > 0).map((row) => {
    const order = orders.find((entry) => matchesWashingOrder(row, entry, orders));
    return { ...row, ...orderMetadata(row, order) };
  });

  const receiptsByBatch = new Map();
  receivedRows.forEach((row) => {
    if (row.washing_batch_id === undefined || row.washing_batch_id === null) return;
    const batchId = String(row.washing_batch_id);
    const list = receiptsByBatch.get(batchId) || [];
    list.push(row);
    receiptsByBatch.set(batchId, list);
  });

  const washingBatches = batches.map((batch) => {
    const receipts = receiptsByBatch.get(String(batch.id)) || [];
    const receiptTotal = receipts.reduce((sum, row) => sum + quantity(row.qty_received), 0);
    const receivedQty = Math.max(receiptTotal, quantity(batch.qty_received));
    const sentQty = quantity(batch.qty_sent);
    const balanceQty = Math.max(0, sentQty - receivedQty);
    const washingBatch = {
      ...batch,
      sent_qty: sentQty,
      received_qty: receivedQty,
      balance_qty: balanceQty,
      received_date: receipts.map((row) => row.date).filter(Boolean).sort().at(-1) || batch.received_date || '',
      status: sentQty > 0 && balanceQty === 0 ? 'Washing Complete' : 'Washing Processing',
    };
    const order = orders.find((entry) => matchesWashingOrder(washingBatch, entry, orders));
    return { ...washingBatch, ...orderMetadata(washingBatch, order) };
  });

  const batchesById = new Map(washingBatches.map((batch) => [String(batch.id), batch]));
  const received = receivedRows.map((row) => {
    const batch = batchesById.get(String(row.washing_batch_id))
      || washingBatches.find((entry) => matchesWashingOrder(row, entry, orders));
    const order = orders.find((entry) => matchesWashingOrder(row, entry, orders))
      || orders.find((entry) => matchesWashingOrder(batch, entry, orders));
    const entry = {
      ...row,
      order_no: orderNumber(row) || orderNumber(batch),
      color: row.color || batch?.color || '',
      size_range: row.size_range || batch?.size_range || '',
    };
    return { ...entry, ...orderMetadata(entry, order, batch) };
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const pending = ready.map((row) => ({
    ...row,
    sent_qty: 0,
    received_qty: 0,
    balance_qty: row.available_qty,
    sent_date: row.date || '',
    received_date: '',
    status: 'Pending to Washing',
  }));
  const report = [...washingBatches, ...pending].map((row) => ({
    ...row,
    order_no: orderNumber(row),
    color: colorName(row),
    size_range: row.size_range || '',
    sent_qty: isWashingBatch(row) ? row.sent_qty : 0,
    received_qty: isWashingBatch(row) ? row.received_qty : 0,
    balance_qty: row.balance_qty,
    sent_date: isWashingBatch(row) ? row.date || '' : row.date || '',
  }));

  const recentActivity = [
    ...washingBatches.map((row) => ({
      ...row,
      id: `sent-${row.id}`,
      date: row.date,
      order_no: orderNumber(row),
      detail: `Sent ${quantity(row.qty_sent).toLocaleString()} pcs to washing`,
      activity: `Sent ${quantity(row.qty_sent).toLocaleString()} pcs to washing`,
    })),
    ...received.map((row) => ({
      ...row,
      id: `received-${row.id}`,
      date: row.date,
      order_no: orderNumber(row),
      detail: `Received ${quantity(row.qty_received).toLocaleString()} pcs from washing`,
      activity: `Received ${quantity(row.qty_received).toLocaleString()} pcs from washing`,
    })),
  ].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8);

  return {
    ready,
    batches: washingBatches,
    processing: washingBatches.filter((row) => row.balance_qty > 0),
    complete: washingBatches.filter((row) => row.sent_qty > 0 && row.balance_qty === 0),
    received,
    report,
    recentActivity,
    totals: {
      readyQty: ready.reduce((sum, row) => sum + row.available_qty, 0),
      processingQty: washingBatches.reduce((sum, row) => sum + row.balance_qty, 0),
      sentQty: washingBatches.reduce((sum, row) => sum + row.sent_qty, 0),
      receivedQty: washingBatches.reduce((sum, row) => sum + row.received_qty, 0),
      pendingCount: ready.length,
      processingCount: washingBatches.filter((row) => row.balance_qty > 0).length,
      completeCount: washingBatches.filter((row) => row.sent_qty > 0 && row.balance_qty === 0).length,
    },
    orders,
  };
}

export default function WashingPlanTabs({ initialTab = 'washing-plan', readOnly = false }) {
  const { getData, addEntry, updateEntry, deleteEntry } = useData();
  const { isAdmin } = useRole();
  const [activeTab, setActiveTab] = useState(initialTab);
  const [sendForm, setSendForm] = useState({ date: today(), order_no: '', order_id: '', order_selection: '', style: '', qty_sent: '', color: '', size_range: '' });
  const [receiveForm, setReceiveForm] = useState({ date: today(), order_no: '', order_id: '', order_selection: '', style: '', qty_received: '', color: '', size_range: '' });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState('');

  const data = useMemo(() => buildWashingData({
    orders: getData('order-model'),
    sentRows: getData('send-to-washing'),
    receivedRows: getData('received-from-washing'),
    qcRows: getData('quality-control'),
  }), [getData]);
  const canEdit = Boolean(isAdmin && !readOnly);
  const styleOrders = useMemo(() => styleSelectorOptions(data.orders), [data.orders]);
  const sendOrderRef = {
    orderId: sendForm.order_id,
    orderNo: sendForm.order_no,
    style: sendForm.style,
  };
  const sendColors = washingColorsForOrder(data.ready, sendOrderRef, data.orders);
  const sendSizes = washingSizesForOrder(data.ready, sendOrderRef, data.orders);

  const filteredReport = data.report.filter((row) => {
    const query = search.trim().toLowerCase();
    const sentDate = String(row.sent_date || '').slice(0, 10);
    if (query && ![
      row.order_no, row.style, row.model_no, row.model_name, row.item,
      row.product_type, row.po_qty, row.color, row.size_range,
    ].some((value) => String(value || '').toLowerCase().includes(query))) return false;
    if (statusFilter && row.status !== statusFilter) return false;
    if (fromDate && sentDate && sentDate < fromDate) return false;
    if (toDate && sentDate && sentDate > toDate) return false;
    return true;
  });

  function submitSend(event) {
    event.preventDefault();
    setError('');
    const requestedQty = quantity(sendForm.qty_sent);
    if (!sendForm.order_no || requestedQty <= 0) {
      setError('Select an Order No and enter a quantity greater than zero.');
      return false;
    }
    const selectedOrder = data.orders.find((row) => String(row.id || row.orderId || '') === String(sendForm.order_id || ''))
      || data.orders.find((row) => orderNumber(row) === sendForm.order_no && (!sendForm.style || orderStyle(row) === sendForm.style));
    const selectedRef = { orderId: sendForm.order_id, orderNo: sendForm.order_no, style: sendForm.style };
    const readyBalance = washingReadyBalanceForOrder(data.ready, selectedRef);
    const availableOrderQuantity = washingOrderAvailableQuantity(
      selectedOrder,
      data.batches,
      selectedRef,
      readyBalance,
    );
    if (requestedQty > availableOrderQuantity) {
      setError('The quantity exceeds the selected order’s remaining available quantity.');
      return false;
    }

    const selectedColors = optionValues([sendForm.color]);
    const selectedSizeRanges = optionValues([sendForm.size_range]);
    if (sendColors.length && !selectedColors.length) {
      setError('Select at least one color for this order.');
      return false;
    }

    const sources = data.ready
      .filter((row) => matchesWashingOrder(row, selectedRef))
      .filter((row) => !selectedColors.length || !row.color || optionValues([row.color]).some((color) => selectedColors.includes(color)))
      .filter((row) => !selectedSizeRanges.length || !row.size_range || optionValues([row.size_range]).some((size) => selectedSizeRanges.includes(size)))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    let remaining = requestedQty;
    const allocations = [];
    sources.forEach((row) => {
      if (remaining <= 0) return;
      const allocated = Math.min(row.available_qty, remaining);
      if (allocated > 0) {
        allocations.push({ id: row.id, qty: allocated });
        remaining -= allocated;
      }
    });
    addEntry('send-to-washing', {
      washing_batch: true,
      source: 'washing-plan',
      order_no: sendForm.order_no,
      order_id: sendForm.order_id || '',
      style: sendForm.style || selectedOrder?.style || sources[0]?.style || '',
      date: sendForm.date,
      color: selectedColors.length ? selectedColors.join(', ') : sources[0]?.color || '',
      size_range: selectedSizeRanges.join(', '),
      qty_sent: requestedQty,
      qty_received: 0,
      status: 'Washing Processing',
      ready_allocations: allocations,
    });
    setSendForm({ date: today(), order_no: '', order_id: '', order_selection: '', style: '', qty_sent: '', color: '', size_range: '' });
    return true;
  }

  function submitReceive(event) {
    event.preventDefault();
    setError('');
    const receivedQty = quantity(receiveForm.qty_received);
    if (!receiveForm.order_no || receivedQty <= 0) {
      setError('Select an item currently in washing and enter a quantity greater than zero.');
      return false;
    }

    const selectedColors = optionValues([receiveForm.color]);
    const selectedSizes = optionValues([receiveForm.size_range]);
    const receiveOrderRef = {
      orderId: receiveForm.order_id,
      orderNo: receiveForm.order_no,
      style: receiveForm.style,
    };
    const batches = data.processing
      .filter((row) => matchesWashingOrder(row, receiveOrderRef))
      .filter((row) => !selectedColors.length || !row.color || optionValues([row.color]).some((color) => selectedColors.includes(color)))
      .filter((row) => !selectedSizes.length || !row.size_range || optionValues([row.size_range]).some((size) => selectedSizes.includes(size)))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const availableQty = batches.reduce((sum, batch) => sum + batch.balance_qty, 0);
    if (receivedQty > availableQty) {
      setError('Received quantity cannot exceed the selected order’s available washing balance.');
      return false;
    }

    let remainingQty = receivedQty;
    batches.forEach((batch) => {
      if (remainingQty <= 0) return;
      const batchReceivedQty = Math.min(batch.balance_qty, remainingQty);
      if (batchReceivedQty <= 0) return;
      const totalReceived = batch.received_qty + batchReceivedQty;
      const order = data.orders.find((row) => (
        (orderId(batch) && String(row.id || row.orderId || '') === orderId(batch))
        || (orderNumber(row) === orderNumber(batch) && (!orderStyle(batch) || orderStyle(row) === orderStyle(batch)))
      ));
      const batchColors = optionValues([batch.color]);
      const batchSizes = optionValues([batch.size_range]);
      addEntry('received-from-washing', {
        washing_batch_id: batch.id,
        date: receiveForm.date,
        order_no: batch.order_no,
        order_id: batch.order_id || '',
        style: batch.style || '',
        color: batchColors.filter((color) => !selectedColors.length || selectedColors.includes(color)).join(', ') || batch.color || '',
        size_range: batchSizes.filter((size) => !selectedSizes.length || selectedSizes.includes(size)).join(', ') || batch.size_range || order?.size_range || '',
        qty_received: batchReceivedQty,
      });
      updateEntry('send-to-washing', batch.id, {
        qty_received: totalReceived,
        status: totalReceived >= batch.sent_qty ? 'Washing Complete' : 'Washing Processing',
      });
      remainingQty -= batchReceivedQty;
    });
    setReceiveForm({ date: today(), order_no: '', order_id: '', order_selection: '', style: '', qty_received: '', color: '', size_range: '' });
    return true;
  }

  function updateReceived(receivedId, values) {
    const row = data.received.find((entry) => String(entry.id) === String(receivedId));
    if (!row) return 'This received entry is no longer available. Reload the tab and try again.';
    const nextQty = Number(values.qty_received);
    if (!Number.isInteger(nextQty) || nextQty <= 0) {
      return 'Enter a whole received quantity greater than zero.';
    }

    const batch = data.batches.find((entry) => String(entry.id) === String(row.washing_batch_id));
    let updatedBatchTotal = 0;
    if (batch) {
      const otherReceived = data.received
        .filter((entry) => String(entry.id) !== String(receivedId) && String(entry.washing_batch_id) === String(batch.id))
        .reduce((sum, entry) => sum + quantity(entry.qty_received), 0);
      updatedBatchTotal = otherReceived + nextQty;
      if (updatedBatchTotal > batch.sent_qty) {
        return `Received quantity cannot exceed the remaining ${batch.sent_qty - otherReceived} pcs for this batch.`;
      }
    }

    updateEntry('received-from-washing', receivedId, {
      ...values,
      order_no: row.order_no || batch?.order_no || '',
      washing_batch_id: row.washing_batch_id,
      qty_received: nextQty,
    });
    if (batch) {
      updateEntry('send-to-washing', batch.id, {
        qty_received: updatedBatchTotal,
        status: updatedBatchTotal >= batch.sent_qty ? 'Washing Complete' : 'Washing Processing',
      });
    }
    return '';
  }

  function deleteReceived(receivedId) {
    const row = data.received.find((entry) => String(entry.id) === String(receivedId));
    if (!row) return;
    const batch = data.batches.find((entry) => String(entry.id) === String(row.washing_batch_id));
    const updatedBatchTotal = batch
      ? data.received
        .filter((entry) => String(entry.id) !== String(receivedId) && String(entry.washing_batch_id) === String(batch.id))
        .reduce((sum, entry) => sum + quantity(entry.qty_received), 0)
      : 0;

    deleteEntry('received-from-washing', receivedId);
    if (batch) {
      updateEntry('send-to-washing', batch.id, {
        qty_received: updatedBatchTotal,
        status: updatedBatchTotal >= batch.sent_qty ? 'Washing Complete' : 'Washing Processing',
      });
    }
  }

  return (
    <div className="module washing-plan">
      <div className="erp-tabbar washing-tabbar" role="tablist" aria-label="Washing Plan sections">
        {WASHING_TABS.map((tab) => {
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`washing-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`washing-panel-${tab.key}`}
              tabIndex={selected ? 0 : -1}
              className={`erp-tab${selected ? ' active' : ''}`}
              onClick={() => { setActiveTab(tab.key); setError(''); }}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
                event.preventDefault();
                const index = WASHING_TABS.findIndex((entry) => entry.key === tab.key);
                const offset = event.key === 'ArrowRight' ? 1 : -1;
                const next = WASHING_TABS[(index + offset + WASHING_TABS.length) % WASHING_TABS.length];
                setActiveTab(next.key);
                document.getElementById(`washing-tab-${next.key}`)?.focus();
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <section
        className="erp-tabpanel washing-panel"
        role="tabpanel"
        id={`washing-panel-${activeTab}`}
        aria-labelledby={`washing-tab-${activeTab}`}
      >
        {activeTab === 'washing-plan' && <SummaryTab data={data} />}
        {activeTab === 'send-to-washing' && (
          <SendTab
            data={data}
            canEdit={canEdit}
            form={sendForm}
            setForm={setSendForm}
            onSubmit={submitSend}
            error={error}
            orders={styleOrders}
            colors={sendColors}
            sizes={sendSizes}
            onUpdateBatch={(id, values) => updateEntry('send-to-washing', id, values)}
            onDeleteBatch={(id) => deleteEntry('send-to-washing', id)}
          />
        )}
        {activeTab === 'received-from-washing' && (
          <ReceivedTab
            data={data}
            canEdit={canEdit}
            form={receiveForm}
            setForm={setReceiveForm}
            onSubmit={submitReceive}
            error={error}
            onUpdateReceived={updateReceived}
            onDeleteReceived={deleteReceived}
          />
        )}
        {activeTab === 'washing-status' && <StatusTab data={data} />}
        {activeTab === 'washing-report' && (
          <ReportTab
            rows={filteredReport}
            search={search}
            setSearch={setSearch}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            fromDate={fromDate}
            setFromDate={setFromDate}
            toDate={toDate}
            setToDate={setToDate}
            canEdit={canEdit}
          />
        )}
      </section>
    </div>
  );
}

function SummaryTab({ data }) {
  const { totals } = data;
  return (
    <div>
      <div className="washing-kpis">
        <Kpi label="Pending to Washing" value={totals.readyQty} detail={`${totals.pendingCount} ready item(s)`} />
        <Kpi label="Washing Processing" value={totals.processingQty} detail={`${totals.processingCount} batch(es)`} />
        <Kpi label="Total Sent" value={totals.sentQty} />
        <Kpi label="Total Received" value={totals.receivedQty} />
        <Kpi label="Washing Complete" value={totals.completeCount} detail="completed batch(es)" />
      </div>
      <h3>Recent Activity</h3>
      <Table rows={data.recentActivity} columns={ACTIVITY_COLUMNS} empty="No recent washing activity." />
    </div>
  );
}

function SendTab({ data, canEdit, form, setForm, onSubmit, error, orders, colors, sizes, onUpdateBatch, onDeleteBatch }) {
  const [showEntryForm, setShowEntryForm] = useState(false);

  function handleSubmit(event) {
    if (onSubmit(event)) setShowEntryForm(false);
  }

  function selectOrder(selection) {
    const option = orders.find((row) => row.value === selection);
    const order = option?.order;
    const orderNo = orderNumber(order);
    const ref = {
      orderId: order?.orderId || order?.order_id || order?.id || '',
      orderNo,
      style: orderStyle(order),
    };
    const availableQty = washingReadyBalanceForOrder(data.ready, ref);
    const selectedQuantity = washingOrderAvailableQuantity(order, data.batches, ref, availableQty);
    setForm((current) => ({
      ...current,
      order_no: orderNo,
      order_id: ref.orderId,
      order_selection: selection,
      style: ref.style,
      color: washingColorsForOrder(data.ready, ref, data.orders).join(', '),
      size_range: washingSizesForOrder(data.ready, ref, data.orders).join(', '),
      qty_sent: orderNo && selectedQuantity ? String(selectedQuantity) : '',
    }));
  }

  return (
    <div>
      <div className="washing-send-header">
        <h3>Sent to Washing Entries</h3>
        {canEdit && (
          <button
            type="button"
            className="btn btn-primary"
            aria-expanded={showEntryForm}
            aria-controls="washing-send-entry-form"
            onClick={() => setShowEntryForm((visible) => !visible)}
          >
            {showEntryForm ? 'Close Entry' : 'New Entry'}
          </button>
        )}
      </div>
      {canEdit && (
        showEntryForm && (
        <form
          id="washing-send-entry-form"
          className="entry-form washing-entry-form washing-send-form"
          onSubmit={handleSubmit}
        >
          <label className="form-field">Style No
            <select required value={form.order_selection || form.order_id || ''} onChange={(event) => selectOrder(event.target.value)}>
              <option value="">Select style...</option>
              {orders.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="form-field">Date
            <input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label className="form-field">Quantity (pcs)
            <input required min="1" step="1" type="number" value={form.qty_sent} onChange={(event) => setForm({ ...form, qty_sent: event.target.value })} />
          </label>
          <div className="form-field washing-option-field">
            <span>Color</span>
            <WashingMultiSelect
              value={form.color}
              options={colors}
              onChange={(value) => setForm((current) => ({ ...current, color: value }))}
              disabled={!form.order_no || !colors.length}
              placeholder={!form.order_no ? 'Select an order first' : 'No colors for this order'}
              ariaLabel="Colors to send for washing"
              optionsLabel="Available order colors"
            />
          </div>
          <div className="form-field washing-option-field">
            <span>Size Range (optional)</span>
            <WashingMultiSelect
              value={form.size_range}
              options={sizes}
              onChange={(value) => setForm((current) => ({ ...current, size_range: value }))}
              disabled={!form.order_no || !sizes.length}
              placeholder={!form.order_no ? 'Select an order first' : 'No size ranges for this order'}
              ariaLabel="Size ranges to send for washing"
              optionsLabel="Available order size ranges"
            />
          </div>
          {error && <p className="washing-error" role="alert">{error}</p>}
          <div className="form-actions"><button type="submit" className="btn btn-primary">Send to Washing</button></div>
        </form>
        )
      )}
      <SentTable
        rows={data.batches}
        canEdit={canEdit}
        onUpdate={onUpdateBatch}
        onDelete={onDeleteBatch}
      />
      {!canEdit && <p className="hint">View only.</p>}
    </div>
  );
}

function ReceivedTab({ data, canEdit, form, setForm, onSubmit, error, onUpdateReceived, onDeleteReceived }) {
  const [showEntryForm, setShowEntryForm] = useState(false);
  const selectedRef = { orderId: form.order_id, orderNo: form.order_no, style: form.style };
  const colors = washingColorsForOrder(data.processing, selectedRef, data.orders);
  const sizes = washingSizesForOrder(data.processing, selectedRef, data.orders);
  const processingOrders = processingStyleOptions(data.processing, data.orders);

  function handleSubmit(event) {
    if (onSubmit(event)) setShowEntryForm(false);
  }

  function selectOrder(selection) {
    const option = processingOrders.find((row) => row.value === selection);
    const order = option?.order || {};
    const orderNo = orderNumber(order);
    const ref = {
      orderId: order.order_id || order.orderId || order.id || '',
      orderNo,
      style: orderStyle(order),
    };
    const availableQty = washingBalanceForOrder(data.processing, ref);
    setForm((current) => ({
      ...current,
      order_no: orderNo,
      order_id: ref.orderId,
      order_selection: selection,
      style: ref.style,
      color: washingColorsForOrder(data.processing, ref, data.orders).join(', '),
      size_range: washingSizesForOrder(data.processing, ref, data.orders).join(', '),
      qty_received: availableQty ? String(availableQty) : '',
    }));
  }

  const receivedRows = data.received.map((row) => {
    const batch = data.batches.find((entry) => String(entry.id) === String(row.washing_batch_id));
    const order = data.orders.find((entry) => matchesWashingOrder(row, entry, data.orders))
      || data.orders.find((entry) => matchesWashingOrder(batch, entry, data.orders));
    return {
      ...row,
      order_no: row.order_no || batch?.order_no || '',
      color: row.color || batch?.color || '',
      size_range: optionValues([row.size_range, batch?.size_range, order?.size_range]).join(', '),
      sent_date: row.sent_date || batch?.date || '',
      status: 'Received from Washing',
    };
  });

  return (
    <div>
      {canEdit && (
        <div className="washing-received-header">
          <button
            type="button"
            className="btn btn-primary"
            aria-expanded={showEntryForm}
            aria-controls="washing-receive-entry-form"
            onClick={() => setShowEntryForm((visible) => !visible)}
          >
            {showEntryForm ? 'Close Entry' : 'Receive from Washing Entry'}
          </button>
        </div>
      )}
      {canEdit && (
        showEntryForm && (
        <form
          id="washing-receive-entry-form"
          className="entry-form washing-entry-form washing-receive-form"
          onSubmit={handleSubmit}
        >
          <label className="form-field">Style No
            <select required value={form.order_selection || form.order_id || ''} onChange={(event) => selectOrder(event.target.value)}>
              <option value="">Select style...</option>
              {processingOrders.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="form-field washing-option-field">
            <span>Color</span>
            <WashingMultiSelect
              value={form.color}
              options={colors}
              onChange={(value) => setForm((current) => ({ ...current, color: value }))}
              disabled={!form.order_no || !colors.length}
              placeholder={!form.order_no ? 'Select an order first' : 'No colors available'}
              ariaLabel="Colors received from washing"
              optionsLabel="Colors sent for this order"
            />
          </div>
          <div className="form-field washing-option-field">
            <span>Size Range</span>
            <WashingMultiSelect
              value={form.size_range}
              options={sizes}
              onChange={(value) => setForm((current) => ({ ...current, size_range: value }))}
              disabled={!form.order_no || !sizes.length}
              placeholder={!form.order_no ? 'Select an order first' : 'No sizes available'}
              ariaLabel="Size ranges received from washing"
              optionsLabel="Size ranges sent for this order"
            />
          </div>
          <label className="form-field">Date
            <input required type="date" value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} />
          </label>
          <label className="form-field">Quantity (pcs)
            <input required min="1" step="1" type="number" value={form.qty_received} onChange={(event) => setForm({ ...form, qty_received: event.target.value })} />
          </label>
          {error && <p className="washing-error" role="alert">{error}</p>}
          <div className="form-actions"><button type="submit" className="btn btn-primary" disabled={!data.processing.length}>Receive from Washing</button></div>
        </form>
        )
      )}
      {!canEdit && <p className="hint">View only.</p>}
      <h3>Previously Received Items</h3>
      <ReceivedTable
        rows={receivedRows}
        canEdit={canEdit}
        onUpdate={onUpdateReceived}
        onDelete={onDeleteReceived}
      />
    </div>
  );
}

function ReceivedTable({ rows, canEdit, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editError, setEditError] = useState('');

  function startEdit(row) {
    setEditError('');
    setEditing({
      id: row.id,
      order_no: row.order_no || '',
      date: row.date || '',
      color: row.color || '',
      size_range: row.size_range || '',
      qty_received: String(row.qty_received ?? ''),
    });
  }

  function saveEdit(event) {
    event.preventDefault();
    setEditError('');
    const message = onUpdate(editing.id, {
      order_no: editing.order_no,
      date: editing.date,
      color: editing.color.trim(),
      size_range: editing.size_range.trim(),
      qty_received: editing.qty_received,
    });
    if (message) {
      setEditError(message);
      return;
    }
    setEditing(null);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    onDelete(deleteTarget.id);
    setDeleteTarget(null);
  }

  const columns = [
    ...RECEIVED_COLUMNS.map((column) => (
      column.name === 'color' || column.name === 'size_range'
        ? { ...column, render: (row) => <WashingValuesCell row={row} field={column.name} /> }
        : column
    )),
    { name: 'status', label: 'Status' },
  ];
  if (canEdit) {
    columns.push({
      name: 'actions',
      label: 'Action',
      render: (row) => (
        <div className="washing-row-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => startEdit(row)}>Edit</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleteTarget(row)}>Delete</button>
        </div>
      ),
    });
  }

  return (
    <>
      <Table rows={rows} columns={columns} empty="No items have been received yet." />
      {editing && (
        <div
          className="erp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="washing-edit-received-title"
          onClick={() => setEditing(null)}
          onKeyDown={(event) => { if (event.key === 'Escape') setEditing(null); }}
        >
          <form
            className="erp-modal washing-edit-modal"
            onClick={(event) => event.stopPropagation()}
            onSubmit={saveEdit}
          >
            <h3 id="washing-edit-received-title">Edit Received Entry</h3>
            <div className="washing-edit-fields">
              <label className="form-field">Order No
                <input value={editing.order_no} disabled />
              </label>
              <label className="form-field">Date
                <input type="date" value={editing.date} onChange={(event) => setEditing((current) => ({ ...current, date: event.target.value }))} />
              </label>
              <label className="form-field">Color
                <input value={editing.color} onChange={(event) => setEditing((current) => ({ ...current, color: event.target.value }))} />
              </label>
              <label className="form-field">Size Range
                <input value={editing.size_range} onChange={(event) => setEditing((current) => ({ ...current, size_range: event.target.value }))} />
              </label>
              <label className="form-field">Received Qty (pcs)
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={editing.qty_received}
                  onChange={(event) => setEditing((current) => ({ ...current, qty_received: event.target.value }))}
                />
              </label>
            </div>
            {editError && <p className="washing-edit-error" role="alert">{editError}</p>}
            <div className="erp-modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Changes</button>
            </div>
          </form>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete received entry?"
        message="Deleting this receipt restores its quantity to the washing balance."
        confirmLabel="Delete"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}

function StatusTab({ data }) {
  const receivedRows = data.received.map((row) => {
    const batch = data.batches.find((entry) => String(entry.id) === String(row.washing_batch_id));
    return {
      ...row,
      order_no: row.order_no || batch?.order_no || '',
      color: row.color || batch?.color || '',
      size_range: row.size_range || batch?.size_range || '',
      qty: quantity(row.qty_received),
      date: row.date || batch?.date || '',
    };
  });

  return (
    <div className="washing-status-grid">
      <StatusSection title="Pending to Washing" rows={data.ready.map((row) => ({ ...row, qty: row.available_qty }))} />
      <StatusSection title="Washing Processing" rows={data.processing.map((row) => ({ ...row, qty: row.balance_qty }))} />
      <StatusSection title="Received from Washing" rows={receivedRows} />
    </div>
  );
}

function StatusSection({ title, rows }) {
  return (
    <section className="washing-status-section">
      <h3>{title} <span>{rows.length}</span></h3>
      <Table
        rows={rows}
        columns={[
          { name: 'order_no', label: 'Order No', render: (row) => displayWashingValue(row.order_no) },
          ...ORDER_DETAIL_COLUMNS,
          { name: 'color', label: 'Color', render: (row) => <WashingValuesCell row={row} field="color" /> },
          { name: 'size_range', label: 'Size Range', render: (row) => <WashingValuesCell row={row} field="size_range" /> },
          { name: 'qty', label: 'Quantity (pcs)' },
          { name: 'sent_date', label: 'Sent Date', render: (row) => displayWashingValue(row.sent_date) },
          { name: 'date', label: 'Date', render: (row) => displayWashingValue(row.date) },
        ]}
        empty="No items in this status."
      />
    </section>
  );
}

function ReportTab({ rows, search, setSearch, statusFilter, setStatusFilter, fromDate, setFromDate, toDate, setToDate, canEdit }) {
  const columns = REPORT_COLUMNS.map((column) => (
    column.name === 'color' || column.name === 'size_range'
      ? { ...column, render: (row) => <WashingValuesCell row={row} field={column.name} /> }
      : column
  ));

  return (
    <div>
      <div className="washing-report-filters">
        <label className="form-field">Search
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Order, style, model, color, size…" />
        </label>
        <label className="form-field">Status
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">All statuses</option>
            <option>Pending to Washing</option>
            <option>Washing Processing</option>
            <option>Washing Complete</option>
          </select>
        </label>
        <label className="form-field">From
          <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
        </label>
        <label className="form-field">To
          <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} />
        </label>
        {canEdit && <button className="btn btn-outline" type="button" onClick={() => downloadCSV('washing-report.csv', rows, REPORT_COLUMNS)}>Download CSV</button>}
      </div>
      <Table rows={rows} columns={columns} empty="No washing records match these filters." />
    </div>
  );
}

function SentTable({ rows, canEdit, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  function startEdit(row) {
    setEditing({
      id: row.id,
      order_no: orderNumber(row),
      color: row.color || '',
      size_range: row.size_range || '',
      date: row.date || '',
      sent_qty: row.sent_qty,
    });
  }

  function saveEdit(event) {
    event.preventDefault();
    onUpdate(editing.id, {
      color: editing.color.trim(),
      size_range: editing.size_range.trim(),
      date: editing.date,
    });
    setEditing(null);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    onDelete(deleteTarget.id);
    setDeleteTarget(null);
  }

  const columns = [
    { name: 'order_no', label: 'Order No', render: (row) => displayWashingValue(row.order_no) },
    ...ORDER_DETAIL_COLUMNS,
    { name: 'color', label: 'Color', render: (row) => <WashingValuesCell row={row} field="color" /> },
    { name: 'size_range', label: 'Size Range', render: (row) => <WashingValuesCell row={row} field="size_range" /> },
    { name: 'sent_qty', label: 'Sent Qty (pcs)' },
    { name: 'received_qty', label: 'Received Qty' },
    { name: 'balance_qty', label: 'Balance Qty' },
    { name: 'date', label: 'Sent Date', render: (row) => displayWashingValue(row.date) },
    { name: 'status', label: 'Status', render: () => <span className="washing-status-label">Sent to Washing</span> },
  ];

  if (canEdit) {
    columns.push({
      name: 'actions',
      label: 'Action',
      render: (row) => (
        <div className="washing-row-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => startEdit(row)}>Edit</button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => setDeleteTarget(row)}
            disabled={row.received_qty > 0}
            title={row.received_qty > 0 ? 'Cannot delete: a receipt is already recorded for this entry.' : 'Delete washing entry'}
          >Delete</button>
        </div>
      ),
    });
  }

  return (
    <>
      <Table rows={rows} columns={columns} empty="No entries have been sent to washing yet." />
      {editing && (
        <div
          className="erp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="washing-edit-batch-title"
          onClick={() => setEditing(null)}
          onKeyDown={(event) => { if (event.key === 'Escape') setEditing(null); }}
        >
          <form
            className="erp-modal washing-edit-modal"
            onClick={(event) => event.stopPropagation()}
            onSubmit={saveEdit}
          >
            <h3 id="washing-edit-batch-title">Edit Washing Entry</h3>
            <p>Order No and sent quantity are locked to preserve the linked ready-to-wash balance.</p>
            <div className="washing-edit-fields">
              <label className="form-field">Order No
                <input value={editing.order_no} disabled />
              </label>
              <label className="form-field">Date
                <input type="date" value={editing.date} onChange={(event) => setEditing((current) => ({ ...current, date: event.target.value }))} />
              </label>
              <label className="form-field">Color
                <input value={editing.color} onChange={(event) => setEditing((current) => ({ ...current, color: event.target.value }))} />
              </label>
              <label className="form-field">Size Range
                <input value={editing.size_range} onChange={(event) => setEditing((current) => ({ ...current, size_range: event.target.value }))} />
              </label>
              <label className="form-field">Sent Qty (pcs)
                <input value={editing.sent_qty} disabled />
              </label>
            </div>
            <div className="erp-modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Changes</button>
            </div>
          </form>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete washing entry?"
        message="This removes only the washing entry and restores its allocated quantity to the ready-to-wash balance. The QC source record is not deleted."
        confirmLabel="Delete"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}

function WashingValuesCell({ row, field }) {
  const [open, setOpen] = useState(false);
  const values = optionValues([row[field]]);
  const fieldLabel = field === 'color' ? 'Colors' : 'Size Ranges';
  const remainingLabel = field === 'color' ? 'colors' : 'size ranges';
  const hiddenCount = Math.max(0, values.length - 3);

  if (!values.length) return '—';

  return (
    <>
      <div className="washing-value-tags">
        {values.slice(0, 3).map((value) => <span className="washing-value-chip" key={value}>{value}</span>)}
        {hiddenCount > 0 && (
          <button type="button" className="washing-more-button" onClick={() => setOpen(true)} aria-haspopup="dialog">
            +{hiddenCount} more
          </button>
        )}
      </div>
      {open && createPortal((
        <div
          className="erp-modal-backdrop washing-values-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`washing-values-title-${row.id}-${field}`}
          onClick={() => setOpen(false)}
          onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
        >
          <div className="erp-modal washing-values-modal" onClick={(event) => event.stopPropagation()}>
            <header className="washing-values-modal-head">
              <h3 id={`washing-values-title-${row.id}-${field}`}>Order {orderNumber(row) || '—'} · More {fieldLabel}</h3>
              <button type="button" className="btn-icon" onClick={() => setOpen(false)} aria-label="Close details">×</button>
            </header>
            <div className="washing-values-modal-grid">
              <section className="washing-values-section">
                <h4>Remaining {remainingLabel} <span>{hiddenCount}</span></h4>
                <div className="washing-value-tags">
                  {values.slice(3).map((value) => <span className="washing-value-chip" key={value}>{value}</span>)}
                </div>
              </section>
            </div>
            <div className="erp-modal-actions">
              <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      ), document.body)}
    </>
  );
}

function Table({ rows, columns, empty }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((column) => <th key={column.name}>{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column) => (
                <td key={column.name}>
                  {column.render ? column.render(row) : row[column.name] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
          {!rows.length && <EmptyRow colSpan={columns.length} label={empty} />}
        </tbody>
      </table>
    </div>
  );
}

function EmptyRow({ colSpan, label = 'No entries yet.' }) {
  return <tr><td colSpan={colSpan} className="empty-row">{label}</td></tr>;
}

function Kpi({ label, value, detail }) {
  return (
    <div className="washing-kpi">
      <span>{label}</span>
      <strong>{value.toLocaleString()}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

function WashingMultiSelect({ value, options, onChange, disabled, placeholder, ariaLabel, optionsLabel }) {
  const selected = optionValues([value]);
  const label = selected.length
    ? `${selected.slice(0, 2).join(', ')}${selected.length > 2 ? ` +${selected.length - 2} more` : ''}`
    : placeholder;

  return (
    <details className={`washing-multi-select${disabled ? ' is-disabled' : ''}`}>
      <summary
        aria-label={ariaLabel}
        aria-disabled={disabled}
        onClick={(event) => { if (disabled) event.preventDefault(); }}
      >
        <span className={selected.length ? '' : 'washing-multi-placeholder'}>{label}</span>
        <span aria-hidden="true">▾</span>
      </summary>
      {!disabled && (
        <div className="washing-multi-options" role="group" aria-label={optionsLabel}>
          {options.map((option) => (
            <label key={option}>
              <input
                type="checkbox"
                checked={selected.includes(option)}
                onChange={() => onChange(
                  selected.includes(option)
                    ? selected.filter((item) => item !== option).join(', ')
                    : [...selected, option].join(', '),
                )}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
      )}
    </details>
  );
}
