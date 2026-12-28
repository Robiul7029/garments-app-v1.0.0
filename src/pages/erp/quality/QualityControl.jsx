import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '../../../context/PermissionContext';
import { useErpData } from '../../../context/ErpDataContext';
// The order book and the QC roster are written by the LEGACY screens (Order
// Input, Process Sheet Upload, Manpower Management → Line Deployment), which keep
// their rows in `DataContext`. Reading them from there is what makes the Order No,
// the process-sheet operations and the QC Inspector list the real records those
// screens saved — not a second, empty copy.
import { useData } from '../../../context/DataContext';
import { MODULE, ACTION, ROLES } from '../../../config/erpRoles';
// The Reports screen's email dialog, reused here so both entry points send the same mail.
import EmailReportModal from '../reports/EmailReportModal';
import { C } from '../../../config/erpSchema';
import { QC_COLLECTION } from '../../../config/hourlyEntryMode';
import {
  QUALITY_REPORTS, DEFECT_CATEGORIES, defectCode, defectCategoryOf,
  inspectionStatus, todayKey, resolveDatePreset, REWORK_STATUSES, nextReworkId, reworkFigures,
  reworkStatusOf, summariseRework, buildReport, qualityAccess, DEPARTMENTS, inspectionCollectionOf,
} from '../../../config/qualityEngine';
import { resolveQualitySettings, QUALITY_SETTINGS_ID, QUALITY_SETTINGS_DEFAULTS } from '../../../config/qualitySettings';
import {
  downloadQualityExcel, downloadQualityCsv, downloadQualityPdf,
} from '../../../utils/qualityModuleExport';
import { useQualitySources } from '../../../hooks/useQualityAnalytics';
import {
  KpiCard, Panel, StatusPill, Rate, Segmented, Notice, ConfirmDialog, Modal, EmptyState,
  LoadingState, ErrorState, Field, TextInput, NumberInput, TextArea, NativeSelect, SearchSelect,
  goodLowTone, goodHighTone,
} from '../../../components/quality/QualityPrimitives';
import QualityFilters from '../../../components/quality/QualityFilters';
import {
  FinalInspectionForm, orderOptionsFrom,
} from '../../../components/quality/InspectionForms';
// The ONE QC entry form. The Quality Control screen opens the same form the Daily
// Production tab uses, so a check is entered identically wherever it is recorded.
import HourlyTimesheet from '../../../components/HourlyTimesheet';
import { InspectionTable, baseInspectionColumns, typeLabel, fmt, ProcessCell } from '../../../components/quality/QualityTable';
import { InspectionDetail } from '../../../components/quality/QualityDetail';
import QualityDashboard from '../../../components/quality/QualityDashboard';
import * as engine from '../../../config/qualityEngine';
import { filterInspections, flattenInspections, normaliseInspection } from '../../../config/qualityEngine';

/**
 * ART BUTIQUE GARMENTS ERP — Quality Management.
 *
 * One screen with nine modules behind a tab bar:
 *
 *   Dashboard      the KPIs and the interactive analytics
 *   Inline QC      the on-line operation checks
 *   End-Line QC    the finished-body checks
 *   Final QC       the AQL sampling inspections
 *   Defects        the central defect library
 *   Rework         repair jobs and their progress
 *   Reports        the ten reports, exportable to Excel / CSV / PDF
 *   Alerts         the smart quality alerts
 *   Settings       the configurable thresholds and the default AQL plan
 *
 * Every figure comes from `config/qualityEngine` and every row from the live
 * collections `useQualitySources` subscribes to, so a check recorded on the
 * shop floor (or in the Unified Entry Modal) appears here without a refresh.
 * Nothing is a mockup: each table's create, edit and delete writes to
 * Firestore through `ErpDataContext`, which checks the permission, validates
 * the record and writes the audit entry.
 */

// The tab bar carries only the WORKING screens. Reports, Alerts and Settings
// moved out of it:
//
//   Reports   → the sidebar's Reports group, as "Quality Reports"
//   Alerts    → the notification bell in the header
//   Settings  → the profile menu in the header
//
// Their routes still resolve (`?tab=reports` / `?tab=alerts` / `?tab=settings`),
// so a bookmark or a deep link keeps working — they are simply not tabs any more.
// The tab bar carries only the WORKING screens. Reports, Alerts and Settings
// moved out of it:
//
//   Reports   → the sidebar's Reports group, as "Quality Reports"
//   Alerts    → the notification bell in the header
//   Settings  → the profile menu in the header
//
// Their routes still resolve (`?tab=reports` / `?tab=alerts` / `?tab=settings`),
// so a bookmark or a deep link keeps working — they are simply not tabs any more.
//
// The sector tabs (Inline QC, End-Line QC, Final QC, Defect Library, Rework) are
// no longer in the bar either: the Overview shows them as summary CARDS, and a
// card is the way into its sector. The bar keeps Overview plus a Back control
// while a sector is open, so the screen is never a dead end.
const TABS = [
  { key: 'dashboard', label: 'Overview', icon: '📊' },
  { key: 'inline', label: 'Inline QC', icon: '🔎' },
  { key: 'endline', label: 'End-Line QC', icon: '🧵' },
  { key: 'final', label: 'Final QC', icon: '✅' },
  { key: 'defects', label: 'Defect Library', icon: '🐞' },
  { key: 'rework', label: 'Rework', icon: '🛠️' },
];

// The sectors the Overview shows as cards. Each key is also a tab key, so a card
// click is the same navigation a tab click used to be.
const SECTOR_KEYS = ['inline', 'endline', 'final', 'defects', 'rework'];

// Every tab the screen can SHOW, including the three that are no longer in the
// bar. `activeTab` is validated against this list, not against TABS, so a link
// to the reports or settings view still opens that view.
const ALL_TAB_KEYS = [...TABS.map((t) => t.key), 'reports', 'alerts', 'settings'];

/**
 * Two row sets as one, keyed by row id.
 *
 * The legacy screens and the ERP tables can hold the same record (a migration, or
 * a factory that used both), so the union keeps ONE copy per id — the ERP row wins,
 * because it is the one the repository validated and wrote last.
 */
function unionRows(legacyRows = [], erpRows = []) {
  const byId = new Map();
  (Array.isArray(legacyRows) ? legacyRows : []).forEach((row, index) => {
    byId.set(String(row?.id ?? `legacy-${index}`), row);
  });
  (Array.isArray(erpRows) ? erpRows : []).forEach((row, index) => {
    byId.set(String(row?.id ?? `erp-${index}`), row);
  });
  return [...byId.values()];
}

function qcCheckSignature(row = {}) {
  const listValue = (value) => (Array.isArray(value) ? value.join('|') : String(value ?? ''))
    .trim().toLowerCase();
  return [
    String(row.date || '').slice(0, 10),
    listValue(row.order_no ?? row.orderNo),
    listValue(row.style ?? row.styleNo),
    listValue(row.line ?? row.line_no),
    listValue(row.process ?? row.operation),
    listValue(row.check_type ?? row.checkType),
    listValue(row.color ?? row.colors),
    Number(row.total_checked ?? row.checked) || 0,
    Number(row.ok_pcs) || 0,
    Number(row.alter_pcs) || 0,
    Number(row.defect_pcs ?? row.defect_qty) || 0,
  ].join('||');
}

function isUnifiedQcCheck(row = {}) {
  if (row.entry_type && row.entry_type !== 'qc') return false;
  return row.entry_type === 'qc'
    || Boolean(row.sourceLocalId || row.source_local_id)
    || Boolean(row.check_type && (row.total_checked !== undefined || row.checked !== undefined));
}

export function sameQcCheck(candidate = {}, target = {}) {
  const candidateSourceId = String(candidate.sourceLocalId ?? candidate.source_local_id ?? '').trim();
  const targetSourceId = String(target.sourceLocalId ?? target.source_local_id ?? '').trim();
  if (candidateSourceId && targetSourceId) return candidateSourceId === targetSourceId;
  if (targetSourceId && String(candidate.id ?? '') === targetSourceId) return true;
  if (candidateSourceId && !targetSourceId) return false;
  return isUnifiedQcCheck(candidate)
    && isUnifiedQcCheck(target)
    && qcCheckSignature(candidate) === qcCheckSignature(target);
}

const emptyFilters = () => {
  const range = resolveDatePreset('30d', todayKey());
  return { preset: '30d', from: range.from, to: range.to, date: '', buyer: '', style: '', orderId: '', po: '', line: '', department: '', type: '', inspector: '' };
};

