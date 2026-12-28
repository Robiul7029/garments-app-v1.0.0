import { collection, deleteDoc, doc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import {
  LUNCH_HOURS,
  LUNCH_START_HOUR,
  shiftEndTimeForDate,
} from '../config/workingHours';

export const STANDARD_WORKERS = [
  'Md Robiul Islam', 'Md M U Sumon', 'Md Mojibor Rahman', 'Md Zakirul Islam', 'Mst Sarjina Akter',
  'Mst Najma Aktar', 'Md Anowar Hossain', 'Md Murad Hossain', 'Md Sajjad Islam', 'Md Nijam',
  'Moloy Sikdar', 'Md Kobir Mia', 'Md Sikandar', 'Nurul Hoque', 'Md Srabon', 'Md Sahalom',
  'Md Arshab', 'Md Al-Amin', 'Md Fojlu', 'Md Faruk Mia', 'Md Roshidul Islam', 'Md Motaleb',
  'Alim', 'Sorowar', 'Noyon', 'Raju Mia', 'Mirza Kobir', 'Badsha', 'Md Rubel Mia',
  'Md Mirza Rahaman', 'Md Moyful Islam', 'Md Bashar', 'Md Delowar Hossain', 'Md Iqbal',
  'Md Mehedi', 'Md Badol', 'Md Siraj Mia', 'Md Monir Hossen', 'Md Rohidul', 'Md Najmul',
  'Md Sohidul', 'Md Hafijur', 'Masum', 'Md Olil', 'Md Saddam', 'Md Hossain Howlader',
  'Md Mintu', 'Md Taijul', 'Md Rasel', 'Md Rasel (Suvo)','Md Himel',
].map((name, index) => ({
  workerId: index + 1,
  name,
  basicSalary: 0,
  designation: '',
  active: true,
}));

export async function seedWorkersToFirestore() {
  const snapshot = await getDocs(collection(db, 'workers'));
  if (!snapshot.empty) return { seeded: false, count: snapshot.size };

  await Promise.all(STANDARD_WORKERS.map((worker) => setDoc(
    doc(db, 'workers', String(worker.workerId)),
    worker
  )));
  return { seeded: true, count: STANDARD_WORKERS.length };
}

export async function getWorkersFromFirestore() {
  const snapshot = await getDocs(collection(db, 'workers'));
  return snapshot.docs
    .map((item) => ({ id: item.id, ...item.data() }))
    .filter((worker) => worker.active !== false)
    .sort((a, b) => Number(a.workerId) - Number(b.workerId));
}

export function calculateOvertimeHours(inTime, outTime, standardShiftHours = 10, date = '') {
  return calculateDailyAttendanceTotals([{ inTime, outTime }], date, standardShiftHours).overtimeHours;
}

export function calculateDutyHours(inTime, outTime) {
  return calculateDailyAttendanceTotals([{ inTime, outTime }]).netHours;
}

/**
 * Parses a clock time to minutes from midnight, or `null` when it is not a valid time.
 *
 * Accepts `HH:MM` (with or without a leading zero) and a 12-hour reading ending in
 * AM / PM (e.g. `12:00 AM`, `01:00 AM`, `7:55 PM`) so the same helper works no matter
 * how the browser or an import hands the time over.
 */
export function timeToMinutes(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const twelveHour = /^(\d{1,2}):([0-5]\d)\s*([AaPp])\s*[Mm]?\.?$/.exec(text);
  if (twelveHour) {
    const hour = Number(twelveHour[1]);
    if (hour < 1 || hour > 12) return null;
    const isPm = twelveHour[3].toLowerCase() === 'p';
    return ((hour % 12) + (isPm ? 12 : 0)) * 60 + Number(twelveHour[2]);
  }
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  if (hours > 23) return null;
  return hours * 60 + Number(match[2]);
}

/** Minutes in a day — added to an end time that crosses midnight into the next day. */
const MINUTES_PER_DAY = 24 * 60;

/**
 * A slot's start and END minute-of-day, where an end earlier than the start is read as
 * the NEXT day (an overnight shift / OT, e.g. 08:00 → 01:00). Keeps the overnight
 * rule in ONE place so duration, overlap and overtime all agree on it.
 *
 * Returns `null` when either time is missing / not a valid `HH:MM`.
 */
/**
 * SHARED overnight duration helper used by form validation, the live slot-hours
 * display, `+ Add Slot`, `Save Attendance` and the saved-slot summaries — for EVERY
 * worker and EVERY department.
 *
 * - start / end are minutes from midnight.
 * - When `endMinutes < startMinutes` (including `12:00 AM` / `00:00` or `01:00 AM`
 *   after a daytime start like `07:55 AM` / `08:00 AM`) the end is read as the NEXT
 *   day by adding `1440` minutes (`24 * 60`), so overnight OT is never rejected.
 * - When the end time is missing / invalid the result is `null`.
 *
 * `overnight` is `true` only when the end actually continued into the next day.
 */
export function resolveSlotDuration(startTime, endTime) {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start === null || end === null) return null;
  const overnight = end < start;
  const endMinutes = overnight ? end + MINUTES_PER_DAY : end;
  const minutes = endMinutes - start;
  return {
    startMinutes: start,
    endMinutes,
    overnight,
    minutes,
    hours: Number((minutes / 60).toFixed(2)),
  };
}

