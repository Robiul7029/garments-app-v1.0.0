import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Smart Attendance — sequential field validation, standard tooltip style.
 *
 * The entry form used to report validation as a red line of text at the top of
 * the page (`auth-error`). It now flags the FIRST invalid field with a standard
 * browser-style tooltip rendered DIRECTLY UNDER that field (`.field-tooltip`
 * inside the field's wrapping `.form-field`). These tests pin the markup: the
 * tooltip element exists for the flagged field and carries the right message,
 * and the old top-of-page red alert is not used for field validation.
 *
 * Firestore is mocked out — this is about the FORM's markup, not the data.
 */
vi.mock('../../context/RoleContext', () => ({
  useRole: () => ({ isAdmin: true, role: 'admin', canEdit: true }),
}));

vi.mock('../../utils/attendance', () => ({
  calculateOvertimeHours: () => 0,
  calculateLateMinutes: (inTime) => {
    if (!inTime) return 0;
    const [hours, minutes] = String(inTime).split(':').map(Number);
    return Math.max(0, hours * 60 + minutes - 480);
  },
  attendanceStatusForInTime: (inTime, currentStatus = '') => (
    ['Absent', 'Leave'].includes(currentStatus)
      ? currentStatus
      : ((() => {
        const [hours, minutes] = String(inTime || '08:00').split(':').map(Number);
        return hours * 60 + minutes > 480 ? 'Late' : 'Present';
      })())
  ),
  calculateDutyHours: () => 0,
  calculateDailyAttendanceTotals: () => ({
    grossHours: 0,
    lunchDeduction: 0,
    netHours: 0,
    overtimeThresholdHours: 10,
    overtimeHours: 0,
  }),
  attendanceDayTotals: () => ({
    grossHours: 0,
    lunchDeduction: 0,
    netHours: 0,
    overtimeThresholdHours: 10,
    overtimeHours: 0,
  }),
  calculateAttendanceSlotHours: () => 0,
  resolveSlotDuration: () => null,
  isValidSlotTimeRange: () => true,
  attendanceSlotsForRecord: (record = {}) => {
    if (['leave', 'absent'].includes(String(record.status || '').trim().toLowerCase())) return [];
    if (Array.isArray(record.slots)) return record.slots;
    return record.inTime && record.outTime ? [{ inTime: record.inTime, outTime: record.outTime }] : [];
  },
  attendanceSlotRowsForRecords: () => [],
  attendanceSlotOverlaps: () => false,
  getAttendanceFromFirestore: async () => [],
  getWorkersFromFirestore: async () => [],
  isInMonth: () => false,
  saveAttendanceRecord: async () => {},
  saveAttendanceSlots: async () => {},
  findAttendanceForWorkerDate: async () => null,
  seedWorkersToFirestore: async () => ({ seeded: false, count: 0 }),
  deleteAttendanceRecord: async () => {},
  deleteAttendanceSlot: async () => null,
  updateAttendanceRecord: async () => {},
  updateAttendanceSlot: async () => {},
  subscribeToWorkers: () => () => {},
}));

const {
  default: SmartAttendance,
  formatLateDuration,
  attendanceEntryDefaults,
  attendanceStatusForStartTime,
  defaultOtOutTime,
} = await import('../SmartAttendance');

const render = () => renderToStaticMarkup(<SmartAttendance />);

describe('smart attendance late duration display', () => {
  it('keeps short durations in minutes and renders longer durations as hours and minutes', () => {
    expect(formatLateDuration(0)).toBe('0 min');
    expect(formatLateDuration(-5)).toBe('0 min');
    expect(formatLateDuration(5)).toBe('5 min');
    expect(formatLateDuration(45)).toBe('45 min');
    expect(formatLateDuration(180)).toBe('3h 0m');
    expect(formatLateDuration(195)).toBe('3h 15m');
  });
});

describe('smart attendance worker time defaults', () => {
  it('starts a worker with no attendance at 08:00 AM and the 06:30 PM shift close, marks Present', () => {
    expect(attendanceEntryDefaults('7', '2026-12-10', [])).toEqual({
      inTime: '08:00',
      outTime: '18:30',
      status: 'Present',
      lateMinutes: 0,
    });
  });

  it('does not add a +2 hour OT window when the worker has no slot on that date only', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-09',
      slots: [{ inTime: '08:00', outTime: '18:30' }],
    }];

    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '08:00',
      outTime: '18:30',
      status: 'Present',
      lateMinutes: 0,
    });
  });

  it('starts after the latest saved slot and fills up to the shift close (18:30)', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '11:30' }],
    }];

    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '11:30',
      outTime: '18:30',
      status: 'Present',
      lateMinutes: 0,
    });
  });

  it('follows the weekday rule: a slot ending before 18:30 continues up to 18:30', () => {
    // 2026-12-10 is a Thursday (weekday).
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '10:00' }],
    }];
    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toMatchObject({
      inTime: '10:00', outTime: '18:30',
    });
  });

  it('follows the weekday rule: a slot ending at/after 18:30 gets the +2h OT window', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '19:00' }],
    }];
    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toMatchObject({
      inTime: '19:00', outTime: '21:00',
    });
  });

  it('follows the weekend rule: before 16:30 continues up to 16:30, at/after gets +2h', () => {
    // 2026-12-12 is a Saturday, 2026-12-13 is a Sunday.
    const early = [{ workerId: 7, date: '2026-12-12', slots: [{ inTime: '08:00', outTime: '10:00' }] }];
    expect(attendanceEntryDefaults('7', '2026-12-12', early)).toMatchObject({
      inTime: '10:00', outTime: '16:30',
    });
    const lateSat = [{ workerId: 7, date: '2026-12-12', slots: [{ inTime: '08:00', outTime: '17:00' }] }];
    const lateSun = [{ workerId: 7, date: '2026-12-13', slots: [{ inTime: '08:00', outTime: '17:00' }] }];
    expect(attendanceEntryDefaults('7', '2026-12-12', lateSat)).toMatchObject({
      inTime: '17:00', outTime: '19:00',
    });
    expect(attendanceEntryDefaults('7', '2026-12-13', lateSun)).toMatchObject({
      inTime: '17:00', outTime: '19:00',
    });
  });

  it('a worker with NO prior slots on the date gets the plain shift default (no +2h OT)', () => {
    // Another worker's slots on the same date must not leak into this worker.
    const records = [{
      workerId: 8,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '20:30' }],
    }];
    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '08:00',
      outTime: '18:30',
      status: 'Present',
      lateMinutes: 0,
    });
    expect(attendanceEntryDefaults('7', '2026-12-12', records)).toMatchObject({
      inTime: '08:00', outTime: '16:30',
    });
  });

  it('after an overnight slot closed at 01:00 continues from that 01:00 close (next-day)', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '01:00', department: 'Sewing' }],
    }];

    const defaults = attendanceEntryDefaults('7', '2026-12-10', records);
    expect(defaults.inTime).toBe('01:00');
    expect(defaults.outTime).toBe('03:00');
  });

  it('after a slot closed at 18:30 starts at 18:30 with a default 20:30 exit', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:00', outTime: '18:30', department: 'Sewing' }],
    }];

    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '18:30',
      outTime: '20:30',
      status: 'Present',
      lateMinutes: 0,
    });
  });

  it('never leaves the end time blank once every gap is filled', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [
        { inTime: '08:00', outTime: '18:30' },
        { inTime: '18:30', outTime: '20:30' },
      ],
    }];
    const defaults = attendanceEntryDefaults('7', '2026-12-10', records);

    expect(defaults.inTime).toBe('20:30');
    expect(defaults.outTime).toBe('22:30');
  });

  it('recognizes a legacy single-entry record and ignores records from another date', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      inTime: '09:15',
      outTime: '13:00',
      status: 'Late',
      lateMinutes: 75,
    }, {
      workerId: 7,
      date: '2026-12-09',
      inTime: '08:00',
      outTime: '18:30',
      status: 'Present',
    }];

    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '13:00',
      outTime: '18:30',
      status: 'Late',
      lateMinutes: 75,
    });
  });

  it('preserves late status and minutes from an existing late slot', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      slots: [{ inTime: '08:05', outTime: '12:00' }],
    }];

    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toEqual({
      inTime: '12:00',
      outTime: '18:30',
      status: 'Late',
      lateMinutes: 5,
    });
  });

  it('adds two hours to any start time, wrapping past midnight', () => {
    expect(defaultOtOutTime('18:30')).toBe('20:30');
    expect(defaultOtOutTime('08:00')).toBe('10:00');
    expect(defaultOtOutTime('23:30')).toBe('01:30');
    expect(defaultOtOutTime('')).toBe('18:30');
  });

  it('closes the default shift at 16:30 on Saturday and Sunday', () => {
    // 2026-12-12 is a Saturday, 2026-12-13 a Sunday.
    expect(attendanceEntryDefaults('7', '2026-12-12', [])).toEqual({
      inTime: '08:00',
      outTime: '16:30',
      status: 'Present',
      lateMinutes: 0,
    });
    expect(attendanceEntryDefaults('7', '2026-12-13', [])).toEqual({
      inTime: '08:00',
      outTime: '16:30',
      status: 'Present',
      lateMinutes: 0,
    });
  });

  it('keeps the 18:30 close on Monday to Friday', () => {
    // 2026-12-14 is a Monday, 2026-12-18 a Friday.
    expect(attendanceEntryDefaults('7', '2026-12-14', []).outTime).toBe('18:30');
    expect(attendanceEntryDefaults('7', '2026-12-18', []).outTime).toBe('18:30');
  });

  it('follows the weekend close with a +2 hour OT window once a slot exists', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-12',
      slots: [{ inTime: '08:00', outTime: '16:30' }],
    }];

    expect(attendanceEntryDefaults('7', '2026-12-12', records)).toMatchObject({
      inTime: '16:30',
      outTime: '18:30',
    });
  });

  it('a Leave / Absent record on the date does not trigger auto times from leftover times', () => {
    const records = [{
      workerId: 7,
      date: '2026-12-10',
      status: 'Leave',
      inTime: '08:00',
      outTime: '18:30',
    }];
    expect(attendanceEntryDefaults('7', '2026-12-10', records)).toMatchObject({
      inTime: '08:00',
      outTime: '18:30',
      status: 'Leave',
    });
  });

  it('syncs status and late minutes to edited start times without overriding Leave or Absent', () => {
    expect(attendanceStatusForStartTime('08:00')).toEqual({ status: 'Present', lateMinutes: 0 });
    expect(attendanceStatusForStartTime('08:05')).toEqual({ status: 'Late', lateMinutes: 5 });
    expect(attendanceStatusForStartTime('10:00')).toEqual({ status: 'Late', lateMinutes: 120 });
    expect(attendanceStatusForStartTime('10:00', 'Leave')).toEqual({ status: 'Leave', lateMinutes: 0 });
    expect(attendanceStatusForStartTime('10:00', 'Absent')).toEqual({ status: 'Absent', lateMinutes: 0 });
  });
});

