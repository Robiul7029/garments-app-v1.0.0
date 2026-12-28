// QA-only: does a worker's printed month stay inside that month?
//
// Two questions the user's screenshot raises:
//   1. November report showing December rows — can a record leak across the month boundary?
//   2. A report starting at day 1 again after the previous one finished — a second block.
import { buildWorkerMonthRows, workerMonthTotals, buildMonthDailyBreakdown } from './src/utils/attendanceExport.js';

export default async function run() {
  const records = [
    { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-11-29', status: 'Present', inTime: '08:00', outTime: '18:30' },
    { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-11-30', status: 'Present', inTime: '08:00', outTime: '18:30' },
    { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-12-01', status: 'Present', inTime: '08:00', outTime: '18:30' },
    { workerId: 4, userName: 'Md Zakirul Islam', date: '2026-12-02', status: 'Late', inTime: '08:45', outTime: '18:30' },
    { workerId: 43, userName: 'Md Olil', date: '2026-12-01', status: 'Present', inTime: '08:00', outTime: '18:30' },
  ];

  const nov = buildWorkerMonthRows(records, '2026-11');
  const dec = buildWorkerMonthRows(records, '2026-12');

  const nonNoEntry = (rows) => rows.filter((r) => r.Status !== 'No Entry').map((r) => `${r.Date} ${r.Status}`);

  return {
    novemberRows: nov.length,
    novemberActual: nonNoEntry(nov),
    decemberRows: dec.length,
    decemberActual: nonNoEntry(dec),
    novemberTotals: workerMonthTotals(nov),
    decemberTotals: workerMonthTotals(dec),
    decemberDailyBreakdown: buildMonthDailyBreakdown(records, '2026-12').map((r) => `${r['Worker Name']} ${r.Date}`),
  };
}
