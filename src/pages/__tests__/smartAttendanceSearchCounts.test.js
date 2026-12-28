import { describe, it, expect } from 'vitest';
import {
  buildWorkerDepartmentMap,
  buildWorkerMap,
  resolveRecordDepartment,
  uniqueWorkersByDate,
  searchWorkerOptions,
  workerDepartmentSet,
} from '../SmartAttendance';

const workers = [
  { workerId: '38', name: 'Md Monir Hossen', department: 'Finishing' },
  { workerId: '41', name: 'Robiul Islam', dept: 'Sewing' },
  { workerId: '52', name: 'Karim Mia', section: 'Finishing' },
];

describe('department resolution for attendance rows', () => {
  it('prefers the record department, then worker department / dept / section', () => {
    const map = buildWorkerMap(workers);
    expect(resolveRecordDepartment({ workerId: '38', department: 'Cutting' }, map)).toBe('Cutting');
    expect(resolveRecordDepartment({ workerId: '38' }, map)).toBe('Finishing');
    expect(resolveRecordDepartment({ workerId: '41' }, map)).toBe('Sewing');
    expect(resolveRecordDepartment({ workerId: '52' }, map)).toBe('Finishing');
    expect(resolveRecordDepartment({ workerId: '999' }, map)).toBe('');
  });
});

describe('department fallback when the worker master has department: "" (live data)', () => {
  // The live `workers` collection stores department as "" while attendance records hold
  // Cutting / Sewing / "Sewing, Cutting". 'cutti' / 'fin' must still find those workers.
  const roster = [
    { workerId: 1, employeeId: 'EMP-001', name: 'Robiul Islam', department: '' },
    { workerId: 2, employeeId: 'EMP-002', name: 'Md M U Sumon', department: '' },
    { workerId: 9, employeeId: 'EMP-009', name: 'Shazad Islam', department: '' },
  ];
  const logs = [
    { workerId: 1, department: 'Sewing' }, { workerId: 1, department: 'Sewing' },
    { workerId: 1, department: 'Cutting' }, { workerId: 1, department: 'Finishing' },
    { workerId: 1, department: 'Sewing, Cutting' },
    { workerId: 2, department: 'Cutting' },
    { workerId: 9, department: 'N/A' }, { workerId: 9, department: 'Finishing' },
  ];

  it('collects every record department (splitting comma lists, ignoring N/A)', () => {
    const deptMap = buildWorkerDepartmentMap(roster, logs);
    expect(workerDepartmentSet(roster[0], deptMap).sort()).toEqual(['Cutting', 'Finishing', 'Sewing']);
    expect(workerDepartmentSet(roster[2], deptMap)).toEqual(['Finishing']);
  });

  it('offers the record-derived departments in the suggestion dropdown', () => {
    const deptMap = buildWorkerDepartmentMap(roster, logs);
    const list = roster.map((w) => ({ ...w, department: workerDepartmentSet(w, deptMap)[0] || '', departmentList: workerDepartmentSet(w, deptMap) }));
    expect(searchWorkerOptions(list, 'cutti').departments).toEqual(['Cutting']);
    expect(searchWorkerOptions(list, 'fin').departments).toEqual(['Finishing']);
  });

  it('keeps a filled master department over the record data', () => {
    const deptMap = buildWorkerDepartmentMap([{ workerId: 5, name: 'X', department: 'Iron' }], [{ workerId: 5, department: 'Sewing' }]);
    expect(workerDepartmentSet({ workerId: 5, department: 'Iron' }, deptMap)).toEqual(['Iron']);
  });
});

describe('unique worker counts per date', () => {
  it('counts a multi-slot day once per worker via a Set', () => {
    const map = buildWorkerMap(workers);
    const counts = uniqueWorkersByDate([
      { workerId: '38', date: '2026-12-08', inTime: '08:00' },
      { workerId: '38', date: '2026-12-08', inTime: '14:00' },
      { workerId: '41', date: '2026-12-08', inTime: '08:00' },
      { workerId: '52', date: '2026-12-27' },
    ], map);
    expect(counts.get('2026-12-08').size).toBe(2);
    expect(counts.get('2026-12-27').size).toBe(1);
  });
});

describe('unified Search Worker dropdown options', () => {
  it('splits departments and workers for partial, case-insensitive queries', () => {
    const fin = searchWorkerOptions(workers, 'FI');
    expect(fin.departments).toEqual(['Finishing']);
    expect(fin.workers).toEqual([]);

    const s = searchWorkerOptions(workers, 's');
    expect(s.departments).toEqual(['Finishing', 'Sewing']);
    expect(s.workers.map((w) => w.workerId)).toEqual(['38', '41']);

    const cut = searchWorkerOptions(
      [{ workerId: '2', employeeId: 'EMP-002', name: 'Md M U Sumon', department: 'Cutting' }],
      'cutti',
    );
    expect(cut.departments).toEqual(['Cutting']);
    expect(cut.workers).toEqual([]);

    const id = searchWorkerOptions(workers, '010');
    expect(id.departments).toEqual([]);
    expect(id.workers).toEqual([]);

    const rob = searchWorkerOptions(workers, 'rob');
    expect(rob.departments).toEqual([]);
    expect(rob.workers.map((w) => w.workerId)).toEqual(['41']);
  });
});
