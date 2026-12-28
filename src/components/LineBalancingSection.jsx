import React, { useEffect, useMemo, useState } from 'react';
import { evaluateSmvTotal } from '../config/smvTargetEngine';
import {
  DEFAULT_WORKING_DAYS,
  openLineBalancingSummary,
  printLineBalancingSummary,
} from '../utils/targetSummaryPrint';

/**
 * Smart Line Balancing & Target Generator.
 *
 * The planning half of the Capacity & Target module: it takes the total SMV of
 * the process sheet that is currently in view and answers the three questions a
 * line is actually planned from —
 *
 *   Daily Target      minutes available ÷ total SMV, at the efficiency allowed
 *   Hourly Target     the daily figure spread over the shift
 *   Operator Load     the SMV one operator carries (total SMV ÷ manpower)
 *
 * WHY IT DERIVES FROM THE SAME FORMULA AS THE CAPACITY PANEL
 * ---------------------------------------------------------
 * The figures follow the shared SMV engine's own rules — minutes available is
 * manpower × hours × 60, and the efficiency allowance is applied to the
 * 100%-efficiency capacity — so this section and the Capacity panel beside it
 * cannot drift apart on what a line is supposed to produce. The two are expected
 * to move together as the inputs change; that is the point of them sitting in one
 * module.
 *
 * The figures are LIVE: they recalculate as the inputs are typed. The Calculate
 * button is kept because the brief asks for it and because an explicit "now go"
 * reads naturally to a supervisor, but it does not gate the result.
 */
