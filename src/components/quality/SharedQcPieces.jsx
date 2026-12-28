import { computeQcFive } from '../../config/hourlyEntryMode';
import { DEFECT_CATEGORIES, SEVERITIES } from '../../config/qualityEngine';

/**
 * THE SHARED QC PIECE — one colour card, one defect row, one OK strip.
 *
 * The QC Product Check (Daily Production) and the Quality Inspection form are two
 * entry points to the same record, so they may not draw the same figures two
 * different ways. Everything visual and every formula lives here once; each screen
 * only supplies the current values and an onChange, and keeps its OWN state. That
 * is what makes a check entered on either screen indistinguishable once saved.
 *
 * The one calculation, stated once:
 *
 *   OK Pcs = Total Checked - (Alter Pcs + Defect / Reject Pcs + Rework Pcs)
 *
 * NAMING. The two screens call the same four figures slightly differently in their
 * own headers, so the labels are props with one default, rather than two forks of
 * this file:
 *
 *   totalLabel    "Total Checked"                      (inspection)
 *                 "Total Check Quantity"               (QC Product Check)
 *   reworkLabel   "Rework Pcs"                         (inspection)
 *                 "Rework / Re-check"                  (QC Product Check)
 */

/** The colour card's own figures, for one colour: the four typed counts and OK. */
export function colourCardFigures(row = {}) {
  const five = computeQcFive({
    totalChecked: row.checked,
    alterPcs: row.alter,
    defectPcs: row.defect,
    reworkPcs: row.rework,
  });
  return {
    checked: five.totalChecked,
    alter: five.alterPcs,
    defect: five.defectPcs,
    rework: five.reworkPcs,
    okPcs: five.okPcs,
    passRate: five.passRate,
    faultRate: five.alterRate,
    faultPcs: five.alterPcs + five.defectPcs + five.reworkPcs,
  };
}

/**
 * One colour's card: Total Checked, Alter Pcs, Defect / Reject Pcs and Rework Pcs
 * typed, then OK Pcs / Check Complete calculated on the SAME row as Rework, with
 * the three metrics stacked vertically in a compact card beside it.
 *
 * The typed boxes are `type="number"` inputs the caller controls; the OK box is
 * read-only, so a figure is never typed twice.
 */
