/**
 * ROBIUL GARMENTS ERP — Daily Production & Quality Report engine.
 *
 * ONE pure module that turns the day's raw rows into the report the factory
 * management reads every evening.
 *
 * WHY PURE
 * --------
 * The report is shown on screen, emailed, and (next) exported. If each of those
 * built its own figures the three would eventually disagree — the classic
 * "the email says 4,000 and the screen says 3,960" problem. So the numbers are
 * computed exactly once, here, with no React and no storage, and every consumer
 * renders the object this module returns. It is unit-tested directly rather than
 * through a rendered screen.
 *
 * WHAT IT COVERS
 * --------------
 *   Cutting    → cutting entries: cut quantity, tables/lays, plan vs actual
 *   Orders     → order book: order qty, shipped/packed, order status
 *   Lines      → line deployment + the day's hourly/daily output vs target
 *   Quality    → inline / end-line / final inspections: checked, passed, defects,
 *                defect rate, pass rate, DHU, top defects
 *   Finishing  → washing / finishing ledger
 *   Packing    → packed cartons and pieces
 *
 * DEFECT RATE vs DHU — two different questions
 * --------------------------------------------
 * "How many PIECES failed" (defect rate) and "how many DEFECTS were found" (DHU)
 * are not the same number: one garment can carry five defects. Collapsing them is
 * the most common way a QC report misleads, so both are reported, separately
 * labelled, and never summed into one "defects" figure.
 */

// ---- Small numeric helpers -------------------------------------------------

/** A number from anything a stored row may hold. */
function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** A non-negative number — a quantity is never negative. */
function pos(value) {
  return Math.max(0, num(value));
}

/** One decimal, matching how the paper form prints its percentages. */
function round1(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

/** A zero-safe percentage. An empty denominator reports 0, never "NaN%". */
function pct(part, whole) {
  const w = num(whole);
  return w > 0 ? round1((num(part) / w) * 100) : 0;
}

/**
 * The local calendar date key (YYYY-MM-DD) of a row.
 *
 * Deliberately NOT `toISOString()`: that is UTC, so an entry saved at 23:30 in
 * Dhaka would be filed on the previous day and drop out of "today's" report.
 */
export function reportDateKey(value = new Date()) {
  let date = value;
  if (date && typeof date === 'object' && typeof date.toDate === 'function') date = date.toDate();
  if (date && typeof date === 'object' && typeof date.seconds === 'number') date = new Date(date.seconds * 1000);
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** The date key of a stored row, from whichever date field it carries. */
function rowDateKey(row) {
  if (!row) return '';
  return reportDateKey(
    row.date ?? row.entry_date ?? row.report_date ?? row.day ?? row.createdAt ?? row.date_key ?? '',
  );
}

/**
 * The rows of one collection that belong to `date`.
 *
 * A row with NO date is excluded: it cannot be placed on the calendar, so
 * including it would put someone else's work on today's report.
 */
function rowsForDate(rows, date) {
  const list = Array.isArray(rows) ? rows : [];
  if (!date) return list;
  return list.filter((row) => rowDateKey(row) === date);
}

/** A text field of a row, from the several names older records use. */
function text(row, ...keys) {
  for (const key of keys) {
    const value = row?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      return String(value).trim();
    }
  }
  return '';
}

// ---- 1. CUTTING ------------------------------------------------------------

/**
 * The day's cutting position.
 *
 * A cutting entry is one lay/table cut: the fabric layers, the marker, and the
 * pieces that came off it. `cut_qty` is what came off the table; a row that only
 * carries `layers × pieces_per_layer` is derived rather than left blank.
 */
export function summariseCutting(rows = []) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const totals = list.reduce((acc, row) => {
    const pieces = num(row.cut_qty ?? row.quantity ?? row.qty ?? row.pcs)
      || (num(row.layers) * num(row.pieces_per_layer ?? row.piecesPerLayer));
    const planned = num(row.plan_qty ?? row.target_qty ?? row.target);
    acc.pieces += pos(pieces);
    acc.planned += pos(planned);
    acc.lays += 1;
    acc.waste += pos(row.waste_pcs ?? row.waste ?? row.reject_pcs);
    return acc;
  }, { pieces: 0, planned: 0, lays: 0, waste: 0 });

  return {
    ...totals,
    // Plan is what the day was supposed to cut; achievement is the share produced.
    achievement: pct(totals.pieces, totals.planned),
    variance: totals.planned > 0 ? totals.pieces - totals.planned : 0,
    wasteRate: pct(totals.waste, totals.pieces),
    styles: [...new Set(list.map((r) => text(r, 'style', 'styleNo')).filter(Boolean))],
  };
}