export default function QualityControl({ initialTab = '' }) {
  const permissions = usePermissions();
  const erp = useErpData();
  // `useData()` answers null outside the provider (a render test, a story). The
  // screen then simply reads the ERP tables alone instead of throwing.
  const legacyData = useData();
  const deleteLegacyEntry = legacyData?.deleteEntry;
  const getData = useCallback((key) => {
    const rows = legacyData?.getData?.(key);
    return Array.isArray(rows) ? rows : [];
  }, [legacyData]);
  const { loading, error } = useQualitySources();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // A `?tab=` in the URL wins (a bookmark, a deep link); otherwise the caller's
  // `initialTab` decides — that is how the sidebar's "Quality Reports" entry
  // opens this screen on its reports view.
  const requestedTab = searchParams.get('tab') || initialTab;
  const defectRoute = location.pathname.endsWith('/defect-tracking');
  const activeTab = ALL_TAB_KEYS.includes(requestedTab)
    ? requestedTab
    : defectRoute ? 'defects' : 'dashboard';
  const activeWorkspace = defectRoute || activeTab === 'defects' ? 'defect-tracking' : 'qc-check';

  const [filters, setFilters] = useState(emptyFilters);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState({ open: false, type: 'inline', row: null });
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  // The tab bar scrolls horizontally on a narrow screen. `tabbarAtEnd` drops the
  // right-edge fade once the last tab is fully in view, so a tab is never left
  // looking half-cut when there is nothing more to scroll to.
  const tabbarRef = useRef(null);
  const [tabbarAtEnd, setTabbarAtEnd] = useState(false);
  const onTabbarScroll = useCallback(() => {
    const el = tabbarRef.current;
    if (!el) return;
    setTabbarAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }, []);
  useEffect(() => {
    // Re-measure when the viewport changes: a resize can make the bar fit (or
    // stop fitting) without any scroll event firing.
    const measure = () => onTabbarScroll();
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [onTabbarScroll]);

  const can = useMemo(() => (action) => (
    typeof permissions.can === 'function' ? Boolean(permissions.can(MODULE.QUALITY, action)) : false
  ), [permissions]);
  // `qualityAccess` already gives a manager every action on this module (see
  // QUALITY_FULL_ACCESS_ROLES). The review / approve flags are OR-ed with the
  // matrix rather than replaced by it, so a manager keeps them even when the
  // stored permission record has not been re-seeded.
  const access = useMemo(() => {
    const base = qualityAccess({ ...permissions, can });
    return {
      ...base,
      canReview: base.canReview || can(ACTION.APPROVE),
      canApprove: base.canApprove || can(ACTION.APPROVE),
      // A manager owns this page A–Z: view, create, edit, delete, approve, export
      // and upload. `qualityAccess` already answers that (QUALITY_FULL_ACCESS_ROLES
      // + the ERP role list); these two are the last two actions it does not name,
      // so the page never hides a control from the role responsible for it.
      canUpload: base.canUpload || can(ACTION.UPLOAD),
      canView: true,
    };
  }, [permissions, can]);

  // ---- The live data: rows, derived figures, analytics, alerts ----
  const inlineRows = erp.rows('inlineQc') || [];
  const endlineRows = erp.rows('endLineQc') || [];
  const finalRows = erp.rows('finalInspections') || [];
  const legacyRows = erp.rows('qualityControl') || [];
  const dailySummaryQcRows = erp.rows('dailySummaryQc') || [];
  const defectLibrary = (erp.rows('defectCategories') || []).filter((defect) => !defect.isSeed);
  const reworkRows = erp.rows('reworkJobs') || [];
  const settingsDoc = erp.rows('qualitySettings') || [];
  const settings = resolveQualitySettings(
    settingsDoc.find((s) => s.id === QUALITY_SETTINGS_ID) || settingsDoc[0],
  );

  // ---- The shared masters the inspection form auto-fills from ----------------
  //
  // These are the collections the OTHER modules actually write, not the ERP's
  // parallel master tables:
  //
  //   Order Management → Order Input   writes `order-model`
  //   Order Management → Process Sheet writes `process-breakdown`
  //   Manpower Management → Line Deployment writes `employee-directory`
  //
  // Reading `orders` / `purchaseOrders` / `process-sheets` instead (the ERP's own
  // tables, which the order screens do not populate) is what left the Order No
  // and QC Inspector dropdowns empty. Both sets are read now, so a factory that
  // uses either the legacy order book or the ERP tables gets a populated form.
  //
  // The legacy rows are read from `DataContext` (the store those three screens
  // write) and the ERP rows from `ErpDataContext`; the two are unioned by row id.
  const orderRows = useMemo(
    () => unionRows(getData('order-model'), erp.rows('orderModel')),
    [getData, erp],
  );
  const sheetRows = useMemo(
    () => unionRows(getData('process-breakdown'), erp.rows('processBreakdown')),
    [getData, erp],
  );
  const directoryRows = useMemo(
    () => unionRows(getData('employee-directory'), erp.rows('employeeDirectory')),
    [getData, erp],
  );
  const poRows = erp.rows('purchaseOrders') || [];
  const masters = useMemo(() => ({
    buyers: erp.rows('buyers') || [],
    orders: orderRows,
    purchaseOrders: poRows,
    // Each style's operation list — the source of the Operation Name options.
    processSheets: sheetRows,
    // Manpower Management's directory: the QC-designated staff, with Employee IDs.
    employees: directoryRows,
    lines: (erp.rows('productionLines') || []).map((l) => l.lineNo || l.name).filter(Boolean),
    // The line master itself, so a typed line name can be resolved to the
    // `lineId` the ERP schema requires on an inspection.
    productionLines: erp.rows('productionLines') || [],
    styles: [...new Set([
      ...orderRows.map((o) => o.style || o.styleNo),
      ...poRows.map((p) => p.style),
      ...sheetRows.map((s) => s.style),
    ].filter(Boolean))],
    inspectors: [...new Set([...inlineRows, ...endlineRows, ...finalRows, ...legacyRows]
      .map((r) => r.inspector || r.qc_name || r.supervisor).filter(Boolean))],
    operations: [...new Set([
      ...inlineRows.map((r) => r.operation || r.process),
      ...sheetRows.flatMap((s) => (Array.isArray(s.operations) ? s.operations.map((o) => o.operation || o.name) : [])),
    ].filter(Boolean))],
  }), [erp, orderRows, sheetRows, directoryRows, poRows, inlineRows, endlineRows, finalRows, legacyRows]);

  const orderFilterOptions = useMemo(
    () => orderOptionsFrom(masters),
    [masters],
  );
  const selectedOrderFilter = orderFilterOptions.find((option) => option.value === filters.orderId) || null;

  // A normalised row also carries the three derived metrics the tables and the
  // detail drawer print, computed here once so no screen re-derives them.
  const allRows = useMemo(() => {
    const typed = flattenInspections({ inline: inlineRows, endline: endlineRows, final: finalRows })
      .map((row) => ({ ...row, sourceCollection: inspectionCollectionOf(row) }));
    const legacy = legacyRows.map((row) => ({
      ...normaliseInspection(row, 'inline'),
      type: 'inline',
      sourceCollection: QC_COLLECTION,
    }));
    return [...typed, ...legacy].map(withMetrics);
  }, [inlineRows, endlineRows, finalRows, legacyRows]);

  const rows = useMemo(() => filterInspections(allRows, {
    ...filters,
    orderId: selectedOrderFilter?.orderId || '',
    orderNo: selectedOrderFilter?.orderNo || '',
    orderStyle: selectedOrderFilter?.style || '',
  }), [allRows, filters, selectedOrderFilter]);

  // ---- Write helpers: permission, validation and audit all live in ErpDataContext ----
  async function write(collection, values, { id } = {}) {
    setBusy(true);
    try {
      const result = await erp.save(collection, values, { id, module: MODULE.QUALITY, categorize: true });
      if (result.ok) {
        setNotice({ kind: 'success', text: id ? 'Changes saved.' : 'Record saved.' });
        setForm({ open: false, type: form.type, row: null });
        setDetail(null);
      } else {
        setNotice({ kind: 'error', text: result.error });
      }
      return result;
    } finally {
      setBusy(false);
    }
  }

  function requestDelete(collection, row, label) {
    if (!access.canDelete) {
      setNotice({ kind: 'error', text: 'Your role cannot delete inspections. Ask a Quality Manager.' });
      return;
    }
    setConfirm({
      title: `Delete ${label}?`,
      message: 'This permanently removes the record. The deletion is written to the audit log.',
      confirmLabel: [QC_COLLECTION, C.INLINE_QC, C.END_LINE_QC, C.FINAL_INSPECTIONS].includes(collection) ? 'Yes' : 'Delete',
      cancelLabel: [QC_COLLECTION, C.INLINE_QC, C.END_LINE_QC, C.FINAL_INSPECTIONS].includes(collection) ? 'No' : 'Cancel',
      danger: true,
      onConfirm: async () => {
        setBusy(true);
        try {
          const raw = row.raw || row;
          const unifiedQcCheck = collection === QC_COLLECTION || isUnifiedQcCheck(raw);
          const targets = [{
            record: raw,
            collection,
            categorize: true,
            cacheKey: collection === QC_COLLECTION
              ? 'qualityControl'
              : collection === C.INLINE_QC
                ? 'inlineQc'
                : collection === C.END_LINE_QC
                  ? 'endLineQc'
                  : collection === C.FINAL_INSPECTIONS
                    ? 'finalInspections'
                    : collection,
          }];

          if (unifiedQcCheck) {
            [
              { rows: legacyRows, collection: QC_COLLECTION, categorize: true, cacheKey: 'qualityControl' },
              { rows: dailySummaryQcRows, collection: QC_COLLECTION, categorize: false, cacheKey: 'dailySummaryQc' },
              { rows: inlineRows, collection: C.INLINE_QC, categorize: true, cacheKey: 'inlineQc' },
              { rows: endlineRows, collection: C.END_LINE_QC, categorize: true, cacheKey: 'endLineQc' },
            ].forEach((source) => {
              const matches = raw.sourceLocalId || raw.source_local_id
                ? source.rows.filter((candidate) => sameQcCheck(candidate, raw))
                : source.rows.filter((candidate) => sameQcCheck(candidate, raw)).slice(0, 1);
              matches.forEach((record) => targets.push({
                record,
                collection: source.collection,
                categorize: source.categorize,
                cacheKey: source.cacheKey,
              }));
            });
          }

          const uniqueTargets = [...new Map(targets
            .filter((target) => target.record?.id !== undefined && target.record?.id !== null)
            .map((target) => [
              `${target.collection}|${target.categorize ? 'categorized' : 'root'}|${String(target.record.id)}`,
              target,
            ])).values()];
          const results = await Promise.all(uniqueTargets.map((target) => erp.remove(
            target.collection,
            target.record.id,
            {
              module: MODULE.QUALITY,
              label,
              categorize: target.categorize,
              ignoreMissing: true,
              cacheKey: target.cacheKey,
            },
          )));
          const failure = results.find((result) => !result.ok);
          if (!failure && unifiedQcCheck) {
            const localMatch = getData(QC_COLLECTION).find((candidate) => sameQcCheck(candidate, raw));
            if (localMatch) deleteLegacyEntry?.(QC_COLLECTION, localMatch.id);
          }
          setNotice(failure
            ? { kind: 'error', text: failure.error }
            : { kind: 'success', text: `${label} deleted.` });
        } catch (error) {
          setNotice({ kind: 'error', text: error?.message || `Could not delete ${label}.` });
        } finally {
          setBusy(false);
          setConfirm(null);
        }
      },
    });
  }

  /**
   * The `lineId` for a line name, from the ERP line master.
   *
   * `INLINE_QC` and `END_LINE_QC` declare `lineId` as a REQUIRED foreign key to
   * `productionLines`, but the form collects the line as the floor spells it
   * ("Line-01"). Without this resolution every save was refused with
   * "Line is required." and the dialog stayed open — the record was never
   * written. The match is case- and spacing-insensitive, the same rule the
   * hourly mirror uses.
   */
  function lineIdFor(name) {
    const clean = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!clean) return '';
    const match = (masters.productionLines || []).find((line) => (
      String(line.lineNo || line.name || line.line_no || '').trim().toLowerCase().replace(/\s+/g, ' ') === clean
    ));
    return match?.id || '';
  }

  function saveInspection(type, record) {
    // The form may have been switched to the other inspection point while it was
    // open (`record.formType`); the row is written to the table that matches the
    // type the QC last chose, not the one the dialog was opened with.
    const resolvedType = record?.formType === 'inline' || record?.formType === 'endline' ? record.formType : type;
    const collection = resolvedType === 'inline' ? C.INLINE_QC : resolvedType === 'endline' ? C.END_LINE_QC : C.FINAL_INSPECTIONS;
    const id = resolvedType === type ? form.row?.id : form.row?.type === resolvedType ? form.row?.id : undefined;
    const values = { ...record };
    delete values.formType;
    // The line is stored twice on purpose: `line` is the label every reader
    // prints, `lineId` is the foreign key the schema validates.
    if (resolvedType !== 'final') {
      const lineId = lineIdFor(values.line);
      if (lineId) values.lineId = lineId;
    }
    if (!id) {
      values.status = access.canReview ? 'Verified' : 'Pending';
      values.created_date = todayKey();
    }
    write(collection, values, { id });
  }

  // ---- The alert panel needs the same rules the engine evaluated ----
  const rework = useMemo(() => reworkRows.map((job) => ({ ...job, ...reworkFigures(job) })), [reworkRows]);

  function goto(tab) {
    if (tab === 'defects') {
      navigate('/quality-control/defect-tracking');
      return;
    }
    if (tab === 'dashboard' && defectRoute) {
      navigate('/quality-control/qc-check');
      return;
    }
    setSearchParams(tab === 'dashboard' ? {} : { tab });
  }

  return (
    <div className="qm-page">
      <nav className="qm-tabbar qm-tabbar-end" role="tablist" aria-label="Quality Control workspace">
        <button
          id="qc-workspace-tab-check"
          type="button"
          role="tab"
          aria-selected={activeWorkspace === 'qc-check'}
          aria-controls="quality-control-workspace"
          className={`qm-tab${activeWorkspace === 'qc-check' ? ' qm-tab-active' : ''}`}
          onClick={() => navigate('/quality-control/qc-check')}
        >
          QC Check
        </button>
        <button
          id="qc-workspace-tab-defects"
          type="button"
          role="tab"
          aria-selected={activeWorkspace === 'defect-tracking'}
          aria-controls="quality-control-workspace"
          className={`qm-tab${activeWorkspace === 'defect-tracking' ? ' qm-tab-active' : ''}`}
          onClick={() => navigate('/quality-control/defect-tracking')}
        >
          Defect Tracking
        </button>
      </nav>
      <div
        id="quality-control-workspace"
        role="tabpanel"
        aria-labelledby={activeWorkspace === 'qc-check' ? 'qc-workspace-tab-check' : 'qc-workspace-tab-defects'}
        tabIndex={0}
      >
      {/*
       * The page title and its description are deliberately NOT rendered here.
       * The drawer already names the screen ("Quality Control") and the tab bar
       * below names the module, so a second heading only pushed the data down the
       * screen. What remains is the one row of actions, pinned with the tabs.
       */}
      <div className="qm-sticky-head">
        {/*
          * ONE control on the left, and it says where you are.
          *
          * On the Overview it is the screen's own name — there is nothing to go
          * back to. Inside a sector it is a Back control that returns to the
          * Overview, so the sector screens are never a dead end now that the
          * sector tabs are gone.
          */}
        {activeTab === 'dashboard' ? (
          <span className="qm-head-title">
            <span aria-hidden="true">📊</span> Overview
          </span>
        ) : (
          <button type="button" className="qm-btn qm-btn-ghost qm-back-btn" onClick={() => goto('dashboard')}>
            <span aria-hidden="true">←</span> Back to Overview
          </button>
        )}
        {/*
          * The role chip ("Administrator", "QC Inspector"…) is NOT rendered here.
          * It repeated what the profile menu already says, and it sat in the action
          * bar where it read as a button. The header keeps only the two actions.
          */}
        <div className="qm-head-actions">
          {/*
            * ONE control, one form.
            *
            * Inline and End-Line used to be two buttons that opened two variants
            * of the same dialog. They are now one button: the form opens on the
            * sector being viewed and its headline switches between the two, so the
            * choice is made in one place instead of two.
            */}
          {access.canCreate && (
            <button type="button" className="qm-btn qm-btn-primary" onClick={() => setForm({ open: true, type: activeTab === 'endline' ? 'endline' : 'inline', row: null })}>
              + {activeTab === 'endline' ? 'New End-Line QC' : 'New Inspection'}
            </button>
          )}
        </div>
      </div>

      {notice && <Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      {loading && <LoadingState label="Loading quality records…" />}
      {error && !loading && <ErrorState message={error} />}

      {activeTab !== 'settings' && activeTab !== 'reports' && activeTab !== 'defects' && (
        <QualityFilters
          filters={filters}
          onChange={setFilters}
          onClear={() => setFilters(emptyFilters())}
          options={{
            buyers: [...new Set([...allRows.map((r) => r.buyer).filter(Boolean), ...masters.buyers.map((b) => b.name || b.buyerCode).filter(Boolean)])].sort(),
            styles: orderFilterOptions,
            pos: [...new Set([
              ...allRows.map((r) => r.poNo).filter(Boolean),
              ...(erp.rows('purchaseOrders') || []).map((p) => p.poNo).filter(Boolean),
            ])].sort(),
            lines: [...new Set([...allRows.map((r) => r.line).filter(Boolean), ...masters.lines])].sort(),
            inspectors: [...new Set([...allRows.map((r) => r.inspector).filter(Boolean), ...masters.inspectors])].sort(),
            departments: [...new Set([...allRows.map((r) => r.department).filter(Boolean), ...DEPARTMENTS])].sort(),
          }}
          showType={activeTab === 'dashboard' || activeTab === 'alerts'}
        />
      )}

      {activeTab === 'dashboard' && (
        <DashboardTab
          rows={rows}
          rework={rework}
          settings={settings}
          onOpenAlert={() => goto('alerts')}
          onOpenSector={goto}
          defects={defectLibrary}
        />
      )}
      {/*
        * INLINE AND END-LINE — ONE FORM, TWO INSPECTION POINTS.
        *
        * Both sectors now open the same module and the same form; the form's
        * headline switches between the two inspection points. The sector being
        * viewed decides which one it opens on, and `?tab=inline` /
        * `?tab=endline` still resolve to the same screen.
        */}
      {(activeTab === 'inline' || activeTab === 'endline') && (
        <InspectionModule
          title="Quality Inspection"
          subtitle="Inline checks on the sewing line and end-line checks as the garment leaves it — one form, switched by its title."
          type="mixed"
          rows={rows.filter((r) => r.type === 'inline' || r.type === 'endline')}
          search={search}
          onSearch={setSearch}
          access={access}
          initialType={activeTab === 'endline' ? 'endline' : 'inline'}
          onNew={() => setForm({ open: true, type: activeTab === 'endline' ? 'endline' : 'inline', row: null })}
          onEdit={(row) => setForm({ open: true, type: row.type === 'endline' ? 'endline' : 'inline', row: row.raw })}
          onDelete={(row) => requestDelete(inspectionCollectionOf(row), row, `inspection ${row.id}`)}
          onView={setDetail}
          onExport={() => quickExport('inspections', rows.filter((r) => r.type === 'inline' || r.type === 'endline'), filters)}
        />
      )}
      {activeTab === 'final' && (
        <InspectionModule
          title="Final Quality Inspection (AQL)"
          subtitle="AQL sampling inspection before shipment — critical, major and minor defects judged against the acceptance number."
          type="final"
          rows={rows.filter((r) => r.type === 'final')}
          search={search}
          onSearch={setSearch}
          access={access}
          onNew={() => setForm({ open: true, type: 'final', row: null })}
          onEdit={(row) => setForm({ open: true, type: 'final', row: row.raw })}
          onDelete={(row) => requestDelete(C.FINAL_INSPECTIONS, row, `inspection ${row.id}`)}
          onView={setDetail}
          onExport={() => quickExport('inspections', rows.filter((r) => r.type === 'final'), filters)}
          onCreateRework={(row) => createRework(row)}
        />
      )}
      {activeTab === 'defects' && (
        <DefectLibrary
          defects={defectLibrary}
          rows={allRows}
          access={access}
          onCreate={(values) => write(C.DEFECT_CATEGORIES, values)}
          onUpdate={(row, values) => write(C.DEFECT_CATEGORIES, values, { id: row.id })}
          onDelete={(row) => requestDelete(C.DEFECT_CATEGORIES, row, `defect ${row.code || row.name}`)}
        />
      )}
      {activeTab === 'rework' && (
        <ReworkModule
          jobs={rework}
          access={access}
          rows={allRows}
          onCreate={(values) => write(C.REWORK_JOBS, values)}
          onUpdate={(job, values) => write(C.REWORK_JOBS, values, { id: job.id })}
          onDelete={(job) => requestDelete(C.REWORK_JOBS, job, `rework ${job.rework_id || job.id}`)}
        />
      )}
      {activeTab === 'reports' && <ReportsTab rows={rows} filters={filters} rework={rework} access={access} />}
      {activeTab === 'alerts' && <AlertsTab rows={rows} rework={rework} settings={settings} access={access} />}
      {activeTab === 'settings' && (
        <SettingsTab settings={settings} access={access} erp={erp} onSaved={(msg) => setNotice(msg)} />
      )}

      {/*
        * ONE FORM — THE QC PRODUCT CHECK.
        *
        * Inline and End-Line checks are recorded with the SAME entry form the Daily
        * Production tab opens, so the colour cards, the five figures, the OK formula
        * and the defect rows are identical however the check is entered. The host
        * only supplies the open state; the form keeps its own. "Final QC" is a
        * different inspection (the AQL plan), so it keeps its own dialog.
        */}
      {form.type !== 'final' && (
        <HourlyTimesheet
          hostedAsDialog
          open={form.open}
          editingEntry={form.row}
          defectLibrary={defectLibrary}
          onClose={() => setForm({ open: false, type: form.type, row: null })}
          onEntrySaved={() => {
            setForm({ open: false, type: form.type, row: null });
            setNotice({ kind: 'success', text: 'QC check saved.' });
          }}
        />
      )}
      <FinalInspectionForm
        open={form.open && form.type === 'final'}
        editing={form.row}
        masters={masters}
        settings={settings}
        onClose={() => setForm({ open: false, type: form.type, row: null })}
        onSave={(record) => saveInspection('final', record)}
        canSave={form.row ? access.canEdit : access.canCreate}
      />

      <InspectionDetail
        row={detail}
        library={defectLibrary}
        rework={rework.filter((j) => (j.original_inspection_id || '') === String(detail?.id || ''))}
        onClose={() => setDetail(null)}
        onEdit={detail && detail.type !== 'final' ? () => { const row = detail; setDetail(null); setForm({ open: true, type: row.type, row: row.raw }); } : null}
        canEdit={access.canEdit}
        onCreateRework={detail && detail.type === 'final' ? () => { const row = detail; setDetail(null); createRework(row); } : null}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        danger
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm?.onConfirm?.()}
      />
      </div>
    </div>
  );

  /** Opens the rework form pre-filled from an inspection. */
  function createRework(row) {
    if (!access.canCreate) {
      setNotice({ kind: 'error', text: 'Your role cannot create a rework job.' });
      return;
    }
    const prefill = {
      rework_id: nextReworkId(reworkRows),
      original_inspection_id: String(row.id || ''),
      inspection_type: row.type,
      date: todayKey(),
      buyer: row.buyer,
      style: row.style,
      poNo: row.po,
      line: row.line,
      defect_type: row.raw?.defects?.[0]?.name || row.raw?.defect_type || 'Rework',
      department: row.department || 'Sewing',
      rework_qty: row.defective || row.rework || 1,
      status: REWORK_STATUSES[0],
    };
    goto('rework');
    setConfirm(null);
    setDetail(null);
    window.setTimeout(() => setForm({ open: false, type: form.type, row: null }), 0);
    // The rework form reads this prefill from a one-shot attribute rather than a
    // global, so a second click cannot inherit the first inspection.
    sessionStorage.setItem('qm-rework-prefill', JSON.stringify(prefill));
    window.dispatchEvent(new CustomEvent('qm-rework-prefill', { detail: prefill }));
    setNotice({ kind: 'info', text: 'Rework form opened for this inspection.' });
  }
}

