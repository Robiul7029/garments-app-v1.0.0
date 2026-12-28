/**
 * ROBIUL GARMENTS ERP — Quality Management report export.
 *
 * Three outputs from ONE report structure (`buildReport` in
 * `config/qualityEngine`), so the Excel sheet, the CSV file and the printed PDF
 * can never disagree about a figure:
 *
 *   Excel  a styled .xlsx: title band, the KPI block, the grouped table, the
 *          inspection detail and, where relevant, the rework or Pareto table
 *   CSV    the same grouped table as plain comma-separated text
 *   PDF    the browser's own print dialog on a purpose-built HTML document —
 *          there is no PDF writer in this app's dependencies, and "Export to
 *          PDF" to the person clicking it means a printable sheet they can save
 *          as PDF, which is exactly what this produces
 *
 * Every label is English, and the column order comes from the report itself, so
 * the file a manager opens matches the screen a supervisor just read.
 */

import XLSX from 'xlsx-js-style';

const INK = {
  ink: 'FF0F172A', slate: 'FF334155', muted: 'FF64748B', line: 'FFCBD5E1',
  band: 'FFF1F5F9', head: 'FF1E2A4A', good: 'FF047857', bad: 'FFB91C1C', white: 'FFFFFFFF',
};

const BORDER = {
  top: { style: 'thin', color: { rgb: INK.line } },
  bottom: { style: 'thin', color: { rgb: INK.line } },
  left: { style: 'thin', color: { rgb: INK.line } },
  right: { style: 'thin', color: { rgb: INK.line } },
};

const boxed = (extra = {}) => ({ border: BORDER, alignment: { vertical: 'center', wrapText: true }, ...extra });

/** A filename-safe stamp from the report range. */
export function qualityStamp(filters = {}) {
  if (filters.date) return filters.date;
  if (filters.from || filters.to) return `${filters.from || 'start'}_to_${filters.to || 'end'}`;
  return new Date().toISOString().slice(0, 10);
}

/** One worksheet for a quality report. */
export function buildQualitySheet(report = {}, filters = {}) {
  const rows = [];
  const width = Math.max(report.group?.columns?.length || 1, 6);

  rows.push([{
    v: report.label || 'Quality Report',
    s: boxed({ font: { bold: true, sz: 15, color: { rgb: INK.ink } } }),
  }]);
  rows.push([{
    v: `${report.description || ''} · Generated ${new Date().toLocaleString()}`,
    s: boxed({ font: { italic: true, sz: 10, color: { rgb: INK.muted } } }),
  }]);
  rows.push([]);

  const s = report.summary || {};
  [
    ['Total Inspected Qty', s.checked ?? 0],
    ['Total Passed Qty', s.passed ?? 0],
    ['Total Defect Qty', s.defective ?? 0],
    ['Defect Rate %', `${s.defectRate ?? 0}%`],
    ['DHU', s.dhu ?? 0],
    ['Rework Qty', s.rework ?? 0],
    ['Rejection Qty', s.rejected ?? 0],
    ['First Pass Yield %', `${s.fpy ?? 0}%`],
    ['Critical Defects', s.critical ?? 0],
    ['Inspections', s.entries ?? 0],
  ].forEach(([label, value]) => {
    rows.push([
      { v: label, s: boxed({ font: { bold: true, color: { rgb: INK.slate } }, fill: { fgColor: { rgb: INK.band } } }) },
      { v: value, s: boxed({ font: { bold: true, color: { rgb: INK.ink } } }) },
    ]);
  });
  rows.push([]);

  const pushTable = (table) => {
    if (!table?.columns?.length) return;
    rows.push([{
      v: table.label || 'Table',
      s: boxed({ font: { bold: true, color: { rgb: INK.white } }, fill: { fgColor: { rgb: INK.head } } }),
    }]);
    rows.push(table.columns.map((c) => ({
      v: c.label,
      s: boxed({
        font: { bold: true, color: { rgb: INK.slate } },
        alignment: { horizontal: c.align === 'right' ? 'right' : 'left', vertical: 'center', wrapText: true },
      }),
    })));
    (table.rows || []).forEach((row, index) => {
      const band = index % 2 === 0 ? INK.white : INK.band;
      rows.push(table.columns.map((c) => {
        const raw = row[c.key];
        const value = raw === undefined || raw === null ? '' : raw;
        return {
          v: value,
          s: boxed({
            fill: { fgColor: { rgb: band } },
            alignment: { horizontal: c.align === 'right' ? 'right' : 'left', vertical: 'center' },
          }),
        };
      }));
    });
    rows.push([]);
  };

  pushTable(report.group);
  if (report.group !== report.detail) pushTable(report.detail);

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = Array.from({ length: width }, (_, i) => ({ wch: i === 0 ? 22 : 15 }));
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: width - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: width - 1 } },
  ];
  return sheet;
}

