import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { useRole } from '../context/RoleContext';
import { buildDailyReport, reportDateKey } from '../config/dailyReportEngine';
import {
  DEFAULT_SCHEDULE,
  invalidRecipients,
  isMailConfigured,
  isScheduleDue,
  parseRecipients,
  sendReport,
  timeToMinutes,
} from '../services/reportMailer';
import { reportDateLabel, reportSections, reportSubject, reportToHtml } from '../services/reportRenderer';

/**
 * DAILY PRODUCTION & QUALITY EMAIL REPORT.
 *
 * One screen with three jobs, in the order a manager does them:
 *
 *   1. READ the day's report — the figures every module contributed, as a
 *      management summary, not a data dump.
 *   2. SEND it — type the recipients and press "Send Report via Email".
 *   3. SCHEDULE it — a time of day and a recipient list, so the report dispatches
 *      itself from then on.
 *
 * EVERY FIGURE ON THIS SCREEN comes from ONE report object
 * (`config/dailyReportEngine.js`), which is also what the email body is rendered
 * from — so what the manager sees here is literally what the recipients receive.
 *
 * ALL UI TEXT IS ENGLISH, per the brief.
 */

const SCHEDULE_KEY = 'daily-report-schedule';

/** Reads the saved schedule, tolerating an empty or corrupt store. */
function loadSchedule() {
  try {
    const raw = window.localStorage.getItem(SCHEDULE_KEY);
    if (!raw) return { ...DEFAULT_SCHEDULE };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SCHEDULE, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_SCHEDULE };
  }
}

/** Thousands-separated integer, matching the email's formatting. */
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

