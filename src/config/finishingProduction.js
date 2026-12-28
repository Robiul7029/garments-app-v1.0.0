function firstValue(record, keys) {
  for (const key of keys) {
    const value = record?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return '';
}

function normalized(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function finishingNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

export function finishingOrderDetails(order = {}) {
  const orderNo = firstValue(order, ['order_no', 'orderNo', 'order_number', 'orderNumber']);
  const color = firstValue(order, ['color', 'colors']);
  return {
    id: firstValue(order, ['id', 'orderId', 'order_id']),
    style: firstValue(order, ['style', 'styleNo', 'style_no']),
    orderNo,
    poNumber: firstValue(order, ['po_no', 'poNo', 'po_number', 'poNumber']) || orderNo,
    buyer: firstValue(order, ['buyer', 'buyerName', 'buyer_name']),
    color: Array.isArray(color) ? color.join(', ') : String(color || ''),
    poQty: finishingNumber(firstValue(order, ['qty', 'po_qty', 'poQty', 'quantity', 'orderQty', 'order_qty'])),
    serial: firstValue(order, ['serial_no', 'serialNo', 'reference', 'referenceNo', 'refNo']),
    floor: firstValue(order, ['floor']),
    line: firstValue(order, ['line_no', 'lineNo', 'line']),
    table: firstValue(order, ['table_no', 'tableNo', 'table']),
  };
}

export function finishingRecordQuantity(row = {}) {
  return finishingNumber(firstValue(row, ['packed_qty', 'final_qty', 'quantity', 'finished_qty', 'output']));
}

export function finishingRecordMatchesOrder(row = {}, order = {}) {
  const target = finishingOrderDetails(order);
  const rowId = firstValue(row, ['orderId', 'order_id']);
  if (target.id && rowId && String(target.id) === String(rowId)) return true;

  const rowOrderNo = firstValue(row, ['order_no', 'orderNo', 'order_number', 'orderNumber']);
  const targetOrderNo = target.orderNo || target.poNumber;
  const rowStyle = firstValue(row, ['style', 'styleNo', 'style_no']);
  const targetStyle = target.style;
  if (targetOrderNo && rowOrderNo) {
    return normalized(targetOrderNo) === normalized(rowOrderNo)
      && (!rowStyle || !targetStyle || normalized(rowStyle) === normalized(targetStyle));
  }
  return Boolean(targetStyle && rowStyle && normalized(targetStyle) === normalized(rowStyle));
}

export function finishingTotalsForOrder(rows = [], order = null, {
  excludeId = '',
  date = '',
  today = '',
  currentQuantity = 0,
} = {}) {
  if (!order) return { previousTotal: 0, totalFinished: 0, remainingBalance: 0, todayEntry: 0 };

  const existing = (Array.isArray(rows) ? rows : []).filter((row) => (
    row
    && finishingRecordMatchesOrder(row, order)
    && (!excludeId || String(row.id) !== String(excludeId))
  ));
  const previousTotal = existing.reduce((total, row) => total + finishingRecordQuantity(row), 0);
  const draftQuantity = finishingNumber(currentQuantity);
  const todaySaved = existing
    .filter((row) => String(row.date || '').slice(0, 10) === today)
    .reduce((total, row) => total + finishingRecordQuantity(row), 0);

  return {
    previousTotal,
    totalFinished: previousTotal + draftQuantity,
    remainingBalance: finishingOrderDetails(order).poQty - previousTotal - draftQuantity,
    todayEntry: todaySaved + (date === today ? draftQuantity : 0),
  };
}

export function finishingCompletionPercent(rows = [], orders = []) {
  const validOrders = (Array.isArray(orders) ? orders : [])
    .map((order) => ({ order, details: finishingOrderDetails(order) }))
    .filter(({ details }) => details.poQty > 0);
  const orderQuantity = validOrders.reduce((total, { details }) => total + details.poQty, 0);
  if (!orderQuantity) return null;

  const finishedQuantity = validOrders.reduce((total, { order }) => (
    total + (Array.isArray(rows) ? rows : [])
      .filter((row) => finishingRecordMatchesOrder(row, order))
      .reduce((sum, row) => sum + finishingRecordQuantity(row), 0)
  ), 0);

  return Math.min(100, Math.max(0, Math.round((finishedQuantity / orderQuantity) * 100)));
}
