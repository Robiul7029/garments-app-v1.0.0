import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import { buildDailyReport, reportDateKey } from '../../../config/dailyReportEngine';
import {
  defaultRecipients,
  invalidRecipients,
  isMailConfigured,
  parseRecipients,
  sendReport,
} from '../../../services/reportMailer';
import { reportDateLabel, reportSections, reportSubject, reportToHtml } from '../../../services/reportRenderer';
import './ReportHub.css';

/**
 * EMAIL PREVIEW & DISPATCH — the Reports screen's "Send Email" action.
 *
 * Three jobs, in the order a manager does them:
 *   1. LOOK     — the compiled Production, Quality and Inventory summary, exactly as the
 *                 recipient will receive it.
 *   2. CONFIRM  — who it goes to, shown as addresses rather than a text box nobody checks.
 *   3. SEND     — one distinct "Send Mail" button that dispatches through the SAME
 *                 reportMailer pipeline the app's daily report already uses. There is no
 *                 second mail implementation to keep alive or to drift out of date.
 *
 * THE PREVIEW IS THE EMAIL. The body is `reportToHtml(report)` in a sandboxed iframe — the
 * very string `sendReport` hands to the mail service — so what is on screen cannot disagree
 * with what lands in an inbox. The figures come from `buildDailyReport`, the one engine the
 * dashboards and the daily-report mailer also read.
 *
 * ALL TEXT IS ENGLISH.
 */

/**
 * The collections the report engine reads.
 *
 * `qualityRows` lets the Quality Reports screen pass its own inspections straight through, so
 * the emailed quality section is built from the same records that screen is showing rather
 * than from a second read that might be a few seconds behind.
 */
function reportSource(overview, qualityRows) {
  const all = overview?.allProduction || [];
  const qc = qualityRows || overview?.qcRows || [];
  return {
    'line-output': all,
    'daily-production': overview?.dailyProduction || all,
    'hourly-timesheet-rows': all,
    'order-model': overview?.orderRows || [],
    inlineQc: [],
    endLineQc: qc,
    'quality-control': qc,
    finalInspections: [],
    cuttingEntries: [],
    finishingLedger: [],
    'finishing-production': overview?.finishingRows || [],
    packingLedger: [],
    packingPlans: [],
  };
}

/** Ten inventory lines, lowest stock first — the ones a manager would ask about. */
function inventorySnapshot(stock) {
  const rows = (stock?.byItem || [])
    .slice()
    .sort((a, b) => Number(a.value || 0) - Number(b.value || 0))
    .slice(0, 10)
    .map((item) => ({
      item: String(item.label || item.name || 'Item').slice(0, 60),
      unit: String(item.unit || ''),
      onHand: Number(item.value || 0),
      minimum: Number(item.minQty || 0),
      status: Number(item.value || 0) < Number(item.minQty || 0) ? 'Below minimum' : 'OK',
    }));
  return {
    rows,
    items: (stock?.byItem || []).length,
    units: Number(stock?.totalQty || 0),
    low: (stock?.low || []).length,
  };
}

