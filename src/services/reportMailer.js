/**
 * Sends the Daily Production & Quality Report by email.
 *
 * PROVIDER: EmailJS — the same service the app's notification bell already uses
 * (`services/notificationService.js`), so there is ONE set of credentials to
 * configure and one vendor to trust, not a second integration to keep alive.
 *
 * EMAILJS IS A BROWSER SERVICE: it takes a template id plus a `params` object and
 * sends from EmailJS's servers. It cannot attach a raw HTML document, so the
 * report is passed to the template as THREE variables and the template chooses:
 *
 *   subject      the subject line
 *   message      the plain-text body (always readable, never blank)
 *   html_report  the full HTML body, for a template whose Content is
 *                `{{{html_report}}}`. Without that, the template falls back to
 *                `message` and the mail is still complete, just unstyled.
 *
 * A DEDICATED TEMPLATE is used when configured
 * (`VITE_EMAILJS_REPORT_TEMPLATE_ID`), otherwise the activity template is used as
 * a fallback so the feature works with the credentials already in the project.
 *
 * FAILURE POLICY: this module never throws. A mail that could not be sent returns
 * `{ ok: false, reason, message }` with an English sentence, so the screen can say
 * what went wrong instead of freezing. The report itself is never lost — it is
 * already on screen before the send is attempted.
 */

import emailjs from '@emailjs/browser';
import { reportSubject, reportToHtml, reportToText } from './reportRenderer';

/** The configuration the app has for EmailJS, read once from the environment. */
export function mailerConfig(env = import.meta.env) {
  return {
    serviceId: env?.VITE_EMAILJS_SERVICE_ID || '',
    publicKey: env?.VITE_EMAILJS_PUBLIC_KEY || '',
    // A report template of its own when one is configured; otherwise the activity
    // template, which accepts the same parameter names.
    templateId: env?.VITE_EMAILJS_REPORT_TEMPLATE_ID
      || env?.VITE_EMAILJS_TEMPLATE_ID
      || env?.VITE_EMAILJS_ACTIVITY_TEMPLATE_ID
      || '',
  };
}

/** True when every credential the send needs is present. */
export function isMailConfigured(env = import.meta.env) {
  const { serviceId, publicKey, templateId } = mailerConfig(env);
  return Boolean(serviceId && publicKey && templateId);
}

/**
 * Splits a recipient string into a clean list.
 *
 * Accepts the several ways people type an address list — commas, semicolons,
 * spaces, newlines — and drops anything that is not an address. Duplicates are
 * folded case-insensitively, so a double-pasted address is not sent twice.
 */