/* ==========================================================================
 * Shared module shells
 * ========================================================================== */

function DashboardTab({ rows, rework, settings, onOpenAlert, onOpenSector, defects }) {
  const summary = useMemo(() => engine.summariseInspections(rows), [rows]);
  const analytics = useMemo(() => ({
    trend: engine.dailyQualityTrend(rows),
    lines: engine.lineComparison(rows),
    pareto: engine.defectPareto(rows),
    performance: engine.inspectionPerformance(rows),
    inspectors: engine.inspectorPerformance(rows),
  }), [rows]);
  const alerts = useMemo(
    () => engine.evaluateQualityAlerts({ rows, rework, thresholds: settings }),
    [rows, rework, settings],
  );
  const reworkSummary = useMemo(() => engine.summariseRework(rework), [rework]);
  return (
    <QualityDashboard
      summary={summary}
      analytics={analytics}
      alerts={alerts}
      rows={rows}
      rework={reworkSummary}
      onOpenAlert={onOpenAlert}
      onOpenSector={onOpenSector}
      defects={defects}
      reworkJobs={rework}
    />
  );
}

/**
 * Adds the three derived metrics a row carries, in the same rounded shape the
 * engine uses for its aggregates. Defect Rate counts defective PIECES, DHU
 * counts defect OCCURRENCES and FPY counts first-time passes — three different
 * questions over the same check, so they are computed from their own inputs.
 */
