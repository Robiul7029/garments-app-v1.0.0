/**
 * Renders a Daily Report object as an email.
 *
 * TWO bodies, one report:
 *   - `reportToHtml(report)`  the styled email every modern client shows;
 *   - `reportToText(report)`  the plain-text alternative for clients that block
 *                             HTML, for a phone preview, and for the mail body
 *                             variable the SMTP template may prefer.
 *
 * Both are built from the SAME report object (see config/dailyReportEngine.js), so
 * the two bodies can never state different figures.
 *
 * ALL CONTENT IS ENGLISH, and every figure is formatted the same way — thousands
 * separated, percentages to one decimal — so a reader scanning two sections is
 * comparing like with like.
 *
 * The HTML is deliberately TABLE-based with inline styles: email clients strip
 * <style> blocks and do not support flex or grid, so anything modern renders as a
 * single unstyled column in Outlook.
 */

/** Thousands-separated integer. */
function fmt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

/** One decimal, with the % sign. */
function pctText(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.0%';
  return `${n.toFixed(1)}%`;
}

/** `+8` / `-12` / `0`, for a variance. */
function varianceText(value) {
  const n = Math.round(Number(value) || 0);
  if (n === 0) return '0';
  return n > 0 ? `+${fmt(n)}` : `-${fmt(Math.abs(n))}`;
}

