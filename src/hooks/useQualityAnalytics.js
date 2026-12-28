import { useEffect, useMemo } from 'react';
import { usePermissions } from '../context/PermissionContext';
import { useErpData } from '../context/ErpDataContext';
import { MODULE } from '../config/erpRoles';
import { C } from '../config/erpSchema';
import { QC_COLLECTION } from '../config/hourlyEntryMode';
import {
  summariseQuality,
  buildQualitySummaryRows,
  filterQualityRows,
  distinctQualityValues,
} from '../config/qualityAnalytics';

/**
 * ROBIUL GARMENTS ERP — the data behind the Quality Control screen.
 *
 * Live subscriptions to the `quality-control` collection — the SAME collection the
 * Unified Entry Modal's "QC Product Check" mode writes to — so a check logged on
 * the shop floor appears on this screen without a refresh and without a second
 * list to reconcile. The subscription is gated by the Quality module permission,
 * exactly as the rest of the ERP reads its sources, so a role without it opens
 * no listener rather than producing a denied-read console error.
 *
 * Every derived figure comes from `config/qualityAnalytics`, which is pure and
 * unit-tested: the KPI cards, the summary table and the export all read the same
 * arithmetic, so a filter on the screen moves all three together.
 */

/**
 * The collections this screen reads, and the permission each requires.
 *
 * `quality-control` is the legacy QC Product Check collection the Unified Entry
 * Modal still writes to; the reference checks and the masters below are the
 * Quality Management module's own sources. They are read on the same module
 * permission, so one grant opens all of them and a role without it opens no
 * listener at all (rather than producing a denied-read console error).
 */
export function useQualitySources() {
  const permissions = usePermissions();
  const erp = useErpData();

  // The Quality Control screen's own sources are categorized under
  // `appData/quality/<collection>/…`. The Unified Entry form's summary mirror
  // remains at the root `quality-control` path, so it has a separate live read.
  const sources = useMemo(() => ([
    // The QC checks themselves. Gated by the module that owns them.
    { key: 'qualityControl', collection: QC_COLLECTION, pageSize: 500, needs: MODULE.QUALITY, categorize: true },
    // The Unified Entry form also keeps the canonical mirror used by Daily
    // Production's QC summary at the un-categorised collection path.
    { key: 'dailySummaryQc', collection: QC_COLLECTION, pageSize: 500, needs: MODULE.QUALITY },
    { key: 'inlineQc', collection: C.INLINE_QC, pageSize: 500, needs: MODULE.QUALITY, categorize: true },
    { key: 'endLineQc', collection: C.END_LINE_QC, pageSize: 500, needs: MODULE.QUALITY, categorize: true },
    { key: 'finalInspections', collection: C.FINAL_INSPECTIONS, pageSize: 300, needs: MODULE.QUALITY, categorize: true },
    { key: 'defectCategories', collection: C.DEFECT_CATEGORIES, pageSize: 500, needs: MODULE.QUALITY, categorize: true },
    { key: 'reworkJobs', collection: C.REWORK_JOBS, pageSize: 500, needs: MODULE.QUALITY, categorize: true },
    { key: 'productionLines', collection: C.PRODUCTION_LINES, pageSize: 200, needs: MODULE.QUALITY, categorize: true },
    // Shared master data for the inspection form's auto-complete: buyer, style and
    // PO are retrieved, never retyped (the brief's ERP-integration requirement).
    { key: 'buyers', collection: C.BUYERS, pageSize: 200, needs: MODULE.QUALITY },
    { key: 'purchaseOrders', collection: C.PURCHASE_ORDERS, pageSize: 500, needs: MODULE.QUALITY },
    { key: 'orders', collection: C.ORDERS, pageSize: 500, needs: MODULE.QUALITY },
    // The collections the OTHER modules actually write, which is what the
    // inspection form auto-fills from:
    //   order-model        Order Management → Order Input
    //   process-breakdown  Order Management → Process Sheet Upload
    //   employee-directory Manpower Management → Line Deployment
    // The ERP's own `orders` / `purchaseOrders` tables are read too (above), so a
    // factory using either order book gets a populated dropdown.
    { key: 'orderModel', collection: 'order-model', pageSize: 500, needs: MODULE.QUALITY },
    { key: 'processBreakdown', collection: 'process-breakdown', pageSize: 300, needs: MODULE.QUALITY },
    { key: 'employeeDirectory', collection: 'employee-directory', pageSize: 500, needs: MODULE.QUALITY },
  ].filter((s) => permissions.can(s.needs))), [permissions]);

  useEffect(() => {
    const subs = sources.map((s) => erp.subscribe(s.key, s));
    return () => subs.forEach((off) => off());
    // `erp.subscribe` is stable (useCallback with no deps) — see ErpDataContext.
  }, [sources, erp.subscribe]);

  const loading = sources.some((s) => erp.isLoading(s.key));
  const error = sources.map((s) => erp.errorFor(s.key)).find(Boolean) || '';

  return { permissions, erp, sources, loading, error };
}