export default function DailyReportMailer() {
  const { getData } = useData();
  const { isAdmin } = useRole();

  const [date, setDate] = useState(reportDateKey());
  const [recipients, setRecipients] = useState('');
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [schedule, setSchedule] = useState(() => loadSchedule());
  const [showHtml, setShowHtml] = useState(false);

  // Bumped when the collections change, so the report below re-reads them.
  const [version, setVersion] = useState(0);
  const timerRef = useRef(null);

  /**
   * ONE report object for the whole screen.
   *
   * `getData` is called for every collection the engine reads; a collection this
   * installation has never written simply comes back empty, which the engine
   * reports as 0 rather than dropping the section.
   */
  const report = useMemo(() => {
    const read = (key) => getData(key) || [];
    const source = {
      cuttingEntries: read('cuttingEntries'),
      'order-model': read('order-model'),
      'line-output': read('line-output'),
      'hourly-timesheet-rows': read('hourly-timesheet-rows'),
      'daily-production': read('daily-production'),
      inlineQc: read('inlineQc'),
      endLineQc: read('endLineQc'),
      'quality-control': read('quality-control'),
      finalInspections: read('finalInspections'),
      finishingLedger: read('finishingLedger'),
      'finishing-production': read('finishing-production'),
      packingLedger: read('packingLedger'),
      packingPlans: read('packingPlans'),
    };
    return buildDailyReport(source, { date });
    // `version` is a deliberate dependency: it is what re-reads the collections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getData, date, version]);

  const sections = useMemo(() => reportSections(report), [report]);
  const configured = isMailConfigured();
  const parsed = parseRecipients(recipients);
  const bad = invalidRecipients(recipients);

  const saveSchedule = (next) => {
    setSchedule(next);
    try {
      window.localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next));
    } catch {
      // A blocked localStorage is not a reason to lose the setting on screen.
    }
  };

  /**
   * Sends the report now.
   *
   * `silent` is used by the automatic dispatch: it must not overwrite a message
   * the user is reading, and it must not report a failure twice.
   */
  const doSend = async ({ to = recipients, silent = false } = {}) => {
    if (silent) {
      const result = await sendReport(report, { to });
      if (result.ok) saveSchedule({ ...schedule, lastSentDate: report.date });
      return result;
    }

    setMessage('');
    setError('');
    setSending(true);
    try {
      const result = await sendReport(report, { to });
      if (result.ok) {
        setMessage(result.message);
      } else {
        setError(result.message || 'The report could not be sent.');
      }
      return result;
    } finally {
      setSending(false);
    }
  };

  /**
   * The SCHEDULED dispatch.
   *
   * Checked once a minute while the screen is open. The rule itself lives in
   * `isScheduleDue` (and is unit-tested there) — this only calls it, so the
   * "already sent today" guard cannot drift from the rule that decides it.
   */
  useEffect(() => {
    const tick = () => {
      if (!isScheduleDue(schedule, new Date())) return;
      // Guard against a second tick landing before the first send resolves.
      if (timerRef.current === 'sending') return;
      timerRef.current = 'sending';
      doSend({ to: schedule.recipients, silent: true }).finally(() => {
        timerRef.current = null;
      });
    };
    tick();
    const id = setInterval(tick, 60 * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedule, report]);

  if (!isAdmin) {
    return (
      <div className="module">
        <div className="module-header"><h2>📧 Daily Production &amp; Quality Report</h2></div>
        <div className="restricted-card"><p className="hint">Only approved managers can send production reports.</p></div>
      </div>
    );
  }

  return (
    <div className="module">
      <div className="module-header">
        <h2>📧 Daily Production &amp; Quality Report</h2>
        <p className="hint">
          One summary of the day across Cutting, Orders, Line Output, Quality, Finishing
          and Packing — read it here, then email it or let it send itself.
        </p>
      </div>

      {/* ---- Controls ---- */}
      <div className="report-range-panel">
        <div className="report-date-fields">
          <label className="form-field">
            <span>Report Date</span>
            <input type="date" value={date} max={reportDateKey()} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="form-field report-recipients">
            <span>Recipients <em className="auto-note">(separate with commas)</em></span>
            <input
              type="text"
              value={recipients}
              placeholder="production@factory.com, gm@factory.com"
              onChange={(e) => setRecipients(e.target.value)}
              aria-label="Report recipients"
            />
          </label>
        </div>

        <div className="report-action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={sending || parsed.length === 0}
            onClick={() => doSend()}
          >
            {sending ? 'Sending…' : '📧 Send Report via Email'}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => setVersion((v) => v + 1)}>
            ⟳ Refresh Figures
          </button>
          <button type="button" className="btn btn-outline" onClick={() => setShowHtml((v) => !v)}>
            {showHtml ? '👁 Hide Email Preview' : '👁 Preview Email'}
          </button>
        </div>

        {bad.length > 0 && (
          <p className="report-recipient-warning" role="alert">
            Not a valid email address: {bad.join(', ')}
          </p>
        )}
        {!configured && (
          <p className="report-recipient-warning">
            Email is not configured on this installation. Set the EmailJS service, template
            and public key, then reload — the report itself works without them.
          </p>
        )}
        {message && <p className="settings-success">{message}</p>}
        {error && <p className="auth-error">{error}</p>}
      </div>

      {/* ---- The day's verdict ---- */}
      <div className={`report-verdict report-verdict-${report.verdict.key}`}>
        <strong>{report.verdict.label}</strong>
        <span>{report.verdict.note}</span>
        <em>{reportDateLabel(report.date)}</em>
      </div>

      {/* ---- The report itself, section by section ---- */}
      {sections.map((section) => (
        <section key={section.title} className="report-section">
          <h3 className="section-sub">{section.title}</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th className="report-num">Value</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map((row) => (
                  <tr key={`${section.title}-${row.label}`}>
                    <td>{row.label}</td>
                    <td className="report-num">{row.value}</td>
                    <td className="report-note">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {/* ---- Per-line breakdown, when lines reported ---- */}
      {report.production.perLine.length > 0 && (
        <section className="report-section">
          <h3 className="section-sub">Line Output Detail</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Line</th>
                  <th className="report-num">Output (pcs)</th>
                  <th className="report-num">Target (pcs)</th>
                  <th className="report-num">Achievement</th>
                  <th className="report-num">Variance</th>
                </tr>
              </thead>
              <tbody>
                {report.production.perLine.map((line) => (
                  <tr key={line.line}>
                    <td>{line.line}</td>
                    <td className="report-num">{fmt(line.output)}</td>
                    <td className="report-num">{fmt(line.target)}</td>
                    <td className="report-num">{pctText(line.achievement)}</td>
                    <td className="report-num">{line.variance > 0 ? `+${fmt(line.variance)}` : fmt(line.variance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ---- Email preview ---- */}
      {showHtml && (
        <section className="report-section">
          <h3 className="section-sub">Email Preview</h3>
          <p className="hint">Subject: {reportSubject({ ...report, factoryName: report.factoryName })}</p>
          <div className="report-email-preview">
            <iframe
              title="Email preview"
              srcDoc={reportToHtml(report)}
              sandbox=""
              style={{ width: '100%', height: 720, border: '1px solid #263140', borderRadius: 10, background: '#fff' }}
            />
          </div>
        </section>
      )}

      {/* ---- Automatic dispatch ---- */}
      <section className="report-section">
        <h3 className="section-sub">Automatic Daily Dispatch</h3>
        <p className="hint">
          When this screen is open, the report is emailed to the recipients below at the
          chosen time — once per day. The same date is never sent twice.
        </p>
        <div className="report-schedule-row">
          <label className="report-schedule-toggle">
            <input
              type="checkbox"
              checked={schedule.enabled}
              onChange={(e) => saveSchedule({ ...schedule, enabled: e.target.checked })}
            />
            <span>Send automatically every day</span>
          </label>
          <label className="form-field">
            <span>At</span>
            <input
              type="time"
              value={schedule.timeOfDay}
              onChange={(e) => saveSchedule({ ...schedule, timeOfDay: e.target.value })}
              aria-label="Automatic send time"
            />
          </label>
          <label className="form-field report-recipients">
            <span>Send to</span>
            <input
              type="text"
              value={schedule.recipients}
              placeholder="production@factory.com"
              onChange={(e) => saveSchedule({ ...schedule, recipients: e.target.value })}
              aria-label="Scheduled report recipients"
            />
          </label>
        </div>
        {schedule.enabled && timeToMinutes(schedule.timeOfDay) === null && (
          <p className="report-recipient-warning" role="alert">Choose a valid send time.</p>
        )}
        {schedule.enabled && parseRecipients(schedule.recipients).length === 0 && (
          <p className="report-recipient-warning" role="alert">Enter at least one recipient for the automatic report.</p>
        )}
        {schedule.lastSentDate && (
          <p className="hint">Last sent automatically for {reportDateLabel(schedule.lastSentDate)}.</p>
        )}
      </section>
    </div>
  );
}