/** True when the slot has a valid, later-than-start (overnight-aware) end time. */
export function isValidSlotTimeRange(inTime, outTime) {
  const duration = resolveSlotDuration(inTime, outTime);
  return Boolean(duration && duration.minutes > 0);
}

function slotMinutes(inTime, outTime) {
  const duration = resolveSlotDuration(inTime, outTime);
  if (!duration) return null;
  return { start: duration.startMinutes, end: duration.endMinutes };
}

export function calculateAttendanceSlotHours(inTime, outTime) {
  const duration = resolveSlotDuration(inTime, outTime);
  // Missing / invalid times, or an identical start and end (zero duration), are 0.
  if (!duration || duration.minutes <= 0) return 0;
  return duration.hours;
}

/**
 * The day's overall Start / End from a set of slots.
 *
 * The Start is the earliest slot; the End is the slot that finishes LAST — measured
 * on the overnight-aware end (so an 08:00 → 01:00 slot ends at 01:00 NEXT day and is
 * later than an 18:30 same-day close, never clamped back to 18:30).
 *
 * Returns `{ inTime, outTime }` (both `''` when there are no usable slots).
 */
function daySpanFromSlots(slots = []) {
  const valid = (Array.isArray(slots) ? slots : [])
    .map((slot) => ({ slot, span: slotMinutes(slot?.inTime, slot?.outTime) }))
    .filter(({ slot, span }) => slot && span && span.end > span.start);
  if (!valid.length) return { inTime: '', outTime: '' };
  const earliest = valid.reduce((best, current) => (
    current.span.start < best.span.start ? current : best
  ));
  const latest = valid.reduce((best, current) => (
    current.span.end > best.span.end ? current : best
  ));
  return { inTime: String(earliest.slot.inTime), outTime: String(latest.slot.outTime) };
}

function lunchBreakIsIncluded(slots) {
  const lunchStart = LUNCH_START_HOUR * 60;
  const lunchEnd = lunchStart + (LUNCH_HOURS * 60);
  const intervals = slots
    .map((slot) => slotMinutes(slot?.inTime, slot?.outTime))
    .filter((span) => span && span.end > span.start)
    .sort((left, right) => left.start - right.start);

  let coveredUntil = lunchStart;
  for (const interval of intervals) {
    const start = Math.max(interval.start, lunchStart);
    const end = Math.min(interval.end, lunchEnd);
    if (end <= coveredUntil) continue;
    if (start > coveredUntil) return false;
    coveredUntil = end;
    if (coveredUntil >= lunchEnd) return true;
  }
  return false;
}

function overtimeThresholdForDate(date, weekdayThreshold = 10) {
  const key = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return weekdayThreshold;
  const parsed = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== key) {
    return weekdayThreshold;
  }
  const day = parsed.getUTCDay();
  return day === 0 || day === 6 ? 8 : 10;
}