/** A readable date for the subject line and header ("08 November 2026"). */
export function reportDateLabel(dateKey) {
  const parts = String(dateKey || '').split('-');
  if (parts.length !== 3) return String(dateKey || '');
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return String(dateKey || '');
  const months = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  return `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/** The subject line of the email. */
export function reportSubject(report = {}) {
  const factory = report.factoryName ? `${report.factoryName} — ` : '';
  return `${factory}Daily Production & Quality Report — ${reportDateLabel(report.date)}`;
}

/**
 * The rows of the report, as label / value / note triples.
 *
 * One list drives both the HTML table and the plain-text body, so a section added
 * here appears in both without a second edit.
 */
export function reportSections(report = {}) {
  const cutting = report.cutting || {};
  const orders = report.orders || {};
  const production = report.production || {};
  const quality = report.quality || {};
  const finishing = report.finishing || {};
  const packing = report.packing || {};

  const inline = quality.byPoint?.inline || {};
  const endline = quality.byPoint?.endline || {};
  const final = quality.byPoint?.final || {};

  return [
    {
      title: 'Production Summary',
      rows: [
        { label: 'Total Line Output', value: `${fmt(production.output)} pcs`, note: `${production.lines || 0} line(s) reporting` },
        { label: 'Production Target', value: `${fmt(production.target)} pcs`, note: 'From the order process targets' },
        { label: 'Target Achievement', value: pctText(production.achievement), note: `${varianceText(production.variance)} vs target` },
        { label: 'Cutting Output', value: `${fmt(cutting.pieces)} pcs`, note: `${cutting.lays || 0} lay(s) cut` },
        { label: 'Cutting Waste', value: `${fmt(cutting.waste)} pcs`, note: `Waste rate ${pctText(cutting.wasteRate)}` },
      ],
    },
    {
      title: 'Quality Summary',
      rows: [
        { label: 'Pieces Inspected', value: fmt(quality.checked), note: 'Inline + End-Line + Final' },
        { label: 'Pieces Failed', value: fmt(quality.defective), note: 'Pieces that did not pass' },
        { label: 'Defect Rate', value: pctText(quality.defectRate), note: 'Failed pieces ÷ pieces inspected' },
        { label: 'Pass Rate', value: pctText(quality.passRate), note: 'Passed pieces ÷ pieces inspected' },
        { label: 'DHU', value: pctText(quality.dhu), note: 'Defects found per 100 pieces inspected' },
        { label: 'Rework / Re-check', value: `${fmt(quality.rework)} pcs`, note: 'Sent back for repair' },
        { label: 'Rejected', value: `${fmt(quality.rejected)} pcs`, note: 'Not repairable' },
      ],
    },
    {
      title: 'Quality by Inspection Point',
      rows: [
        { label: 'Inline Inspection', value: `${fmt(inline.checked)} checked`, note: `${pctText(inline.defectRate)} defect rate — ${inline.entries || 0} check(s)` },
        { label: 'End-Line Inspection', value: `${fmt(endline.checked)} checked`, note: `${pctText(endline.defectRate)} defect rate — ${endline.entries || 0} check(s)` },
        { label: 'Final Inspection', value: `${fmt(final.checked)} checked`, note: `${pctText(final.defectRate)} defect rate — ${final.entries || 0} check(s)` },
      ],
    },
    {
      title: 'Top Defects',
      rows: (quality.topDefects || []).length > 0
        ? quality.topDefects.map((d, i) => ({
          label: `${i + 1}. ${d.defect}`,
          value: fmt(d.qty),
          note: 'occurrences',
        }))
        : [{ label: 'No defects recorded', value: '0', note: 'Nothing was logged against this date' }],
    },
    {
      title: 'Finishing & Packing',
      rows: [
        { label: 'Finishing Received', value: `${fmt(finishing.received)} pcs`, note: `${finishing.entries || 0} entr(ies)` },
        { label: 'Finishing Completed', value: `${fmt(finishing.completed)} pcs`, note: `${pctText(finishing.completion)} complete` },
        { label: 'Packed Pieces', value: `${fmt(packing.pieces)} pcs`, note: `${fmt(packing.cartons)} carton(s)` },
        { label: 'Pieces per Carton', value: packing.cartons > 0 ? fmt(packing.pcsPerCarton) : '—', note: 'Average' },
      ],
    },
    {
      title: 'Order Status',
      rows: [
        { label: 'Orders in Book', value: fmt(orders.orders), note: `${orders.buyers || 0} buyer(s), ${orders.styles || 0} style(s)` },
        { label: 'Order Quantity', value: `${fmt(orders.orderQty)} pcs`, note: 'All active orders' },
        { label: 'Packed to Date', value: `${fmt(orders.packed)} pcs`, note: `${pctText(orders.completion)} of order quantity` },
        { label: 'Remaining', value: `${fmt(orders.pending)} pcs`, note: 'Still to be packed' },
      ],
    },
  ];
}

// ---- Plain text ------------------------------------------------------------

/** The report as plain text — the email's text/plain part. */
export function reportToText(report = {}) {
  const line = '='.repeat(64);
  const out = [
    line,
    report.factoryName ? report.factoryName.toUpperCase() : 'DAILY PRODUCTION REPORT',
    `Daily Production & Quality Report`,
    reportDateLabel(report.date),
    line,
    '',
    `OVERALL STATUS: ${report.verdict?.label || ''}`,
    report.verdict?.note ? `(${report.verdict.note})` : '',
    '',
  ];

  reportSections(report).forEach((section) => {
    out.push(`-- ${section.title.toUpperCase()} ${'-'.repeat(Math.max(0, 60 - section.title.length))}`);
    section.rows.forEach((row) => {
      out.push(`  ${row.label.padEnd(30, ' ')} ${String(row.value).padEnd(16, ' ')} ${row.note || ''}`);
    });
    out.push('');
  });

  out.push(line);
  out.push('This report was generated automatically by the Garments Production ERP.');
  out.push('Figures cover the selected date only and are read directly from the factory records.');
  out.push(line);
  return out.filter((l) => l !== undefined).join('\n');
}

// ---- HTML ------------------------------------------------------------------

/** Escapes text for safe interpolation into HTML. */
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const VERDICT_COLOUR = {
  good: '#0f9d58',
  watch: '#f4b400',
  action: '#db4437',
  empty: '#6b7280',
};

/**
 * The report as a styled HTML email.
 *
 * Table-based with inline styles throughout: see the note at the top of this file.
 * The layout is a header band, a verdict banner, then one table per section, so it
 * reads as a management summary rather than a data dump.
 */
export function reportToHtml(report = {}) {
  const verdict = report.verdict || { label: '', note: '', key: 'empty' };
  const colour = VERDICT_COLOUR[verdict.key] || VERDICT_COLOUR.empty;
  const dateLabel = reportDateLabel(report.date);

  const sectionHtml = reportSections(report).map((section) => `
    <tr>
      <td style="padding:20px 24px 6px 24px;">
        <div style="font:700 12px Arial,Helvetica,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5b6b7c;border-bottom:2px solid #e6e9ed;padding-bottom:6px;">
          ${esc(section.title)}
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:6px 24px 0 24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          ${section.rows.map((row) => `
          <tr>
            <td style="padding:7px 8px 7px 0;font:400 13px Arial,Helvetica,sans-serif;color:#33414f;border-bottom:1px solid #f0f3f6;width:46%;">${esc(row.label)}</td>
            <td style="padding:7px 8px;font:700 13px 'Courier New',monospace;color:#0b0f14;border-bottom:1px solid #f0f3f6;text-align:right;white-space:nowrap;">${esc(row.value)}</td>
            <td style="padding:7px 0 7px 8px;font:400 11px Arial,Helvetica,sans-serif;color:#8794a3;border-bottom:1px solid #f0f3f6;">${esc(row.note || '')}</td>
          </tr>`).join('')}
        </table>
      </td>
    </tr>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(reportSubject(report))}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:24px 12px;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #e2e7ec;border-radius:10px;overflow:hidden;">

        <!-- Header -->
        <tr>
          <td style="background:#111820;padding:22px 24px;">
            <div style="font:700 11px Arial,Helvetica,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#7dd3fc;">
              ${esc(report.factoryName || 'Garments Production ERP')}
            </div>
            <div style="font:700 21px Arial,Helvetica,sans-serif;color:#ffffff;padding-top:6px;">
              Daily Production &amp; Quality Report
            </div>
            <div style="font:400 13px Arial,Helvetica,sans-serif;color:#9aa5b1;padding-top:4px;">
              ${esc(dateLabel)}
            </div>
          </td>
        </tr>

        <!-- Verdict -->
        <tr>
          <td style="padding:18px 24px 0 24px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-left:5px solid ${colour};background:#fafbfc;">
              <tr>
                <td style="padding:12px 14px;">
                  <div style="font:700 14px Arial,Helvetica,sans-serif;color:${colour};letter-spacing:.04em;">
                    ${esc(verdict.label)}
                  </div>
                  <div style="font:400 12px Arial,Helvetica,sans-serif;color:#4a5765;padding-top:3px;line-height:1.5;">
                    ${esc(verdict.note || '')}
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        ${sectionHtml}

        <!-- Footer -->
        <tr>
          <td style="padding:22px 24px 26px 24px;">
            <div style="border-top:1px solid #e6e9ed;padding-top:14px;font:400 11px Arial,Helvetica,sans-serif;color:#8794a3;line-height:1.6;">
              This report was generated automatically by the Garments Production ERP.<br />
              Figures cover ${esc(dateLabel)} only and are read directly from the factory records.<br />
              Defect Rate counts <strong>pieces</strong> that failed; DHU counts <strong>defects found</strong> per 100 pieces.
            </div>
          </td>
        </tr>

      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
