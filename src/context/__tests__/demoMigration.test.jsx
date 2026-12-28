import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * THE DATA LAYER DOES NOT TOUCH localStorage.
 *
 * This file used to prove that the demo-data migration purged placeholder people from a
 * browser's stored payload. That migration is gone with the storage read itself: Firestore
 * is now the single store, so there is no local payload to migrate, merge or write back.
 *
 * These tests pin the replacement behaviour. The provider is mounted with a localStorage
 * that still holds the old dummy payload; if ANY of it reached the screen, the app would
 * be reading a per-device copy again — exactly the cross-device mismatch this change is
 * about.
 */
const STALE = {
  employees: ['Salma', 'Rina', 'Karim', 'Jasmin', 'Md Himel'],
  'employee-directory': [
    { id: 'emp-1', employeeId: 'EMP-001', name: 'Salma', status: 'active', active: true },
    { id: 'emp-2', employeeId: 'EMP-002', name: 'Rina', status: 'active', active: true },
    { id: 'emp-9', employeeId: 'EMP-009', name: 'Md Himel', status: 'active', active: true },
  ],
  'employee-sequence': [9],
  'daily-production': [
    { id: 1, date: '2026-08-19', employee: 'Salma', style: 'STY-1001', quantity: 8 },
    { id: 2, date: '2026-08-19', employee: 'Md Himel', style: 'STY-1001', quantity: 120 },
  ],
  salary: [
    { id: 1, name: 'Salma', department: 'Sewing', base_salary: 15000 },
    { id: 2, name: 'Md Himel', department: 'Sewing', base_salary: 17000 },
  ],
  'daily-attendance': [{ id: 1, employee: 'Karim', department: 'Sewing', in_time: '07:58' }],
  'leave-requests': [{ id: 1, employee: 'Rina', leave_type: 'Sick' }],
  late: [{ id: 1, name: 'Karim', minutes_late: 12 }],
  'order-model': [{ id: 1, buyer: 'H&M', style: 'STY-1001', qty: 5000 }],
};

// A minimal localStorage, installed before the module is imported so its
// module-level state sees it.
const store = new Map();

beforeEach(() => {
  store.clear();
  store.set('garments_app_data', JSON.stringify(STALE));
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  vi.resetModules();
});

afterEach(() => {
  delete globalThis.localStorage;
});

/** Mounts the provider and returns the data it exposes. */
async function loadProvider() {
  const { DataProvider, useData } = await import('../DataContext');
  const { AuthContext } = await import('../AuthContext');
  const { ActivityContext } = await import('../ActivityContext');

  let captured = null;
  function Probe() {
    captured = useData();
    return null;
  }

  renderToStaticMarkup(
    <AuthContext.Provider value={{ user: { id: 'u', username: 'QA' } }}>
      <ActivityContext.Provider value={{ record: async () => { } }}>
        <DataProvider>
          <Probe />
        </DataProvider>
      </ActivityContext.Provider>
    </AuthContext.Provider>,
  );
  return captured;
}

describe('the stored payload on this device is ignored', () => {
  it('does not show the demo names a stale browser copy still holds', async () => {
    const data = await loadProvider();
    const names = data.getData('employees');
    expect(names).not.toContain('Salma');
    expect(names).not.toContain('Rina');
    expect(names).not.toContain('Karim');
    expect(names).not.toContain('Jasmin');
  });

  it('does not show its curated people either — Firestore is the store', async () => {
    const data = await loadProvider();
    // `Md Himel` is in the stale payload AND in the seeded roster, so it proves nothing;
    // the stale-only entries are what matter.
    const dir = data.getData('employee-directory').map((r) => r.id);
    expect(dir).not.toContain('emp-1');
    expect(dir).not.toContain('emp-2');
    expect(dir).not.toContain('emp-9');
  });

  it('does not show its production, payroll, attendance or leave rows', async () => {
    const data = await loadProvider();
    expect(data.getData('daily-production')).toEqual([]);
    expect(data.getData('salary')).toEqual([]);
    expect(data.getData('daily-attendance')).toEqual([]);
    expect(data.getData('leave-requests')).toEqual([]);
    expect(data.getData('late')).toEqual([]);
  });

  it('never writes anything back to storage', async () => {
    await loadProvider();
    const persisted = JSON.parse(store.get('garments_app_data'));
    // Byte-for-byte what the browser already had: the provider neither purged it nor
    // re-saved a merged result, because it does not participate in storage at all.
    expect(persisted).toEqual(STALE);
  });

  it('is deterministic — mounting again gives the same starting picture', async () => {
    const first = await loadProvider();
    const afterFirst = JSON.stringify(first.getData('employee-directory'));

    vi.resetModules();
    const second = await loadProvider();
    const afterSecond = JSON.stringify(second.getData('employee-directory'));

    expect(afterSecond).toEqual(afterFirst);
  });
});