/** Downloads a report as a styled .xlsx workbook. */
export function downloadQualityExcel(report, filters = {}) {
  if (!report || !(report.group?.rows?.length || report.detail?.rows?.length)) {
    if (typeof window !== 'undefined') window.alert('There is no data to export for these filters.');
    return;
  }
  const workbook = XLSX.utils.book_new();
  const sheetName = String(report.label || 'Quality Report').replace(/[\\/?*[\]:]/g, '-').slice(0, 31);
  XLSX.utils.book_append_sheet(workbook, buildQualitySheet(report, filters), sheetName);
  XLSX.writeFile(workbook, `quality-${report.key || 'report'}-${qualityStamp(filters)}.xlsx`);
}

const csvCell = (value) => {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Downloads the grouped table of a report as CSV. */
export function downloadQualityCsv(report, filters = {}) {
  const table = report?.group;
  if (!table || !table.rows?.length) {
    if (typeof window !== 'undefined') window.alert('There is no data to export for these filters.');
    return;
  }
  const lines = [
    table.columns.map((c) => csvCell(c.label)).join(','),
    ...table.rows.map((row) => table.columns.map((c) => csvCell(row[c.key])).join(',')),
  ];
  const blob = new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `quality-${report.key || 'report'}-${qualityStamp(filters)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Downloads the report as a print-ready PDF (via the browser's print dialog). */
export function downloadQualityPdf(report, filters = {}) {
  if (typeof window === 'undefined') return;
  if (!report?.summary) return;
  const esc = (value) => String(value ?? '').replace(/[&<>"]/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]
  ));
  const s = report.summary;
  const tableHtml = (table) => {
    if (!table?.columns?.length) return '';
    return `<h2>${esc(table.label)}</h2>
      <table><thead><tr>${table.columns.map((c) => `<th class="${c.align === 'right' ? 'right' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${(table.rows || []).map((row) => `<tr>${table.columns.map((c) => `<td class="${c.align === 'right' ? 'right' : ''}">${esc(row[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  };

  const html = `<!doctype html>
<html><head><meta charset="utf-8" /><title>${esc(report.label)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 16px; }
  h1 { font-size: 17px; margin: 0 0 2px; }
  h2 { font-size: 12px; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .04em; color: #334155; }
  p.sub { font-size: 11px; color: #64748b; margin: 0 0 12px; }
  .kpis { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 6px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 11px; min-width: 128px; }
  .kpi span { display: block; font-size: 9px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
  .kpi strong { font-size: 16px; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5px; margin-bottom: 4px; }
  th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; }
  th { background: #1e2a4a; color: #fff; font-weight: 600; }
  .right { text-align: right; }
</style></head>
<body>
  <h1>${esc(report.label)}</h1>
  <p class="sub">${esc(report.description || '')} · Generated ${esc(new Date().toLocaleString())}</p>
  <div class="kpis">
    <div class="kpi"><span>Inspected Qty</span><strong>${(s.checked ?? 0).toLocaleString()}</strong></div>
    <div class="kpi"><span>Passed Qty</span><strong>${(s.passed ?? 0).toLocaleString()}</strong></div>
    <div class="kpi"><span>Defect Qty</span><strong>${(s.defective ?? 0).toLocaleString()}</strong></div>
    <div class="kpi"><span>Defect Rate</span><strong>${s.defectRate ?? 0}%</strong></div>
    <div class="kpi"><span>DHU</span><strong>${s.dhu ?? 0}</strong></div>
    <div class="kpi"><span>Rework Qty</span><strong>${(s.rework ?? 0).toLocaleString()}</strong></div>
    <div class="kpi"><span>Rejection Qty</span><strong>${(s.rejected ?? 0).toLocaleString()}</strong></div>
    <div class="kpi"><span>First Pass Yield</span><strong>${s.fpy ?? 0}%</strong></div>
  </div>
  ${tableHtml(report.group)}
  ${report.group !== report.detail ? tableHtml(report.detail) : ''}
  <script>window.onload = function () { window.print(); };</script>
</body></html>`;

  const win = window.open('', '_blank');
  if (!win) {
    window.alert('The print window was blocked. Allow pop-ups for this site to export the PDF.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