export default function LineBalancingSection({
  totalSMV = 0,
  activeSheetId = '',
  activeStyle = '',
  operationsList = [],
  // The unit the sheet was written in. The total is stored in minutes, but a sheet
  // built elsewhere may hand over a raw seconds figure — this is what lets the
  // section read it correctly instead of dividing 4320 by the SMV as if it were
  // 4320 minutes.
  smvUnit,
  // Lets the page seed the boxes from the agreed capacity settings, so this
  // section and the Capacity panel open on the same manpower/hours/efficiency
  // instead of quietly planning a different line.
  defaults = {},
  readOnly = false,
  // Identity of the ORDER / STYLE the figures belong to, printed on the floor sheet so the
  // supervisor holding the paper knows which style it is for. Read from the order when one
  // is selected, otherwise the style code alone.
  orderInfo = {},
  // Working days a month is planned on. Passed in so a factory with a different month
  // length prints and shows its own number rather than this module's default.
  workingDays = DEFAULT_WORKING_DAYS,
  // The percentage buffer in force for the sheet, so the printed sheet can state it.
  bufferPct = 0,
  // Writes this plan to the database against the style. The PAGE owns the Firestore write
  // (it already holds the process sheet, the order and the capacity record), so this
  // section only asks for it and reports back whatever the page returns — one save, not
  // two components each writing a partial copy.
  onSave,
  canSave = false,
  saving = false,
  // True while the MASTER save at the top ("Save targets for this style") is running.
  // That save now writes this plan too, so this section's buttons are held down rather
  // than inviting a duplicate click.
  masterSaving = false,
  // When this style's plan was last written, ISO string or ''. `null` means the style
  // has never been saved — which is not the same as "saved a moment ago".
  savedAt = '',
  // The figures that were written, as { totalSmv, manpower, workingHours, efficiency,
  // operationCount, sheetId }. Compared with what is on screen to tell "saved" from
  // "unsaved changes" — the difference between the two is the whole reason the indicator
  // exists, so it must not be guessed from `savedAt` alone.
  savedPlan,
  // The page's own verdict on whether the plan on screen differs from what was written.
  // When supplied it WINS, so this section and the Capacity panel agree by construction
  // rather than by two comparisons that happen to be written the same way.
  unsavedChanges,
  // The orders the search box can offer, as { value, label, hint }. Only used to say
  // "no match" helpfully and to list the matches while typing.
  orderOptions = [],
  // Opens the sheet that matches a search term. The PAGE owns the sheet collection, so it
  // resolves the term; this section only reports what was typed.
  onSelectOrder,
  // Reports the inputs as they are typed, so the page holds the figures actually on screen
  // rather than a copy that was seeded once and then drifted. Fired on every change.
  onPlanChange,
}) {
  // Feedback for the two explicit actions. Kept local because they describe THIS section's
  // toolbar (a print that could not open a window, a save that the user just triggered),
  // not the page-wide notice the upload journey uses.
  const [actionMessage, setActionMessage] = useState('');
  // The Order / Style search at the head of the module. Filtering here is instant on what
  // the user types; choosing a result opens that sheet, so the figures below jump to the
  // requested style without leaving the page.
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  // Seeds from the capacity inputs already in force, so this section and the
  // Capacity panel plan the SAME line instead of quietly using their own
  // defaults. A blank box is treated as "nothing agreed yet" and falls through to
  // the default — a saved capacity only fails to seed when it is genuinely empty.
  const seed = (key, fallback) => {
    const v = defaults?.[key];
    if (v === undefined || v === null || v === '') return fallback;
    return v;
  };
  const [manpower, setManpower] = useState(seed('manpower', 10));
  const [totalSmvInput, setTotalSmvInput] = useState(totalSMV ?? '');
  const [workingHours, setWorkingHours] = useState(seed('workingHours', 10));
  const [efficiency, setEfficiency] = useState(seed('efficiency', 100));
  // The inputs follow the sheet and its agreed capacity, which arrive LIVE from Firestore
  // (the page subscribes to both collections). They are no longer restored from a
  // per-browser `process-sheet-line-balancing-state` copy: that made two devices plan the
  // same style from different numbers, and showed figures for a sheet edited elsewhere as
  // if nothing had changed. What this section plans with is now what the cloud says.
  useEffect(() => {
    setManpower(seed('manpower', 10));
    setWorkingHours(seed('workingHours', 10));
    setEfficiency(seed('efficiency', 100));
    setTotalSmvInput(totalSMV ?? '');
  }, [activeSheetId, totalSMV, defaults?.manpower, defaults?.workingHours, defaults?.efficiency]);
  // The hour and efficiency boxes default to the SAME constants the calculation
  // falls back to. If they defaulted to anything else, a blank box would display
  // one number and be computed with another.
  // Normalised through the engine, so a seconds-valued sheet is converted once
  // here rather than being trusted to have arrived in minutes.
  const smv = evaluateSmvTotal(totalSmvInput, smvUnit);
  const people = Number(manpower) || 0;
  const hours = Number(workingHours) || 0;
  const eff = Number(efficiency) || 0;

  // Mirrors capacitySettings(): a blank or nonsensical box falls back to the
  // factory default rather than silently planning a zero-piece day.
  const safeHours = hours > 0 ? hours : 10;
  const safeEff = eff > 0 ? Math.min(100, eff) : 100;
  const safePeople = people > 0 ? people : 0;

  // Report the live plan up to the page, so a master save writes what is on screen. Keyed
  // on the three values, so it fires once per change and not on every unrelated render.
  useEffect(() => {
    if (typeof onPlanChange !== 'function') return;
    onPlanChange({ manpower: safePeople, workingHours: safeHours, efficiency: safeEff });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safePeople, safeHours, safeEff]);

  const hasSmv = smv > 0;
  // Blank hours/efficiency are covered by the fallbacks above, so only a missing
  // SMV or a missing manpower genuinely stop a plan being drawn.
  const usable = hasSmv && people > 0;

  const days = Math.max(1, Number(workingDays) || DEFAULT_WORKING_DAYS);

  const result = useMemo(() => {
    const availableMinutes = people * safeHours * 60 * (safeEff / 100);
    if (!usable) {
      return { dailyTarget: 0, hourlyTarget: 0, monthlyTarget: 0, availableMinutes, targetSMVPerOperator: '0.00' };
    }
    const dailyTarget = Math.floor(availableMinutes / smv);
    const hourlyTarget = Math.floor(dailyTarget / safeHours);
    return {
      dailyTarget,
      hourlyTarget,
      monthlyTarget: dailyTarget * days,
      availableMinutes,
      // Minutes of work each operator carries — the figure a line is balanced
      // against.
      targetSMVPerOperator: (smv / people).toFixed(2),
    };
  }, [usable, people, safeHours, safeEff, smv, days]);

  /** The operations the printed breakdown lists — named rows only, as on screen. */
  const breakdown = useMemo(
    () => (operationsList || []).filter((operation) => String(operation?.operation || '').trim() !== ''),
    [operationsList],
  );

  /**
   * The search results. Matched on the style code AND the order number, in either order,
   * because a supervisor reads one and types the other. The term is not trimmed away — a
   * leading space is usually a copy-paste artefact and does not mean "no match".
   */
  const searchTerm = search.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!searchTerm) return [];
    return (orderOptions || [])
      .filter((option) => {
        const haystack = `${option.value || ''} ${option.label || ''} ${option.hint || ''}`.toLowerCase();
        return haystack.includes(searchTerm);
      })
      .slice(0, 8);
  }, [orderOptions, searchTerm]);

  // When a save completes the page stamps the values it WROTE as `savedPlan` alongside the
  // stamp, so this section can compare them with what is on screen now. Nothing is stored
  // about the record itself — only the four figures and the SMV that were saved.
  // `savedPlan` is undefined when the page has no record of the write, in which case a
  // completed save is taken at its word.
  const hasSaved = Boolean(savedAt);
  const isDirty = useMemo(() => {
    if (!hasSaved) return false;
    if (typeof unsavedChanges === 'boolean') return unsavedChanges;
    if (!savedPlan) return false;
    const same = (a, b) => String(a ?? '') === String(b ?? '');
    return !(
      same(savedPlan.totalSmv, smv)
      && same(savedPlan.manpower, people)
      && same(savedPlan.workingHours, safeHours)
      && same(savedPlan.efficiency, safeEff)
      && same(savedPlan.operationCount, breakdown.length)
      && same(savedPlan.sheetId, activeSheetId)
    );
  }, [hasSaved, unsavedChanges, savedPlan, smv, people, safeHours, safeEff, breakdown.length, activeSheetId]);
  /** The clock time a save completed, for the two status wordings below. */
  const savedTimeLabel = (() => {
    const stamp = new Date(savedAt);
    if (!savedAt || Number.isNaN(stamp.getTime())) return '';
    return stamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  })();
  // "Saved at 08:25 PM" / "edited since it was saved at 08:25 PM" — the second must not be
  // shown when nothing HAS been edited, or a clean save reads as a warning.
  const dirtyLabel = savedTimeLabel
    ? `edited since it was saved at ${savedTimeLabel}`
    : 'edited since it was saved';
  const cleanLabel = savedTimeLabel ? `saved at ${savedTimeLabel}` : 'saved';

  /**
   * The payload both print actions send. Built ONCE from the figures this section is
   * showing, so the paper and the screen cannot disagree: every number below is the one
   * already rendered above the buttons.
   */
  const printPayload = useMemo(() => ({
    style: orderInfo.style || activeStyle || '',
    buyer: orderInfo.buyer || '',
    orderNo: orderInfo.orderNo || '',
    date: new Date().toISOString().slice(0, 10),
    workingDays: days,
    bufferPct: Number(bufferPct) || 0,
    figures: {
      hourlyTarget: result.hourlyTarget,
      dailyTarget: result.dailyTarget,
      monthlyTarget: result.monthlyTarget,
      totalSmv: smv,
      manpower: people,
      workingHours: safeHours,
      efficiency: safeEff,
      availableMinutes: result.availableMinutes,
      smvPerOperator: result.targetSMVPerOperator,
    },
    operations: breakdown,
  }), [orderInfo, activeStyle, days, bufferPct, result, smv, people, safeHours, safeEff, breakdown]);

  function handlePrint() {
    setActionMessage('');
    if (!usable) return;
    const opened = printLineBalancingSummary(printPayload);
    if (!opened) setActionMessage('The browser blocked the print window. Allow pop-ups for this site and try again.');
  }

  function handleExportPdf() {
    setActionMessage('');
    if (!usable) return;
    const opened = openLineBalancingSummary(printPayload);
    if (!opened) setActionMessage('The browser blocked the summary window. Allow pop-ups for this site and try again.');
  }

  /** Hands the save to the page, which owns the Firestore write. */
  async function handleSave() {
    if (typeof onSave !== 'function') return;
    setActionMessage('');
    try {
      const saved = await onSave({
        manpower: people,
        workingHours: safeHours,
        efficiency: safeEff,
        totalSmv: smv,
        operations: breakdown,
        figures: result,
        printPayload,
      });
      // The page reports the outcome it actually observed; only a handler that returns
      // nothing is acknowledged here. A handler that reports a failure leaves the
      // fields unlocked, so the figures can be corrected and saved again.
      const failed = typeof saved === 'string' && /could not|failed|error/i.test(saved);
      if (!failed) {
        // Saved: the inputs lock and the Save button becomes Edit.
        setEditing(false);
        if (saved === undefined) setActionMessage('Line balancing saved. It is listed under Uploaded Sheets.');
      }
    } catch (error) {
      setActionMessage(error?.message || 'The line balancing could not be saved. Please try again.');
    }
  }

  /** Opens the sheet behind a chosen search result and clears the search. */
  function chooseSearchResult(option) {
    setSearch('');
    setSearchOpen(false);
    setActionMessage('');
    if (typeof onSelectOrder === 'function') onSelectOrder(option.value);
  }

  function submitSearch(event) {
    event.preventDefault();
    if (!searchTerm) return;
    if (searchMatches.length > 0) {
      chooseSearchResult(searchMatches[0]);
      return;
    }
    setActionMessage(`No Process Sheet or Style No matches "${search.trim()}". Check the style code.`);
  }

  // Both save buttons are held down while ANY write is running, so a master save and an
  // individual save cannot overlap and produce two competing records.
  const busy = saving || masterSaving;
  // A completed save with nothing changed since means the button has nothing to do.
  const saveDisabled = busy || (hasSaved && !isDirty);

  /**
   * SAVE / EDIT TOGGLE.
   *
   * Once the plan is saved the four planning inputs are LOCKED and the Save button is
   * replaced by Edit, so a saved plan cannot be changed by a stray keystroke. Edit
   * unlocks the same fields in place — no page refresh, no re-selecting the style —
   * and brings Save back. `editing` is the only switch: it is set by Edit, cleared by
   * a successful save, and cleared again whenever the section is pointed at another
   * sheet, so a new style always opens in its own saved (locked) state.
   */
  const [editing, setEditing] = useState(false);
  useEffect(() => { setEditing(false); }, [activeSheetId]);
  // Locked = a saved plan that the user has not asked to edit. A role that may not
  // write is locked by `readOnly` instead, and never sees the toggle.
  const locked = readOnly || (hasSaved && !editing);
  const inputsLocked = locked;

  return (
    <section className="lb-section">
      <header className="lb-head">
        <h4 className="lb-title">⚙️ Smart Line Balancing &amp; Target Generator</h4>
        <span className="lb-sub">
          {activeStyle ? `${activeStyle} · ` : ''}
          {hasSmv ? `Total SMV ${smv}` : 'No SMV yet'}
          {operationsList.length > 0 ? ` · ${operationsList.length} operations` : ''}
        </span>
      </header>

      {/* Order / Style search. Sits at the head of the module so a supervisor can jump
          straight to a style's line balancing without hunting through Uploaded Sheets.
          Results are listed as they type, and the first result opens on Enter. */}
      <form className="lb-search" role="search" onSubmit={submitSearch}>
        <label className="lb-search-field">
          <span className="lb-search-icon" aria-hidden="true">🔍</span>
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); setActionMessage(''); }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => window.setTimeout(() => setSearchOpen(false), 150)}
            placeholder="Search by Style No..."
            aria-label="Search line balancing by Style No"
            autoComplete="off"
          />
          {search && (
            <button
              type="button"
              className="lb-search-clear"
              onClick={() => setSearch('')}
              aria-label="Clear the search"
              title="Clear the search"
            >
              ×
            </button>
          )}
        </label>
        <button type="submit" className="btn btn-outline lb-search-go">Search</button>
        {searchOpen && searchTerm && (
          <ul className="lb-search-results" role="listbox" aria-label="Matching orders">
            {searchMatches.length === 0 && (
              <li className="lb-search-none">No Style No matches “{search.trim()}”.</li>
            )}
            {searchMatches.map((option) => (
              <li key={option.value}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chooseSearchResult(option)}>
                  <span className="lb-search-result-value">{option.value}</span>
                  {option.hint && <span className="lb-search-result-hint">{option.hint}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      {/* The four planning inputs. They LOCK once the plan is saved and unlock again
          from Edit, so a saved plan is never changed by a stray keystroke. */}
      <div className={`lb-inputs${inputsLocked ? ' lb-inputs-locked' : ''}`}>
        <label className="lb-field">
          <span>Total SMV (min)</span>
          <input type="number" min="0" step="0.01" value={totalSmvInput ?? ''} disabled={inputsLocked} onChange={(e) => setTotalSmvInput(e.target.value)} aria-label="Total SMV in minutes" />
        </label>
        <label className="lb-field">
          <span>Total Manpower</span>
          <input
            type="number"
            min="0"
            value={manpower}
            disabled={inputsLocked}
            onChange={(e) => setManpower(e.target.value)}
            placeholder="e.g. 25"
          />
        </label>
        <label className="lb-field">
          <span>Working Hours</span>
          <input
            type="number"
            min="0"
            step="0.5"
            value={workingHours}
            disabled={inputsLocked}
            onChange={(e) => setWorkingHours(e.target.value)}
            placeholder="10"
          />
        </label>
        <label className="lb-field">
          <span>Target Efficiency %</span>
          <input
            type="number"
            min="1"
            max="100"
            value={efficiency}
            disabled={inputsLocked}
            onChange={(e) => setEfficiency(e.target.value)}
            placeholder="100"
          />
        </label>
      </div>
      {canSave && hasSaved && (
        <p className="lb-lock-note" role="status">
          {editing
            ? 'Editing — change the figures, then save to update the database.'
            : 'Saved plan — the figures are locked. Select Edit to change them.'}
        </p>
      )}

      {/* A missing SMV is a normal state — the sheet simply has not been
          uploaded yet — so it is stated plainly under the fields rather than
          raised as a blocking popup the user has to dismiss. */}
      {!hasSmv && (
        <p className="lb-hint" role="status">Select or upload a process sheet to load its total SMV.</p>
      )}

      {usable && (
        <div className="lb-result">
          <h5 className="lb-result-title">📊 Production &amp; Target Summary</h5>
          <p className="lb-plan-note" role="status">Targets update automatically when the selected sheet or planning inputs change.</p>

          <div className="lb-figures">
            <LbFigure
              label="Daily Target"
              value={result.dailyTarget.toLocaleString()}
              unit="pcs"
              tone="good"
            />
            <LbFigure
              label="Hourly Target"
              value={result.hourlyTarget.toLocaleString()}
              unit="pcs/hour"
              tone="info"
            />
            <LbFigure
              label="Monthly Target"
              value={result.monthlyTarget.toLocaleString()}
              unit={`pcs/${days} days`}
              tone="good"
            />
            <LbFigure
              label="Available minutes"
              value={result.availableMinutes.toLocaleString()}
              unit="min"
              tone="muted"
            />
          </div>

          <p className="lb-operator-load">
            <strong>Standard work per operator:</strong>{' '}
            <span className="lb-mono">{result.targetSMVPerOperator}</span> min per operator
            {' · '}
            <strong>Total SMV:</strong> <span className="lb-mono">{smv}</span> min
            {' · '}
            <strong>Manpower:</strong> <span className="lb-mono">{people}</span>
          </p>

          <div className="lb-advice">
            <p>
              💡 <strong>Planning note:</strong> With {people} operators on the line, balance longer or higher-SMV operations by assigning additional operators or combining suitable processes.
            </p>
          </div>

          {/* The two floor actions sit at the foot of the summary, where the figures they
              reproduce are already on screen. Save is offered only to a role that may
              write; print and export are open to every role, because reading a plan that
              was saved by someone else is exactly what a View-Only account does. */}
          <div className="lb-actions">
            {canSave && (locked ? (
              // A saved plan: Save is replaced by Edit, which unlocks the fields in place.
              <button
                type="button"
                className="btn btn-outline lb-btn-save"
                onClick={() => { setActionMessage(''); setEditing(true); }}
                disabled={busy}
                title="Unlock the planning figures so they can be changed and saved again"
              >
                ✏️ Edit
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary lb-btn-save"
                onClick={handleSave}
                disabled={saveDisabled}
                title={hasSaved && !isDirty
                  ? 'This plan is already saved. Select Edit to change a figure.'
                  : 'Save the line balancing, SMV distribution and targets to the database for this style'}
              >
                {busy ? 'Saving…' : '💾 Save Line Balancing'}
              </button>
            ))}
            <button
              type="button"
              className="btn btn-outline lb-btn-print"
              onClick={handlePrint}
              title="Print the targets and operation breakdown on one A4 sheet"
            >
              🖨️ Print Summary
            </button>
            <button
              type="button"
              className="btn btn-outline lb-btn-print"
              onClick={handleExportPdf}
              title="Open the summary as a page you can save as PDF"
            >
              📄 Export PDF
            </button>
          </div>

          {/* The saved / unsaved indicator. Stated plainly next to the buttons rather than
              as a banner, because it describes THIS plan, not the page. Shown only to a
              role that may write: to a View-Only account "not saved" would be advice it
              cannot act on, and the plan's saved state is already in the Capacity panel. */}
          {canSave && (
            <p
              className={`lb-save-status${busy ? ' is-saving' : isDirty ? ' is-dirty' : hasSaved ? ' is-saved' : ''}`}
              role="status"
              aria-live="polite"
            >
              {busy
                ? 'Saving to the database…'
                : editing
                  ? 'Editing — the figures are unlocked. Save to update the database.'
                  : isDirty
                    ? `Unsaved changes — ${dirtyLabel}. Save again to update the database.`
                    : hasSaved
                      ? `✔ Saved — ${cleanLabel} for this style and listed under Uploaded Sheets.`
                      : 'Not saved yet — enter the planning figures and select Save Line Balancing.'}
            </p>
          )}

          {actionMessage && (
            <p className="lb-action-note" role="status">{actionMessage}</p>
          )}
        </div>
      )}

      {/* The breakdown the printed sheet reproduces, so what is printed can be checked
          against the screen before it leaves the desk. */}
      {usable && breakdown.length > 0 && (
        <div className="lb-breakdown">
          <h5 className="lb-breakdown-title">Operation Breakdown ({breakdown.length})</h5>
          <div className="lb-breakdown-scroll">
            <table className="lb-breakdown-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Operation</th>
                  <th>Machine</th>
                  <th>Section</th>
                  <th className="lb-r">SMV (min)</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.map((operation, index) => (
                  <tr key={`${operation.operation}-${index}`}>
                    <td className="lb-c">{index + 1}</td>
                    <td>{operation.operation}</td>
                    <td>{operation.machine || '—'}</td>
                    <td>{operation.section || '—'}</td>
                    <td className="lb-r lb-mono">
                      {Number(operation.smv) > 0
                        ? Math.round(Number(operation.smv) * 1000) / 1000
                        : (Number(operation.autoSmv) || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total — {breakdown.length} operation{breakdown.length === 1 ? '' : 's'}</td>
                  <td className="lb-r lb-mono">{smv}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function LbFigure({ label, value, unit, tone = 'info' }) {
  return (
    <div className="lb-figure">
      <span className="lb-figure-label">{label}</span>
      <span className={`lb-figure-value lb-tone-${tone}`}>
        {value}
        {unit && <span className="lb-figure-unit"> {unit}</span>}
      </span>
    </div>
  );
}