function withMetrics(row) {
  return {
    ...row,
    statusLabel: engine.inspectionStatus(row).label,
    statusTone: engine.inspectionStatus(row).tone,
    metrics: {
      defectRate: engine.defectRate(row.defective, row.checked),
      dhu: engine.dhu(row.defectOccurrences, row.checked),
      fpy: engine.firstPassYield(Math.max(0, row.checked - row.defective), row.checked),
    },
  };
}

/** A module shell: header, KPIs, the table and the create control. */
function InspectionModule({
  title, subtitle, type, rows, search, onSearch, access, onNew, onEdit, onDelete, onView, onExport, onCreateRework,
  initialType,
}) {
  // The merged Inline / End-Line module lists both kinds at once, so its columns
  // are the union of the two (`initialType` says which one is being viewed).
  const [viewType, setViewType] = useState(initialType || type);
  useEffect(() => { setViewType(initialType || type); }, [initialType, type]);
  const summary = useMemo(() => engine.summariseInspections(rows), [rows]);
  const columns = useMemo(() => typeColumns(type, onCreateRework, viewType), [type, onCreateRework, viewType]);

  return (
    <>
      <div className="qm-module-kpis">
        <KpiCard label="Inspected Qty" value={fmt(summary.checked)} unit="pcs" icon="🔎" tone="neutral" />
        <KpiCard label="Passed Qty" value={fmt(summary.passed)} unit="pcs" icon="✅" tone="good" />
        <KpiCard label="Defect Qty" value={fmt(summary.defective)} unit="pcs" icon="⛔" tone={goodLowTone(summary.defectRate)} hint={`${summary.defectRate}% defect rate`} />
        <KpiCard label="DHU" value={summary.dhu} icon="🔁" tone={goodLowTone(summary.dhu, { good: 4, warn: 8 })} hint={`${summary.occurrences} occurrence(s)`} />
        <KpiCard label="First Pass Yield" value={summary.fpy} unit="%" icon="🎯" tone={goodHighTone(summary.fpy)} />
        <KpiCard label="Rework / Reject" value={`${fmt(summary.rework)} / ${fmt(summary.rejected)}`} unit="pcs" icon="🛠️" tone={summary.rejected > 0 ? 'danger' : summary.rework > 0 ? 'warning' : 'good'} />
      </div>
      <Panel
        title={title}
        subtitle={subtitle}
        actions={access.canCreate && (
          <button type="button" className="qm-btn qm-btn-primary" onClick={onNew}>+ New Inspection</button>
        )}
      >
        <InspectionTable
          rows={rows}
          columns={columns}
          search={search}
          onSearchChange={onSearch}
          actions={{
            canView: true,
            canEdit: access.canEdit,
            canDelete: access.canDelete,
            onView,
            onEdit,
            onDelete,
            onHistory: (row) => onView?.(row),
          }}
          onBulkExport={onExport && ((selected) => quickExport('inspections', selected, {}))}
          emptyTitle="No inspections here"
          emptyMessage={`Nothing matches the current filters — widen the range, or record a new ${typeLabel(type)} inspection.`}
        />
      </Panel>
    </>
  );
}

