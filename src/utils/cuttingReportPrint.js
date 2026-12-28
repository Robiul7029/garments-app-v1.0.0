import { CUTTING_PROCESSES, processName, quantity } from '../config/cuttingManagement';

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString() : '';
}

function longDate(value) {
  const raw = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return esc(value || '');
  const [year, month, day] = raw.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function renderProductionRows(results) {
  const grouped = CUTTING_PROCESSES.map((process) => {
    const rows = results.filter((row) => processName(row.process || row.stage) === process);
    if (!rows.length) return '';
    const rowsHtml = rows.map((row) => `<tr>
      <td>${process}</td>
      <td>${esc(row.client_style || [row.buyer, row.style].filter(Boolean).join(' / '))}</td>
      <td>${esc(row.order_no || row.poNo || row.orderNo)}</td>
      <td>${esc(row.color)}</td>
      <td class="numeric">${num(row.completedQty ?? row.output_qty)}</td>
      <td class="numeric">${num(row.remainingQty ?? row.rest_qty)}</td>
    </tr>`).join('');
    const total = rows.reduce((sum, row) => sum + quantity(row.completedQty ?? row.output_qty), 0);
    return `<tr class="process-heading"><th colspan="6">${process} <span>${num(total)} PCS</span></th></tr>${rowsHtml}`;
  });
  const legacyRows = results.filter((row) => !processName(row.process || row.stage));
  if (legacyRows.length) {
    grouped.push(`<tr class="process-heading"><th colspan="6">OTHER / LEGACY PROCESS</th></tr>${legacyRows.map((row) => `<tr>
      <td>${esc(row.process || row.stage)}</td><td>${esc(row.client_style || [row.buyer, row.style].filter(Boolean).join(' / '))}</td>
      <td>${esc(row.order_no || row.poNo || row.orderNo)}</td><td>${esc(row.color)}</td>
      <td class="numeric">${num(row.completedQty ?? row.output_qty)}</td><td class="numeric">${num(row.remainingQty ?? row.rest_qty)}</td>
    </tr>`).join('')}`);
  }
  return grouped.join('');
}

function renderReadyRows(rows) {
  if (!rows.length) return '<tr><td colspan="9" class="empty">No batches have completed every required process.</td></tr>';
  return rows.map((row) => `<tr>
    <td>${esc(row.orderNo || row.order_no)}</td>
    <td>${esc(row.buyer)}</td>
    <td>${esc(row.style)}</td>
    <td>${esc(row.color)}</td>
    <td class="numeric">${num(row.cutQty)}</td>
    <td class="numeric">${num(row.pressQty)}</td>
    <td class="numeric">${num(row.numberingQty)}</td>
    <td class="numeric">${num(row.separateQty)}</td>
    <td class="numeric strong">${num(row.readyQty)}</td>
  </tr>`).join('');
}

function renderPlanRows(plan) {
  if (!plan.length) return '<tr><td colspan="5" class="empty">No plan for tomorrow recorded.</td></tr>';
  return plan.map((row) => `<tr>
    <td>${esc(row.orderNo || row.order_no || row.poNo)}</td>
    <td>${esc(row.style)}</td>
    <td>${esc(row.model)}</td>
    <td>${esc(row.color)}</td>
    <td class="numeric">${num(row.targetQty ?? row.target_pcs)}</td>
  </tr>`).join('');
}

/** Builds the print preview HTML. Printable as a clean A4 portrait sheet. */
export function cuttingReportHtml(report = {}) {
  const results = Array.isArray(report.results) ? report.results : [];
  const ready = Array.isArray(report.readySummary) ? report.readySummary : [];
  const plan = Array.isArray(report.plan) ? report.plan : [];
  const planTotal = quantity(report.totals?.totalPlan || report.plan_total)
    || plan.reduce((sum, row) => sum + quantity(row.targetQty ?? row.target_pcs), 0);
  const outputTotal = quantity(report.totals?.output)
    || results.reduce((sum, row) => sum + quantity(row.completedQty ?? row.output_qty), 0);
  const restTotal = quantity(report.totals?.rest)
    || results.reduce((sum, row) => sum + quantity(row.remainingQty ?? row.rest_qty), 0);
  const grandReady = ready.reduce((sum, row) => sum + quantity(row.readyQty), 0);
  const processRows = renderProductionRows(results)
    || '<tr><td colspan="6" class="empty">No production recorded.</td></tr>';

  return `<!doctype html><html><head><meta charset="utf-8">
<title>Daily Cutting Production Report - Daily Production Report - Cutting - ${longDate(report.date)}</title>
<style>
  @page { size: A4 portrait; margin: 11mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #111; font: 10px Arial, Helvetica, sans-serif; }
  h1, h2, p { margin: 0; }
  .title { text-align: center; padding: 3px 0 8px; border-bottom: 2px solid #111; }
  .title h1 { font-size: 15px; letter-spacing: .12em; }
  .title h2 { margin-top: 2px; font-size: 12px; letter-spacing: .18em; }
  .report-meta { display: flex; justify-content: space-between; margin: 7px 0 5px; font-size: 9px; }
  .header-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #111; margin-bottom: 9px; }
  .header-cell { min-height: 31px; padding: 5px 6px; border-right: 1px solid #111; border-bottom: 1px solid #111; }
  .header-cell:nth-child(4n) { border-right: 0; }
  .header-cell:nth-last-child(-n+4) { border-bottom: 0; }
  .label { display: block; margin-bottom: 3px; font-size: 8px; text-transform: uppercase; }
  .value { font-weight: 700; }
  h3 { margin: 8px 0 4px; font-size: 10px; text-transform: uppercase; letter-spacing: .05em; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { padding: 4px 5px; border: 1px solid #111; vertical-align: top; overflow-wrap: anywhere; }
  thead th { text-align: left; background: #eee; font-size: 8px; text-transform: uppercase; }
  td.numeric, th.numeric { text-align: right; font-variant-numeric: tabular-nums; }
  .process-heading th { background: #e8e8e8; text-align: left; font-size: 8px; }
  .process-heading span { float: right; }
  .empty { text-align: center; font-style: italic; }
  .strong { font-weight: 700; }
  .ready-total { margin-top: 4px; padding: 5px; border: 1px solid #111; text-align: right; font-weight: 700; }
  .plan-head { display: flex; justify-content: space-between; margin: 0 0 4px; font-size: 9px; }
  .signatures { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 30px; }
  .sign-line { min-height: 30px; border-top: 1px solid #111; padding-top: 4px; font-size: 8px; }
  .footer { position: fixed; right: 0; bottom: -6mm; left: 0; display: flex; justify-content: space-between; border-top: 1px solid #777; padding-top: 3px; font-size: 8px; }
  .page-number:after { content: counter(page); }
  @media screen { body { max-width: 190mm; margin: 10mm auto; } }
  @media print { .footer { position: fixed; } }
</style></head><body>
  <div class="title"><h1>DAILY PRODUCTION REPORT</h1><h2>CUTTING</h2></div>
  <div class="report-meta"><span>Report No: <strong>${esc(report.reportNo || report.id || '—')}</strong></span><span>Status: <strong>${esc(report.status || 'Draft')}</strong></span></div>
  <div class="header-grid">
    <div class="header-cell"><span class="label">Date</span><span class="value">${longDate(report.date)}</span></div>
    <div class="header-cell"><span class="label">Total Persons</span><span class="value">${num(report.total_persons)}</span></div>
    <div class="header-cell"><span class="label">Factory / Department</span><span class="value">${esc(report.factory || report.department || '—')}</span></div>
    <div class="header-cell"><span class="label">Shift / Hours</span><span class="value">${esc(report.shift || '—')} / ${num(report.workingHours)}</span></div>
    <div class="header-cell"><span class="label">Cutting Supervisor</span><span class="value">${esc(report.supervisor || '—')}</span></div>
    <div class="header-cell"><span class="label">Prepared By</span><span class="value">${esc(report.preparedBy || '—')}</span></div>
    <div class="header-cell"><span class="label">Submitted</span><span class="value">${longDate(report.submittedAt) || '—'}</span></div>
    <div class="header-cell"><span class="label">Approval</span><span class="value">${esc(report.approvedBy || report.status || 'Pending')}</span></div>
  </div>

  <h3>Production Results</h3>
  <table><thead><tr>
    <th style="width:13%">Cut / Process Stage</th><th style="width:23%">Client / Style</th><th style="width:19%">Order No.</th>
    <th style="width:15%">Colour</th><th class="numeric" style="width:15%">Finish / Output Qty</th><th class="numeric" style="width:15%">Rest / Remaining Qty</th>
  </tr></thead><tbody>${processRows}
    <tr class="process-heading"><th colspan="4">Total Process Output / Rest</th><th class="numeric">${num(outputTotal)}</th><th class="numeric">${num(restTotal)}</th></tr>
  </tbody></table>

  <h3>Ready for Production</h3>
  <table><thead><tr>
    <th>Order</th><th>Buyer</th><th>Style</th><th>Colour</th><th class="numeric">Cut</th><th class="numeric">Press</th>
    <th class="numeric">Numbering</th><th class="numeric">Separate</th><th class="numeric">Ready</th>
  </tr></thead><tbody>${renderReadyRows(ready)}</tbody></table>
  <div class="ready-total">READY FOR PRODUCTION: ${num(grandReady)} PCS</div>

  <h3>Plan for Tomorrow <span class="value">${longDate(report.planDate)}</span></h3>
  ${report.plan_summary ? `<p style="margin:0 0 4px"><strong>Plan:</strong> ${esc(report.plan_summary)}</p>` : ''}
  <div class="plan-head"><span>Target Plan</span><strong>${num(planTotal)} PCS</strong></div>
  <table><thead><tr><th>Order No.</th><th>Style</th><th>Model</th><th>Colour</th><th class="numeric">Target Pcs</th></tr></thead>
    <tbody>${renderPlanRows(plan)}</tbody></table>

  ${report.remarks ? `<p style="margin-top:6px"><strong>Remarks:</strong> ${esc(report.remarks)}</p>` : ''}
  <div class="signatures">
    <div class="sign-line">Supervisor: ${esc(report.supervisor || '')}</div>
    <div class="sign-line">Prepared By: ${esc(report.preparedBy || '')}</div>
    <div class="sign-line">Supervisor Signature: ${esc(report.signature || '')}</div>
    <div class="sign-line">Approval Signature: ${esc(report.approvedBy || '')}</div>
  </div>
  <div class="footer"><span>${esc(report.factory || 'Robiul Garments')} · Cutting</span><span>Page <span class="page-number"></span></span></div>
</body></html>`;
}

export function printCuttingReport(report = {}) {
  const win = window.open('', '_blank');
  if (!win) {
    window.alert('Please allow pop-ups to preview, print or save this report as PDF.');
    return false;
  }
  win.document.open();
  win.document.write(cuttingReportHtml(report));
  win.document.close();
  win.onload = () => {
    win.focus();
    win.print();
  };
  return true;
}