// ---- 2. ORDERS -------------------------------------------------------------

/**
 * The order book as at the report day.
 *
 * Orders are NOT date-filtered: an order placed last month is still in the book
 * today, and a report that only listed orders created today would imply the
 * factory is empty. What IS derived is how far each order has progressed.
 */
export function summariseOrders(rows = []) {
  const list = (Array.isArray(rows) ? rows : []).filter((row) => row && (row.order_no || row.orderNo || row.style));
  const totals = list.reduce((acc, row) => {
    acc.orders += 1;
    acc.orderQty += pos(row.qty ?? row.order_qty ?? row.po_qty ?? row.quantity);
    acc.packed += pos(row.packed_qty ?? row.packed ?? row.ship_qty);
    const status = text(row, 'status', 'order_status');
    if (status) acc.statuses[status] = (acc.statuses[status] || 0) + 1;
    return acc;
  }, { orders: 0, orderQty: 0, packed: 0, statuses: {} });

  return {
    ...totals,
    pending: pos(totals.orderQty - totals.packed),
    completion: pct(totals.packed, totals.orderQty),
    buyers: [...new Set(list.map((r) => text(r, 'buyer')).filter(Boolean))].length,
    styles: [...new Set(list.map((r) => text(r, 'style', 'styleNo')).filter(Boolean))].length,
  };
}

// ---- 3. LINE PRODUCTION ----------------------------------------------------

/**
 * The day's sewing output.
 *
 * Two sources feed this, in this order of trust:
 *   1. the line supervisors' own day totals (`line-output`), one row per line;
 *   2. the hourly/daily employee rows, summed per line.
 *
 * The line total wins when it exists, because it is the figure the supervisor
 * signed for; the employee rows are the fallback that keeps the report populated
 * on a day where no line total was submitted.
 */
export function summariseLines({ lineRows = [], productionRows = [] } = {}) {
  const lines = new Map();

  const ensure = (key) => {
    if (!lines.has(key)) {
      lines.set(key, { line: key, output: 0, target: 0, rows: 0, fromLineTotal: false });
    }
    return lines.get(key);
  };

  (Array.isArray(lineRows) ? lineRows : []).forEach((row) => {
    if (!row) return;
    const key = text(row, 'line_no', 'line', 'lineNo') || 'Unassigned';
    const entry = ensure(key);
    entry.output += pos(row.achievement ?? row.output ?? row.quantity ?? row.qty);
    entry.target += pos(row.daily_target ?? row.target ?? row.dailyTarget);
    entry.rows += 1;
    entry.fromLineTotal = true;
  });

  (Array.isArray(productionRows) ? productionRows : []).forEach((row) => {
    if (!row) return;
    const key = text(row, 'line_no', 'line', 'lineNo') || 'Unassigned';
    // The supervisor's own line total already covered this line today.
    if (lines.get(key)?.fromLineTotal) return;
    const entry = ensure(key);
    entry.output += pos(row.dailyTotal ?? row.output ?? row.quantity ?? row.qty ?? row.achievement);
    entry.target += pos(row.dailyTarget ?? row.daily_target ?? row.target);
    entry.rows += 1;
  });

  const perLine = [...lines.values()]
    .map((entry) => ({
      ...entry,
      achievement: pct(entry.output, entry.target),
      variance: entry.target > 0 ? entry.output - entry.target : 0,
    }))
    .sort((a, b) => b.output - a.output);

  const totals = perLine.reduce((acc, entry) => {
    acc.output += entry.output;
    acc.target += entry.target;
    acc.rows += entry.rows;
    return acc;
  }, { output: 0, target: 0, rows: 0 });

  return {
    ...totals,
    lines: perLine.length,
    achievement: pct(totals.output, totals.target),
    variance: totals.target > 0 ? totals.output - totals.target : 0,
    perLine,
  };
}

// ---- 4. QUALITY ------------------------------------------------------------

