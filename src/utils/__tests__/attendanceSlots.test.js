import { describe, expect, it, vi } from 'vitest';

const firestore = vi.hoisted(() => ({
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  doc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn(),
}));

vi.mock('../../firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  ...firestore,
}));

const {
  attendanceSlotOverlaps,
  attendanceSlotRowsForRecords,
  attendanceSlotsForRecord,
  attendanceOvertimeHours,
  calculateAttendanceSlotHours,
  resolveSlotDuration,
  isValidSlotTimeRange,
  calculateDailyAttendanceTotals,
  attendanceDayTotals,
  attendanceStatusForInTime,
  deleteAttendanceSlot,
  saveAttendanceSlots,
  updateAttendanceSlot,
} = await import('../attendance');

function setupTransaction(records = []) {
  const writes = [];
  firestore.collection.mockImplementation((_db, name) => ({ name }));
  firestore.doc.mockImplementation((_db, collectionName, id) => ({
    id,
    collectionName,
    kind: 'document',
  }));
  firestore.query.mockImplementation(() => ({ kind: 'query' }));
  firestore.getDocs.mockResolvedValue({
    docs: records.map((record) => ({
      id: record.id,
      ref: { id: record.id, kind: 'document' },
      data: () => record.data,
    })),
  });
  firestore.serverTimestamp.mockReturnValue('server-time');
  firestore.runTransaction.mockImplementation(async (_db, callback) => callback({
    get: async (target) => {
      const record = records.find((item) => item.id === target.id);
      return {
        id: target.id,
        ref: target,
        exists: () => Boolean(record),
        data: () => record?.data,
      };
    },
    update: (ref, data) => writes.push({ type: 'update', ref, data }),
    set: (ref, data) => writes.push({ type: 'set', ref, data }),
    delete: (ref) => writes.push({ type: 'delete', ref }),
  }));
  return writes;
}

