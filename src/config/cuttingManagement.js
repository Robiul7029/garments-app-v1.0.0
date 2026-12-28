import { splitValues } from './orderWorkflow';

export const CUTTING_PROCESSES = ['CUT', 'PRESS', 'NUMBERING', 'SEPARATE'];
export const CUTTING_WORKFLOW_STATES = ['Draft', 'Submitted', 'Approved', 'Rejected'];

const PROCESS_ALIASES = {
  CUT: ['CUT', 'CUTTING'],
  PRESS: ['PRESS', 'PRES', 'PRESSING'],
  NUMBERING: ['NUMBER', 'NUMBERING'],
  SEPARATE: ['SEPARATE', 'SEPARATION'],
};

export function processName(value) {
  const key = String(value || '').trim().toUpperCase();
  return CUTTING_PROCESSES.find((process) => PROCESS_ALIASES[process].includes(key)) || '';
}

export function quantity(value) {
  const result = Number(value);
  return Number.isFinite(result) ? result : 0;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

function colorName(color) {
  return String(color?.name || color?.code || color || '').trim();
}

function colorKey(color) {
  return String(color?.id || color?.colorId || colorName(color)).trim().toLowerCase();
}

function orderName(order) {
  return String(firstValue(order?.orderNo, order?.order_no, order?.poNo, order?.po_no, '')).trim();
}

function getColorReferences(raw, colorRows) {
  const values = Array.isArray(raw) ? raw : splitValues(raw);
  return values.map((value) => {
    const text = colorName(value);
    const match = colorRows.find((color) => (
      [color.id, color.name, color.code].some(
        (candidate) => String(candidate || '').trim().toLowerCase() === text.toLowerCase(),
      )
    ));
    return { id: match?.id || (typeof value === 'object' ? value.id || '' : ''), name: text };
  }).filter((color) => color.name);
}

/** Builds order/style options from both ERP orders and the existing order book. */
export function buildCuttingOrderOptions({
  orders = [],
  legacyOrders = [],
  purchaseOrders = [],
  poLines = [],
  styles = [],
  buyers = [],
  colors = [],
} = {}) {
  const result = [];
  const buyersById = new Map(buyers.map((buyer) => [String(buyer.id), buyer]));
  const stylesById = new Map(styles.map((style) => [String(style.id), style]));
  const posByOrder = new Map();
  purchaseOrders.forEach((po) => {
    const key = String(po.orderId || '');
    if (!posByOrder.has(key)) posByOrder.set(key, []);
    posByOrder.get(key).push(po);
  });

  legacyOrders.forEach((order) => {
    const orderNo = orderName(order);
    if (!orderNo) return;
    const buyer = firstValue(order.buyer, order.buyerName, order.client, '');
    const style = firstValue(order.style, order.styleNo, '');
    const colorValues = getColorReferences(order.colors || order.color, colors);
    result.push({
      key: `legacy:${order.id || orderNo}:${style}`,
      orderId: order.orderId || '',
      poId: '',
      orderNo,
      poNo: String(firstValue(order.po_no, order.poNo, orderNo)),
      buyerId: order.buyerId || '',
      buyer: typeof buyer === 'object' ? colorName(buyer) : String(buyer),
      styleId: order.styleId || '',
      style,
      model: String(firstValue(order.model, order.model_no, order.modelNo, order.model_name, '')),
      orderQty: quantity(firstValue(order.totalQty, order.qty, order.poQty, 0)),
      shipmentDate: String(firstValue(order.ship_date, order.shipmentDate, order.deliveryDate, '')),
      colors: colorValues,
      colorQuantities: {},
    });
  });

  orders.forEach((order) => {
    const orderNo = orderName(order);
    if (!orderNo) return;
    const buyerRecord = buyersById.get(String(order.buyerId || ''));
    const buyer = String(firstValue(
      order.buyerName, order.buyer, buyerRecord?.name, buyerRecord?.buyerName, '',
    ));
    const pos = (posByOrder.get(String(order.id)) || []).filter((po) => (
      !['Cancelled', 'Closed', 'Completed'].includes(String(po.status || ''))
    ));
    const relevantPos = pos.length ? pos : [null];

    relevantPos.forEach((po) => {
      const lines = po
        ? poLines.filter((line) => String(line.poId) === String(po.id))
        : [];
      const relevantLines = lines.length ? lines : [null];
      relevantLines.forEach((line) => {
        const styleRecord = line ? stylesById.get(String(line.styleId)) : null;
        const style = String(firstValue(
          styleRecord?.styleNo, styleRecord?.name, order.style, order.styleNo, '',
        ));
        const rawColor = line
          ? colors.find((color) => String(color.id) === String(line.colorId)) || line.color || ''
          : order.colors || order.color || '';
        const colorOptions = line
          ? getColorReferences(rawColor, colors)
          : getColorReferences(rawColor, colors);
        const qty = quantity(firstValue(line?.qty, po?.totalQty, order.totalQty, 0));
        const colorQuantities = {};
        colorOptions.forEach((color) => { colorQuantities[colorKey(color)] = qty; });
        result.push({
          key: `erp:${order.id}:${po?.id || ''}:${line?.id || ''}`,
          orderId: order.id,
          poId: po?.id || '',
          orderNo,
          poNo: String(firstValue(po?.poNo, order.poNo, orderNo)),
          buyerId: order.buyerId || '',
          buyer,
          styleId: line?.styleId || styleRecord?.id || order.styleId || '',
          style,
          model: String(firstValue(order.modelNo, order.modelName, order.model_no, '')),
          orderQty: qty || quantity(order.totalQty),
          shipmentDate: String(firstValue(po?.shipmentDate, order.deliveryDate, order.shipmentDate, '')),
          colors: colorOptions,
          colorQuantities,
        });
      });
    });
  });

  const unique = new Map();
  result.forEach((order) => {
    const key = `${order.orderNo.toLowerCase()}|${order.poNo.toLowerCase()}|${order.style.toLowerCase()}`;
    if (!unique.has(key)) unique.set(key, order);
  });
  return [...unique.values()].sort((a, b) => (
    `${a.orderNo} ${a.style}`.localeCompare(`${b.orderNo} ${b.style}`, undefined, { numeric: true })
  ));
}

export function blankProcessRow() {
  return {
    process: 'CUT',
    orderOptionKey: '',
    orderId: '',
    poId: '',
    orderNo: '',
    buyerId: '',
    buyer: '',
    styleId: '',
    style: '',
    model: '',
    colorId: '',
    color: '',
    batchId: '',
    openingBalance: 0,
    completedQty: '',
    remainingQty: 0,
    remarks: '',
    override: false,
    overrideReason: '',
  };
}

export function blankPlanRow() {
  return {
    orderOptionKey: '',
    orderId: '',
    poId: '',
    orderNo: '',
    buyerId: '',
    buyer: '',
    styleId: '',
    style: '',
    model: '',
    colorId: '',
    color: '',
    totalOrderQty: 0,
    previousCutQty: 0,
    remainingOrderQty: 0,
    targetQty: '',
    plannedProcess: 'CUT',
    remarks: '',
    override: false,
    overrideReason: '',
  };
}

export function blankCuttingReport(date, userName = '') {
  const planDate = new Date(`${date}T12:00:00Z`);
  planDate.setUTCDate(planDate.getUTCDate() + 1);
  return {
    date,
    factory: 'Robiul Garments',
    department: 'Cutting',
    shift: 'Day',
    total_persons: '',
    supervisor: userName,
    preparedBy: userName,
    workingHours: '',
    remarks: '',
    status: 'Draft',
    approvalStatus: 'Pending',
    results: [blankProcessRow()],
    planDate: planDate.toISOString().slice(0, 10),
    plan: [blankPlanRow()],
    approvalHistory: [],
    revisionOf: '',
    revisionNumber: 0,
    signature: '',
  };
}

export function savedEntries(reports, excludeReportId = '') {
  const rows = [];
  const superseded = new Set((Array.isArray(reports) ? reports : [])
    .filter((report) => report.status === 'Approved' && report.revisionOf)
    .map((report) => String(report.revisionOf)));
  (Array.isArray(reports) ? reports : []).forEach((report) => {
    if (
      report.id === excludeReportId
      || superseded.has(String(report.id))
      || !['Submitted', 'Approved'].includes(report.status)
      || (report.revisionOf && report.status !== 'Approved')
    ) return;
    (Array.isArray(report.results) ? report.results : []).forEach((entry, index) => {
      const process = processName(entry.process || entry.stage);
      if (!process) return;
      rows.push({
        ...entry,
        reportId: report.id || '',
        reportDate: report.date || '',
        process,
        orderNo: String(entry.orderNo || entry.order_no || '').trim(),
        orderId: String(entry.orderId || '').trim(),
        style: String(entry.style || entry.client_style || '').trim(),
        styleId: String(entry.styleId || '').trim(),
        buyer: String(entry.buyer || '').trim(),
        color: String(entry.color || '').trim(),
        colorId: String(entry.colorId || '').trim(),
        batchId: String(entry.batchId || entry.batchNo || `${report.id || report.date}-${index + 1}`),
        completedQty: quantity(firstValue(entry.completedQty, entry.output_qty, 0)),
      });
    });
  });
  return rows;
}

/** Exposes the existing lay register as CUT history without moving or copying records. */
export function withLegacyCuttingEntries(reports, cuttingEntries = []) {
  const existingCutKeys = new Set(savedEntries(reports)
    .filter((entry) => entry.process === 'CUT')
    .map((entry) => [
      entry.orderId || entry.orderNo,
      entry.styleId || entry.style,
      entry.colorId || entry.color,
      entry.batchId,
    ].map((part) => String(part || '').toLowerCase()).join('|')));
  const legacyReports = (Array.isArray(cuttingEntries) ? cuttingEntries : [])
    .filter((row) => quantity(firstValue(row.cutQty, row.totalCutQty, row.quantity, row.qty)) > 0)
    .map((row, index) => {
      const batchId = String(row.batchId || row.layNo || row.lay_no || row.id || `legacy-${index + 1}`);
      const entry = {
        process: 'CUT',
        orderId: String(row.orderId || ''),
        orderNo: String(row.order_no || row.orderNo || ''),
        buyer: String(row.buyer || row.buyerName || ''),
        styleId: String(row.styleId || ''),
        style: String(row.style || row.styleNo || ''),
        colorId: String(row.colorId || ''),
        color: String(row.color || ''),
        batchId,
        completedQty: quantity(firstValue(row.cutQty, row.totalCutQty, row.quantity, row.qty)),
        openingBalance: quantity(row.poQty || row.po_qty),
        remainingQty: Math.max(0, quantity(row.poQty || row.po_qty) - quantity(row.cutQty)),
        remarks: String(row.remarks || ''),
        legacy: true,
      };
      return {
        id: `legacy-cut-${row.id || index + 1}`,
        date: String(row.date || '').slice(0, 10),
        status: 'Submitted',
        results: [entry],
      };
    })
    .filter((report) => {
      const [entry] = report.results;
      const key = [
        entry.orderId || entry.orderNo,
        entry.styleId || entry.style,
        entry.colorId || entry.color,
        entry.batchId,
      ].map((part) => String(part || '').toLowerCase()).join('|');
      if (existingCutKeys.has(key)) return false;
      existingCutKeys.add(key);
      return true;
    });
  return [...(Array.isArray(reports) ? reports : []), ...legacyReports];
}

function sameBatch(a, b) {
  return (
    (a.orderId || a.orderNo).toLowerCase() === (b.orderId || b.orderNo).toLowerCase()
    && (a.styleId || a.style).toLowerCase() === (b.styleId || b.style).toLowerCase()
    && (a.colorId || a.color).toLowerCase() === (b.colorId || b.color).toLowerCase()
    && String(a.batchId || '').toLowerCase() === String(b.batchId || '').toLowerCase()
  );
}

function orderColorTotal(row, orderOption) {
  const colorLookup = String(row.colorId || row.color || '').toLowerCase();
  return quantity(
    orderOption?.colorQuantities?.[colorLookup]
    || orderOption?.orderQty
    || row.totalOrderQty
    || row.orderQty,
  );
}

/** Opening balance is calculated from verified production, never from user input. */
export function openingBalanceFor(row, history, earlierRows = [], orderOption = null) {
  const process = processName(row.process);
  const staged = [...history, ...earlierRows].filter((entry) => sameBatch(entry, row));
  const currentProcessQty = staged
    .filter((entry) => processName(entry.process) === process)
    .reduce((sum, entry) => sum + quantity(entry.completedQty), 0);

  if (process === 'CUT') {
    const matchingOrderRows = [...history, ...earlierRows].filter((entry) => (
      (entry.orderId || entry.orderNo).toLowerCase() === (row.orderId || row.orderNo || '').toLowerCase()
      && (entry.colorId || entry.color).toLowerCase() === (row.colorId || row.color || '').toLowerCase()
      && processName(entry.process) === 'CUT'
    ));
    const alreadyCut = matchingOrderRows.reduce((sum, entry) => sum + quantity(entry.completedQty), 0);
    return Math.max(0, orderColorTotal(row, orderOption) - alreadyCut);
  }

  const index = CUTTING_PROCESSES.indexOf(process);
  if (index < 1) return 0;
  const previousTotal = staged
    .filter((entry) => processName(entry.process) === CUTTING_PROCESSES[index - 1])
    .reduce((sum, entry) => sum + quantity(entry.completedQty), 0);
  return Math.max(0, previousTotal - currentProcessQty);
}

export function refreshProcessRow(row, history, earlierRows = [], orderOption = null) {
  const openingBalance = openingBalanceFor(row, history, earlierRows, orderOption);
  const completedQty = quantity(row.completedQty);
  return {
    ...row,
    openingBalance,
    remainingQty: Math.max(0, openingBalance - completedQty),
  };
}

/** Intersects completed process totals per batch; it never adds the same garment four times. */
export function readySummary(reports) {
  const entries = savedEntries(reports);
  const batches = new Map();
  entries.forEach((entry) => {
    const key = [
      entry.orderId || entry.orderNo,
      entry.styleId || entry.style,
      entry.colorId || entry.color,
      entry.batchId,
    ].map((part) => String(part || '').toLowerCase()).join('|');
    if (!batches.has(key)) {
      batches.set(key, {
        orderId: entry.orderId,
        orderNo: entry.orderNo,
        buyer: entry.buyer,
        styleId: entry.styleId,
        style: entry.style,
        colorId: entry.colorId,
        color: entry.color,
        batchId: entry.batchId,
        processQty: Object.fromEntries(CUTTING_PROCESSES.map((process) => [process, 0])),
      });
    }
    const batch = batches.get(key);
    batch.processQty[entry.process] += quantity(entry.completedQty);
  });

  const summary = new Map();
  batches.forEach((batch) => {
    const key = [
      batch.orderId || batch.orderNo,
      batch.styleId || batch.style,
      batch.colorId || batch.color,
    ].map((part) => String(part || '').toLowerCase()).join('|');
    if (!summary.has(key)) {
      summary.set(key, {
        orderId: batch.orderId,
        orderNo: batch.orderNo,
        buyer: batch.buyer,
        styleId: batch.styleId,
        style: batch.style,
        colorId: batch.colorId,
        color: batch.color,
        cutQty: 0,
        pressQty: 0,
        numberingQty: 0,
        separateQty: 0,
        readyQty: 0,
      });
    }
    const row = summary.get(key);
    row.cutQty += batch.processQty.CUT;
    row.pressQty += batch.processQty.PRESS;
    row.numberingQty += batch.processQty.NUMBERING;
    row.separateQty += batch.processQty.SEPARATE;
    row.readyQty += Math.min(...CUTTING_PROCESSES.map((process) => batch.processQty[process]));
  });

  return [...summary.values()].map((row) => ({
    ...row,
    pendingQty: Math.max(0, row.cutQty - row.readyQty),
  })).sort((a, b) => `${a.orderNo} ${a.style} ${a.color}`.localeCompare(`${b.orderNo} ${b.style} ${b.color}`));
}

export function validateCuttingReport(report) {
  const errors = [];
  if (!String(report.date || '').trim()) errors.push('Production date is required.');
  if (!String(report.factory || '').trim()) errors.push('Factory / department is required.');
  if (!String(report.supervisor || '').trim()) errors.push('Cutting supervisor is required.');
  if (quantity(report.total_persons) < 0) errors.push('Total persons cannot be negative.');
  if (quantity(report.workingHours) < 0) errors.push('Working hours cannot be negative.');

  (report.results || []).forEach((row, index) => {
    const hasData = Boolean(
      row.orderNo || row.orderOptionKey || row.color || row.batchId || row.completedQty || row.remarks,
    );
    if (!hasData) return;
    const number = index + 1;
    if (!processName(row.process)) errors.push(`Production row ${number}: select a process.`);
    if (!row.orderOptionKey || !row.orderNo) errors.push(`Production row ${number}: select an order.`);
    if (!row.color) errors.push(`Production row ${number}: select a colour.`);
    if (!String(row.batchId || '').trim()) errors.push(`Production row ${number}: enter a batch / bundle number.`);
    if (row.completedQty === '' || !Number.isFinite(Number(row.completedQty)) || Number(row.completedQty) < 0) {
      errors.push(`Production row ${number}: completed quantity must be zero or more.`);
    }
    if (quantity(row.completedQty) > quantity(row.openingBalance) && !row.override) {
      errors.push(`Production row ${number}: quantity exceeds its verified pending balance.`);
    }
    if (processName(row.process) !== 'CUT' && quantity(row.openingBalance) === 0) {
      errors.push(`Production row ${number}: the preceding process has no verified pending quantity for this batch.`);
    }
    if (row.override && !String(row.overrideReason || '').trim()) {
      errors.push(`Production row ${number}: provide a reason for the authorized quantity override.`);
    }
  });

  (report.plan || []).forEach((row, index) => {
    const hasData = Boolean(row.orderOptionKey || row.orderNo || row.color || row.targetQty || row.remarks);
    if (!hasData) return;
    if (!report.planDate) errors.push('Tomorrow plan date is required when planning rows are entered.');
    if (!row.orderOptionKey || !row.orderNo) errors.push(`Tomorrow plan row ${index + 1}: select an order.`);
    if (!row.color) errors.push(`Tomorrow plan row ${index + 1}: select a colour.`);
    if (row.targetQty === '' || !Number.isFinite(Number(row.targetQty))) {
      errors.push(`Tomorrow plan row ${index + 1}: enter a target quantity.`);
    }
    if (quantity(row.targetQty) < 0) errors.push(`Tomorrow plan row ${index + 1}: target cannot be negative.`);
    if (quantity(row.targetQty) > quantity(row.remainingOrderQty) && !row.override) {
      errors.push(`Tomorrow plan row ${index + 1}: target exceeds the remaining order balance.`);
    }
    if (row.override && !String(row.overrideReason || '').trim()) {
      errors.push(`Tomorrow plan row ${index + 1}: provide a reason for the authorized quantity override.`);
    }
  });
  return errors;
}

export function reportTotals(report) {
  const results = report.results || [];
  const totalByProcess = Object.fromEntries(CUTTING_PROCESSES.map((process) => [process, 0]));
  results.forEach((row) => {
    const process = processName(row.process);
    if (process) totalByProcess[process] += quantity(row.completedQty);
  });
  return {
    ...totalByProcess,
    totalPersons: quantity(report.total_persons),
    totalPlan: (report.plan || []).reduce((sum, row) => sum + quantity(row.targetQty), 0),
  };
}

export function toCuttingRecord(report, actor, actorUid) {
  const results = (report.results || [])
    .filter((row) => row.orderNo || row.batchId || row.completedQty !== '' || row.remarks)
    .map((row) => ({
      ...row,
      process: processName(row.process),
      stage: processName(row.process),
      completedQty: quantity(row.completedQty),
      output_qty: quantity(row.completedQty),
      openingBalance: quantity(row.openingBalance),
      remainingQty: Math.max(0, quantity(row.openingBalance) - quantity(row.completedQty)),
      rest_qty: Math.max(0, quantity(row.openingBalance) - quantity(row.completedQty)),
      client_style: [row.buyer, row.style].filter(Boolean).join(' / '),
      order_no: row.orderNo,
      color: row.color,
    }));
  const plan = (report.plan || [])
    .filter((row) => row.orderNo || row.color || row.targetQty !== '' || row.remarks)
    .map((row) => ({ ...row, targetQty: quantity(row.targetQty), target_pcs: quantity(row.targetQty) }));
  const saved = {
    date: report.date,
    reportNo: String(report.reportNo || ''),
    factory: String(report.factory || '').trim(),
    department: String(report.department || '').trim(),
    shift: report.shift || 'Day',
    total_persons: quantity(report.total_persons),
    supervisor: String(report.supervisor || '').trim(),
    preparedBy: String(report.preparedBy || actor || '').trim(),
    preparedByUid: actorUid || '',
    workingHours: quantity(report.workingHours),
    remarks: String(report.remarks || '').trim(),
    status: report.status || 'Draft',
    approvalStatus: report.approvalStatus || 'Pending',
    submittedBy: report.submittedBy || '',
    submittedAt: report.submittedAt || '',
    approvedBy: report.approvedBy || '',
    approvedAt: report.approvedAt || '',
    rejectionReason: report.rejectionReason || '',
    signature: String(report.signature || '').trim(),
    revisionOf: String(report.revisionOf || ''),
    revisionNumber: quantity(report.revisionNumber),
    approvalHistory: Array.isArray(report.approvalHistory) ? report.approvalHistory : [],
    results,
    planDate: report.planDate || '',
    plan_summary: String(report.plan_summary || '').trim(),
    plan_total: plan.reduce((sum, row) => sum + row.targetQty, 0),
    plan,
  };
  return { ...saved, totals: reportTotals(saved) };
}

export function fromCuttingRecord(report) {
  return {
    ...blankCuttingReport(report.date || ''),
    ...report,
    results: (report.results || []).length ? report.results : [blankProcessRow()],
    plan: (report.plan || []).length ? report.plan : [blankPlanRow()],
  };
}

export function dateReportId(date, factory) {
  const slug = String(factory || 'factory').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  return `cutting-${date}-${slug}`;
}