/**
 * A QC row's figures, whichever inspection shape it came from.
 *
 * `checked` is the pieces inspected. `defective` is how many of those FAILED —
 * not how many defects were found (that is `occurrences`). Both are read from the
 * several names the different QC screens write.
 */
function qcFigures(row) {
  const checked = pos(row.checked ?? row.total_checked ?? row.checked_qty ?? row.inspected ?? row.qty_checked);
  const defective = pos(row.defective ?? row.defect_qty ?? row.defect_pcs ?? row.rejected ?? row.failed)
    || (pos(row.alter_pcs) + pos(row.defect_pcs));
  const occurrences = pos(row.defect_occurrences ?? row.occurrences ?? row.defects_found)
    || defective;
  const rework = pos(row.rework_pcs ?? row.rework_qty ?? row.rework);
  const rejected = pos(row.reject_pcs ?? row.rejected ?? row.rejected_pcs);
  return {
    checked,
    defective: Math.min(defective, checked || defective),
    occurrences,
    rework,
    rejected,
    ok: pos(row.ok_pcs ?? row.passed ?? (checked - defective)),
  };
}

/**
 * The day's quality position, split by inspection point.
 *
 * Inline and end-line are reported SEPARATELY as well as together: a defect found
 * at the machine and one found at the end of the line are different problems with
 * different owners, and a single blended rate hides which one moved.
 */
export function summariseQuality({ inline = [], endline = [], final: finalRows = [] } = {}) {
  const bucket = (rows) => {
    const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
    const totals = list.reduce((acc, row) => {
      const f = qcFigures(row);
      acc.checked += f.checked;
      acc.defective += f.defective;
      acc.occurrences += f.occurrences;
      acc.rework += f.rework;
      acc.rejected += f.rejected;
      acc.ok += f.ok;
      acc.entries += 1;
      return acc;
    }, { checked: 0, defective: 0, occurrences: 0, rework: 0, rejected: 0, ok: 0, entries: 0 });
    return {
      ...totals,
      defectRate: pct(totals.defective, totals.checked),
      passRate: pct(totals.ok, totals.checked),
      dhu: pct(totals.occurrences, totals.checked),
      reworkRate: pct(totals.rework, totals.checked),
    };
  };

  const inlineB = bucket(inline);
  const endlineB = bucket(endline);
  const finalB = bucket(finalRows);

  const checked = inlineB.checked + endlineB.checked + finalB.checked;
  const defective = inlineB.defective + endlineB.defective + finalB.defective;
  const occurrences = inlineB.occurrences + endlineB.occurrences + finalB.occurrences;

  // Top defect types across every inspection, for the "what is hurting us" line.
  const byType = new Map();
  [...(inline || []), ...(endline || []), ...(finalRows || [])].forEach((row) => {
    const label = text(row, 'defect_type', 'defectType', 'defect', 'defect_category');
    if (!label) return;
    const qty = pos(row.defect_qty ?? row.occurrences ?? row.defects_found ?? row.count) || 1;
    byType.set(label, (byType.get(label) || 0) + qty);
  });
  const topDefects = [...byType.entries()]
    .map(([defect, qty]) => ({ defect, qty }))
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  return {
    checked,
    ok: inlineB.ok + endlineB.ok + finalB.ok,
    defective,
    occurrences,
    rework: inlineB.rework + endlineB.rework + finalB.rework,
    rejected: inlineB.rejected + endlineB.rejected + finalB.rejected,
    defectRate: pct(defective, checked),
    passRate: pct(checked - defective, checked),
    dhu: pct(occurrences, checked),
    byPoint: { inline: inlineB, endline: endlineB, final: finalB },
    topDefects,
  };
}

// ---- 5. FINISHING & PACKING ------------------------------------------------

/** The day's finishing (wash / press) position, from its own ledger. */
export function summariseFinishing(rows = []) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const totals = list.reduce((acc, row) => {
    acc.received += pos(row.qty_received ?? row.received ?? row.qty_sent ?? row.quantity);
    acc.completed += pos(row.qty_completed ?? row.completed ?? row.finished_qty ?? row.output);
    acc.rejected += pos(row.reject_pcs ?? row.rejected ?? row.defect_pcs);
    acc.entries += 1;
    return acc;
  }, { received: 0, completed: 0, rejected: 0, entries: 0 });
  return {
    ...totals,
    completion: pct(totals.completed, totals.received),
    rejectRate: pct(totals.rejected, totals.completed),
    pending: pos(totals.received - totals.completed),
  };
}