/**
 * The minutes worked strictly after the day's shift end (18:30 weekdays, 16:30 Sat/Sun).
 *
 * Overtime is measured from the CLOCK, not from the day's net hours: a Saturday that
 * runs 08:00 → 16:45 has 8.00 net hours and 15 minutes of OT, which a "net − 8" rule
 * would round away. The cutoff is exact — a slot ending AT 16:30 (or 18:30) is 0.00 OT,
 * and only time past it counts. Overlapping slots are unioned first, so a second slot
 * that covers the same minutes cannot be charged twice.
 */
function overtimeMinutesAfterShiftEnd(slots, date) {
  const [endHour, endMinute] = shiftEndTimeForDate(date).split(':').map(Number);
  const cutoff = endHour * 60 + endMinute;
  const intervals = slots
    .map((slot) => slotMinutes(slot?.inTime, slot?.outTime))
    .filter((span) => span && span.end > span.start)
    // A slot that runs past the shift close (or over midnight, where the end is on
    // the next day) counts only the time after the cutoff.
    .filter(({ end }) => end > cutoff)
    .map(({ start, end }) => ({ start: Math.max(start, cutoff), end }))
    .sort((left, right) => left.start - right.start);
  let minutes = 0;
  let coveredUntil = null;
  intervals.forEach(({ start, end }) => {
    const from = coveredUntil === null ? start : Math.max(start, coveredUntil);
    if (end > from) minutes += end - from;
    coveredUntil = coveredUntil === null ? end : Math.max(coveredUntil, end);
  });
  return minutes;
}

export function calculateDailyAttendanceTotals(slots = [], date = '', weekdayThreshold = 10) {
  const safeSlots = Array.isArray(slots) ? slots : [];
  const grossHours = safeSlots.reduce(
    (total, slot) => total + calculateAttendanceSlotHours(slot?.inTime, slot?.outTime),
    0,
  );
  const lunchDeduction = lunchBreakIsIncluded(safeSlots) ? LUNCH_HOURS : 0;
  const netHours = Number(Math.max(0, grossHours - lunchDeduction).toFixed(2));
  const overtimeThresholdHours = overtimeThresholdForDate(date, weekdayThreshold);
  // Beyond the clock cutoff, the overtime is the time actually worked after it. A day
  // with no usable times (a Leave, an Absent) falls back to the net-hours rule, so a
  // record without a clock cannot invent OT it has no evidence for.
  const hasClockTimes = safeSlots.some((slot) => timeToMinutes(slot?.inTime) !== null
    && timeToMinutes(slot?.outTime) !== null);
  const overtimeHours = hasClockTimes
    ? Number((overtimeMinutesAfterShiftEnd(safeSlots, date) / 60).toFixed(2))
    : Number(Math.max(0, netHours - overtimeThresholdHours).toFixed(2));
  return { grossHours: Number(grossHours.toFixed(2)), lunchDeduction, netHours, overtimeThresholdHours, overtimeHours };
}



export function attendanceSlotsForRecord(record = {}) {
  const safeRecord = record && typeof record === 'object' ? record : {};
  // A Leave / Absent record never carries worked time — any leftover times on it are
  // not slots, so they must never be turned into a phantom slot below.
  if (['leave', 'absent'].includes(String(safeRecord.status || '').trim().toLowerCase())) {
    return [];
  }
  const hasSlotsArray = Array.isArray(safeRecord.slots);
  const storedSlots = hasSlotsArray ? safeRecord.slots : [];
  // A record that carries a `slots` array is read from that array ONLY: an EMPTY
  // array means the day has no slots, so a leftover top-level inTime/outTime must
  // not be revived as a phantom slot. A true legacy record (no `slots` field at all)
  // still reads its single top-level inTime/outTime.
  const source = hasSlotsArray
    ? storedSlots.filter((slot) => slot && typeof slot === 'object')
    : (safeRecord.inTime && safeRecord.outTime
      ? [{ department: safeRecord.department, inTime: safeRecord.inTime, outTime: safeRecord.outTime }]
      : []);
  return source.map((slot) => {
    const inTime = String(slot?.inTime || slot?.startTime || '');
    const outTime = String(slot?.outTime || slot?.endTime || '');
    return {
      department: String(slot?.department || ''),
      inTime,
      outTime,
      hours: Number(slot?.hours ?? calculateAttendanceSlotHours(inTime, outTime)),
    };
  });
}