export default function EmailReportModal({ overview = null, qualityRows = null, factoryName = '', onClose }) {
  const { user } = useAuth();
  const [date, setDate] = useState(() => reportDateKey());
  const [recipientInput, setRecipientInput] = useState(() => defaultRecipients(import.meta.env, user?.email || ''));
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const closeRef = useRef(null);

  const configured = isMailConfigured();
  const recipients = parseRecipients(recipientInput);
  const invalid = invalidRecipients(recipientInput);

  const report = useMemo(
    () => buildDailyReport(reportSource(overview, qualityRows), { date, factoryName }),
    [overview, qualityRows, date, factoryName],
  );
  const sections = useMemo(() => reportSections(report), [report]);
  const inventory = useMemo(() => inventorySnapshot(overview?.stock), [overview]);
  const html = useMemo(() => reportToHtml(report), [report]);

  // Escape closes the dialog, and focus lands on Close: a modal that traps the keyboard is a
  // dead end for anyone not using a mouse.
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function onSendMail() {
    setResult(null);
    setSending(true);
    try {
      const outcome = await sendReport(report, { to: recipients.join(', ') });
      setResult(outcome);
    } finally {
      setSending(false);
    }
  }

  const canSend = configured && recipients.length > 0 && invalid.length === 0 && !sending;

  return (
    <div className="email-modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="email-modal" role="dialog" aria-modal="true" aria-labelledby="email-modal-title">
        <header className="email-modal-header">
          <div>
            <h2 id="email-modal-title" className="email-modal-title">Email Report Preview</h2>
            <p className="email-modal-subtitle">
              Production, Quality and Inventory summary, ready to send.
            </p>
          </div>
          <button ref={closeRef} type="button" className="email-modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>

        <div className="email-modal-meta">
          <label className="form-field">
            <span>Report Date</span>
            <input type="date" value={date} max={reportDateKey()} onChange={(e) => { setDate(e.target.value); setResult(null); }} />
          </label>
          <label className="form-field email-modal-recipients">
            <span>Send to</span>
            <input
              type="text"
              value={recipientInput}
              placeholder="production@factory.com"
              onChange={(e) => { setRecipientInput(e.target.value); setResult(null); }}
              aria-label="Recipients"
            />
          </label>
          <div className="email-modal-recipient-chips" aria-live="polite">
            {recipients.length === 0 && <span className="email-modal-note">No recipient yet.</span>}
            {recipients.map((address) => (
              <span key={address} className="email-modal-chip">{address}</span>
            ))}
          </div>
        </div>

        {invalid.length > 0 && (
          <p className="email-modal-warning" role="alert">
            Not a valid email address: {invalid.join(', ')}
          </p>
        )}

        <div className="email-modal-subject">
          <span className="email-modal-subject-label">Subject</span>
          <span className="email-modal-subject-text">{reportSubject({ ...report, factoryName })}</span>
        </div>

        <div className="email-modal-body">
          {/* The compiled summary, as the recipient receives it.

              `sandbox=""` was the reason this pane was blank: the strictest sandbox gives the
              frame an opaque origin, and a `srcDoc` document cannot be created in one. The
              allowance is the smallest that still renders a passive document — scripts stay
              disabled, so the email's own markup can never run anything. */}
          <iframe
            className="email-modal-preview"
            title="Email preview"
            srcDoc={html}
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
          />

          <aside className="email-modal-side">
            <h3 className="email-modal-side-title">Compiled Summary</h3>
            <p className="email-modal-side-note">{reportDateLabel(date)}</p>

            {sections.map((section) => (
              <div key={section.title} className="email-modal-block">
                <h4 className="email-modal-block-title">{section.title}</h4>
                <dl className="email-modal-list">
                  {section.rows.map((row) => (
                    <div key={`${section.title}-${row.label}`} className="email-modal-row">
                      <dt>{row.label}</dt>
                      <dd>{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}

            <div className="email-modal-block">
              <h4 className="email-modal-block-title">Inventory Snapshot</h4>
              <dl className="email-modal-list">
                <div className="email-modal-row"><dt>Items tracked</dt><dd>{inventory.items}</dd></div>
                <div className="email-modal-row"><dt>Units on hand</dt><dd>{inventory.units.toLocaleString()}</dd></div>
                <div className="email-modal-row"><dt>Below minimum</dt><dd>{inventory.low}</dd></div>
              </dl>
              {inventory.rows.length > 0 ? (
                <ul className="email-modal-inventory">
                  {inventory.rows.map((row) => (
                    <li key={row.item} className={row.status === 'OK' ? '' : 'is-low'}>
                      <span className="email-modal-inventory-name">{row.item}</span>
                      <span className="email-modal-inventory-qty">
                        {row.onHand.toLocaleString()} {row.unit}
                      </span>
                      <span className="email-modal-inventory-status">{row.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                /* An empty list would read as a broken panel. Stock is permission-gated in
                   this app, so the honest statement is that there is nothing to show. */
                <p className="email-modal-note">
                  No inventory items available for this account.
                </p>
              )}
            </div>
          </aside>
        </div>

        {!configured && (
          <p className="email-modal-warning">
            Email is not configured on this installation. Set the EmailJS service, template and
            public key, then reload — the preview works without them.
          </p>
        )}
        {result?.ok && <p className="email-modal-success">{result.message}</p>}
        {result && !result.ok && <p className="email-modal-warning" role="alert">{result.message}</p>}

        <footer className="email-modal-footer">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn email-modal-send"
            onClick={onSendMail}
            disabled={!canSend}
          >
            {sending ? 'Sending…' : '📨 Send Mail'}
          </button>
        </footer>
      </div>
    </div>
  );
}
