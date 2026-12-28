/**
 * QA STUB — a fake `utils/attendance` for the Smart Attendance harness.
 * No Firestore: the harness is about the form's validation markup, not data.
 */
export const STANDARD_WORKERS = [];

const WORKERS = [
  { id: '1', workerId: 1, employeeId: 'EMP-001', name: 'Md Robiul Islam', department: 'Sewing', active: true },
  { id: '2', workerId: 2, employeeId: 'EMP-002', name: 'Mst Sarjina Akter', department: 'Cutting', active: true },
];

export async function seedWorkersToFirestore() { return { seeded: false, count: 0 }; }
export async function getWorkersFromFirestore() { return WORKERS; }
// A few records so the Daily Attendance Grid has content to zoom.
export async function getAttendanceFromFirestore() {
  const ym = new Date().toISOString().slice(0, 7);
  return [
    { id: 'a', workerId: 1, userName: 'Md Robiul Islam', date: `${ym}-01`, status: 'Present', department: 'Sewing' },
    { id: 'b', workerId: 1, userName: 'Md Robiul Islam', date: `${ym}-02`, status: 'Late', department: 'Sewing' },
    { id: 'c', workerId: 2, userName: 'Mst Sarjina Akter', date: `${ym}-01`, status: 'Present', department: 'Cutting' },
    { id: 'd', workerId: 2, userName: 'Mst Sarjina Akter', date: `${ym}-03`, status: 'Absent', department: 'Cutting' },
  ];
}
export function isInMonth() { return false; }
export function calculateOvertimeHours() { return 0; }
export function calculateLateMinutes() { return 0; }
export function calculateDutyHours() { return 0; }
export async function saveAttendanceRecord() {}
export async function findAttendanceForWorkerDate() { return null; }
export async function deleteAttendanceRecord() {}
export async function updateAttendanceRecord() {}
export function subscribeToWorkers(onNext) {
  onNext(WORKERS);
  return () => {};
}