export function attendanceSlotRowsForRecords(records = []) {
  const safeRecords = Array.isArray(records) ? records : [];
  return safeRecords.flatMap((record) => {
    if (!record || typeof record !== 'object') return [];
    const savedSlots = attendanceSlotsForRecord(record);
    const slots = savedSlots.length
      ? savedSlots
      : [{
          department: record.department || '',
          inTime: record.inTime || '',
          outTime: record.outTime || '',
        }];
    return slots.map((slot, slotIndex) => ({
      record,
      slotIndex,
      department: slot.department || '',
      inTime: slot.inTime || '',
      outTime: slot.outTime || '',
      hours: calculateAttendanceSlotHours(slot.inTime, slot.outTime),
    })).sort((left, right) => left.inTime.localeCompare(right.inTime) || left.slotIndex - right.slotIndex);
  });
}

export function attendanceSlotOverlaps(slot, existingSlots = []) {
  const span = slotMinutes(slot?.inTime, slot?.outTime);
  if (!span || span.end <= span.start) return false;
  const { start, end } = span;
  return existingSlots.some((existing) => {
    const other = slotMinutes(existing?.inTime, existing?.outTime);
    if (!other || other.end <= other.start) return false;
    // A same-day slot (00:30 → 02:00) can also collide with the TAIL of an overnight
    // slot whose end lands on the next day (08:00 → 01:00), so the existing span is
    // compared on both the day itself and the day after.
    const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
    return overlaps(start, end, other.start, other.end)
      || overlaps(start, end, other.start - MINUTES_PER_DAY, other.end - MINUTES_PER_DAY)
      || overlaps(start, end, other.start + MINUTES_PER_DAY, other.end + MINUTES_PER_DAY);
  });
}

export function calculateLateMinutes(inTime) {
  if (!inTime) return 0;
  const [hours, minutes] = String(inTime).split(':').map(Number);
  return Math.max(0, (hours * 60 + minutes) - (8 * 60));
}

export function attendanceStatusForInTime(inTime, currentStatus = '') {
  if (currentStatus === 'Absent' || currentStatus === 'Leave') return currentStatus;
  return calculateLateMinutes(inTime) > 0 ? 'Late' : 'Present';
}

export function attendanceDayTotals(record = {}) {
  const slots = attendanceSlotsForRecord(record);
  const daySlots = slots.length
    ? slots
    : record?.inTime && record?.outTime
      ? [{ inTime: record.inTime, outTime: record.outTime }]
      : [];
  const totals = calculateDailyAttendanceTotals(daySlots, record?.date || '');
  return String(record?.status || '').toLowerCase() === 'absent'
    ? { ...totals, overtimeHours: 0 }
    : totals;
}

export function attendanceOvertimeHours(record = {}) {
  if (String(record?.status || '').toLowerCase() === 'absent') return 0;
  const slots = attendanceSlotsForRecord(record);
  if (slots.length || (record?.inTime && record?.outTime)) {
    return attendanceDayTotals(record).overtimeHours;
  }
  const stored = Number(record?.overtimeHours);
  return Number.isFinite(stored) && stored > 0 ? Number(stored.toFixed(2)) : 0;
}

/**
 * Deterministic document ID for an attendance day, e.g. "5_2026-09-28".
 * Using workerId_date means Firestore itself can never hold two records for the same
 * worker on the same day — a second write would target the same document.
 */
export function attendanceDocId(workerId, date) {
  return `${workerId}_${date}`;
}

/**
 * Looks for an existing attendance record for this worker on this date. Records created
 * before deterministic IDs existed use auto-generated IDs, so the query is by field
 * rather than by document ID.
 */
export async function findAttendanceForWorkerDate(workerId, date) {
  if (!workerId || !date) return null;
  const snapshot = await getDocs(query(
    collection(db, 'attendance'),
    where('workerId', '==', Number(workerId)),
    where('date', '==', date)
  ));
  if (snapshot.empty) return null;
  return { id: snapshot.docs[0].id, ...snapshot.docs[0].data() };
}