export function parseRecipients(input) {
  const raw = Array.isArray(input) ? input.join(',') : String(input || '');
  const seen = new Set();
  const out = [];
  raw.split(/[\s,;]+/).forEach((part) => {
    const clean = part.trim().replace(/^<|>$/g, '');
    if (!clean) return;
    // A deliberately conservative check: something@something.tld. A typo should be
    // caught here rather than by the mail server, which reports it minutes later.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });
  return out;
}

/** The addresses in `input` that are NOT valid, so the screen can name them. */
export function invalidRecipients(input) {
  const raw = Array.isArray(input) ? input.join(',') : String(input || '');
  return raw.split(/[\s,;]+/)
    .map((p) => p.trim().replace(/^<|>$/g, ''))
    .filter((p) => p && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p));
}

/**
 * Builds the `params` object handed to the EmailJS template.
 *
 * Exported separately from `sendReport` so the exact payload can be unit-tested —
 * a template variable that silently went missing is the usual way a mail arrives
 * half-empty.
 */
export function buildReportParams(report, { to = [], link = '' } = {}) {
  const recipients = Array.isArray(to) ? to : parseRecipients(to);
  const subject = reportSubject(report);
  return {
    to_email: recipients.join(', '),
    to: recipients.join(', '),
    reply_to: recipients[0] || '',
    recipients: recipients.join(', '),
    subject,
    title: subject,
    message: reportToText(report),
    details: reportToText(report),
    html_report: reportToHtml(report),
    factory_name: report?.factoryName || '',
    report_date: report?.date || '',
    verdict: report?.verdict?.label || '',
    link,
    action_link: link,
  };
}

/**
 * Sends the report to the given addresses.
 *
 * @param {object} report   From `buildDailyReport`.
 * @param {object} options  { to: string|string[], link?: string, env? }
 * @returns {Promise<{ok:boolean, sent:number, recipients:string[], reason?:string, message?:string}>}
 *   Resolves never rejects.
 */
export async function sendReport(report, { to = '', link = '', env = import.meta.env } = {}) {
  const recipients = parseRecipients(to);

  if (!report || !report.date) {
    return {
      ok: false,
      sent: 0,
      recipients,
      reason: 'no-report',
      message: 'There is no report to send.',
    };
  }
  if (recipients.length === 0) {
    return {
      ok: false,
      sent: 0,
      recipients,
      reason: 'no-recipients',
      message: 'Enter at least one valid email address.',
    };
  }
  if (!isMailConfigured(env)) {
    return {
      ok: false,
      sent: 0,
      recipients,
      reason: 'not-configured',
      message: 'Email is not configured on this installation. Ask an administrator to set the EmailJS service, template and public key.',
    };
  }

  const { serviceId, templateId, publicKey } = mailerConfig(env);
  const params = buildReportParams(report, { to: recipients, link });

  try {
    // EmailJS 4.x takes the public key through `init`, not as a fourth argument to
    // `send`. Initialising per send is cheap and keeps this module self-contained —
    // it does not depend on some other screen having initialised the SDK first.
    emailjs.init({ publicKey });
    await emailjs.send(serviceId, templateId, params);
    return {
      ok: true,
      sent: recipients.length,
      recipients,
      message: `Report sent to ${recipients.length} recipient${recipients.length === 1 ? '' : 's'}.`,
    };
  } catch (error) {
    // EmailJS reports the useful part on `status` / `text`; a thrown Error carries
    // only a generic message. Both are surfaced so the user is not told "failed".
    const status = error?.status ? ` (HTTP ${error.status})` : '';
    const detail = error?.text || error?.message || 'Unknown error';
    console.error('[ReportMailer] send failed', status, detail);
    return {
      ok: false,
      sent: 0,
      recipients,
      reason: 'send-failed',
      message: `The email could not be sent${status}. ${detail}`,
    };
  }
}

// ---- Scheduling ------------------------------------------------------------

/** A stored schedule: enabled, time of day, and the recipients. */
export const DEFAULT_SCHEDULE = {
  enabled: false,
  timeOfDay: '18:30',
  recipients: '',
  lastSentDate: '',
};

/** 'HH:MM' → minutes since midnight, or null when it is not a valid time. */
export function timeToMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return (h * 60) + m;
}

/**
 * Whether the automatic report is due right now.
 *
 * PURE, so the rule is unit-tested rather than discovered in production:
 *   - the schedule must be on;
 *   - the time must be a valid 'HH:MM';
 *   - it must already be that time (or later) on the report day;
 *   - and it must not already have been sent for this DATE — the guard that
 *     stops a page left open overnight from emailing the same report every minute.
 */
export function isScheduleDue(schedule = {}, now = new Date()) {
  const s = { ...DEFAULT_SCHEDULE, ...(schedule || {}) };
  if (!s.enabled) return false;
  const due = timeToMinutes(s.timeOfDay);
  if (due === null) return false;
  if (parseRecipients(s.recipients).length === 0) return false;

  const nowMinutes = (now.getHours() * 60) + now.getMinutes();
  if (nowMinutes < due) return false;

  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (s.lastSentDate === day) return false;
  return true;
}
// ---- Default recipient ------------------------------------------------------

/**
 * The address a report is sent to when the user has not typed one.
 *
 * Resolution order, most specific first:
 *   1. `VITE_REPORT_RECIPIENTS`      — the installation's dispatch list.
 *   2. `VITE_EMAILJS_REPORT_TO`      — the same value under the report template's name.
 *   3. the signed-in user's address  — a report sent to yourself is still useful, and it is
 *                                      the only address the app can know for certain.
 *
 * WHY THIS EXISTS: `sendReport` refuses to send with no recipient, so a "Send Mail" button
 * with an empty box would always fail. A default read from configuration keeps the button
 * working out of the box, and the modal still shows the address before anything is sent —
 * the user sees exactly who will receive the report.
 */
export function defaultRecipients(env = import.meta.env, fallback = '') {
  const configured = env?.VITE_REPORT_RECIPIENTS || env?.VITE_EMAILJS_REPORT_TO || '';
  const fromEnv = parseRecipients(configured);
  if (fromEnv.length > 0) return fromEnv.join(', ');
  const fromUser = parseRecipients(fallback);
  return fromUser.length > 0 ? fromUser[0] : '';
}
