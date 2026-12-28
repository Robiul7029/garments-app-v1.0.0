import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildDailyReport } from '../../config/dailyReportEngine';
import {
  buildReportParams,
  DEFAULT_SCHEDULE,
  invalidRecipients,
  isMailConfigured,
  isScheduleDue,
  mailerConfig,
  parseRecipients,
  sendReport,
  timeToMinutes,
} from '../reportMailer';
import { reportDateLabel, reportSubject, reportToHtml, reportToText } from '../reportRenderer';

// The EmailJS SDK is replaced, so the tests exercise OUR logic — the payload we
// build and the way we read the SDK's answer — not the vendor's network call.
const send = vi.fn();
const init = vi.fn();
vi.mock('@emailjs/browser', () => ({
  default: { send: (...args) => send(...args), init: (...args) => init(...args) },
}));

const ENV = {
  VITE_EMAILJS_SERVICE_ID: 'service_1',
  VITE_EMAILJS_PUBLIC_KEY: 'public_1',
  VITE_EMAILJS_REPORT_TEMPLATE_ID: 'template_report',
};

const DAY = '2026-11-08';
const REPORT = {
  ...buildDailyReport({
    cuttingEntries: [{ date: DAY, cut_qty: 900, plan_qty: 1000, waste_pcs: 10 }],
    'order-model': [{ order_no: 'PO-1', buyer: 'H&M', style: 'A', qty: 5000, packed_qty: 1000 }],
    'line-output': [{ date: DAY, line_no: 'Line-1', achievement: 900, daily_target: 1000 }],
    inlineQc: [{ date: DAY, checked: 500, defective: 20, ok_pcs: 480, defect_type: 'Skip Stitch', defect_qty: 20 }],
  }, { date: DAY, factoryName: 'ART BOUTIQUE SRL' }),
};

describe('parseRecipients', () => {
  it('accepts commas, semicolons, spaces and newlines', () => {
    expect(parseRecipients('a@b.com, c@d.com; e@f.com\n g@h.com'))
      .toEqual(['a@b.com', 'c@d.com', 'e@f.com', 'g@h.com']);
  });

  it('folds duplicates case-insensitively', () => {
    expect(parseRecipients('A@B.com, a@b.com')).toEqual(['A@B.com']);
  });

  it('drops anything that is not an address', () => {
    expect(parseRecipients('not-an-email, ok@x.com, "bad@"')).toEqual(['ok@x.com']);
  });

  it('strips surrounding angle brackets', () => {
    expect(parseRecipients('<boss@factory.com>')).toEqual(['boss@factory.com']);
  });

  it('returns an empty list for blank input', () => {
    expect(parseRecipients('')).toEqual([]);
    expect(parseRecipients(null)).toEqual([]);
  });
});

describe('invalidRecipients', () => {
  it('names only the parts that are not addresses', () => {
    expect(invalidRecipients('good@x.com, oops, also@y.com')).toEqual(['oops']);
  });
});

describe('mailerConfig / isMailConfigured', () => {
  it('prefers a dedicated report template', () => {
    expect(mailerConfig(ENV).templateId).toBe('template_report');
  });

  it('falls back to the activity template when no report template is set', () => {
    expect(mailerConfig({ ...ENV, VITE_EMAILJS_REPORT_TEMPLATE_ID: '', VITE_EMAILJS_ACTIVITY_TEMPLATE_ID: 'act' }).templateId).toBe('act');
  });

  it('reports not configured when a credential is missing', () => {
    expect(isMailConfigured(ENV)).toBe(true);
    expect(isMailConfigured({ ...ENV, VITE_EMAILJS_PUBLIC_KEY: '' })).toBe(false);
  });
});

describe('buildReportParams', () => {
  it('fills every template variable the mail needs', () => {
    const params = buildReportParams(REPORT, { to: ['gm@factory.com'] });
    expect(params.to_email).toBe('gm@factory.com');
    expect(params.subject).toContain('Daily Production & Quality Report');
    expect(params.subject).toContain('ART BOUTIQUE SRL');
    // Both bodies are present: HTML for clients that render it, text for those that do not.
    expect(params.html_report).toContain('<!DOCTYPE html>');
    // The text body leads with the factory name, then the report title.
    expect(params.message).toContain('ART BOUTIQUE SRL');
    expect(params.message).toContain('Daily Production & Quality Report');
    expect(params.report_date).toBe(DAY);
    expect(params.verdict).toBe(REPORT.verdict.label);
  });

  it('joins several recipients', () => {
    const params = buildReportParams(REPORT, { to: ['a@x.com', 'b@y.com'] });
    expect(params.to_email).toBe('a@x.com, b@y.com');
    expect(params.reply_to).toBe('a@x.com');
  });
});

