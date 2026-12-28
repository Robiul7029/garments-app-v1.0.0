import { useMemo, useState } from 'react';
import { useErpData } from '../../../context/ErpDataContext';
import { usePermissions } from '../../../context/PermissionContext';
import { MODULE, ACTION } from '../../../config/erpRoles';
import { formatNumber } from '../../../components/erp/Charts';
import { ErrorState, LoadingState, Notice, StatusBadge } from '../../../components/erp/Primitives';
import { useCuttingProduction } from '../../../hooks/useCuttingProduction';
import {
  CUTTING_PROCESSES,
  blankCuttingReport,
  blankPlanRow,
  blankProcessRow,
  buildCuttingOrderOptions,
  dateReportId,
  fromCuttingRecord,
  openingBalanceFor,
  processName,
  quantity,
  readySummary,
  refreshProcessRow,
  savedEntries,
  toCuttingRecord,
  validateCuttingReport,
  withLegacyCuttingEntries,
} from '../../../config/cuttingManagement';
import './CuttingManagement.css';

function localDate(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function tomorrow(date) {
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  return localDate(next);
}

function orderLabel(order) {
  return `${order.style || 'No Style'}${order.orderNo ? ` — ${order.orderNo}` : ''}${order.poNo && order.poNo !== order.orderNo ? ` · ${order.poNo}` : ''}`;
}

export default function CuttingEntry() {
  const erp = useErpData();
  const permissions = usePermissions();
  const {
    legacyOrders, orders, purchaseOrders, poLines, styles, colors, buyers, dailyReports, entries,
    loading, error,
  } = useCuttingProduction();
  const canCreate = permissions.can(MODULE.PRODUCTION_CUTTING, ACTION.CREATE);
  const canEdit = permissions.can(MODULE.PRODUCTION_CUTTING, ACTION.EDIT);
  const canOverride = permissions.can(MODULE.PRODUCTION_CUTTING, ACTION.APPROVE);
  const [form, setForm] = useState(() => blankCuttingReport(localDate(), permissions.actorName));
  const [editingId, setEditingId] = useState('');
  const [errors, setErrors] = useState([]);
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);

  const orderOptions = useMemo(() => buildCuttingOrderOptions({
    orders, legacyOrders, purchaseOrders, poLines, styles, buyers, colors,
  }), [orders, legacyOrders, purchaseOrders, poLines, styles, buyers, colors]);
  const ordersByKey = useMemo(() => new Map(orderOptions.map((order) => [order.key, order])), [orderOptions]);
  const history = useMemo(
    () => savedEntries(
      withLegacyCuttingEntries(dailyReports, entries),
      editingId || form.revisionOf,
    ),
    [dailyReports, entries, editingId, form.revisionOf],
  );
  const readyRows = useMemo(
    () => readySummary(withLegacyCuttingEntries(dailyReports, entries)),
    [dailyReports, entries],
  );
  const editingReport = dailyReports.find((report) => report.id === editingId);
  const readOnly = editingReport?.status === 'Approved';

  function applyResultRows(rows) {
    let earlierRows = [];
    const refreshed = rows.map((row) => {
      const option = ordersByKey.get(row.orderOptionKey);
      const calculated = refreshProcessRow(row, history, earlierRows, option);
      if (calculated.orderNo && calculated.batchId && quantity(calculated.completedQty) > 0) {
        earlierRows = [...earlierRows, {
          ...calculated,
          process: processName(calculated.process),
          completedQty: quantity(calculated.completedQty),
        }];
      }
      return calculated;
    });
    setForm((current) => ({ ...current, results: refreshed }));
    setErrors([]);
  }

  function setHeader(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function setResult(index, patch) {
    const next = form.results.map((row, rowIndex) => (
      rowIndex === index ? { ...row, ...patch } : row
    ));
    applyResultRows(next);
  }

  function setResultOrder(index, key) {
    const order = ordersByKey.get(key);
    const next = form.results.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      const firstColor = order?.colors?.length === 1 ? order.colors[0] : null;
      return {
        ...row,
        orderOptionKey: key,
        orderId: order?.orderId || '',
        poId: order?.poId || '',
        orderNo: order?.orderNo || '',
        poNo: order?.poNo || '',
        buyerId: order?.buyerId || '',
        buyer: order?.buyer || '',
        styleId: order?.styleId || '',
        style: order?.style || '',
        model: order?.model || '',
        totalOrderQty: order?.orderQty || 0,
        shipmentDate: order?.shipmentDate || '',
        colorId: firstColor?.id || '',
        color: firstColor?.name || '',
      };
    });
    applyResultRows(next);
  }

  function setResultColor(index, colorName) {
    const row = form.results[index];
    const order = ordersByKey.get(row.orderOptionKey);
    const color = order?.colors?.find((item) => item.name === colorName);
    setResult(index, { color: colorName, colorId: color?.id || '' });
  }

  function addResult() {
    applyResultRows([...form.results, blankProcessRow()]);
  }

  function removeResult(index) {
    const remaining = form.results.filter((_, rowIndex) => rowIndex !== index);
    applyResultRows(remaining.length ? remaining : [blankProcessRow()]);
  }

  function setPlan(index, patch) {
    const plan = form.plan.map((row, rowIndex) => (
      rowIndex === index ? { ...row, ...patch } : row
    ));
    setForm((current) => ({ ...current, plan }));
  }

  function setPlanOrder(index, key) {
    const order = ordersByKey.get(key);
    const plan = form.plan.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      return {
        ...row,
        orderOptionKey: key,
        orderId: order?.orderId || '',
        poId: order?.poId || '',
        orderNo: order?.orderNo || '',
        poNo: order?.poNo || '',
        buyerId: order?.buyerId || '',
        buyer: order?.buyer || '',
        styleId: order?.styleId || '',
        style: order?.style || '',
        model: order?.model || '',
        totalOrderQty: order?.orderQty || 0,
        colorId: '',
        color: '',
        targetQty: '',
      };
    });
    setForm((current) => ({ ...current, plan }));
  }

  function setPlanColor(index, colorName) {
    const row = form.plan[index];
    const order = ordersByKey.get(row.orderOptionKey);
    const color = order?.colors?.find((item) => item.name === colorName);
    const savedCut = history
      .filter((entry) => entry.process === 'CUT'
        && (entry.orderId || entry.orderNo) === (row.orderId || row.orderNo)
        && (entry.colorId || entry.color) === (color?.id || colorName))
      .reduce((sum, entry) => sum + quantity(entry.completedQty), 0);
    const currentCut = form.results
      .filter((entry) => processName(entry.process) === 'CUT'
        && (entry.orderId || entry.orderNo) === (row.orderId || row.orderNo)
        && (entry.colorId || entry.color) === (color?.id || colorName))
      .reduce((sum, entry) => sum + quantity(entry.completedQty), 0);
    const priorCut = savedCut + currentCut;
    const orderQty = quantity(order?.colorQuantities?.[String(color?.id || colorName).toLowerCase()])
      || quantity(order?.orderQty);
    setPlan(index, {
      color: colorName,
      colorId: color?.id || '',
      totalOrderQty: orderQty,
      previousCutQty: priorCut,
      remainingOrderQty: Math.max(0, orderQty - priorCut),
    });
  }

  function addPlan() {
    setForm((current) => ({ ...current, plan: [...current.plan, blankPlanRow()] }));
  }

  function removePlan(index) {
    setForm((current) => {
      const plan = current.plan.filter((_, rowIndex) => rowIndex !== index);
      return { ...current, plan: plan.length ? plan : [blankPlanRow()] };
    });
  }

  function editReport(report) {
    if (report.status === 'Approved' || !canEdit) return;
    setForm(fromCuttingRecord(report));
    setEditingId(report.id);
    setErrors([]);
    setNotice(null);
    document.getElementById('cutting-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function startRevision(report) {
    if (!canOverride || report.status !== 'Approved') return;
    setForm({
      ...fromCuttingRecord(report),
      status: 'Draft',
      approvalStatus: 'Pending',
      submittedBy: '',
      submittedAt: '',
      approvedBy: '',
      approvedAt: '',
      rejectionReason: '',
      revisionOf: report.id,
      revisionNumber: quantity(report.revisionNumber) + 1,
      approvalHistory: report.approvalHistory || [],
    });
    setEditingId('');
    setErrors([]);
    setNotice({ kind: 'warning', text: `Correction revision ${quantity(report.revisionNumber) + 1} started for ${report.date}.` });
    document.getElementById('cutting-entry-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function newReport() {
    setForm(blankCuttingReport(localDate(), permissions.actorName));
    setEditingId('');
    setErrors([]);
    setNotice(null);
  }

  async function save(status) {
    if (saving) return;
    if (readOnly) {
      setErrors(['Approved reports are locked. Contact an approver to create a correction revision.']);
      return;
    }

    const normalizedRows = form.results.map((row, index, rows) => {
      const earlier = rows.slice(0, index).map((prior) => ({
        ...prior,
        process: processName(prior.process),
        completedQty: quantity(prior.completedQty),
      }));
      return refreshProcessRow(
        row,
        history,
        earlier,
        ordersByKey.get(row.orderOptionKey),
      );
    });
    const draft = { ...form, results: normalizedRows };
    const found = validateCuttingReport(draft);
    if (status === 'Submitted' && !normalizedRows.some((row) => row.orderNo && quantity(row.completedQty) > 0)) {
      found.push('Add at least one production quantity before submitting the report.');
    }
    if (found.length) {
      setErrors(found);
      setNotice(null);
      return;
    }

    const target = dailyReports.find((report) => report.id === editingId)
      || (!draft.revisionOf && dailyReports.find((report) => (
        report.date === draft.date
        && String(report.factory || '').toLowerCase() === String(draft.factory || '').toLowerCase()
      )));
    if (target?.status === 'Approved') {
      setErrors(['Approved reports are locked. Contact an approver to create a correction revision.']);
      return;
    }
    const canSave = target ? canEdit : (draft.revisionOf ? canOverride : canCreate);
    if (!canSave) {
      setErrors(['You do not have permission to save this cutting report.']);
      return;
    }

    const reportId = target?.id || (draft.revisionOf
      ? `${dateReportId(draft.date, draft.factory)}-revision-${draft.revisionNumber}`
      : dateReportId(draft.date, draft.factory));
    const now = new Date().toISOString();
    const reportNo = `CUT-${String(draft.date).replace(/-/g, '')}-${reportId.slice(-5).toUpperCase()}`;
    const record = toCuttingRecord({
      ...draft,
      reportNo,
      status,
      approvalStatus: status === 'Submitted' ? 'Pending' : 'Draft',
      submittedBy: status === 'Submitted' ? permissions.actorName : (draft.submittedBy || ''),
      submittedAt: status === 'Submitted' ? now : (draft.submittedAt || ''),
      rejectionReason: status === 'Draft' ? '' : draft.rejectionReason,
    }, permissions.actorName, permissions.uid);

    setSaving(true);
    setErrors([]);
    setNotice(null);
    const result = await erp.saveCuttingDailyReport(reportId, record, {
      createOnly: !target,
      expectedStatus: target?.status || '',
      authorizedRevision: Boolean(draft.revisionOf),
    });
    setSaving(false);
    if (!result.ok) {
      setErrors([result.error || 'Could not save this report.']);
      return;
    }
    setEditingId(reportId);
    setForm(fromCuttingRecord(result.row));
    setNotice({
      kind: 'success',
      text: status === 'Submitted'
        ? `Production report for ${record.date} submitted for supervisor approval.`
        : `Draft for ${record.date} saved.`,
    });
  }

  const reports = useMemo(
    () => [...dailyReports].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    [dailyReports],
  );
  const hasPermission = editingId ? canEdit : canCreate;

  if (loading && dailyReports.length === 0) return <LoadingState label="Loading cutting orders and reports…" rows={4} />;
  if (error && dailyReports.length === 0) return <ErrorState message={error} />;

  return (
    <div className="erp-page cutting-management">
      <header className="erp-page-header">
        <div>
          <h2 className="erp-page-title">Cutting Daily Entry</h2>
          <p className="erp-page-description">Record process output by order, colour and batch. Pending balances are calculated from verified production.</p>
        </div>
        <div className="erp-page-actions">
          <button type="button" className="btn btn-outline" onClick={newReport}>New Entry</button>
        </div>
      </header>

      {notice && <Notice kind={notice.kind} onDismiss={() => setNotice(null)}>{notice.text}</Notice>}
      {errors.length > 0 && (
        <div className="erp-notice erp-notice-error" role="alert">
          <strong>Review before saving:</strong>
          <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
        </div>
      )}
      {error && <ErrorState message={error} />}
      {readOnly && <Notice kind="warning">This report is approved and locked. Authorized corrections must be recorded as a revision.</Notice>}

      <form
        id="cutting-entry-form"
        className="erp-panel cm-form"
        onSubmit={(event) => { event.preventDefault(); save('Draft'); }}
      >
        <section>
          <div className="cm-section-heading">
            <div><h3>General Information</h3><p>Daily production header and supervision details</p></div>
            {editingReport && <StatusBadge status={editingReport.status || 'Draft'} />}
          </div>
          <div className="cm-general-grid">
            <label className="erp-field"><span className="erp-field-label">Production Date *</span>
              <input className="erp-input" type="date" value={form.date} disabled={readOnly} onChange={(event) => setHeader('date', event.target.value)} />
            </label>
            <label className="erp-field"><span className="erp-field-label">Factory / Department *</span>
              <input className="erp-input" value={form.factory} disabled={readOnly} onChange={(event) => setHeader('factory', event.target.value)} />
            </label>
            <label className="erp-field"><span className="erp-field-label">Shift</span>
              <select className="erp-input" value={form.shift} disabled={readOnly} onChange={(event) => setHeader('shift', event.target.value)}>
                <option>Day</option><option>Night</option>
              </select>
            </label>
            <label className="erp-field"><span className="erp-field-label">Total Persons</span>
              <input className="erp-input" type="number" min="0" value={form.total_persons} disabled={readOnly} onChange={(event) => setHeader('total_persons', event.target.value)} />
            </label>
            <label className="erp-field"><span className="erp-field-label">Cutting Supervisor *</span>
              <input className="erp-input" value={form.supervisor} disabled={readOnly} onChange={(event) => setHeader('supervisor', event.target.value)} />
            </label>
            <label className="erp-field"><span className="erp-field-label">Prepared By</span>
              <input className="erp-input" value={form.preparedBy || permissions.actorName} disabled={readOnly} onChange={(event) => setHeader('preparedBy', event.target.value)} />
            </label>
            <label className="erp-field"><span className="erp-field-label">Working Hours</span>
              <input className="erp-input" type="number" min="0" step="0.5" value={form.workingHours} disabled={readOnly} onChange={(event) => setHeader('workingHours', event.target.value)} />
            </label>
            <label className="erp-field cm-wide"><span className="erp-field-label">General Remarks</span>
              <textarea className="erp-input" rows="2" value={form.remarks} disabled={readOnly} onChange={(event) => setHeader('remarks', event.target.value)} />
            </label>
          </div>
        </section>

        <section className="cm-section">
          <div className="cm-section-heading">
            <div><h3>Process-wise Production Results</h3><p>Rows track distinct batches through each required process.</p></div>
            {!readOnly && <button className="btn btn-outline btn-sm" type="button" onClick={addResult}>+ Add production row</button>}
          </div>
          <div className="cm-table-wrap">
            <table className="erp-table cm-entry-table">
              <thead><tr>
                <th>Process</th><th>Style No</th><th>Buyer</th><th>Colour</th><th>Batch / Bundle</th>
                <th>Opening Pending</th><th>Today's Finish</th><th>Remaining</th><th>Remarks</th><th aria-label="Actions" />
              </tr></thead>
              <tbody>
                {form.results.map((row, index) => {
                  const order = ordersByKey.get(row.orderOptionKey);
                  const batchOptions = [
                    ...history.filter((entry) => (entry.orderId || entry.orderNo) === (row.orderId || row.orderNo)
                      && (entry.colorId || entry.color) === (row.colorId || row.color) && entry.process === 'CUT'),
                    ...form.results.filter((entry) => entry.process === 'CUT' && entry.orderNo === row.orderNo && entry.color === row.color),
                  ];
                  const dataListId = `cutting-batches-${index}`;
                  return (
                    <tr key={`production-${index}`}>
                      <td><select className="cm-cell" value={row.process} disabled={readOnly} onChange={(event) => setResult(index, { process: event.target.value })}>
                        {CUTTING_PROCESSES.map((process) => <option key={process}>{process}</option>)}
                      </select></td>
                      <td><select className="cm-cell cm-order-select" value={row.orderOptionKey} disabled={readOnly} onChange={(event) => setResultOrder(index, event.target.value)}>
                        <option value="">Select style...</option>
                        {orderOptions.map((option) => <option key={option.key} value={option.key}>{orderLabel(option)}</option>)}
                      </select></td>
                      <td>{row.buyer || '—'}<small className="cm-subcell">{row.style || 'Select order first'}</small></td>
                      <td><select className="cm-cell" value={row.color} disabled={readOnly || !order?.colors?.length} onChange={(event) => setResultColor(index, event.target.value)}>
                        <option value="">Select colour</option>
                        {(order?.colors || []).map((color) => <option key={`${color.id}-${color.name}`} value={color.name}>{color.name}</option>)}
                        {row.color && !order?.colors?.some((color) => color.name === row.color) && <option value={row.color}>{row.color}</option>}
                      </select></td>
                      <td><input className="cm-cell" list={dataListId} value={row.batchId} disabled={readOnly} placeholder="Batch / bundle" onChange={(event) => setResult(index, { batchId: event.target.value })} />
                        <datalist id={dataListId}>{[...new Set(batchOptions.map((entry) => entry.batchId).filter(Boolean))].map((batch) => <option key={batch} value={batch} />)}</datalist>
                      </td>
                      <td className="cm-quantity">{formatNumber(row.openingBalance)}</td>
                      <td><input className="cm-cell cm-number" type="number" min="0" value={row.completedQty} disabled={readOnly} onChange={(event) => setResult(index, { completedQty: event.target.value })} aria-label={`Today's ${row.process} completed quantity, row ${index + 1}`} /></td>
                      <td className="cm-quantity">{formatNumber(row.remainingQty)}</td>
                      <td><input className="cm-cell" value={row.remarks} disabled={readOnly} onChange={(event) => setResult(index, { remarks: event.target.value })} />
                        {canOverride && !readOnly && <label className="cm-override"><input type="checkbox" checked={Boolean(row.override)} onChange={(event) => setResult(index, { override: event.target.checked })} /> Override</label>}
                        {row.override && <input className="cm-cell" value={row.overrideReason || ''} disabled={readOnly} placeholder="Override reason" onChange={(event) => setResult(index, { overrideReason: event.target.value })} />}
                      </td>
                      <td><button className="cm-remove" type="button" aria-label={`Remove production row ${index + 1}`} disabled={readOnly} onClick={() => removeResult(index)}>×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {canOverride && !readOnly && (
            <p className="cm-hint">Authorized approvers may enable a quantity override on a row when a verified balance must be corrected.</p>
          )}
        </section>

        <section className="cm-section">
          <div className="cm-section-heading">
            <div><h3>Plan for Tomorrow</h3><p>Targets are checked against the remaining order balance. Plan date defaults to the next day.</p></div>
            {!readOnly && <button className="btn btn-outline btn-sm" type="button" onClick={addPlan}>+ Add plan row</button>}
          </div>
          <label className="erp-field cm-plan-date"><span className="erp-field-label">Tomorrow's Date</span>
            <input className="erp-input" type="date" value={form.planDate || tomorrow(form.date)} disabled={readOnly} onChange={(event) => setHeader('planDate', event.target.value)} />
          </label>
          <div className="cm-table-wrap">
            <table className="erp-table cm-entry-table cm-plan-table">
              <thead><tr><th>Style No</th><th>Buyer</th><th>Model</th><th>Colour</th><th>Order Qty</th><th>Previous Cut</th><th>Order Balance</th><th>Target Pcs</th><th>Planned Process</th><th>Remarks</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {form.plan.map((row, index) => {
                  const order = ordersByKey.get(row.orderOptionKey);
                  return (
                    <tr key={`plan-${index}`}>
                      <td><select className="cm-cell cm-order-select" value={row.orderOptionKey} disabled={readOnly} onChange={(event) => setPlanOrder(index, event.target.value)}>
                        <option value="">Select style...</option>
                        {orderOptions.map((option) => <option key={option.key} value={option.key}>{orderLabel(option)}</option>)}
                      </select></td>
                      <td>{row.buyer || '—'}</td>
                      <td>{row.model || '—'}</td>
                      <td><select className="cm-cell" value={row.color} disabled={readOnly || !order?.colors?.length} onChange={(event) => setPlanColor(index, event.target.value)}>
                        <option value="">Select colour</option>
                        {(order?.colors || []).map((color) => <option key={`${color.id}-${color.name}`} value={color.name}>{color.name}</option>)}
                        {row.color && !order?.colors?.some((color) => color.name === row.color) && <option value={row.color}>{row.color}</option>}
                      </select></td>
                      <td className="cm-quantity">{formatNumber(row.totalOrderQty)}</td>
                      <td className="cm-quantity">{formatNumber(row.previousCutQty)}</td>
                      <td className="cm-quantity">{formatNumber(row.remainingOrderQty)}</td>
                      <td><input className="cm-cell cm-number" type="number" min="0" value={row.targetQty} disabled={readOnly} onChange={(event) => setPlan(index, { targetQty: event.target.value })} /></td>
                      <td><select className="cm-cell" value={row.plannedProcess} disabled={readOnly} onChange={(event) => setPlan(index, { plannedProcess: event.target.value })}>
                        {CUTTING_PROCESSES.map((process) => <option key={process}>{process}</option>)}
                      </select></td>
                      <td><input className="cm-cell" value={row.remarks} disabled={readOnly} onChange={(event) => setPlan(index, { remarks: event.target.value })} />
                        {canOverride && !readOnly && <label className="cm-override"><input type="checkbox" checked={Boolean(row.override)} onChange={(event) => setPlan(index, { override: event.target.checked })} /> Override</label>}
                        {row.override && <input className="cm-cell" value={row.overrideReason || ''} disabled={readOnly} placeholder="Override reason" onChange={(event) => setPlan(index, { overrideReason: event.target.value })} />}
                      </td>
                      <td><button className="cm-remove" type="button" aria-label={`Remove plan row ${index + 1}`} disabled={readOnly} onClick={() => removePlan(index)}>×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cm-section cm-ready-preview">
          <div className="cm-section-heading"><div><h3>Ready for Production Preview</h3><p>Ready quantity is the per-batch intersection of all four verified process totals.</p></div></div>
          <div className="cm-table-wrap">
            <table className="erp-table"><thead><tr><th>Order</th><th>Buyer / Style</th><th>Colour</th><th>Cut</th><th>Press</th><th>Numbering</th><th>Separate</th><th>Ready</th><th>Pending</th></tr></thead>
              <tbody>{readyRows.length ? readyRows.map((row) => <tr key={`${row.orderNo}-${row.style}-${row.color}`}>
                <td>{row.orderNo}</td><td>{row.buyer} / {row.style}</td><td>{row.color}</td>
                <td>{formatNumber(row.cutQty)}</td><td>{formatNumber(row.pressQty)}</td><td>{formatNumber(row.numberingQty)}</td>
                <td>{formatNumber(row.separateQty)}</td><td className="cm-ready-value">{formatNumber(row.readyQty)}</td><td>{formatNumber(row.pendingQty)}</td>
              </tr>) : <tr><td colSpan="9">No submitted production batches yet.</td></tr>}</tbody>
            </table>
          </div>
        </section>

        <section className="cm-section">
          <div className="cm-general-grid">
            <label className="erp-field cm-wide"><span className="erp-field-label">Digital Signature (type full name)</span>
              <input className="erp-input" value={form.signature || ''} disabled={readOnly} onChange={(event) => setHeader('signature', event.target.value)} />
            </label>
          </div>
          {form.revisionOf && <p className="cm-revision-note">Correction revision {form.revisionNumber} of approved report {form.revisionOf}.</p>}
        </section>

        <div className="cm-form-footer">
          {editingReport?.status === 'Rejected' && <p className="cm-rejection">Rejected: {editingReport.rejectionReason || 'Please review the approval history.'}</p>}
          <div className="cm-actions">
            <span className="cm-saved-by">Prepared by {form.preparedBy || permissions.actorName}</span>
            {!readOnly && hasPermission && <>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={() => save('Draft')}>{saving ? 'Saving…' : 'Save Draft'}</button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={() => save('Submitted')}>{saving ? 'Submitting…' : 'Submit Entry'}</button>
            </>}
          </div>
        </div>
      </form>

      <section className="erp-panel cm-history">
        <div className="cm-section-heading"><div><h3>Recent Cutting Reports</h3><p>Open a draft or submitted report to review or correct it.</p></div></div>
        <div className="cm-table-wrap"><table className="erp-table">
          <thead><tr><th>Date</th><th>Factory</th><th>Supervisor</th><th>Manpower</th><th>Process Rows</th><th>Ready Qty</th><th>Status</th><th /></tr></thead>
          <tbody>{reports.slice(0, 12).map((report) => {
            const ready = readySummary([report]).reduce((sum, row) => sum + row.readyQty, 0);
            return <tr key={report.id}>
              <td>{report.date}</td><td>{report.factory || '—'}</td><td>{report.supervisor}</td>
              <td>{formatNumber(report.total_persons)}</td><td>{(report.results || []).length}</td>
              <td>{formatNumber(ready)}</td><td><StatusBadge status={report.status || 'Legacy'} /></td>
              <td className="cm-history-actions">
                {report.status === 'Approved'
                  ? <><button className="btn btn-outline btn-sm" type="button" disabled={!canOverride} onClick={() => startRevision(report)}>Create Revision</button><span>Locked</span></>
                  : <button className="btn btn-outline btn-sm" type="button" disabled={!canEdit} onClick={() => editReport(report)}>Open</button>}
              </td>
            </tr>;
          })}{reports.length === 0 && <tr><td colSpan="8">No daily cutting reports have been saved.</td></tr>}</tbody>
        </table></div>
      </section>
    </div>
  );
}