/** The module-specific columns appended to the shared set. */
function typeColumns(type, onCreateRework, viewType = type) {
  const base = baseInspectionColumns();
  // The merged Inline / End-Line module: the operation column for an inline row,
  // the line output for an end-line row.
  if (type === 'mixed') {
    const index = base.findIndex((c) => c.key === 'operation');
    const merged = {
      key: 'operation',
      label: 'Process / Line Output',
      // An inline row can cover several processes. The cell shows the first two as
      // tags and folds the rest behind "+N more", which opens the full list — so
      // every row stays one line tall and the columns stay aligned.
      render: (row) => (row.type === 'endline'
        ? fmt(row.raw?.totalOutput)
        : <ProcessCell value={row.operation} title="Processes" />),
    };
    return viewType === 'endline'
      ? [...base.slice(0, index), { ...merged, label: 'Line Output', align: 'right' }, ...base.slice(index + 1)]
      : [...base.slice(0, index), merged, ...base.slice(index + 1)];
  }
  if (type === 'final') {
    const index = base.findIndex((c) => c.key === 'operation');
    const aqlColumns = [
      { key: 'aql', label: 'AQL', render: (row) => row.raw?.aql || '—' },
      { key: 'critical', label: 'Critical', align: 'right', render: (row) => row.criticalDefects || 0, sortValue: (row) => row.criticalDefects },
      { key: 'major', label: 'Major', align: 'right', render: (row) => row.raw?.majorDefects ?? 0 },
      { key: 'minor', label: 'Minor', align: 'right', render: (row) => row.raw?.minorDefects ?? 0 },
      { key: 'accept', label: 'Accept / Reject', align: 'right', render: (row) => `${row.raw?.acceptNumber ?? '—'} / ${row.raw?.rejectNumber ?? '—'}` },
    ];
    return [...base.slice(0, index), ...aqlColumns, ...base.slice(index)];
  }
  if (type === 'endline') {
    return base.map((c) => (c.key === 'operation' ? { key: 'output', label: 'Line Output', align: 'right', render: (row) => fmt(row.raw?.totalOutput) } : c));
  }
  void onCreateRework;
  return base;
}

/* ==========================================================================
 * Defect library
 * ========================================================================== */