/**
 * Every figure the Quality Control screen renders, computed from the live rows
 * in one place so the cards, the table and the export cannot disagree.
 *
 * @param {object} filters  { date, from, to, line, order } — all optional.
 *   Filtering happens INSIDE `filterQualityRows`, so the summary and the table
 *   describe the same filtered set.
 */
export function useQualityAnalytics(filters = {}) {
  const erp = useErpData();
  const { permissions, loading, error } = useQualitySources();

  const allRows = erp.rows('qualityControl');

  const filteredRows = useMemo(() => filterQualityRows(allRows, filters), [allRows, filters]);

  const summary = useMemo(() => summariseQuality(filteredRows), [filteredRows]);

  const tableRows = useMemo(() => buildQualitySummaryRows(filteredRows), [filteredRows]);

  // The "selected date" the top-defect widget describes: the day filter when one
  // is set, otherwise the most recent day present in the filtered set.
  const focusDate = useMemo(() => {
    if (filters.date) return filters.date;
    if (tableRows.length === 0) return '';
    return tableRows[0].date;
  }, [filters.date, tableRows]);

  const focusRows = useMemo(
    () => (focusDate ? filterQualityRows(filteredRows, { date: focusDate }) : filteredRows),
    [filteredRows, focusDate],
  );

  const focusSummary = useMemo(() => summariseQuality(focusRows), [focusRows]);

  // Dropdown options are read from the UNFILTERED rows, so choosing one line does
  // not remove the other lines from its own dropdown.
  const lineOptions = useMemo(() => distinctQualityValues(allRows, 'line'), [allRows]);
  const orderOptions = useMemo(() => distinctQualityValues(allRows, 'order_no'), [allRows]);
  const defectTypeOptions = useMemo(() => distinctQualityValues(allRows, 'defect_type'), [allRows]);

  return {
    allRows,
    filteredRows,
    summary,
    tableRows,
    focusDate,
    focusRows,
    focusSummary,
    lineOptions,
    orderOptions,
    defectTypeOptions,
    loading,
    error,
    canExport: permissions.can(MODULE.QUALITY, 'export'),
    canView: permissions.can(MODULE.QUALITY),
  };
}

/* ========================================================================== *
 * The Quality Management module's own data layer.
 *
 * One hook answers everything the module's screens need, from the live rows:
 *
 *   rows        every inspection, normalised and tagged with its type — the
 *               legacy `quality-control` checks are folded in as Inline rows, so
 *               a QC Product Check logged yesterday still appears in today's
 *               dashboard and reports (nothing is lost by the upgrade)
 *   filtered    the rows the current filters leave
 *   summary     the KPI figures (checked, passed, defective, defect rate, DHU,
 *               rework, rejection, FPY, pending, critical)
 *   analytics   the charts: daily trend, line comparison, Pareto, inspection
 *               performance, inspector performance
 *   options     every dropdown option, read from the masters and the rows
 *   rework      rework jobs with their derived figures
 *   alerts      the smart alerts for the filtered set and the settings
 *
 * The figures come from `config/qualityEngine`, which is pure and unit-tested,
 * so the dashboard, the tables and the exports agree by construction.
 * ========================================================================== */