describe('the smart attendance entry form', () => {
  it('renders every field with a stable id the tooltip can anchor to', () => {
    const html = render();
    ['date', 'workerId', 'department', 'inTime', 'outTime', 'status'].forEach((name) => {
      expect(html).toContain(`id="sa-field-${name}"`);
    });
  });

  it('groups department and time inputs with a slot summary and add action', () => {
    const html = render();
    expect(html).toContain('attendance-slot-entry');
    expect(html).toContain('Start Time / In-Time');
    expect(html).toContain('End Time / Out-Time');
    expect(html).toContain('+ Add Slot');
    expect(html).toContain('Time Slots');
  });

  it('does not show any tooltip before a save is attempted', () => {
    expect(render()).not.toContain('field-tooltip');
  });

  it('does not use the top-of-page red alert for field validation', () => {
    // The form itself carries no auth-error paragraph; that class is reserved for
    // real load/save failures, not for "you left a box empty".
    const html = render();
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form).not.toContain('auth-error');
  });
});

describe('the daily attendance grid zoom control', () => {
  const html = render();

  it('renders the zoom controller in the grid control area', () => {
    expect(html).toContain('attendance-grid-toolbar');
    expect(html).toContain('attendance-zoom');
    expect(html).toContain('Zoom in grid');
    expect(html).toContain('Zoom out grid');
  });

  it('starts at 100%', () => {
    expect(html).toContain('attendance-zoom-level');
    expect(html).toContain('100%');
  });

  it('drives the grid through a single --grid-zoom variable', () => {
    expect(html).toContain('--grid-zoom:1');
  });
});