/** The day's packing position: cartons sealed and pieces in them. */
export function summarisePacking(rows = []) {
  const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
  const totals = list.reduce((acc, row) => {
    acc.cartons += pos(row.cartons ?? row.carton_qty ?? row.cartons_packed) || (row.carton_no ? 1 : 0);
    acc.pieces += pos(row.qty ?? row.packed_qty ?? row.quantity ?? row.pcs);
    acc.rejected += pos(row.reject_pcs ?? row.rejected);
    acc.entries += 1;
    return acc;
  }, { cartons: 0, pieces: 0, rejected: 0, entries: 0 });
  return {
    ...totals,
    pcsPerCarton: totals.cartons > 0 ? round1(totals.pieces / totals.cartons) : 0,
    rejectRate: pct(totals.rejected, totals.pieces),
  };
}

// ---- 6. THE REPORT ---------------------------------------------------------

/**
 * A one-word verdict on the day, from the figures.
 *
 * The thresholds are deliberately blunt — the report is read on a phone at the end
 * of a shift, and "GOOD / WATCH / ACTION REQUIRED" is what a reader acts on. A
 * report with no entries at all says so, rather than claiming the day was fine.
 */
export function reportVerdict(report) {
  const q = report?.quality || {};
  const p = report?.production || {};
  if (num(q.checked) === 0 && num(p.output) === 0) {
    return { key: 'empty', label: 'NO DATA', note: 'No production or quality entries were recorded for this date.' };
  }
  if (num(q.defectRate) >= 8 || (num(p.target) > 0 && num(p.achievement) < 80)) {
    return { key: 'action', label: 'ACTION REQUIRED', note: 'Defect rate is high or the output target was missed.' };
  }
  if (num(q.defectRate) >= 5 || (num(p.target) > 0 && num(p.achievement) < 95)) {
    return { key: 'watch', label: 'WATCH', note: 'Performance is below the usual level; review the affected section.' };
  }
  return { key: 'good', label: 'GOOD', note: 'Output and quality are within the accepted range.' };
}

/**
 * Builds the whole day's report from the app's collections.
 *
 * @param {object} source  The app's data, keyed by collection name:
 *   cuttingEntries, order-model, line-output, hourly-timesheet-rows /
 *   daily-production, inlineQc, endLineQc, finalInspections, finishing ledger,
 *   packing ledger.
 * @param {object} options { date = today, factoryName }.
 * @returns A plain object — no functions, no dates — so it can be shown, emailed
 *   or stored without any further processing.
 */
export function buildDailyReport(source = {}, { date = reportDateKey(), factoryName = '' } = {}) {
  const pick = (...keys) => {
    for (const key of keys) {
      const value = source?.[key];
      if (Array.isArray(value)) return value;
    }
    return [];
  };

  const cutting = summariseCutting(rowsForDate(pick('cuttingEntries', 'cutting-entries', 'cuttingDaily'), date));
  const orders = summariseOrders(pick('order-model', 'orders'));
  const production = summariseLines({
    lineRows: rowsForDate(pick('line-output', 'lineOutput', 'line-production'), date),
    productionRows: rowsForDate(pick('hourly-timesheet-rows', 'daily-production', 'dailyProduction'), date),
  });
  const quality = summariseQuality({
    inline: rowsForDate(pick('inlineQc', 'inline-qc'), date),
    endline: rowsForDate(pick('endLineQc', 'end-line-qc', 'quality-control'), date),
    final: rowsForDate(pick('finalInspections', 'final-inspections'), date),
  });
  const finishingLedgerRows = rowsForDate(pick('finishingLedger', 'finishing-ledger', 'finishing'), date);
  const finishingProductionRows = rowsForDate(pick('finishing-production'), date);
  const finishing = summariseFinishing(
    finishingLedgerRows.length ? finishingLedgerRows : finishingProductionRows,
  );
  const packing = summarisePacking(rowsForDate(pick('packingLedger', 'packing-ledger', 'packing', 'packingPlans'), date));

  const report = {
    factoryName: String(factoryName || '').trim(),
    date,
    cutting,
    orders,
    production,
    quality,
    finishing,
    packing,
  };
  report.verdict = reportVerdict(report);
  return report;
}