import {
  normaliseInspection, flattenInspections, filterInspections, summariseInspections,
  dailyQualityTrend, lineComparison, defectPareto, inspectionPerformance,
  inspectorPerformance, evaluateQualityAlerts, reworkFigures,
} from '../config/qualityEngine';

export function useQualityDashboard(filters = {}, settings = {}) {
  const { erp, permissions, loading, error } = useQualitySources();

  const raw = useMemo(() => ({
    inline: erp.rows('inlineQc') || [],
    endline: erp.rows('endLineQc') || [],
    final: erp.rows('finalInspections') || [],
    legacy: erp.rows('qualityControl') || [],
    defects: erp.rows('defectCategories') || [],
    rework: erp.rows('reworkJobs') || [],
    lines: erp.rows('productionLines') || [],
    buyers: erp.rows('buyers') || [],
    purchaseOrders: erp.rows('purchaseOrders') || [],
    orders: erp.rows('orders') || [],
  }), [erp]);

  const rework = useMemo(
    () => (raw.rework || []).map((job) => ({ ...job, ...reworkFigures(job) })),
    [raw.rework],
  );

  const allRows = useMemo(() => {
    const typed = flattenInspections({ inline: raw.inline, endline: raw.endline, final: raw.final });
    const legacy = (raw.legacy || []).map((row) => ({ ...normaliseInspection(row, 'inline'), type: 'inline' }));
    return [...typed, ...legacy];
  }, [raw]);

  const filteredRows = useMemo(() => filterInspections(allRows, filters), [allRows, filters]);
  const summary = useMemo(() => summariseInspections(filteredRows), [filteredRows]);

  const analytics = useMemo(() => ({
    trend: dailyQualityTrend(filteredRows),
    lines: lineComparison(filteredRows),
    pareto: defectPareto(filteredRows),
    performance: inspectionPerformance(filteredRows),
    inspectors: inspectorPerformance(filteredRows),
  }), [filteredRows]);

  const alerts = useMemo(
    () => evaluateQualityAlerts({ rows: filteredRows, rework, thresholds: settings }),
    [filteredRows, rework, settings],
  );

  // Dropdown options are read from the UNFILTERED set, so choosing one line does
  // not remove the other lines from its own dropdown.
  const options = useMemo(() => ({
    buyers: distinctFrom(allRows, 'buyer', raw.buyers, (b) => b.name || b.buyerCode),
    styles: distinctFrom(allRows, 'style', raw.orders, (o) => o.style || o.styleNo),
    pos: distinctFrom(allRows, 'po', raw.purchaseOrders, (p) => p.poNo),
    lines: distinctFrom(allRows, 'line', raw.lines, (l) => l.lineNo || l.name),
    inspectors: distinctFrom(allRows, 'inspector'),
    operations: distinctFrom(allRows, 'operation'),
    departments: distinctFrom(allRows, 'department'),
  }), [allRows, raw]);

  return {
    permissions,
    loading,
    error,
    raw,
    rework,
    rows: filteredRows,
    allRows,
    summary,
    analytics,
    alerts,
    options,
    can: (action) => (typeof permissions.can === 'function' ? permissions.can(MODULE.QUALITY, action) : false),
    canView: typeof permissions.canView === 'function' ? permissions.canView(MODULE.QUALITY) : true,
  };
}

/** A distinct, sorted list: the values on the rows plus the master's own values. */
function distinctFrom(rows = [], field, master = [], nameOf = (r) => r?.name) {
  const seen = new Set();
  (Array.isArray(rows) ? rows : []).forEach((row) => {
    const value = String(row?.[field] ?? '').trim();
    if (value) seen.add(value);
  });
  (Array.isArray(master) ? master : []).forEach((item) => {
    const value = String(nameOf(item) || '').trim();
    if (value) seen.add(value);
  });
  return [...seen].sort((a, b) => a.localeCompare(b));
}