export async function saveAttendanceRecord({ worker, department, date, inTime, outTime, status }) {
  return setDoc(doc(db, 'attendance', attendanceDocId(worker.workerId, date)), {
    userId: String(worker.workerId),
    workerId: Number(worker.workerId),
    userName: worker.name,
    department: department || '',
    date,
    inTime: inTime || '',
    outTime: outTime || '',
    status,
    lateMinutes: calculateLateMinutes(inTime),
    overtimeHours: calculateOvertimeHours(inTime, outTime, 10, date),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function saveAttendanceSlots({ worker, date, status, slots }) {
  const additions = (Array.isArray(slots) ? slots : []).map((slot) => {
    const safeSlot = slot && typeof slot === 'object' ? slot : {};
    const inTime = String(safeSlot.inTime || safeSlot.startTime || '');
    const outTime = String(safeSlot.outTime || safeSlot.endTime || '');
    return {
      department: String(safeSlot.department || '').trim(),
      inTime,
      outTime,
      hours: calculateAttendanceSlotHours(inTime, outTime),
    };
  });
  if (!worker?.workerId || !date || !additions.length) {
    throw new Error('A worker, date, and at least one time slot are required.');
  }
  if (additions.some((slot) => !slot.department || !isValidSlotTimeRange(slot.inTime, slot.outTime) || slot.hours <= 0)) {
    throw new Error('Each time slot needs a department and an end time after its start time.');
  }

  const dayQuery = query(
    collection(db, 'attendance'),
    where('workerId', '==', Number(worker.workerId)),
    where('date', '==', date),
  );
  const querySnapshot = await getDocs(dayQuery);
  const deterministicRef = doc(db, 'attendance', attendanceDocId(worker.workerId, date));
  if (!deterministicRef) throw new Error('Could not create an attendance reference for this worker and date.');
  const knownRefs = new Map();
  (Array.isArray(querySnapshot?.docs) ? querySnapshot.docs : []).forEach((item) => {
    const id = item?.id;
    if (!id) return;
    knownRefs.set(id, item?.ref || doc(db, 'attendance', id));
  });
  knownRefs.set(deterministicRef.id || attendanceDocId(worker.workerId, date), deterministicRef);

  return runTransaction(db, async (transaction) => {
    const snapshots = await Promise.all([...knownRefs.values()]
      .filter(Boolean)
      .map((ref) => transaction.get(ref)));
    const availableRecords = snapshots
      .filter((snapshot) => snapshot?.exists?.())
      .map((snapshot) => ({
        id: snapshot?.id,
        ref: snapshot?.ref,
        data: snapshot?.data?.() || {},
      }))
      .filter((record) => record.id && record.ref);
    const deterministicId = deterministicRef.id || attendanceDocId(worker.workerId, date);
    const deterministicRecord = availableRecords.find((record) => record.id === deterministicId);
    if (deterministicRecord
      && (Number(deterministicRecord.data?.workerId) !== Number(worker.workerId)
        || String(deterministicRecord.data?.date || '') !== String(date))) {
      const error = new Error('An attendance record already uses this worker and date key.');
      error.code = 'attendance/record-conflict';
      throw error;
    }
    const matchingRecords = availableRecords.filter((record) => (
      Number(record.data?.workerId) === Number(worker.workerId)
      && String(record.data?.date || '') === String(date)
    ));

    const savedSlots = matchingRecords.flatMap(({ data }) => attendanceSlotsForRecord(data));
    const allSlots = [...savedSlots];
    for (const slot of additions) {
      if (attendanceSlotOverlaps(slot, allSlots)) {
        const error = new Error('This time overlaps an existing slot for this worker on this date.');
        error.code = 'attendance/slot-overlap';
        throw error;
      }
      allSlots.push(slot);
    }
    if (matchingRecords.some(({ data }) => data.status === 'Absent')) {
      const error = new Error('An absent attendance record cannot have time slots.');
      error.code = 'attendance/status-conflict';
      throw error;
    }

    matchingRecords.sort((left, right) => (
      Number(right.id === deterministicId)
      - Number(left.id === deterministicId)
    ));
    const current = matchingRecords[0];
    const targetRef = current?.ref || deterministicRef;
    if (!targetRef) throw new Error('Could not select an attendance record to update.');
    const recordSlots = [
      ...attendanceSlotsForRecord(current?.data || {}),
      ...additions,
    ];
    const sortedSlots = [...allSlots].sort((left, right) => (
      timeToMinutes(left.inTime) - timeToMinutes(right.inTime)
    ));
    // The record's overall Start / End come from the overnight-aware day span, so a
    // slot closing at 01:00 the next day is kept as the End instead of being replaced
    // by an earlier same-day clock time (which used to fall back to the 18:30 shift close).
    const { inTime, outTime } = daySpanFromSlots(sortedSlots);
    const departments = [...new Set(sortedSlots.map((slot) => slot.department).filter(Boolean))];
    const now = serverTimestamp();
    const record = {
      userId: String(worker.workerId),
      workerId: Number(worker.workerId),
      userName: worker.name || current?.data.userName || '',
      department: departments.join(', '),
      date,
      inTime,
      outTime,
      status: attendanceStatusForInTime(inTime, status === 'Leave' ? status : current?.data.status),
      lateMinutes: calculateLateMinutes(inTime),
      overtimeHours: calculateDailyAttendanceTotals(allSlots, date).overtimeHours,
      slots: recordSlots,
      updatedAt: now,
    };
    if (current) {
      transaction.update(targetRef, record);
    } else {
      transaction.set(targetRef, { ...record, createdAt: now });
    }
    return { id: targetRef.id, ...current?.data, ...record };
  });
}

export async function updateAttendanceRecord(recordId, { date, inTime, outTime, status, department }) {
  return updateDoc(doc(db, 'attendance', recordId), {
    date,
    inTime: inTime || '',
    outTime: outTime || '',
    status,
    department: department || '',
    lateMinutes: calculateLateMinutes(inTime),
    overtimeHours: calculateOvertimeHours(inTime, outTime, 10, date),
    updatedAt: serverTimestamp(),
  });
}

function summarizeAttendanceSlots(slots, { date, status }) {
  const sortedSlots = [...slots].sort((left, right) => (
    timeToMinutes(left.inTime) - timeToMinutes(right.inTime)
  ));
  const { inTime, outTime } = daySpanFromSlots(sortedSlots);
  const departments = [...new Set(sortedSlots.map((slot) => slot.department).filter(Boolean))];
  const lateMinutes = calculateLateMinutes(inTime);
  const dailyTotals = calculateDailyAttendanceTotals(slots, date);
  return {
    date,
    status: attendanceStatusForInTime(inTime, status),
    department: departments.join(', '),
    inTime,
    outTime,
    lateMinutes,
    overtimeHours: dailyTotals.overtimeHours,
    slots: slots.map((slot) => ({
      ...slot,
      hours: calculateAttendanceSlotHours(slot.inTime, slot.outTime),
    })),
    updatedAt: serverTimestamp(),
  };
}

export async function updateAttendanceSlot(recordId, slotIndex, { date, department, inTime, outTime, status }) {
  const recordRef = doc(db, 'attendance', recordId);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(recordRef);
    if (!snapshot?.exists?.()) throw new Error('This attendance record no longer exists.');
    const current = snapshot.data?.() || {};
    const slots = attendanceSlotsForRecord(current);
    if (!Array.isArray(current.slots) || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots.length) {
      throw new Error('This time slot could not be found.');
    }

    const updatedSlot = {
      ...slots[slotIndex],
      department: String(department || '').trim(),
      inTime: String(inTime || ''),
      outTime: String(outTime || ''),
    };
    updatedSlot.hours = calculateAttendanceSlotHours(updatedSlot.inTime, updatedSlot.outTime);
    if (!date || !updatedSlot.department || !isValidSlotTimeRange(updatedSlot.inTime, updatedSlot.outTime) || updatedSlot.hours <= 0) {
      throw new Error('Each time slot needs a date, department, and end time after its start time.');
    }
    if (!status || status === 'Absent') {
      throw new Error('A time slot cannot be saved with Absent status.');
    }

    const otherSlots = slots.filter((_, index) => index !== slotIndex);
    if (attendanceSlotOverlaps(updatedSlot, otherSlots)) {
      throw new Error('This time overlaps another slot for this worker on this date.');
    }
    const nextSlots = slots.map((slot, index) => (index === slotIndex ? updatedSlot : slot));
    const summary = summarizeAttendanceSlots(nextSlots, { date, status });
    transaction.update(recordRef, summary);
    return { id: recordId, ...current, ...summary };
  });
}

export async function deleteAttendanceSlot(recordId, slotIndex) {
  const recordRef = doc(db, 'attendance', recordId);
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(recordRef);
    if (!snapshot?.exists?.()) throw new Error('This attendance record no longer exists.');
    const current = snapshot.data?.() || {};
    const slots = attendanceSlotsForRecord(current);
    if (!Array.isArray(current.slots) || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= slots.length) {
      throw new Error('This time slot could not be found.');
    }
    if (slots.length === 1) {
      transaction.delete(recordRef);
      return null;
    }
    const nextSlots = slots.filter((_, index) => index !== slotIndex);
    const summary = summarizeAttendanceSlots(nextSlots, { date: current.date, status: current.status });
    transaction.update(recordRef, summary);
    return { id: recordId, ...current, ...summary };
  });
}

