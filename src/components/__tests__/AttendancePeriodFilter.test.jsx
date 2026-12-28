import { describe, expect, it } from 'vitest';
import { matchingAttendanceDepartments, matchingAttendanceWorkers } from '../AttendancePeriodFilter';

const workers = [
  { workerId: '12', employeeId: 'EMP-012', name: 'Caroline Akter' },
  { workerId: '23', employeeId: 'EMP-023', name: 'Rolan Mia' },
  { workerId: '34', employeeId: 'EMP-034', name: 'Sajida Begum' },
];

describe('attendance worker search suggestions', () => {
  it('matches case-insensitive partial text anywhere in the worker name', () => {
    expect(matchingAttendanceWorkers(workers, 'rol').map((worker) => worker.workerId)).toEqual(['12', '23']);
  });

  it('matches both worker IDs and employee IDs without requiring a saved attendance row', () => {
    expect(matchingAttendanceWorkers(workers, '23').map((worker) => worker.name)).toEqual(['Rolan Mia']);
    expect(matchingAttendanceWorkers(workers, 'emp-034').map((worker) => worker.name)).toEqual(['Sajida Begum']);
  });

  it('narrows on a full name and expands again as characters are deleted', () => {
    expect(matchingAttendanceWorkers(workers, 'rolan mia').map((worker) => worker.workerId)).toEqual(['23']);
    expect(matchingAttendanceWorkers(workers, 'rolan').map((worker) => worker.workerId)).toEqual(['23']);
    expect(matchingAttendanceWorkers(workers, 'ro').map((worker) => worker.workerId)).toEqual(['12', '23']);
  });

  it('returns no suggestions for an empty search', () => {
    expect(matchingAttendanceWorkers(workers, '   ')).toEqual([]);
  });

  it('matches department and raw id case-insensitively', () => {
    const withDept = [
      ...workers,
      { id: 'w-9', workerId: '38', name: 'Md Monir Hossen', department: 'Sewing' },
    ];
    expect(matchingAttendanceWorkers(withDept, 'sew').map((w) => w.workerId)).toEqual(['38']);
    expect(matchingAttendanceWorkers(withDept, 'W-9').map((w) => w.workerId)).toEqual(['38']);
  });

  it('lists matching departments (partial, case-insensitive) without duplicates', () => {
    const roster = [
      { workerId: '1', name: 'A', department: 'Sewing' },
      { workerId: '2', name: 'B', department: 'Finishing' },
      { workerId: '3', name: 'C', department: 'Sewing' },
      { workerId: '4', name: 'D', dept: 'Finishing' },
    ];
    expect(matchingAttendanceDepartments(roster, 'fin')).toEqual(['Finishing']);
    expect(matchingAttendanceDepartments(roster, 'sew')).toEqual(['Sewing']);
    expect(matchingAttendanceDepartments(roster, 's')).toEqual(['Finishing', 'Sewing']);
    expect(matchingAttendanceDepartments(roster, '')).toEqual(['Finishing', 'Sewing']);
  });

  it('uses the full departmentList for suggestions and worker matches (blank primary dept)', () => {
    const roster2 = [
      { workerId: '1', name: 'Robiul Islam', department: 'Sewing', departmentList: ['Sewing', 'Finishing'] },
    ];
    expect(matchingAttendanceDepartments(roster2, 'fin')).toEqual(['Finishing']);
    expect(matchingAttendanceWorkers(roster2, 'fin').map((w) => w.workerId)).toEqual(['1']);
  });
});