function DefectLibrary({ defects, rows, access, onCreate, onUpdate, onDelete }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);

  const usage = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => (row.defects || []).forEach((d) => {
      map.set(d.name, (map.get(d.name) || 0) + (Number(d.qty) || 0));
    }));
    return map;
  }, [rows]);

  const filtered = defects.filter((d) => {
    if (category && d.category !== category) return false;
    if (!query.trim()) return true;
    return `${d.code} ${d.name} ${d.category}`.toLowerCase().includes(query.trim().toLowerCase());
  });

  const bySeverity = (severity) => defects.filter((d) => d.severity === severity).length;

  return (
    <>
      <div className="qm-module-kpis">
        <KpiCard label="Library Size" value={defects.length} icon="📚" tone="neutral" hint="Defects defined" />
        <KpiCard label="Critical Defects" value={bySeverity('Critical')} icon="🔴" tone="danger" hint="Fails the lot" />
        <KpiCard label="Major Defects" value={bySeverity('Major')} icon="🟠" tone="warning" hint="Rework required" />
        <KpiCard label="Minor Defects" value={bySeverity('Minor')} icon="🟢" tone="good" hint="Cosmetic / trimmable" />
      </div>
      <section className="qm-category-strip">
        {DEFECT_CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            className={`qm-category-card${category === cat.key ? ' qm-category-active' : ''}`}
            onClick={() => setCategory(category === cat.key ? '' : cat.key)}
          >
            <span aria-hidden="true">{cat.icon}</span>
            <strong>{cat.label}</strong>
            <span className="qm-category-count">{defects.filter((d) => d.category === cat.key).length}</span>
          </button>
        ))}
      </section>
      <Panel
        title="Central Defect Library"
        subtitle="One catalogue every inspection selects from — with severity, a reference image and the corrective action."
        actions={access.canCreate && (
          <button type="button" className="qm-btn qm-btn-primary" onClick={() => { setEditing(null); setOpen(true); }}>+ Add Defect</button>
        )}
      >
        <div className="qm-inline-toolbar">
          <input className="qm-input qm-search-input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search code, name or category…" />
          <span className="qm-sub">{filtered.length} of {defects.length} defect(s)</span>
        </div>
        {filtered.length === 0 ? (
          <EmptyState icon="🐞" title="No defects match" message="Clear the search or the category filter to see the whole library." />
        ) : (
          <div className="qm-table-scroll">
            <table className="qm-table">
              <thead>
                <tr>
                  <th>Defect Code</th><th>Defect Name</th><th>Category</th><th>Severity</th>
                  <th>Description</th><th>Corrective Action</th><th>Reference</th>
                  <th className="right">Occurrences</th><th className="qm-th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((defect) => (
                  <tr key={defect.id}>
                    <td className="qm-mono qm-strong">{defect.code || '—'}</td>
                    <td className="qm-strong">{defect.name}</td>
                    <td><span className="qm-sub-tag">{defectCategoryOf(defect.category)?.label || defect.category}</span></td>
                    <td><StatusPill label={defect.severity} tone={defect.severity === 'Critical' ? 'danger' : defect.severity === 'Minor' ? 'good' : 'warning'} dot /></td>
                    <td className="qm-cell-wrap">{defect.description || '—'}</td>
                    <td className="qm-cell-wrap">{defect.corrective || '—'}</td>
                    <td>
                      {defect.referenceImage
                        ? <a href={defect.referenceImage} target="_blank" rel="noreferrer" className="qm-link">View image</a>
                        : <span className="qm-sub">—</span>}
                    </td>
                    <td className="right qm-mono">{usage.get(defect.name) || 0}</td>
                    <td className="qm-td-actions">
                      {access.canEdit && <button type="button" className="qm-icon-btn" title="Edit" onClick={() => { setEditing(defect); setOpen(true); }}>✏️</button>}
                      {access.canDelete && <button type="button" className="qm-icon-btn qm-icon-danger" title="Delete" onClick={() => onDelete(defect)}>🗑</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <DefectForm
        open={open}
        defect={editing}
        onClose={() => setOpen(false)}
        onSave={(values) => {
          if (editing) onUpdate(editing, values);
          else onCreate(values);
          setOpen(false);
        }}
      />
    </>
  );
}

function DefectForm({ open, defect, onClose, onSave }) {
  const blank = { code: '', name: '', category: 'stitching', severity: 'Major', description: '', corrective: '', referenceImage: '', active: true };
  const [values, setValues] = useState(blank);
  useEffect(() => {
    if (!open) return;
    setValues(defect ? { ...blank, ...defect } : blank);
  }, [open, defect]);
  const set = (patch) => setValues((prev) => ({ ...prev, ...patch }));
  return (
    <Modal
      open={open}
      title={defect ? 'Edit defect' : 'Add a defect to the library'}
      subtitle="Every inspection selects from this library, so the description and the corrective action are written once."
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="qm-btn qm-btn-outline" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="qm-btn qm-btn-primary"
            onClick={() => onSave({ ...values, code: values.code || defectCode(defectCategoryOf(values.category)?.prefix, values.name) })}
            disabled={!values.name.trim()}
          >
            {defect ? 'Save changes' : 'Add defect'}
          </button>
        </>
      )}
    >
      <div className="qm-form-grid">
        <Field label="Defect Name" required>
          <TextInput value={values.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Open Seam" />
        </Field>
        <Field label="Defect Code" hint="Generated from the category — edit if your buyer uses its own code.">
          <TextInput value={values.code} onChange={(e) => set({ code: e.target.value.toUpperCase() })} placeholder="ST-OS" />
        </Field>
        <Field label="Category">
          <NativeSelect value={values.category} options={DEFECT_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} onChange={(e) => set({ category: e.target.value })} />
        </Field>
        <Field label="Severity">
          <NativeSelect value={values.severity} options={['Critical', 'Major', 'Minor']} onChange={(e) => set({ severity: e.target.value })} />
        </Field>
        <Field label="Reference Image URL" span={2} hint="A hosted image of the defect — shown beside the description.">
          <TextInput value={values.referenceImage} onChange={(e) => set({ referenceImage: e.target.value })} placeholder="https://…" />
        </Field>
        <Field label="Description" span={2}>
          <TextArea value={values.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label="Corrective Action" span={2}>
          <TextArea value={values.corrective} onChange={(e) => set({ corrective: e.target.value })} placeholder="What the operator / mechanic should do to fix it." />
        </Field>
      </div>
    </Modal>
  );
}

/* ==========================================================================
 * Rework
 * ========================================================================== */

function ReworkModule({ jobs, access, rows, onCreate, onUpdate, onDelete }) {
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const summary = summariseRework(jobs);

  // A prefill handed over from an inspection detail opens the form once.
  useEffect(() => {
    const handler = (event) => {
      setEditing(event.detail);
      setOpen(true);
      sessionStorage.removeItem('qm-rework-prefill');
    };
    window.addEventListener('qm-rework-prefill', handler);
    return () => window.removeEventListener('qm-rework-prefill', handler);
  }, []);

  const filtered = jobs.filter((job) => !status || reworkStatusOf(job) === status);

  return (
    <>
      <div className="qm-module-kpis">
        <KpiCard label="Rework Qty" value={fmt(summary.qty)} unit="pcs" icon="🛠️" tone="warning" hint={`${summary.jobs} job(s)`} />
        <KpiCard label="Re-inspected" value={fmt(summary.inspected)} unit="pcs" icon="🔎" tone="neutral" hint={`${summary.completionRate}% complete`} />
        <KpiCard label="Passed After Rework" value={fmt(summary.passed)} unit="pcs" icon="✅" tone="good" hint={`${summary.passRate}% pass rate`} />
        <KpiCard label="Still Pending" value={fmt(summary.pending)} unit="pcs" icon="⏳" tone={summary.pending > 0 ? 'danger' : 'good'} hint={`${summary.open} open job(s)`} />
      </div>
      <Panel
        title="Rework Management"
        subtitle="Every repair job against its inspection — the rework quantity, what came back, what passed and what is still pending."
        actions={(
          <div className="qm-panel-action-row">
            <NativeSelect value={status} options={[{ value: '', label: 'All statuses' }, ...REWORK_STATUSES]} onChange={(e) => setStatus(e.target.value)} />
            {access.canCreate && <button type="button" className="qm-btn qm-btn-primary" onClick={() => { setEditing(null); setOpen(true); }}>+ New Rework Job</button>}
          </div>
        )}
      >
        {filtered.length === 0 ? (
          <EmptyState icon="🛠️" title="No rework jobs" message="Create a job from a final inspection, or add one by hand." />
        ) : (
          <div className="qm-table-scroll">
            <table className="qm-table">
              <thead>
                <tr>
                  <th>Rework ID</th><th>Inspection</th><th>Date</th><th>Style / PO</th><th>Defect Type</th>
                  <th>Department</th><th>Operator</th>
                  <th className="right">Rework</th><th className="right">Re-inspected</th><th className="right">Passed</th><th className="right">Pending</th>
                  <th>Progress</th><th>Status</th><th className="qm-th-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((job) => {
                  const figures = reworkFigures(job);
                  const label = reworkStatusOf(job);
                  return (
                    <tr key={job.id}>
                      <td className="qm-mono qm-strong">{job.rework_id || job.id}</td>
                      <td className="qm-mono">{String(job.original_inspection_id || '—').slice(-10)}</td>
                      <td className="qm-mono qm-nowrap">{job.date || '—'}</td>
                      <td>{job.style || '—'}<div className="qm-sub">{job.poNo}</div></td>
                      <td>{job.defect_type || '—'}</td>
                      <td>{job.department || '—'}</td>
                      <td>{job.operator || '—'}</td>
                      <td className="right qm-mono">{figures.qty}</td>
                      <td className="right qm-mono">{figures.inspected}</td>
                      <td className="right qm-mono">{figures.passed}</td>
                      <td className="right qm-mono">{figures.pending}</td>
                      <td className="qm-progress-cell">
                        <div className="qm-progress"><div style={{ width: `${figures.progress}%` }} /></div>
                        <span>{figures.progress}%</span>
                      </td>
                      <td><StatusPill label={label} tone={label === 'Completed' ? 'success' : label === 'Rejected' ? 'danger' : label === 'In Progress' ? 'info' : 'warning'} dot /></td>
                      <td className="qm-td-actions">
                        {access.canEdit && <button type="button" className="qm-icon-btn" title="Edit" onClick={() => { setEditing(job); setOpen(true); }}>✏️</button>}
                        {access.canDelete && <button type="button" className="qm-icon-btn qm-icon-danger" title="Delete" onClick={() => onDelete(job)}>🗑</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <ReworkForm
        open={open}
        job={editing}
        jobs={jobs}
        rows={rows}
        onClose={() => setOpen(false)}
        onSave={(values) => {
          if (editing?.id) onUpdate(editing, values);
          else onCreate(values);
          setOpen(false);
        }}
      />
    </>
  );
}

function ReworkForm({ open, job, jobs, rows, onClose, onSave }) {
  const blank = {
    rework_id: '', original_inspection_id: '', inspection_type: 'inline', date: todayKey(),
    buyer: '', style: '', poNo: '', line: '', defect_type: '', department: 'Sewing', operator: '',
    rework_qty: '', reinspected_qty: 0, passed_qty: 0, status: 'Pending', remarks: '',
  };
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    if (job?.id) setValues({ ...blank, ...job });
    else setValues({ ...blank, ...(job || {}), rework_id: job?.rework_id || nextReworkId(jobs) });
    setErrors({});
  }, [open, job, jobs]);

  const set = (patch) => setValues((prev) => ({ ...prev, ...patch }));
  const figures = reworkFigures(values);
  const inspectionOptions = rows.map((r) => ({
    value: String(r.id),
    label: `${r.date} · ${typeLabel(r.type)} · ${r.po || r.style || '—'}`,
    hint: `${r.line} · ${r.defective} defective`,
  }));

  function submit() {
    const next = {};
    if (!String(values.rework_id || '').trim()) next.rework_id = 'A rework ID is required.';
    if (!String(values.original_inspection_id || '').trim()) next.original_inspection_id = 'The original inspection is required.';
    if (!String(values.defect_type || '').trim()) next.defect_type = 'The defect type is required.';
    if (!(Number(values.rework_qty) > 0)) next.rework_qty = 'The rework quantity must be greater than zero.';
    if (Number(values.reinspected_qty) > Number(values.rework_qty)) next.reinspected_qty = 'Cannot exceed the rework quantity.';
    if (Number(values.passed_qty) > Number(values.reinspected_qty)) next.passed_qty = 'Cannot exceed what was re-inspected.';
    if (Object.keys(next).length > 0) { setErrors(next); return; }
    onSave({ ...values, date: values.date || todayKey() });
  }

  return (
    <Modal
      open={open}
      wide
      title={job?.id ? 'Edit rework job' : 'New rework job'}
      subtitle="Link the repair to the inspection that raised it, then record what came back and what passed."
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="qm-btn qm-btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="qm-btn qm-btn-primary" onClick={submit}>Save rework job</button>
        </>
      )}
    >
      <div className="qm-form-grid">
        <Field label="Rework ID" required error={errors.rework_id}>
          <TextInput value={values.rework_id} onChange={(e) => set({ rework_id: e.target.value })} />
        </Field>
        <Field label="Original Inspection" required error={errors.original_inspection_id}>
          <SearchSelect
            value={values.original_inspection_id}
            options={inspectionOptions.filter((o) => o.value !== String(values.original_inspection_id))}
            onChange={(v) => {
              const row = rows.find((r) => String(r.id) === String(v));
              set({
                original_inspection_id: v,
                inspection_type: row?.type || values.inspection_type,
                buyer: row?.buyer || values.buyer,
                style: row?.style || values.style,
                poNo: row?.po || values.poNo,
                line: row?.line || values.line,
                defect_type: row?.raw?.defects?.[0]?.name || row?.raw?.defect_type || values.defect_type,
                rework_qty: row?.defective || values.rework_qty,
              });
            }}
            placeholder="Choose the inspection…"
          />
        </Field>
        <Field label="Date">
          <TextInput type="date" value={values.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <Field label="Defect Type" required error={errors.defect_type}>
          <TextInput value={values.defect_type} onChange={(e) => set({ defect_type: e.target.value })} />
        </Field>
        <Field label="Assigned Department">
          <NativeSelect value={values.department} options={DEPARTMENTS} onChange={(e) => set({ department: e.target.value })} />
        </Field>
        <Field label="Responsible Operator">
          <TextInput value={values.operator} onChange={(e) => set({ operator: e.target.value })} placeholder="Operator name or ID" />
        </Field>
        <Field label="Rework Quantity" required error={errors.rework_qty}>
          <NumberInput value={values.rework_qty} onChange={(e) => set({ rework_qty: e.target.value })} />
        </Field>
        <Field label="Re-inspected Quantity" error={errors.reinspected_qty}>
          <NumberInput value={values.reinspected_qty} onChange={(e) => set({ reinspected_qty: e.target.value })} />
        </Field>
        <Field label="Rework Pass Quantity" error={errors.passed_qty}>
          <NumberInput value={values.passed_qty} onChange={(e) => set({ passed_qty: e.target.value })} />
        </Field>
        <Field label="Status">
          <NativeSelect value={values.status} options={REWORK_STATUSES} onChange={(e) => set({ status: e.target.value })} />
        </Field>
        <Field label="Remarks" span={2}>
          <TextArea value={values.remarks} onChange={(e) => set({ remarks: e.target.value })} />
        </Field>
      </div>
      <div className="qm-live-readout">
        <div><span>Pending</span><strong>{figures.pending}</strong></div>
        <div><span>Progress</span><strong>{figures.progress}%</strong></div>
        <div><span>Pass after rework</span><strong>{figures.passed}</strong></div>
        <div><span>Rework pass rate</span><Rate value={figures.passRate} tone={goodHighTone(figures.passRate)} /></div>
      </div>
    </Modal>
  );
}

/* ==========================================================================
 * Reports
 * ========================================================================== */

function ReportsTab({ rows, filters, rework, access }) {
  const [selected, setSelected] = useState('daily');
  // The email preview dialog, opened from the export row beside Excel / CSV / PDF.
  const [emailOpen, setEmailOpen] = useState(false);
  const report = useMemo(() => buildReport(selected, { rows, rework }), [selected, rows, rework]);

  function exportAs(kind) {
    if (!access.canExport) return;
    if (kind === 'excel') downloadQualityExcel(report, filters);
    if (kind === 'csv') downloadQualityCsv(report, filters);
    if (kind === 'pdf') downloadQualityPdf(report, filters);
  }

  return (
    <div className="qm-reports">
      <aside className="qm-report-list" aria-label="Quality reports">
        {QUALITY_REPORTS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`qm-report-item${selected === item.key ? ' qm-report-item-active' : ''}`}
            onClick={() => setSelected(item.key)}
          >
            <span className="qm-report-icon" aria-hidden="true">{item.icon}</span>
            <span>
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </span>
          </button>
        ))}
      </aside>

      <Panel
        title={report.label}
        subtitle={report.description}
        className="qm-report-body"
        actions={(
          <div className="qm-export-row">
            {/* Email is a dispatch action, not an export: it opens the preview first and
                sends from there, through the app's one mail pipeline. */}
            <button
              type="button"
              className="qm-btn qm-btn-outline"
              onClick={() => setEmailOpen(true)}
              disabled={!access.canExport}
            >
              ✉️ Send Email
            </button>
            <button type="button" className="qm-btn qm-btn-outline" onClick={() => exportAs('excel')} disabled={!access.canExport}>⬇ Excel</button>
            <button type="button" className="qm-btn qm-btn-outline" onClick={() => exportAs('csv')} disabled={!access.canExport}>⬇ CSV</button>
            <button type="button" className="qm-btn qm-btn-primary" onClick={() => exportAs('pdf')} disabled={!access.canExport}>🖨 PDF</button>
          </div>
        )}
      >
        {!access.canExport && <Notice kind="info">Your role can read this report but not export it.</Notice>}
        <div className="qm-report-kpis">
          <div><span>Inspected</span><strong>{fmt(report.summary.checked)}</strong></div>
          <div><span>Defect Rate</span><Rate value={report.summary.defectRate} tone={goodLowTone(report.summary.defectRate)} /></div>
          <div><span>DHU</span><strong>{report.summary.dhu}</strong></div>
          <div><span>FPY</span><Rate value={report.summary.fpy} tone={goodHighTone(report.summary.fpy)} /></div>
          <div><span>Rework</span><strong>{fmt(report.summary.rework)}</strong></div>
        </div>
        <ReportTable table={report.group} empty="No data for this report in the current range." />
      </Panel>

      {emailOpen && (
        <EmailReportModal
          qualityRows={rows}
          factoryName={QUALITY_FACTORY_NAME}
          onClose={() => setEmailOpen(false)}
        />
      )}
    </div>
  );
}

