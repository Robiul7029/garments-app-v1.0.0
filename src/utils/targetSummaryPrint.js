import { autoTargetForProcess } from '../config/smvTargetEngine';

/**
 * The Printable Summary Layout for supervisors — Hourly, Daily and Monthly targets.
 *
 * A cutting/sewing supervisor needs the targets on the floor, on paper: one sheet per
 * style, one line per operation, three target columns. The app already computes those
 * numbers for the on-screen preview; this turns the same rows into an A4/Letter page
 * that prints legibly in black and white and can be carried around the line.
 *
 * WHY IT IS BUILT HERE, NOT IN THE SCREEN
 * ---------------------------------------
 * The print sheet must show exactly the figures the preview shows. Both therefore read
 * the SAME `autoTargetForProcess` engine and the same row values — a print that
 * disagreed with the screen would be worse than no print at all.
 *
 * The monthly figure is the daily target × working days. The screen shows 26 days, so
 * that is the default here, and it is passed in explicitly so a factory using a
 * different month length prints its own number rather than a guess.
 */

/** Working days a month is planned on when nothing else is stated (matches the screen). */
export const DEFAULT_WORKING_DAYS = 26;

/** One number, thousands separated; blank when there is nothing to print. */
function num(value) {
  if (value === '' || value === null || value === undefined) return '';
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString() : String(value);
}