describe('attendance time slots', () => {
  it('deducts lunch only when saved slots cover the lunch interval', () => {
    expect(calculateDailyAttendanceTotals([
      { inTime: '08:00', outTime: '18:30' },
    ], '2026-12-07')).toMatchObject({
      grossHours: 10.5,
      lunchDeduction: 0.5,
      netHours: 10,
      overtimeHours: 0,
    });

    expect(calculateDailyAttendanceTotals([
      { inTime: '08:00', outTime: '13:00' },
      { inTime: '13:30', outTime: '18:30' },
    ], '2026-12-07')).toMatchObject({
      grossHours: 10,
      lunchDeduction: 0,
      netHours: 10,
      overtimeHours: 0,
    });
  });

  it('uses weekday, Saturday, and Sunday net-hour overtime thresholds', () => {
    const fullWeekday = [{ inTime: '08:00', outTime: '19:30' }];
    const fullSaturday = [{ inTime: '08:00', outTime: '18:30' }];
    expect(calculateDailyAttendanceTotals(fullWeekday, '2026-12-07').overtimeHours).toBe(1);
    expect(calculateDailyAttendanceTotals(fullSaturday, '2026-12-05').overtimeHours).toBe(2);
    expect(calculateDailyAttendanceTotals(fullSaturday, '2026-12-06').overtimeHours).toBe(2);
    expect(calculateDailyAttendanceTotals([
      { inTime: '08:00', outTime: '16:30' },
    ], '2026-12-05').overtimeHours).toBe(0);
  });

  it('counts OT from the exact clock cutoff: 16:30 weekend, 18:30 weekday', () => {
    const totals = (inTime, outTime, date) => calculateDailyAttendanceTotals([{ inTime, outTime }], date);
    // Weekend: 8.00 net hours, and everything strictly after 16:30 is OT.
    expect(totals('08:00', '16:30', '2026-12-12')).toMatchObject({
      netHours: 8, overtimeThresholdHours: 8, overtimeHours: 0,
    });
    expect(totals('08:00', '16:45', '2026-12-12')).toMatchObject({ netHours: 8.25, overtimeHours: 0.25 });
    expect(totals('08:00', '18:30', '2026-12-13')).toMatchObject({ netHours: 10, overtimeHours: 2 });
    // Weekday: 10.00 net hours, and nothing before or at 18:30 is OT.
    expect(totals('08:00', '18:30', '2026-12-14')).toMatchObject({
      netHours: 10, overtimeThresholdHours: 10, overtimeHours: 0,
    });
    expect(totals('08:00', '18:31', '2026-12-14').overtimeHours).toBe(0.02);
    expect(totals('08:00', '20:30', '2026-12-14').overtimeHours).toBe(2);
    // A later slot alone is measured from the cutoff, not from its own start.
    expect(totals('18:30', '20:30', '2026-12-14')).toMatchObject({ overtimeHours: 2 });
    expect(totals('16:30', '18:30', '2026-12-12')).toMatchObject({ overtimeHours: 2 });
  });

  it('does not charge overlapping minutes past the cutoff twice', () => {
    expect(calculateDailyAttendanceTotals([
      { inTime: '08:00', outTime: '19:30' },
      { inTime: '19:00', outTime: '20:00' },
    ], '2026-12-14').overtimeHours).toBe(1.5);
  });

  it('recomputes saved multi-slot overtime instead of trusting an old per-slot total', () => {
    expect(attendanceOvertimeHours({
      date: '2026-12-05',
      status: 'Present',
      overtimeHours: 9,
      slots: [
        { inTime: '08:00', outTime: '13:30' },
        { inTime: '13:30', outTime: '18:30' },
      ],
    })).toBe(2);
    expect(attendanceOvertimeHours({
      date: '2026-12-05',
      status: 'Absent',
      overtimeHours: 9,
    })).toBe(0);
  });

  it('keeps Absent and Leave statuses when recalculating from the earliest start', () => {
    expect(attendanceStatusForInTime('08:00', 'Leave')).toBe('Leave');
    expect(attendanceStatusForInTime('08:00', 'Absent')).toBe('Absent');
    expect(attendanceStatusForInTime('08:05', 'Late')).toBe('Late');
    expect(attendanceDayTotals({
      date: '2026-12-07',
      slots: [
        { inTime: '10:00', outTime: '12:00' },
        { inTime: '08:00', outTime: '10:00' },
      ],
    }).netHours).toBe(4);
  });

  it('calculates raw slot duration without subtracting the daily break', () => {
    expect(calculateAttendanceSlotHours('08:00', '12:00')).toBe(4);
    expect(calculateAttendanceSlotHours('16:00', '18:30')).toBe(2.5);
    // Same start and end is a zero-duration slot.
    expect(calculateAttendanceSlotHours('08:00', '08:00')).toBe(0);
    // Missing / invalid times have no duration.
    expect(calculateAttendanceSlotHours('', '12:00')).toBe(0);
    expect(calculateAttendanceSlotHours('08:00', '')).toBe(0);
    expect(calculateAttendanceSlotHours('nope', '12:00')).toBe(0);
  });

  it('reads an end time earlier than the start as the next day (overnight shift / OT)', () => {
    // 08:00 AM -> 01:00 AM is 17 hours, not a validation failure.
    expect(calculateAttendanceSlotHours('08:00', '01:00')).toBe(17);
    expect(calculateAttendanceSlotHours('22:00', '01:00')).toBe(3);
    expect(calculateAttendanceSlotHours('12:00', '08:00')).toBe(20);
    // 07:55 AM -> 12:00 AM (next-day midnight, 00:00) is 16h 5m = 16.08 hrs.
    expect(calculateAttendanceSlotHours('07:55', '00:00')).toBe(16.08);
    expect(calculateAttendanceSlotHours('07:55', '12:00 AM')).toBe(16.08);
    expect(calculateAttendanceSlotHours('08:00 AM', '01:00 AM')).toBe(17);
  });

  it('shares one overnight helper for every worker and department', () => {
    // Valid overnight ranges never trigger "End Time must be later than Start Time."
    expect(isValidSlotTimeRange('07:55', '00:00')).toBe(true);
    expect(isValidSlotTimeRange('08:00', '01:00')).toBe(true);
    expect(isValidSlotTimeRange('12:00 AM', '01:00 AM')).toBe(true);
    // Same start and end, or a missing / invalid time, is still rejected.
    expect(isValidSlotTimeRange('08:00', '08:00')).toBe(false);
    expect(isValidSlotTimeRange('08:00', '')).toBe(false);
    expect(isValidSlotTimeRange('', '01:00')).toBe(false);
    expect(isValidSlotTimeRange('nope', '01:00')).toBe(false);

    expect(resolveSlotDuration('07:55', '00:00')).toEqual({
      startMinutes: 7 * 60 + 55,
      endMinutes: 24 * 60,
      overnight: true,
      minutes: 16 * 60 + 5,
      hours: 16.08,
    });
    expect(resolveSlotDuration('08:00', '01:00')).toMatchObject({
      endMinutes: 25 * 60,
      overnight: true,
      minutes: 17 * 60,
      hours: 17,
    });
    // Daytime slots are unchanged and not marked overnight.
    expect(resolveSlotDuration('08:00', '18:30')).toMatchObject({ overnight: false, hours: 10.5 });
    expect(resolveSlotDuration('08:00', '')).toBeNull();
  });

  it('keeps overnight 07:55 -> 12:00 AM and 08:00 -> 01:00 for any worker/department on save', async () => {
    const writes = setupTransaction([
      {
        id: '31_2026-12-07',
        ref: { id: '31_2026-12-07' },
        data: {
          workerId: 31,
          date: '2026-12-07',
          status: 'Present',
          slots: [{ department: 'Sewing', inTime: '07:55', outTime: '00:00', hours: 16.08 }],
        },
      },
    ]);
    // Finishing picks up where Sewing's next-day midnight close leaves off.
    const saved = await saveAttendanceSlots({
      worker: { workerId: 31, name: 'Md Moyful Islam' },
      date: '2026-12-07',
      status: 'Present',
      slots: [{ department: 'Finishing', inTime: '00:00', outTime: '01:00' }],
    });
    expect(writes[0].data.slots[0]).toEqual(
      { department: 'Sewing', inTime: '07:55', outTime: '00:00', hours: 16.08 },
    );
    expect(writes[0].data.slots[1]).toEqual(
      { department: 'Finishing', inTime: '00:00', outTime: '01:00', hours: 1 },
    );

    // Another worker / department: 08:00 AM -> 01:00 AM is 17.00 hrs, kept as-is.
    const otherWrites = setupTransaction();
    const otherSaved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-07',
      status: 'Present',
      slots: [{ department: 'Finishing', inTime: '08:00', outTime: '01:00' }],
    });
    expect(otherWrites[0].data.slots).toEqual([
      { department: 'Finishing', inTime: '08:00', outTime: '01:00', hours: 17 },
    ]);
    expect(otherSaved.inTime).toBe('08:00');
    expect(otherSaved.outTime).toBe('01:00');

    // A fresh worker (no saved slots) keeps the 12:00 AM next-day midnight duration.
    const freshWrites = setupTransaction();
    const freshSaved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-07',
      status: 'Present',
      slots: [{ department: 'Sewing', inTime: '07:55', outTime: '00:00' }],
    });
    expect(freshWrites[0].data.slots).toEqual([
      { department: 'Sewing', inTime: '07:55', outTime: '00:00', hours: 16.08 },
    ]);
    expect(freshSaved.outTime).toBe('00:00');
  });

  it('counts an overnight slot in the day totals and detects its overlap', () => {
    // 08:00 -> 01:00 next day: 17 gross hours, 1 hour of it after the 18:30 cut-off
    // (18:30 -> 24:00 = 5.5h, plus 00:00 -> 01:00 = 1h, i.e. 6.5h of OT).
    const totals = calculateDailyAttendanceTotals(
      [{ inTime: '08:00', outTime: '01:00' }],
      '2026-12-07',
    );
    expect(totals.grossHours).toBe(17);
    expect(totals.netHours).toBe(16.5);
    expect(totals.overtimeHours).toBe(6.5);

    // A same-day slot starts before midnight and ends after it, so it overlaps the
    // overnight slot's tail.
    expect(attendanceSlotOverlaps(
      { inTime: '00:30', outTime: '02:00' },
      [{ inTime: '08:00', outTime: '01:00' }],
    )).toBe(true);
    expect(attendanceSlotOverlaps(
      { inTime: '02:00', outTime: '04:00' },
      [{ inTime: '08:00', outTime: '01:00' }],
    )).toBe(false);
  });

  it('reads legacy single-department attendance as one slot', () => {
    expect(attendanceSlotsForRecord({
      department: 'Cutting',
      inTime: '08:00',
      outTime: '12:00',
    })).toEqual([{
      department: 'Cutting',
      inTime: '08:00',
      outTime: '12:00',
      hours: 4,
    }]);
  });

  it('keeps a legacy top-level attendance record as one editable slot row', () => {
    const rows = attendanceSlotRowsForRecords([{
      id: 'legacy-day',
      date: '2026-12-05',
      department: 'Cutting',
      inTime: '08:00',
      outTime: '12:00',
      status: 'Present',
    }]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      slotIndex: 0,
      department: 'Cutting',
      inTime: '08:00',
      outTime: '12:00',
      hours: 4,
    });
  });

  it('creates a separate detail row per saved slot and recalculates hours from its times', () => {
    const rows = attendanceSlotRowsForRecords([{
      id: 'worker-day',
      department: 'Cutting, Sewing, Finishing',
      slots: [
        { department: 'Sewing', inTime: '12:00', outTime: '14:00', hours: 0 },
        { department: 'Finishing', inTime: '14:00', outTime: '16:00', hours: 0 },
        { department: 'Cutting', inTime: '08:00', outTime: '12:00', hours: 0 },
      ],
    }]);

    expect(rows.map(({ department, inTime, outTime, hours }) => ({
      department, inTime, outTime, hours,
    }))).toEqual([
      { department: 'Cutting', inTime: '08:00', outTime: '12:00', hours: 4 },
      { department: 'Sewing', inTime: '12:00', outTime: '14:00', hours: 2 },
      { department: 'Finishing', inTime: '14:00', outTime: '16:00', hours: 2 },
    ]);
    expect(rows.map((row) => row.slotIndex)).toEqual([2, 0, 1]);
  });

  it('safely ignores absent slot objects during saved-slot normalization', () => {
    expect(attendanceSlotsForRecord(null)).toEqual([]);
    expect(attendanceSlotsForRecord({
      slots: [undefined, null, { department: 'Sewing', inTime: '12:00', outTime: '14:00', path: undefined }],
    })).toEqual([{
      department: 'Sewing',
      inTime: '12:00',
      outTime: '14:00',
      hours: 2,
    }]);
  });

  it('never turns leftover times into slots on a Leave / Absent record or an empty slots array', () => {
    // A Leave / Absent record has no worked time — even if a legacy time sits on it.
    expect(attendanceSlotsForRecord({
      status: 'Leave', department: 'Cutting', inTime: '08:00', outTime: '18:30',
    })).toEqual([]);
    expect(attendanceSlotsForRecord({
      status: 'Absent', inTime: '08:00', outTime: '18:30',
    })).toEqual([]);
    // An explicit empty slots array is "no slots" — the old top-level times stay dead.
    expect(attendanceSlotsForRecord({
      status: 'Present', slots: [], inTime: '08:00', outTime: '18:30',
    })).toEqual([]);
  });

  it('allows adjacent slots but detects overlap across departments', () => {
    const saved = [{ department: 'Cutting', inTime: '08:00', outTime: '12:00' }];
    expect(attendanceSlotOverlaps({ inTime: '12:00', outTime: '14:00' }, saved)).toBe(false);
    expect(attendanceSlotOverlaps({ inTime: '11:30', outTime: '13:00', department: 'Sewing' }, saved)).toBe(true);
  });

  it('appends a non-overlapping slot without replacing the saved record', async () => {
    const savedSlots = [{ department: 'Cutting', inTime: '08:00', outTime: '12:00', hours: 4 }];
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        userName: 'Robiul Islam',
        date: '2026-12-05',
        status: 'Present',
        slots: savedSlots,
      },
    }]);

    const saved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-05',
      status: 'Present',
      slots: [{ department: 'Sewing', inTime: '12:00', outTime: '14:00' }],
    });

    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('update');
    expect(writes[0].data.slots).toEqual([
      ...savedSlots,
      { department: 'Sewing', inTime: '12:00', outTime: '14:00', hours: 2 },
    ]);
    expect(saved.inTime).toBe('08:00');
    expect(saved.outTime).toBe('14:00');
    expect(saved).toMatchObject({ status: 'Present', lateMinutes: 0 });
  });

  it('stores overtime from the whole day across department slots', async () => {
    const writes = setupTransaction();
    const saved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-05',
      status: 'Present',
      slots: [
        { department: 'Cutting', inTime: '08:00', outTime: '13:30' },
        { department: 'Sewing', inTime: '13:30', outTime: '18:30' },
      ],
    });

    expect(writes[0].data.slots.map((slot) => slot.hours)).toEqual([5.5, 5]);
    expect(writes[0].data.overtimeHours).toBe(2);
    expect(saved.overtimeHours).toBe(2);
  });

  it('preserves an overnight 08:00 -> 01:00 slot without clamping the end to 18:30', async () => {
    const writes = setupTransaction();
    const saved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-07',
      status: 'Present',
      slots: [{ department: 'Sewing', inTime: '08:00', outTime: '01:00' }],
    });

    expect(writes).toHaveLength(1);
    expect(writes[0].data.slots).toEqual([
      { department: 'Sewing', inTime: '08:00', outTime: '01:00', hours: 17 },
    ]);
    // The record's overall span keeps the 17-hour overnight window, never 08:00-18:30.
    expect(writes[0].data.inTime).toBe('08:00');
    expect(writes[0].data.outTime).toBe('01:00');
    expect(saved.inTime).toBe('08:00');
    expect(saved.outTime).toBe('01:00');
    // 17 gross / 16.5 net (lunch covered) / 6.5 OT after the 18:30 cut-off.
    expect(saved.overtimeHours).toBe(6.5);
  });

  it('recalculates the daily status from the earliest slot when an earlier slot is added', async () => {
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        userName: 'Robiul Islam',
        date: '2026-12-05',
        status: 'Late',
        inTime: '11:30',
        outTime: '14:00',
        lateMinutes: 210,
        slots: [{ department: 'Sewing', inTime: '11:30', outTime: '14:00', hours: 2.5 }],
      },
    }]);

    const saved = await saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-05',
      status: 'Late',
      slots: [{ department: 'Cutting', inTime: '08:00', outTime: '11:30' }],
    });

    expect(writes[0].data).toMatchObject({
      inTime: '08:00',
      status: 'Present',
      lateMinutes: 0,
    });
    expect(saved.status).toBe('Present');
    expect(saved.lateMinutes).toBe(0);
  });

  it('rejects an overlapping saved slot without writing over existing data', async () => {
    const savedSlots = [{ department: 'Cutting', inTime: '08:00', outTime: '12:00', hours: 4 }];
    const writes = setupTransaction([{
      id: 'worker-day',
      data: { workerId: 1, date: '2026-12-05', status: 'Present', slots: savedSlots },
    }]);

    await expect(saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-05',
      status: 'Present',
      slots: [{ department: 'Sewing', inTime: '11:30', outTime: '13:00' }],
    })).rejects.toMatchObject({ code: 'attendance/slot-overlap' });
    expect(writes).toHaveLength(0);
    expect(savedSlots).toEqual([{ department: 'Cutting', inTime: '08:00', outTime: '12:00', hours: 4 }]);
  });

  it('updates one slot and recalculates the date-level record summary', async () => {
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        date: '2026-12-05',
        status: 'Present',
        department: 'Cutting, Sewing',
        inTime: '08:00',
        outTime: '13:30',
        slots: [
          { department: 'Cutting', inTime: '08:00', outTime: '10:30', hours: 2.5 },
          { department: 'Sewing', inTime: '10:30', outTime: '13:30', hours: 3 },
        ],
      },
    }]);

    const updated = await updateAttendanceSlot('worker-day', 0, {
      date: '2026-12-05',
      status: 'Present',
      department: 'Cutting',
      inTime: '08:30',
      outTime: '10:30',
    });

    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('update');
    expect(writes[0].data).toMatchObject({
      department: 'Cutting, Sewing',
      inTime: '08:30',
      outTime: '13:30',
      status: 'Late',
      lateMinutes: 30,
      slots: [
        { department: 'Cutting', inTime: '08:30', outTime: '10:30', hours: 2 },
        { department: 'Sewing', inTime: '10:30', outTime: '13:30', hours: 3 },
      ],
    });
    expect(updated.slots[0].hours).toBe(2);
  });

  it('rejects a slot edit that overlaps another saved slot', async () => {
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        date: '2026-12-05',
        status: 'Present',
        slots: [
          { department: 'Cutting', inTime: '08:00', outTime: '10:30' },
          { department: 'Sewing', inTime: '10:30', outTime: '13:30' },
        ],
      },
    }]);

    await expect(updateAttendanceSlot('worker-day', 0, {
      date: '2026-12-05',
      status: 'Present',
      department: 'Cutting',
      inTime: '08:00',
      outTime: '11:00',
    })).rejects.toThrow('overlaps another slot');
    expect(writes).toHaveLength(0);
  });

  it('deletes only the selected slot and updates the daily summary', async () => {
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        date: '2026-12-05',
        status: 'Present',
        slots: [
          { department: 'Cutting', inTime: '08:00', outTime: '10:30', hours: 2.5 },
          { department: 'Sewing', inTime: '10:30', outTime: '13:30', hours: 3 },
        ],
      },
    }]);

    const updated = await deleteAttendanceSlot('worker-day', 0);

    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('update');
    expect(writes[0].data).toMatchObject({
      department: 'Sewing',
      inTime: '10:30',
      outTime: '13:30',
      status: 'Late',
      lateMinutes: 150,
      slots: [{ department: 'Sewing', inTime: '10:30', outTime: '13:30', hours: 3 }],
    });
    expect(updated.slots).toHaveLength(1);
  });

  it('deletes the attendance record when its only slot is removed', async () => {
    const writes = setupTransaction([{
      id: 'worker-day',
      data: {
        workerId: 1,
        date: '2026-12-05',
        status: 'Present',
        slots: [{ department: 'Cutting', inTime: '08:00', outTime: '10:30', hours: 2.5 }],
      },
    }]);

    expect(await deleteAttendanceSlot('worker-day', 0)).toBeNull();
    expect(writes).toHaveLength(1);
    expect(writes[0].type).toBe('delete');
  });

  it('returns a validation error for missing slot objects instead of throwing on nested fields', async () => {
    await expect(saveAttendanceSlots({
      worker: { workerId: 1, name: 'Robiul Islam' },
      date: '2026-12-05',
      status: 'Present',
      slots: [undefined],
    })).rejects.toThrow('Each time slot needs a department');
  });
});