export async function deleteAttendanceRecord(recordId) {
  return deleteDoc(doc(db, 'attendance', recordId));
}

/**
 * Writes one Leave record per calendar day of an advance multi-day leave, so a
 * From/To entry shows up day by day on this page and in Smart Attendance. Days
 * that already hold a record are skipped rather than overwritten — attendance
 * already entered for that day always wins over an advance request.
 */
export async function saveLeaveRange({ worker, department, fromDate, toDate, leaveType, comment }) {
  if (!worker || !fromDate) throw new Error('Worker and a start date are required.');
  if (toDate && toDate < fromDate) throw new Error('The end date cannot be before the start date.');

  // Cap the expansion so a typo'd year cannot spin thousands of writes.
  const MAX_DAYS = 60;
  const created = [];
  const skipped = [];
  const cursor = new Date(`${fromDate}T00:00:00`);
  const end = toDate ? new Date(`${toDate}T00:00:00`) : cursor;

  while (cursor <= end && created.length + skipped.length < MAX_DAYS) {
    const date = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`;
    const existing = await findAttendanceForWorkerDate(worker.workerId, date);
    if (existing) {
      skipped.push(date);
    } else {
      await saveAttendanceRecord({
        worker,
        department,
        date,
        inTime: '',
        outTime: '',
        status: 'Leave',
      });
      created.push(date);
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  // The span and the reason only exist on the first day, so the row reads as one
  // multi-day request instead of N unrelated single days.
  if (created.length) {
    const first = created[0];
    await updateDoc(doc(db, 'attendance', attendanceDocId(worker.workerId, first)), {
      leaveType: leaveType || 'Leave',
      comment: comment || '',
      fromDate,
      toDate: toDate || fromDate,
      updatedAt: serverTimestamp(),
    });
  }

  return { created, skipped };
}

export async function getAttendanceFromFirestore() {
  const snapshot = await getDocs(collection(db, 'attendance'));
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

export function subscribeToAttendance(onData, onError) {
  let off = () => {};
  try {
    off = onSnapshot(collection(db, 'attendance'), (snapshot) => {
      onData(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })));
    }, onError);
  } catch (subscribeError) {
    // A listener that cannot be opened (or a snapshot callback that throws) must not
    // bubble out of the render that asked for it — the screen reports the failure and
    // stays usable instead of the app going blank.
    if (typeof onError === 'function') onError(subscribeError);
  }
  // Always a function: the caller detaches unconditionally on unmount.
  return typeof off === 'function' ? off : () => {};
}

export function subscribeToWorkers(onData, onError) {
  let off = () => {};
  try {
    off = onSnapshot(collection(db, 'workers'), (snapshot) => {
      onData(snapshot.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((worker) => worker.active !== false)
        .sort((a, b) => Number(a.workerId) - Number(b.workerId)));
    }, onError);
  } catch (subscribeError) {
    if (typeof onError === 'function') onError(subscribeError);
  }
  return typeof off === 'function' ? off : () => {};
}

// ---- Directory → Smart Attendance sync --------------------------------------
//
// Manpower Management → Line Deployment is the single place a worker is created.
// These helpers are how that directory reaches the `workers` collection Smart
// Attendance reads, so a person exists in ONE master list rather than two that
// drift apart.
//
// The key that ties the two together is already the same on both sides: the
// numeric tail of the Employee ID (EMP-007 → workerId 7). Writing the worker
// document at `workers/{workerId}` therefore lands on the exact document an
// attendance row for that person references — which is what keeps their history
// attached when they are renamed.

/**
 * Writes (or refreshes) one worker in Firestore from a directory record.
 *
 * `setDoc` merges by default here so a worker document that carries fields the
 * directory does not model (salary, designation added elsewhere) is not wiped by
 * a rename. The identity fields — workerId, employeeId, name, active — always win,
 * because the directory is the source of truth for them.
 */
export async function upsertWorkerFromDirectory(record) {
  if (!record) return null;
  const workerId = Number(record.workerId ?? record.employeeId?.replace(/\D/g, '')) || 0;
  if (!workerId) return null; // an ID-less legacy name cannot key an attendance row
  const docData = {
    workerId,
    employeeId: record.employeeId || '',
    name: String(record.name || '').trim(),
    department: record.department || '',
    designation: record.designation || '',
    basicSalary: Number(record.basicSalary) || 0,
    active: record.active !== false && record.status !== 'inactive' && record.status !== 'archived',
    status: record.status || 'active',
    updatedAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'workers', String(workerId)), docData, { merge: true });
  return { id: String(workerId), ...docData };
}

/**
 * Pushes a whole directory into the `workers` collection.
 *
 * Called after any directory write (add, rename, deactivate, reactivate). The
 * mirror is rewritten for EVERY record rather than only the changed one: it is
 * cheap at factory scale, and a status change has to reach the attendance screen
 * (which filters on `active`) without a second code path that could be forgotten.
 *
 * Dormant records are written too — with `active: false` — rather than removed,
 * because attendance rows already reference them and deleting the document would
 * orphan that history.
 */
export async function syncDirectoryToWorkers(records = []) {
  const results = await Promise.all(
    (Array.isArray(records) ? records : []).map((record) => upsertWorkerFromDirectory(record)),
  );
  return results.filter(Boolean).length;
}

/**
 * Renames a worker in Firestore, and every attendance row that names them.
 *
 * A rename must not need a bulk migration, so this updates the worker document
 * AND the `userName` field on the worker's existing attendance rows. The rows are
 * found by `workerId`, not by name, so they are matched regardless of what the
 * old name was — which is exactly why the two modules key on the ID.
 */
export async function renameWorkerAndAttendance({ workerId, name }) {
  const id = Number(workerId) || 0;
  const clean = String(name || '').trim();
  if (!id || !clean) return { worker: false, attendanceRows: 0 };

  await setDoc(doc(db, 'workers', String(id)), { name: clean, updatedAt: serverTimestamp() }, { merge: true });

  const snapshot = await getDocs(query(collection(db, 'attendance'), where('workerId', '==', id)));
  await Promise.all(snapshot.docs.map((item) => (
    updateDoc(doc(db, 'attendance', item.id), { userName: clean, updatedAt: serverTimestamp() })
  )));
  return { worker: true, attendanceRows: snapshot.size };
}

export function isInMonth(dateValue, year, monthIndex) {
  if (!dateValue) return false;
  const raw = String(dateValue).trim();
  const yearNumber = Number(year);
  const monthNumber = Number(monthIndex) + 1;
  // Compared on the STORED "YYYY-MM-DD" string rather than through a Date. A stored date
  // has no time and no zone, but `new Date('2026-11-01T00:00:00')` is local midnight, so
  // on a machine in a different timezone the first or last day of a month could be counted
  // into its neighbour — and then a month's table and that month's print-out disagreed.
  // An unparseable value falls back to the Date path so nothing that used to work breaks.
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 4) === String(yearNumber)
      && Number(raw.slice(5, 7)) === monthNumber;
  }
  const date = new Date(raw);
  return !Number.isNaN(date.getTime()) && date.getFullYear() === yearNumber && date.getMonth() === monthNumber - 1;
}
