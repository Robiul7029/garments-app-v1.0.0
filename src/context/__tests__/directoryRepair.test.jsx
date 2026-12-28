import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * The directory must never render empty while Firestore has not answered yet.
 *
 * HISTORY (what this file used to guard, and why it changed): the provider used to read
 * a localStorage payload and repair an emptied directory from the Smart Attendance
 * roster. Firestore is now the only store — no device copy is read at all — so the
 * subject of these tests is different: the STARTING PICTURE.
 *
 *   - before the first snapshot, the dropdowns are already usable (the roster seed)
 *   - the demo placeholder names are not part of that picture
 *   - nothing written to localStorage can influence what the app shows
 *
 * A tailored directory lives in Firestore and REPLACES the starting picture as soon as
 * the first snapshot lands; that path is proven in appDataStore.test.js, which exercises
 * the live subscription directly.
 */
const store = new Map();

function installStorage(payload) {
  store.clear();
  if (payload) store.set('garments_app_data', JSON.stringify(payload));
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

beforeEach(() => {
  vi.resetModules();
  installStorage(null);
});

afterEach(() => {
  delete globalThis.localStorage;
});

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

describe('the starting picture before the first cloud snapshot', () => {
  it('opens with the roster already present', async () => {
    const data = await loadProvider();
    expect(data.getData('employee-directory').length).toBeGreaterThan(40);
    expect(data.getData('employee-directory').map((r) => r.name)).toContain('Md Robiul Islam');
  });

  it('gives the dropdowns a usable name list', async () => {
    const data = await loadProvider();
    const names = data.getData('employees');
    expect(names.length).toBeGreaterThan(40);
    expect(names).toContain('Md Himel');
  });

  it('links each person to an Employee ID and a workerId', async () => {
    const data = await loadProvider();
    const first = data.getData('employee-directory')[0];
    expect(first.employeeId).toBe('EMP-001');
    expect(first.workerId).toBe(1);
    expect(first.status).toBe('active');
  });

  it('keeps the ID sequence level with the roster', async () => {
    const data = await loadProvider();
    const sequence = Number(data.getData('employee-sequence')[0]);
    const count = data.getData('employee-directory').length;
    // The next hire must not collide with an existing Employee ID.
    expect(sequence).toBeGreaterThanOrEqual(count);
  });
});

describe('a first run with nothing stored at all', () => {
  it('opens with the roster already present', async () => {
    const data = await loadProvider();
    expect(data.getData('employees').length).toBeGreaterThan(40);
    expect(data.getData('employee-directory').length).toBeGreaterThan(40);
  });

  it('shows no demo people', async () => {
    const data = await loadProvider();
    const names = data.getData('employees');
    ['Salma', 'Rina', 'Karim', 'Jasmin', 'Zakir'].forEach((demo) => expect(names).not.toContain(demo));
  });
});

describe('a per-browser copy of the data', () => {
  it('cannot influence what the app shows', async () => {
    // Exactly the payload a returning user's browser may still hold: their own curated
    // list, and the old demo names. Neither may appear on screen any more.
    installStorage({
      _dataVersion: 2,
      employees: ['Abdul Karim Mia', 'Salma'],
      'employee-directory': [
        { id: 'own-1', employeeId: 'EMP-500', workerId: 500, name: 'Abdul Karim Mia', status: 'active', active: true },
      ],
      'employee-sequence': [500],
    });
    const data = await loadProvider();
    const names = data.getData('employees');
    expect(names).not.toContain('Abdul Karim Mia');
    expect(names).not.toContain('Salma');
    // And the roster seed is what is on screen until Firestore answers.
    expect(names.length).toBeGreaterThan(40);
  });
});

describe('the empty state is no longer reachable by accident', () => {
  it('never returns an empty employee list on a normal load', async () => {
    // Whatever a browser happens to have stored, a load must leave the dropdowns usable.
    const payloads = [
      null,
      {},
      { employees: [], 'employee-directory': [] },
      { employees: ['Salma'], 'employee-directory': [{ id: 'a', name: 'Salma' }] },
      { _dataVersion: 99, employees: [], 'employee-directory': [] },
    ];
    for (const payload of payloads) {
      vi.resetModules();
      installStorage(payload);
      // eslint-disable-next-line no-await-in-loop
      const data = await loadProvider();
      expect(data.getData('employees').length, `empty for payload ${JSON.stringify(payload)}`).toBeGreaterThan(0);
    }
  });
});