/** Escape text for HTML — an operation name is free text and may contain `<`. */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** "2026-11-01" -> "01 Nov 2026"; anything else is printed as-is. */
export function printDate(value) {
  const raw = String(value || '').slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return esc(value || '');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${match[3]} ${months[Number(match[2]) - 1]} ${match[1]}`;
}

/**
 * The rows of the printable summary, with the three target figures per operation.
 *
 * Rows with no operation name are skipped (a blank grid row is not an operation), and a
 * row with a MANUAL target keeps it — the supervisor's own figure always wins over the
 * automatic one, exactly as on screen.
 */
export function targetSummaryRows(rows = [], { bufferPct = 0, workingDays = DEFAULT_WORKING_DAYS } = {}) {
  return (rows || [])
    .filter((row) => String(row?.operation || '').trim() !== '')
    .map((row, index) => {
      const smv = Number(row.smv) > 0 ? Number(row.smv) : Number(row.autoSmv) || 0;
      const manual = Number(row.manualTarget) || 0;
      const auto = smv > 0 ? autoTargetForProcess(smv, Number(bufferPct) || 0) : null;
      const hourly = manual > 0 ? manual : (auto?.hourlyTarget || 0);
      const daily = manual > 0 ? manual * 10 : (auto?.dailyTarget || 0);
      return {
        no: index + 1,
        operation: String(row.operation || '').trim(),
        machine: String(row.machine || '').trim(),
        section: String(row.section || '').trim(),
        smv: smv > 0 ? Math.round(smv * 1000) / 1000 : 0,
        hourly,
        daily,
        monthly: daily > 0 ? daily * Math.max(1, Number(workingDays) || DEFAULT_WORKING_DAYS) : 0,
        manual: manual > 0,
        // The brief's designation: which operation's output IS the line's output.
        lineOutput: Boolean(row.lineOutput),
      };
    });
}

/** Totals under the table — the line's planned output across the day and the month. */
export function targetSummaryTotals(summaryRows = []) {
  const sum = (key) => summaryRows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
  const lineOutput = summaryRows.find((row) => row.lineOutput);
  return {
    operations: summaryRows.length,
    totalSmv: Math.round(summaryRows.reduce((t, r) => t + (Number(r.smv) || 0), 0) * 1000) / 1000,
    hourly: sum('hourly'),
    daily: sum('daily'),
    monthly: sum('monthly'),
    // A line's own output is one operation's figure, not the sum of every operation.
    lineOutputDaily: lineOutput ? lineOutput.daily : 0,
    lineOutputOperation: lineOutput ? lineOutput.operation : '',
  };
}

/**
 * The printable page.
 *
 * Laid out as a landscape A4 sheet: the numbers are the point, and a wide table with
 * nine columns reads badly on portrait. Column widths are fixed so the header and body
 * align, and the sheet repeats the header on every printed page.
 */
export function targetSummaryHtml({
  style = '',
  buyer = '',
  orderNo = '',
  date = '',
  fileName = '',
  bufferPct = 0,
  workingDays = DEFAULT_WORKING_DAYS,
  rows = [],
} = {}) {
  const summary = targetSummaryRows(rows, { bufferPct, workingDays });
  const totals = targetSummaryTotals(summary);

  const body = summary.length === 0
    ? `<tr><td colspan="8" class="empty">No operations on this sheet yet. Upload a process sheet or add the operation rows, then print again.</td></tr>`
    : summary.map((row) => `<tr>
        <td class="c">${row.no}</td>
        <td>${esc(row.operation)}${row.lineOutput ? ' <span class="tag">Line out</span>' : ''}</td>
        <td>${esc(row.machine)}</td>
        <td>${esc(row.section)}</td>
        <td class="r">${row.smv > 0 ? row.smv : ''}</td>
        <td class="r">${num(row.hourly)}${row.manual ? ' <span class="tag">M</span>' : ''}</td>
        <td class="r">${num(row.daily)}</td>
        <td class="r">${num(row.monthly)}</td>
      </tr>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8">
<title>Production Target Summary${style ? ` — ${esc(style)}` : ''}</title>
<style>
  * { box-sizing: border-box; }
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 2px; }
  .sub { font-size: 10px; color: #64748b; margin: 0 0 8px; }
  .head { display: flex; flex-wrap: wrap; gap: 18px; font-size: 10.5px; margin: 0 0 10px; }
  .head span { color: #64748b; }
  .head strong { color: #0f172a; }
  table { border-collapse: collapse; width: 100%; font-size: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; }
  th { background: #1e293b; color: #fff; text-align: left; font-size: 9.5px; }
  td.c, th.c { text-align: center; }
  td.r, th.r { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) td { background: #f1f5f9; }
  td.empty { text-align: center; color: #94a3b8; font-style: italic; padding: 14px; }
  tfoot td { background: #1e293b; color: #fff; font-weight: 700; }
  .tag {
    display: inline-block; font-size: 8px; font-weight: 700; padding: 0 4px;
    border-radius: 3px; background: #e2e8f0; color: #334155; vertical-align: middle;
  }
  .note { font-size: 9px; color: #64748b; margin-top: 8px; }
  .sign { margin-top: 26px; display: flex; gap: 50px; font-size: 10px; }
  .sign div { flex: 1; border-top: 1px solid #0f172a; padding-top: 4px; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
  <h1>Production Target Summary</h1>
  <p class="sub">ART BOUTIQUE SRL${fileName ? ` · ${esc(fileName)}` : ''}</p>
  <div class="head">
    <div><span>Style:</span> <strong>${esc(style) || '—'}</strong></div>
    <div><span>Buyer:</span> <strong>${esc(buyer) || '—'}</strong></div>
    <div><span>Order No:</span> <strong>${esc(orderNo) || '—'}</strong></div>
    <div><span>Date:</span> <strong>${printDate(date)}</strong></div>
    <div><span>Working Days / Month:</span> <strong>${num(workingDays)}</strong></div>
  </div>

  <table>
    <thead><tr>
      <th class="c" style="width:32px">#</th>
      <th>Operation</th>
      <th style="width:15%">Machine</th>
      <th style="width:11%">Section</th>
      <th class="r" style="width:70px">SMV</th>
      <th class="r" style="width:95px">Hourly Target</th>
      <th class="r" style="width:95px">Daily Target</th>
      <th class="r" style="width:110px">Monthly Target</th>
    </tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr>
      <td colspan="4">Totals — ${num(totals.operations)} operation${totals.operations === 1 ? '' : 's'} · ${totals.totalSmv} min SMV</td>
      <td class="r">${totals.totalSmv}</td>
      <td class="r">${num(totals.hourly)}</td>
      <td class="r">${num(totals.daily)}</td>
      <td class="r">${num(totals.monthly)}</td>
    </tr></tfoot>
  </table>

  <p class="note">
    Targets are pieces. Hourly target = 60 / SMV × (1 + ${num(bufferPct)}% buffer); daily = hourly × 10;
    monthly = daily × ${num(workingDays)}. A row marked <span class="tag">M</span> carries a manual target
    set by the supervisor.${totals.lineOutputOperation ? ` Line output is measured on "${esc(totals.lineOutputOperation)}" (${num(totals.lineOutputDaily)} pcs/day).` : ''}
  </p>

  <div class="sign">
    <div>Prepared by</div>
    <div>Supervisor Signature</div>
    <div>Date</div>
  </div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`;
}

/** Opens the printable summary in a new window. Returns false when pop-ups are blocked. */
export function printTargetSummary(payload = {}) {
  const win = window.open('', '_blank');
  if (!win) {
    window.alert('Please allow pop-ups to print this summary.');
    return false;
  }
  win.document.open();
  win.document.write(targetSummaryHtml(payload));
  win.document.close();
  return true;
}

/* ============================================================
   SMART LINE BALANCING & TARGET GENERATOR — printable summary
   ============================================================ */

/**
 * One label/value pair for the printed figure band.
 *
 * `tone` marks the three figures a supervisor reads first (hourly and daily output) so
 * they stand out on the paper without colour being the only cue — the label is bold too.
 */
function printFigure(label, value, unit = '', tone = '') {
  return `<div class="fig${tone ? ` fig-${tone}` : ''}">
      <span class="fig-label">${esc(label)}</span>
      <span class="fig-value">${esc(value)}${unit ? `<span class="fig-unit"> ${esc(unit)}</span>` : ''}</span>
    </div>`;
}

/**
 * The figures band of the line-balancing sheet, in the brief's order:
 * hourly target, daily target, monthly target, total SMV, manpower — then the SMV split
 * and the non-target planning figures the line is balanced on.
 *
 * Every figure is passed in already computed by the LINE BALANCING section, so the
 * printed page and the screen are the same numbers read twice rather than two
 * calculations that could drift.
 */
export function lineBalancingFigures({
  hourlyTarget = 0,
  dailyTarget = 0,
  monthlyTarget = 0,
  totalSmv = 0,
  manpower = 0,
  workingHours = 0,
  efficiency = 0,
  availableMinutes = 0,
  smvPerOperator = '0.00',
} = {}) {
  return [
    { label: 'Hourly Target', value: num(hourlyTarget), unit: 'pcs/hour', tone: 'primary' },
    { label: 'Daily Target', value: num(dailyTarget), unit: 'pcs/day', tone: 'primary' },
    { label: 'Monthly Target', value: num(monthlyTarget), unit: 'pcs/month', tone: 'primary' },
    { label: 'Total SMV', value: num(totalSmv), unit: 'min', tone: '' },
    { label: 'Manpower', value: num(manpower), unit: 'operators', tone: '' },
    { label: 'Working Hours', value: num(workingHours), unit: 'hrs/day', tone: '' },
    { label: 'Target Efficiency', value: num(efficiency), unit: '%', tone: '' },
    { label: 'Available Minutes', value: num(availableMinutes), unit: 'min/day', tone: '' },
    { label: 'Standard Work / Operator', value: smvPerOperator, unit: 'min', tone: '' },
  ];
}

/**
 * The OPERATION BREAKDOWN table of the printed sheet.
 *
 * Deliberately slimmer than the target summary table: on the floor the supervisor reads
 * the operation, what it costs, and what it must produce. Nine columns of planning data
 * are not needed in hand.
 */
export function operationBreakdownRows(operations = []) {
  return (operations || [])
    .filter((operation) => String(operation?.operation || '').trim() !== '')
    .map((operation, index) => ({
      no: index + 1,
      operation: String(operation.operation || '').trim(),
      machine: String(operation.machine || '').trim(),
      section: String(operation.section || '').trim(),
      smv: Number(operation.smv) > 0 ? Math.round(Number(operation.smv) * 1000) / 1000 : (Number(operation.autoSmv) || 0),
    }));
}

/**
 * The printable LINE BALANCING & TARGET sheet.
 *
 * Portrait A4 (falling back to the printer's own page size), because this is the page a
 * supervisor carries: a figure band at the top, the operation breakdown underneath, a
 * totals line, and signature blocks. It prints in black and white without losing any
 * information — the emphasis on the three main targets is carried by weight and border,
 * not only by colour.
 */
export function lineBalancingSummaryHtml({
  style = '',
  buyer = '',
  orderNo = '',
  date = '',
  fileName = '',
  workingDays = DEFAULT_WORKING_DAYS,
  bufferPct = 0,
  figures = {},
  operations = [],
} = {}) {
  const bands = lineBalancingFigures(figures);
  const rows = operationBreakdownRows(operations);
  const totalOperationSmv = Math.round(rows.reduce((total, row) => total + (Number(row.smv) || 0), 0) * 1000) / 1000;

  const body = rows.length === 0
    ? '<tr><td colspan="5" class="empty">No operations on this sheet yet.</td></tr>'
    : rows.map((row) => `<tr>
        <td class="c">${row.no}</td>
        <td>${esc(row.operation)}</td>
        <td>${esc(row.machine) || '—'}</td>
        <td>${esc(row.section) || '—'}</td>
        <td class="r">${row.smv > 0 ? num(row.smv) : '—'}</td>
      </tr>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8">
<title>Line Balancing &amp; Target Sheet${style ? ` — ${esc(style)}` : ''}</title>
<style>
  * { box-sizing: border-box; }
  /* A4 portrait, and a plain fallback so the sheet still fits a printer that only
     offers Letter: the layout is width-fluid, so either paper works. */
  @page { size: A4 portrait; margin: 12mm; }
  body {
    font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a;
    margin: 0; font-size: 10.5pt; background: #fff;
  }
  h1 { font-size: 16pt; margin: 0 0 2px; letter-spacing: 0.01em; }
  h2 { font-size: 10pt; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: 0.08em; color: #334155; }
  .sub { font-size: 9pt; color: #475569; margin: 0; }
  .rule { height: 3px; background: #0f172a; margin: 8px 0 12px; }
  .head { display: flex; flex-wrap: wrap; gap: 4px 22px; font-size: 9.5pt; margin: 0 0 4px; }
  .head span { color: #64748b; }
  .head strong { color: #0f172a; }

  /* The figure band: the three targets first and largest, then the planning figures. */
  .figures { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 4px; }
  .fig {
    flex: 1 1 30%; min-width: 130px; border: 1px solid #cbd5e1; border-radius: 4px;
    padding: 6px 9px; background: #f8fafc;
  }
  .fig-primary { border: 2px solid #0f172a; background: #e2e8f0; }
  .fig-label { display: block; font-size: 8pt; text-transform: uppercase; letter-spacing: 0.06em; color: #475569; font-weight: 700; }
  .fig-value { display: block; font-size: 15pt; font-weight: 800; font-variant-numeric: tabular-nums; }
  .fig-primary .fig-value { font-size: 19pt; }
  .fig-unit { font-size: 8.5pt; font-weight: 600; color: #475569; }

  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; }
  th, td { border: 1px solid #94a3b8; padding: 4px 6px; }
  th { background: #0f172a; color: #fff; text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.04em; }
  td.c, th.c { text-align: center; }
  td.r, th.r { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) td { background: #f1f5f9; }
  td.empty { text-align: center; color: #64748b; font-style: italic; padding: 12px; }
  tfoot td { background: #e2e8f0; font-weight: 700; }

  .note { font-size: 8.5pt; color: #475569; margin: 8px 0 0; line-height: 1.5; }
  .sign { margin-top: 28px; display: flex; gap: 40px; font-size: 9pt; }
  .sign div { flex: 1; border-top: 1px solid #0f172a; padding-top: 4px; color: #334155; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  .figures, .head { page-break-inside: avoid; }

  /* Screen preview: the same sheet centred on grey, so Print and Export PDF show the
     page as the printer will lay it out. */
  @media screen {
    body { max-width: 190mm; margin: 14px auto; padding: 0 10px; }
  }
</style></head><body>
  <h1>Line Balancing &amp; Target Sheet</h1>
  <p class="sub">ART BOUTIQUE SRL${fileName ? ` · ${esc(fileName)}` : ''}</p>
  <div class="rule"></div>
  <div class="head">
    <div><span>Style:</span> <strong>${esc(style) || '—'}</strong></div>
    <div><span>Buyer:</span> <strong>${esc(buyer) || '—'}</strong></div>
    <div><span>Order No:</span> <strong>${esc(orderNo) || '—'}</strong></div>
    <div><span>Date:</span> <strong>${printDate(date)}</strong></div>
    <div><span>Working Days / Month:</span> <strong>${num(workingDays)}</strong></div>
    <div><span>Target Buffer:</span> <strong>${num(bufferPct) || 0}%</strong></div>
  </div>

  <div class="figures">${bands.map((figure) => printFigure(figure.label, figure.value, figure.unit, figure.tone)).join('')}</div>

  <h2>Operation Breakdown</h2>
  <table>
    <thead><tr>
      <th class="c" style="width:34px">#</th>
      <th>Operation</th>
      <th style="width:18%">Machine</th>
      <th style="width:15%">Section</th>
      <th class="r" style="width:70px">SMV (min)</th>
    </tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr>
      <td colspan="4">Totals — ${num(rows.length)} operation${rows.length === 1 ? '' : 's'}</td>
      <td class="r">${num(totalOperationSmv)}</td>
    </tr></tfoot>
  </table>

  <p class="note">
    Targets are pieces. Hourly target = available minutes ÷ total SMV ÷ working hours;
    daily target = available minutes ÷ total SMV; monthly target = daily target × ${num(workingDays)} working days.
    Available minutes = manpower × working hours × 60 × efficiency %.
  </p>

  <div class="sign">
    <div>Prepared by</div>
    <div>Supervisor Signature</div>
    <div>Date</div>
  </div>
  <script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`;
}

/**
 * Opens the printed line-balancing sheet WITHOUT auto-printing, so the browser's own
 * "Save as PDF" destination can be used. This is the Export PDF path: the page is
 * already a clean, paginated document, so the PDF is that page and nothing else.
 */
export function openLineBalancingSummary(payload = {}) {
  const win = window.open('', '_blank');
  if (!win) {
    window.alert('Please allow pop-ups to open the printable summary.');
    return false;
  }
  win.document.open();
  // The auto-print script is the only difference between Print and Export — it is
  // removed here so the sheet opens as a preview the user can send to a PDF.
  win.document.write(lineBalancingSummaryHtml(payload).replace(
    '<script>window.onload = function () { window.focus(); window.print(); };<\/script>',
    '',
  ));
  win.document.close();
  return true;
}

/** Opens the line-balancing sheet and sends it straight to the printer. */
export function printLineBalancingSummary(payload = {}) {
  const win = window.open('', '_blank');
  if (!win) {
    window.alert('Please allow pop-ups to print this summary.');
    return false;
  }
  win.document.open();
  win.document.write(lineBalancingSummaryHtml(payload));
  win.document.close();
  return true;
}
