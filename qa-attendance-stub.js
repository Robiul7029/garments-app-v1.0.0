/**
 * QA PREVIEW ONLY — the stand-in for `src/utils/attendance` used by the
 * monthly-attendance-matrix preview (`vite --mode qa`, see vite.config.js).
 *
 * It re-exports every real helper unchanged and replaces ONLY the two Firestore
 * subscriptions with fixed lists, so the dashboard renders offline with the same data
 * shape it normally receives. Nothing in the app imports this file.
 */
export * from './src/utils/attendance.js';
import { isInMonth } from './src/utils/attendance.js';

const WORKERS = [
  { workerId: 'EMP-001', name: 'Salma Khatun', department: 'Sewing' },
  { workerId: 'EMP-002', name: 'Rina Akter', department: 'Finishing' },
  { workerId: 'EMP-003', name: 'Md Sumon', department: 'Cutting' },
];

const day = (n) => String(n).padStart(2, '0');
const RECORDS = [];
WORKERS.forEach((worker, index) => {
  for (let d = 1; d <= 24; d += 1) {
    // A spread of statuses so every cell shape is on screen: normal, late, absent.
    const status = d % 7 === index ? 'Absent' : d % 5 === 0 ? 'Late' : 'Present';
    RECORDS.push({
      id: `${worker.workerId}-${d}`,
      workerId: worker.workerId,
      userName: worker.name,
      date: `2026-11-${day(d)}`,
      status,
      department: worker.department,
      inTime: status === 'Late' ? `08:${20 + index * 5}` : '07:55',
      outTime: d % 3 === 0 ? '20:00' : d % 2 === 0 ? '19:00' : '18:20',
    });
  }
});

export function subscribeToWorkers(onNext) {
  onNext(WORKERS);
  return () => { };
}

export function subscribeToAttendance(onNext) {
  onNext(RECORDS);
  return () => { };
}

export { isInMonth };