describe('sendReport', () => {
  beforeEach(() => {
    send.mockReset();
    init.mockReset();
  });

  it('initialises the SDK with the public key before sending (EmailJS 4.x)', async () => {
    send.mockResolvedValue({ status: 200 });
    await sendReport(REPORT, { to: 'a@x.com', env: ENV });
    expect(init).toHaveBeenCalledWith({ publicKey: 'public_1' });
    // `send` takes service, template and params — no fourth argument in v4.
    expect(send.mock.calls[0]).toHaveLength(3);
  });

  it('sends and reports the recipient count', async () => {
    send.mockResolvedValue({ status: 200 });
    const result = await sendReport(REPORT, { to: 'a@x.com, b@y.com', env: ENV });
    expect(result.ok).toBe(true);
    expect(result.sent).toBe(2);
    expect(send).toHaveBeenCalledTimes(1);
    // The service + template ids we configured are the ones used.
    expect(send.mock.calls[0][0]).toBe('service_1');
    expect(send.mock.calls[0][1]).toBe('template_report');
  });

  it('refuses to send with no recipient, and does not call the service', async () => {
    const result = await sendReport(REPORT, { to: '', env: ENV });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('no-recipients');
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses to send an invalid address', async () => {
    const result = await sendReport(REPORT, { to: 'not-an-email', env: ENV });
    expect(result.ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it('says what is missing when the installation is not configured', async () => {
    const result = await sendReport(REPORT, { to: 'a@x.com', env: { VITE_EMAILJS_SERVICE_ID: '' } });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('not-configured');
    expect(result.message).toMatch(/not configured/i);
    expect(send).not.toHaveBeenCalled();
  });

  it('refuses to send when there is no report', async () => {
    const result = await sendReport(null, { to: 'a@x.com', env: ENV });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('no-report');
  });

  it('turns a service failure into an English message instead of throwing', async () => {
    send.mockRejectedValue({ status: 402, text: 'Template not found' });
    const result = await sendReport(REPORT, { to: 'a@x.com', env: ENV });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('send-failed');
    expect(result.message).toContain('Template not found');
    expect(result.message).toContain('402');
  });
});

describe('timeToMinutes', () => {
  it('parses HH:MM', () => {
    expect(timeToMinutes('18:30')).toBe(1110);
    expect(timeToMinutes('00:00')).toBe(0);
    expect(timeToMinutes('9:05')).toBe(545);
  });

  it('rejects anything that is not a real time', () => {
    expect(timeToMinutes('24:00')).toBeNull();
    expect(timeToMinutes('10:70')).toBeNull();
    expect(timeToMinutes('evening')).toBeNull();
    expect(timeToMinutes('')).toBeNull();
  });
});

describe('isScheduleDue', () => {
  const at = (h, m) => new Date(2026, 10, 8, h, m);
  const schedule = { ...DEFAULT_SCHEDULE, enabled: true, timeOfDay: '18:30', recipients: 'a@x.com' };

  it('is not due before the chosen time', () => {
    expect(isScheduleDue(schedule, at(18, 29))).toBe(false);
  });

  it('is due at the chosen time', () => {
    expect(isScheduleDue(schedule, at(18, 30))).toBe(true);
  });

  it('is still due later the same day', () => {
    expect(isScheduleDue(schedule, at(21, 0))).toBe(true);
  });

  it('is never due while the schedule is off', () => {
    expect(isScheduleDue({ ...schedule, enabled: false }, at(19, 0))).toBe(false);
  });

  it('is never due with no recipients', () => {
    expect(isScheduleDue({ ...schedule, recipients: '' }, at(19, 0))).toBe(false);
  });

  it('is never due twice on the same date', () => {
    expect(isScheduleDue({ ...schedule, lastSentDate: '2026-11-08' }, at(21, 0))).toBe(false);
    // …but a new day is due again.
    expect(isScheduleDue({ ...schedule, lastSentDate: '2026-11-07' }, at(19, 0))).toBe(true);
  });

  it('is never due with an invalid time', () => {
    expect(isScheduleDue({ ...schedule, timeOfDay: '25:99' }, at(19, 0))).toBe(false);
  });
});

describe('report renderer', () => {
  it('labels the date in long English form', () => {
    expect(reportDateLabel('2026-11-08')).toBe('08 November 2026');
    expect(reportDateLabel('')).toBe('');
  });

  it('builds a subject with the factory and the date', () => {
    expect(reportSubject(REPORT)).toBe('ART BOUTIQUE SRL — Daily Production & Quality Report — 08 November 2026');
  });

  it('states the same figures in the HTML and the text body', () => {
    const html = reportToHtml(REPORT);
    const text = reportToText(REPORT);
    // Cutting 900 of 1000, 1,000 inspected, 60 failed / 6% — present in BOTH.
    expect(html).toContain('900');
    expect(text).toContain('900');
    expect(html).toContain('6.0%');
    expect(text).toContain('6.0%');
    expect(html).toContain('1,000');
    expect(text).toContain('1,000');
  });

  it('is entirely English', () => {
    const html = reportToHtml(REPORT);
    const text = reportToText(REPORT);
    ['Production Summary', 'Quality Summary', 'Top Defects', 'Finishing & Packing', 'Order Status']
      .forEach((heading) => expect(text).toContain(heading.toUpperCase()));
    expect(html).toContain('Defect Rate');
    expect(html).toMatch(/lang="en"/);
  });

  it('escapes text so a name cannot break the HTML', () => {
    const html = reportToHtml({
      ...REPORT,
      factoryName: '<script>alert(1)</script>',
      date: DAY,
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('explains the two different defect measures in the footer', () => {
    const html = reportToHtml(REPORT);
    expect(html).toContain('pieces');
    expect(html).toContain('DHU counts');
  });
});