// The company name on the emailed report, matching the header and the printed sheets.
const QUALITY_FACTORY_NAME = 'ART BOUTIQUE SRL';

function ReportTable({ table, empty }) {
  if (!table?.rows?.length) return <EmptyState icon="📄" title="Nothing to report" message={empty} />;
  return (
    <div className="qm-table-scroll">
      <table className="qm-table">
        <thead>
          <tr>{table.columns.map((c) => <th key={c.key} className={c.align === 'right' ? 'right' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={row.key ?? row.name ?? row.id ?? index}>
              {table.columns.map((c) => (
                <td key={c.key} className={c.align === 'right' ? 'right qm-mono' : ''}>
                  {row[c.key] === undefined || row[c.key] === null || row[c.key] === '' ? '—' : String(row[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ==========================================================================
 * Alerts
 * ========================================================================== */

function AlertsTab({ rows, rework, settings, access }) {
  const { evaluateQualityAlerts } = engine;
  const alerts = evaluateQualityAlerts({ rows, rework, thresholds: settings });

  if (!access.canSeeAlerts) {
    return <EmptyState icon="🔔" title="Alerts are for supervisors and managers" message="Your role can record inspections. Quality alerts are shown to the QC supervisor and manager roles." />;
  }

  const grouped = {
    critical: alerts.filter((a) => a.severity === 'critical'),
    warning: alerts.filter((a) => a.severity === 'warning'),
  };

  return (
    <Panel
      title="Smart Quality Alerts"
      subtitle={`Judged against the configured thresholds: defect rate above ${settings.defectRateLimit}%, DHU above ${settings.dhuLimit}, FPY below ${settings.fpyFloor}%, rework open ${settings.reworkOverdueDays}+ days, ${settings.repeatedDefectCount}+ repeats.`}
    >
      {alerts.length === 0 ? (
        <EmptyState icon="✅" title="No quality alerts" message="Every line and every rework job is within the configured thresholds." />
      ) : (
        <div className="qm-alert-groups">
          {['critical', 'warning'].map((severity) => (
            grouped[severity].length > 0 && (
              <div key={severity} className="qm-alert-group">
                <h3 className={`qm-alert-group-title qm-${severity}-text`}>
                  {severity === 'critical' ? '🔴 Critical' : '🟠 Warning'} · {grouped[severity].length}
                </h3>
                <ul className="qm-alert-list">
                  {grouped[severity].map((alert) => (
                    <li key={alert.fingerprint} className={`qm-alert-card qm-alert-${severity}`}>
                      <strong>{alert.title}</strong>
                      <p>{alert.message}</p>
                      <span className="qm-sub">{alert.meta?.line || alert.meta?.operation || alert.meta?.po || ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          ))}
        </div>
      )}
    </Panel>
  );
}

/* ==========================================================================
 * Settings
 * ========================================================================== */

function SettingsTab({ settings, access, erp, onSaved }) {
  const [values, setValues] = useState(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setValues(settings); }, [settings]);
  const set = (patch) => setValues((prev) => ({ ...prev, ...patch }));
  const dirty = JSON.stringify(values) !== JSON.stringify(settings);

  async function save() {
    setBusy(true);
    const existing = (erp.rows('qualitySettings') || []).find((s) => s.id === QUALITY_SETTINGS_ID)
      || (erp.rows('qualitySettings') || [])[0];
    const result = await erp.save(
      C.QUALITY_SETTINGS,
      { ...values, name: values.name || QUALITY_SETTINGS_DEFAULTS.name },
      { id: existing?.id, module: MODULE.QUALITY, categorize: true },
    );
    setBusy(false);
    onSaved(result.ok
      ? { kind: 'success', text: 'Quality settings saved — the alerts now judge against these thresholds.' }
      : { kind: 'error', text: result.error });
  }

  return (
    <div className="qm-settings">
      <Panel
        title="Quality Settings"
        subtitle="The thresholds every alert and every default AQL plan is judged against. Administrator only."
        actions={access.canConfigure && (
          <button type="button" className="qm-btn qm-btn-primary" onClick={save} disabled={busy || !dirty}>
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        )}
      >
        {!access.canConfigure && (
          <Notice kind="info">Only an Administrator can change the quality configuration. Your role may still record inspections and read the reports.</Notice>
        )}
        <fieldset className="qm-fieldset" disabled={!access.canConfigure}>
          <legend>Alert thresholds</legend>
          <div className="qm-form-grid">
            <Field label="Profile Name">
              <TextInput value={values.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Defect Rate Alert Limit (%)" hint="A line-day above this raises an alert.">
              <NumberInput value={values.defectRateLimit} onChange={(e) => set({ defectRateLimit: e.target.value })} />
            </Field>
            <Field label="DHU Alert Limit" hint="Defects per hundred units above this raise an alert.">
              <NumberInput value={values.dhuLimit} onChange={(e) => set({ dhuLimit: e.target.value })} />
            </Field>
            <Field label="First Pass Yield Floor (%)" hint="A line below this is reported as declining.">
              <NumberInput value={values.fpyFloor} onChange={(e) => set({ fpyFloor: e.target.value })} />
            </Field>
            <Field label="Rework Overdue After (days)">
              <NumberInput value={values.reworkOverdueDays} onChange={(e) => set({ reworkOverdueDays: e.target.value })} />
            </Field>
            <Field label="Repeated Defect Threshold" hint="The same defect at the same operation this many times alerts.">
              <NumberInput value={values.repeatedDefectCount} onChange={(e) => set({ repeatedDefectCount: e.target.value })} />
            </Field>
            <Field label="Critical Defect Alert At">
              <NumberInput value={values.criticalDefectLimit} onChange={(e) => set({ criticalDefectLimit: e.target.value })} />
            </Field>
          </div>
        </fieldset>
        <fieldset className="qm-fieldset" disabled={!access.canConfigure}>
          <legend>Default AQL plan</legend>
          <div className="qm-form-grid">
            <Field label="Default AQL Level">
              <NativeSelect value={values.defaultAql} options={['0.65', '1.0', '1.5', '2.5', '4.0', '6.5']} onChange={(e) => set({ defaultAql: e.target.value })} />
            </Field>
            <Field label="Default Inspection Level">
              <NativeSelect value={values.defaultInspectionLevel} options={['I', 'II', 'III']} onChange={(e) => set({ defaultInspectionLevel: e.target.value })} />
            </Field>
          </div>
        </fieldset>
      </Panel>

      <Panel title="Role permissions" subtitle="What each quality role can do in this module. The data permissions come from the ERP role matrix; a role can never be given more than the ERP allows.">
        <div className="qm-table-scroll">
          <table className="qm-table">
            <thead>
              <tr><th>Role</th><th>Create inspection</th><th>Review / verify</th><th>Approve &amp; reports</th><th>Configure</th></tr>
            </thead>
            <tbody>
              {[
                ['QC Inspector', '✓', '—', 'Read reports', '—'],
                ['QC Supervisor', '✓', '✓', 'Read reports', '—'],
                ['QC Manager', '✓', '✓', '✓', '✓'],
                ['Production Manager', '✓', '✓', '✓', '—'],
                ['Factory Manager', '—', '✓', '✓', '—'],
                ['Administrator', '✓', '✓', '✓', '✓'],
              ].map(([role, create, review, approve, configure]) => (
                <tr key={role}>
                  <td className="qm-strong">{role}</td>
                  <td>{create}</td><td>{review}</td><td>{approve}</td><td>{configure}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

/* ==========================================================================
 * Helpers
 * ========================================================================== */

/** A one-shot export of an arbitrary inspection set, shaped like a report. */
function quickExport(kind, rows, filters) {
  const report = buildReport('daily', { rows });
  if (kind === 'inspections') {
    downloadQualityExcel({ ...report, label: 'Quality Inspections', group: report.detail, detail: null }, filters);
  }
}

/** The legacy `quality-control` row as a normalised inspection. */