export function ColourCard({
  colour,
  row = {},
  onChange,
  totalLabel = 'Total Checked',
  reworkLabel = 'Rework Pcs',
  // TWO boxes (Total Checked + Alter / Defect) for an Inline Check, FIVE for an
  // End Line / Final QC Check. The caller decides from the Check Type.
  twoBox = false,
}) {
  const figures = colourCardFigures(row);
  const checked = figures.checked;
  const set = (field) => (event) => onChange?.(field, event.target.value);

  return (
    <div className="qc-color-data" data-colour={colour}>
      <div className="qc-color-data-head">
        <span className="qc-color-data-name">{colour}</span>
      </div>
      <div className="qc-color-data-grid qc-color-data-stack">
        <label className="form-field qc-cell qc-total">
          <span>{totalLabel}</span>
          <input
            type="number"
            min="0"
            value={row.checked ?? ''}
            onChange={set('checked')}
            placeholder="e.g. 500"
            aria-label={`${colour} total checked`}
          />
        </label>
        {twoBox ? (
          <label className="form-field qc-cell qc-alter">
            <span>Alter / Defect Pcs</span>
            <input
              type="number"
              min="0"
              value={row.alter ?? ''}
              onChange={set('alter')}
              placeholder="e.g. 15"
              aria-label={`${colour} alter or defect pieces`}
            />
          </label>
        ) : (
          <>
        <label className="form-field qc-cell qc-alter">
          <span>Alter Pcs</span>
          <input
            type="number"
            min="0"
            value={row.alter ?? ''}
            onChange={set('alter')}
            placeholder="e.g. 15"
            aria-label={`${colour} alter pieces`}
          />
        </label>
        <label className="form-field qc-cell qc-defect">
          <span>Defect / Reject Pcs</span>
          <input
            type="number"
            min="0"
            value={row.defect ?? ''}
            onChange={set('defect')}
            placeholder="e.g. 9"
            aria-label={`${colour} defect or reject pieces`}
          />
        </label>
        <label className="form-field qc-cell qc-rework">
          <span>{reworkLabel}</span>
          <input
            type="number"
            min="0"
            value={row.rework ?? ''}
            onChange={set('rework')}
            placeholder="e.g. 5"
            aria-label={`${colour} rework pieces`}
          />
        </label>
          </>
        )}
        {/* OK Pcs / Check Complete is the LAST field of the row — directly beside
            Rework / Re-check — and the compact metrics card follows it as the final
            cell, so nothing drops to a line of its own. */}
        <label className="form-field qc-cell qc-ok">
          <span>OK Pcs / Check Complete <em className="auto-note">(auto)</em></span>
          <input
            value={figures.okPcs.toLocaleString()}
            readOnly
            disabled
            placeholder="0"
            aria-label={`${colour} OK pcs or check complete`}
          />
        </label>
        <div className="qc-color-metrics" aria-label={`${colour} calculated figures`}>
          <div className="qc-color-metric">
            <span>Pass Rate</span>
            <strong className={checked <= 0 ? 'qc-metric-idle' : (figures.passRate >= 90 ? 'dp-good' : 'dp-bad')}>
              {figures.passRate}%
            </strong>
          </div>
          <div className="qc-color-metric">
            <span>Defect / Alter Rate</span>
            <strong className={checked <= 0 ? 'qc-metric-idle' : (figures.faultRate > 8 ? 'dp-bad' : 'dp-good')}>
              {figures.faultRate}%
            </strong>
          </div>
          <div className="qc-color-metric">
            <span>OK Pcs</span>
            <strong className={checked > 0 ? 'dp-good' : 'qc-metric-idle'}>
              {figures.okPcs.toLocaleString()}
            </strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The read-only TOTAL card closing the colour list — the sum of every card. */
export function ColourTotalsCard({ totals = {}, totalLabel = 'Total Checked', reworkLabel = 'Rework Pcs', twoBox = false }) {
  const checked = Math.max(0, Number(totals.checked) || 0);
  const alter = Math.max(0, Number(totals.alter) || 0);
  const defect = Math.max(0, Number(totals.defect) || 0);
  const rework = Math.max(0, Number(totals.rework) || 0);
  const figures = colourCardFigures({ checked, alter, defect, rework });
  return (
    <div className="qc-color-data qc-color-data-total">
      <div className="qc-color-data-head">
        <span className="qc-color-data-name">Total</span>
      </div>
      <div className="qc-color-data-grid qc-color-data-stack">
        <div className="qc-color-total-cell"><span>{totalLabel}</span><strong>{checked.toLocaleString()}</strong></div>
        {twoBox ? (
          <div className="qc-color-total-cell"><span>Alter / Defect Pcs</span><strong>{(alter + defect).toLocaleString()}</strong></div>
        ) : (
          <>
        <div className="qc-color-total-cell"><span>Alter Pcs</span><strong>{alter.toLocaleString()}</strong></div>
        <div className="qc-color-total-cell"><span>Defect / Reject Pcs</span><strong>{defect.toLocaleString()}</strong></div>
        <div className="qc-color-total-cell"><span>{reworkLabel}</span><strong>{rework.toLocaleString()}</strong></div>
          </>
        )}
        {/* The same arrangement as a colour card: the OK figure closes the field
            row, with the compact combined metrics beside it. */}
        <div className="qc-color-total-cell"><span>OK Pcs / Check Complete</span><strong>{figures.okPcs.toLocaleString()}</strong></div>
        <div className="qc-color-metrics" aria-label="Combined calculated figures">
          <div className="qc-color-metric">
            <span>Pass Rate</span>
            <strong>{figures.passRate}%</strong>
          </div>
          <div className="qc-color-metric">
            <span>Defect / Alter Rate</span>
            <strong>{figures.faultRate}%</strong>
          </div>
          <div className="qc-color-metric">
            <span>OK Pcs</span>
            <strong>{figures.okPcs.toLocaleString()}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The calculated strip under the colour cards: what was checked and every fault
 * bucket, then the auto OK Pcs / Check Complete. Read-only throughout.
 */
export function OkPcsStrip({ totals = {}, totalLabel = 'Total Checked', reworkLabel = 'Rework Pcs', fromColours = false }) {
  const figures = colourCardFigures(totals);
  const hint = fromColours ? 'Sum of the colour cards.' : '';
  return (
    <div className="qm-form-grid qm-ok-grid">
      <label className="form-field">
        <span>{totalLabel}</span>
        <input value={figures.checked} readOnly placeholder="0" aria-label="Total checked" />
        {hint && <em className="qm-hint">{hint}</em>}
      </label>
      <label className="form-field">
        <span>Alter Pcs</span>
        <input value={figures.alter} readOnly placeholder="0" aria-label="Alter pcs total" />
      </label>
      <label className="form-field">
        <span>Defect / Reject Pcs</span>
        <input value={figures.defect} readOnly placeholder="0" aria-label="Defect or reject pcs total" />
      </label>
      <label className="form-field">
        <span>{reworkLabel}</span>
        <input value={figures.rework} readOnly placeholder="0" aria-label="Rework pcs total" />
      </label>
      <label className="form-field">
        <span>OK Pcs / Check Complete</span>
        <input value={figures.okPcs} readOnly placeholder="0" aria-label="OK pcs or check complete" />
        <em className="qm-hint">{`${totalLabel} − (Alter + Defect / Reject + Rework)`}</em>
      </label>
    </div>
  );
}

/**
 * ONE defect row — the standard four columns plus the remove control:
 *
 *   Defect Type (searchable select) | Category | Severity | Qty | ×
 *
 * Identical on both screens, so a row is classified the same way whichever form
 * recorded it.
 */
export function DefectRow({
  index,
  row = {},
  onChange,
  defectTypes = [],
  className = '',
}) {
  const label = (name) => `${name} for row ${index + 1}`;
  return (
    <div className={`qc-defect-row ${className}`.trim()} key={`defect-${index}`}>
      <label className="form-field qc-defect-cell qc-defect-name">
        <span>Defect Type</span>
        <select
          value={row.name || ''}
          onChange={(e) => onChange?.(index, { name: e.target.value })}
          aria-label={label('Defect type')}
        >
          <option value="">Select defect type</option>
          {defectTypes.map((type) => (
            <option key={type} value={type}>{type}</option>
          ))}
        </select>
      </label>
      <label className="form-field qc-defect-cell qc-defect-category">
        <span>Category</span>
        <select
          value={row.category || ''}
          onChange={(e) => onChange?.(index, { category: e.target.value })}
          aria-label={label('Category')}
        >
          <option value="">Select category</option>
          {DEFECT_CATEGORIES.map((category) => (
            <option key={category.label} value={category.label}>{category.label}</option>
          ))}
        </select>
      </label>
      <label className="form-field qc-defect-cell qc-defect-severity">
        <span>Severity</span>
        <select
          value={row.severity || 'Major'}
          onChange={(e) => onChange?.(index, { severity: e.target.value })}
          aria-label={label('Severity')}
        >
          {SEVERITIES.map((severity) => (
            <option key={severity} value={severity}>{severity}</option>
          ))}
        </select>
      </label>
      <label className="form-field qc-defect-cell qc-defect-qty">
        <span>Qty</span>
        <input
          type="number"
          min="0"
          value={row.qty ?? ''}
          onChange={(e) => onChange?.(index, { qty: e.target.value })}
          placeholder="e.g. 3"
          aria-label={`Pieces with defect, row ${index + 1}`}
        />
      </label>
      <button
        type="button"
        className="btn btn-mini btn-outline qc-defect-remove"
        onClick={() => onChange?.(index, { __remove: true })}
        aria-label={`Remove defect row ${index + 1}`}
      >
        ×
      </button>
    </div>
  );
}

/**
 * The "Defects Found" list: the rows, then "+ Add defect row".
 *
 * `onChange(index, patch)` is called with `{ __remove: true }` when a row's remove
 * button is pressed, so the caller keeps ownership of its own state.
 */
export function DefectList({
  rows = [],
  onChange,
  onAdd,
  defectTypes = [],
  emptyText = 'No defect rows yet.',
  addLabel = '+ Add defect row',
  className = '',
}) {
  return (
    <div className={`qc-defect-list ${className}`.trim()}>
      {rows.length === 0 && <p className="qm-hint">{emptyText}</p>}
      {rows.map((row, index) => (
        <DefectRow
          key={`defect-${index}`}
          index={index}
          row={row}
          onChange={onChange}
          defectTypes={defectTypes}
        />
      ))}
      <button type="button" className="btn btn-mini btn-outline qc-defect-add" onClick={onAdd}>
        {addLabel}
      </button>
    </div>
  );
}
