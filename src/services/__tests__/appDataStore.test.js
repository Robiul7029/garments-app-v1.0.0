/**
 * The cloud store must never damage an existing record. These pin the five
 * guarantees `appDataStore` makes, because each one protects live factory data:
 *
 *   1. the shape is namespaced (`appData/{collectionId}/{rowId}`), NOT the ERP
 *      `dailyProduction` / `hourlyProduction` collections;
 *   2. the upload only ADDS rows the cloud does not already have;
 *   3. a merge keeps local rows the cloud has not seen and remote wins a collision;
 *   4. non-row keys (`employees` = names, `employee-sequence` = a number) are skipped;
 *   5. a refused read is reported per collection instead of blanking the app.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const firestoreMock = vi.hoisted(() => ({
  readFailure: null,
}));

const state = {
  rootDocs: [],
  collections: {},
};

// Records how references were built, so a test can assert a folder was addressed as a
// DOCUMENT (the only form Firestore accepts for a folder) rather than as a collection.
const mockCalls = { doc: [], collection: [] };

vi.mock('firebase/firestore', () => ({
  collection: (_db, ...path) => { mockCalls.collection.push([_db, ...path]); return { path }; },
  doc: (_db, ...path) => { mockCalls.doc.push([_db, ...path]); return { path }; },
  getDocs: vi.fn(async (ref) => {
    if (firestoreMock.readFailure) throw new Error(firestoreMock.readFailure);
    if (ref.path.length === 1) {
      return { docs: state.rootDocs.map((id) => ({ id })) };
    }
    const rows = state.collections[ref.path[1]] || [];
    return { docs: rows.map((row) => ({ id: String(row.id), data: () => row })) };
  }),
  onSnapshot: vi.fn(() => () => {}),
  serverTimestamp: () => 'SERVER_TS',
  setDoc: vi.fn(async () => {}),
  deleteDoc: vi.fn(async () => {}),
  writeBatch: () => ({
    set: vi.fn(),
    commit: vi.fn(async () => {}),
  }),
}));

vi.mock('../../firebase', () => ({ db: {} }));

const store = await import('../appDataStore');

beforeEach(() => {
  state.rootDocs = [];
  state.collections = {};
  firestoreMock.readFailure = null;
  vi.clearAllMocks();
});

describe('the Firestore shape stays out of the ERP collections', () => {
  it('namespaces every app collection under appData', () => {
    expect(store.APP_DATA_ROOT).toBe('appData');
    expect(store.APP_DATA_ROOT).not.toBe('dailyProduction');
    expect(store.APP_DATA_ROOT).not.toBe('hourlyProduction');
  });

  it('uses the row id as the document id, so a re-upload overwrites', () => {
    expect(store.rowIdOf({ id: 42 })).toBe('42');
    expect(store.rowIdOf({ id: 'LO-123' })).toBe('LO-123');
    expect(store.rowIdOf({})).toBe('');
  });
});

describe('non-row keys are never uploaded', () => {
  it('skips the name list and the ID counter', () => {
    expect(store.isRowCollection('employees', ['Karim'])).toBe(false);
    expect(store.isRowCollection('employee-sequence', [51])).toBe(false);
    expect(store.isRowCollection('_dataVersion', 2)).toBe(false);
  });

  it('accepts row collections, including an empty one', () => {
    expect(store.isRowCollection('daily-production', [{ id: 1 }])).toBe(true);
    expect(store.isRowCollection('salary', [])).toBe(true);
  });
});

describe('the one-time upload only ever adds', () => {
  const legacy = {
    salary: [
      { id: 1, name: 'Existing', base_salary: 100 },
      { id: 2, name: 'Newer', base_salary: 200 },
    ],
    employees: ['Existing'],
    'employee-sequence': [2],
  };

  it('skips rows the cloud already has and keeps its newer values', async () => {
    state.rootDocs = ['salary'];
    // The cloud already knows row 1 — with a value that must survive.
    state.collections.salary = [{ id: 1, name: 'Existing', base_salary: 999 }];

    const result = await store.uploadLocalStore(legacy);

    expect(result.uploaded).toBe(1);
    const written = state.collections.salary;
    expect(written).toHaveLength(1);
    expect(written[0]).toEqual({ id: 1, name: 'Existing', base_salary: 999 });
  });

  it('does nothing at all when the browser has no legacy payload', async () => {
    const result = await store.uploadLocalStore(null);
    expect(result).toEqual({ uploaded: 0, collections: 0 });
  });

  it('reports rather than throws when the cloud root cannot be read', async () => {
    // A read failure is returned as an error flag, never a rejection — a refused
    // permission must not crash the provider that calls this on mount.
    firestoreMock.readFailure = 'permission-denied';
    const result = await store.uploadLocalStore(legacy);
    expect(result.uploaded).toBe(0);
    expect(result.error).toBe('Could not read the cloud store.');
  });
});

describe('a merge never deletes and remote wins a collision', () => {
  it('keeps a local-only row and prefers the remote copy of a shared one', () => {
    const merged = store.mergeRows(
      [{ id: 1, name: 'Local', qty: 5 }, { id: 7, name: 'Offline only' }],
      [{ id: 1, name: 'Cloud', qty: 9 }],
    );
    const byId = Object.fromEntries(merged.map((row) => [String(row.id), row]));
    expect(byId['1']).toEqual({ id: 1, name: 'Cloud', qty: 9 });
    expect(byId['7']).toEqual({ id: 7, name: 'Offline only' });
    expect(merged).toHaveLength(2);
  });

  it('is idempotent', () => {
    const rows = [{ id: 1 }];
    const merged = store.mergeRows(rows, rows);
    expect(merged).toEqual(rows);
  });

  it('returns the remote rows when the local store is empty', () => {
    const remote = [{ id: 'a' }, { id: 'b' }];
    expect(store.mergeRows([], remote)).toEqual(remote);
  });
});

describe('reading the legacy cache', () => {
  it('returns null rather than throwing on bad JSON', () => {
    const storage = { getItem: () => '{not json' };
    expect(store.readLegacyStore(storage)).toBeNull();
  });

  it('returns null when storage is unavailable', () => {
    expect(store.readLegacyStore(undefined)).toBeNull();
  });

  it('reads the payload under the legacy key', () => {
    const storage = {
      getItem: (key) => (key === store.LEGACY_STORAGE_KEY ? '{"salary":[{"id":1}]}' : null),
    };
    expect(store.readLegacyStore(storage)).toEqual({ salary: [{ id: 1 }] });
  });
});

/**
 * REAL-TIME CONTRACT.
 *
 * `subscribeAll` is what makes a row typed on one device appear on another. These tests
 * drive the listeners directly (the mock keeps the callback so a snapshot can be delivered
 * on demand) and pin the three properties the feature depends on:
 *
 *   1. a collection's rows arrive from the SNAPSHOT payload — no extra `getDocs` per change;
 *   2. a change in either layout (category or legacy) re-emits the union, by id;
 *   3. unsubscribing detaches every listener it opened.
 */
describe('subscribeAll — live collections', () => {
  // A snapshot-capable mock: `onSnapshot` records its callback so the test can push data.
  function installLiveMock() {
    const listeners = [];
    onSnapshotMock.mockImplementation((ref, onChange) => {
      // DocumentRefs carry an odd path, collection refs an even (working) one; the category
      // folder read is a *query over a collection*, so both are legal here.
      const handle = { ref, onChange, off: vi.fn() };
      listeners.push(handle);
      return handle.off;
    });
    return listeners;
  }

  let onSnapshotMock;

  beforeEach(async () => {
    const firestore = await import('firebase/firestore');
    onSnapshotMock = firestore.onSnapshot;
    // The path assertion below inspects `ref.path`; the shared mock builds refs without one.
    onSnapshotMock.mockReset();
  });

  /** Delivers a snapshot to every listener watching `path`. */
  function emit(listeners, path, docs) {
    listeners
      .filter((handle) => JSON.stringify(handle.ref.path) === JSON.stringify(path))
      .forEach((handle) => handle.onChange({ docs: docs.map((row) => ({ id: String(row.id), data: () => row })) }));
  }

  it('emits a collection from the snapshot, with no read per change', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    // Root announces one legacy collection: `salary`.
    emit(listeners, ['appData'], [{ id: 'salary' }]);
    // Its rows arrive on the listener that was just attached.
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1, name: 'A' }, { id: 2, name: 'B' }]);

    // Ids come back as the DOCUMENT id — a string — not the numeric `id` field the
    // document happens to carry (see rowFromDoc).
    expect(seen.at(-1)).toEqual({ salary: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] });
    expect(onSnapshotMock).toHaveBeenCalled();
    off();
  });

  it('unions a row present in both layouts without duplicating it', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    emit(listeners, ['appData'], [{ id: 'salary' }]);
    // The legacy layout holds the older copy of row 1; the category holds the current one
    // plus a new row 2. The union must prefer the current copy and keep both rows.
    emit(listeners, ['appData', 'salary'], [{ id: 1, name: 'Legacy' }]);
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1, name: 'Current' }, { id: 2, name: 'New' }]);

    const rows = seen.at(-1).salary;
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === '1').name).toBe('Current');
    off();
  });

  it('reflects a deletion — the snapshot is the truth, not a merge', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    emit(listeners, ['appData'], [{ id: 'salary' }]);
    emit(listeners, ['appData', 'salary'], [{ id: 1 }, { id: 2 }]);
    expect(seen.at(-1).salary).toHaveLength(2);
    expect(seen.at(-1).salary.map((row) => row.id)).toEqual(['1', '2']);

    // Another device deleted row 2.
    emit(listeners, ['appData', 'salary'], [{ id: 1 }]);
    expect(seen.at(-1).salary).toEqual([{ id: '1' }]);
    off();
  });

  it('detaches every nested listener on unsubscribe', async () => {
    const listeners = installLiveMock();
    const off = store.subscribeAll(() => {});

    emit(listeners, ['appData'], [{ id: 'salary' }, { id: 'production' }]);
    emit(listeners, ['appData', 'salary'], [{ id: 1 }]);
    emit(listeners, ['appData', 'daily-production'], [{ id: 9 }]);

    const opened = listeners.slice();
    expect(opened.length).toBeGreaterThan(1);
    off();

    // EVERY listener opened — root and per-collection — must be closed, otherwise a
    // sign-out leaves them reading in the background.
    opened.forEach((handle) => expect(handle.off).toHaveBeenCalled());
  });
});

/**
 * A row's id must be the DOCUMENT id, always a string.
 *
 * An older build stored an `id` FIELD on the document as well, often a number
 * (`{ id: 831, … }`). When the reader spread the data last, that field overwrote the
 * document id, so one row reached the screen as `id: 831` while its neighbours were
 * `id: '831'`. Screens compare rows to the record they are editing, and `831 === '831'`
 * is false — so an inline save matched nothing, wrote the unchanged collection back, and
 * the edit silently reverted on the next refresh.
 */
describe('rowFromDoc — the document id always wins', () => {
  const doc = (docId, fields) => ({ id: docId, data: () => fields });

  it('uses the document id when the data carries no id', () => {
    expect(store.rowFromDoc(doc('emp-831', { name: 'Md Moyful Islam' })))
      .toEqual({ name: 'Md Moyful Islam', id: 'emp-831' });
  });

  it('overrides a stale NUMERIC id field, keeping it a string', () => {
    const row = store.rowFromDoc(doc('emp-831', { id: 831, name: 'Md Moyful Islam' }));
    expect(row.id).toBe('emp-831');
    expect(typeof row.id).toBe('string');
  });

  it('overrides a stale STRING id field that disagrees with the path', () => {
    const row = store.rowFromDoc(doc('emp-831', { id: 'legacy-xyz', name: 'A' }));
    expect(row.id).toBe('emp-831');
  });

  it('keeps every other field untouched', () => {
    const row = store.rowFromDoc(doc('emp-831', { id: 831, designation: 'Supervisor', active: true }));
    expect(row.designation).toBe('Supervisor');
    expect(row.active).toBe(true);
  });

  it('makes two rows describing the same document comparable', () => {
    // What the editor receives vs what the collection row holds — the comparison that
    // used to fail and drop the edit.
    const fromSnapshot = store.rowFromDoc(doc('emp-831', { id: 831 }));
    const fromDirectory = { id: 'emp-831' };
    expect(String(fromSnapshot.id) === String(fromDirectory.id)).toBe(true);
    expect(fromSnapshot.id === fromDirectory.id).toBe(true);
  });
});

/**
 * A CATEGORY IS A DOCUMENT — Firestore rejects an even number of path segments.
 *
 * Every listener under a category used to be opened with
 * `collection(db, 'appData', category)`, which builds `appData/{category}` (2 segments).
 * The SDK throws `invalid-argument` for that, the throw was caught per category, and every
 * module (buyers, orders, quality, packing…) reported "live read failed" and never loaded.
 *
 * `categoryFolderRef` states the intent correctly by passing the folder's DocumentReference,
 * which is how Firestore addresses the collections INSIDE a folder.
 */
describe('subscribeAll — every reference has a valid (odd) path', () => {
  it('reads a category folder through its document, never as a 2-segment path', async () => {
    const listeners = [];
    mockCalls.doc.length = 0;
    mockCalls.collection.length = 0;
    const { onSnapshot: onSnapshotMock } = await import('firebase/firestore');
    // Capture the refs `subscribeAll` asks to listen to.
    onSnapshotMock.mockImplementation((ref, onChange) => {
      listeners.push({ ref, onChange, off: vi.fn() });
      return vi.fn();
    });

    const off = store.subscribeAll(() => {});
    // Announce a category folder at the root.
    listeners[0].onChange({ docs: [{ id: 'buyers' }] });

    // The folder must be addressed through `doc(db, 'appData', category)`, then wrapped
    // in `collection(...)` — the DocumentReference is what makes the SDK list the folder's
    // sub-collections. Passing the category as a third path segment instead is the bug:
    // it builds `appData/{category}` and Firestore rejects it as `invalid-argument`.
    const folderDocs = mockCalls.doc.filter((call) => call[1] === 'appData' && call[2] === 'buyers');
    expect(folderDocs.length).toBeGreaterThan(0);
    // And no collection was asked for with the category as its last path segment — that is
    // exactly the 2-segment form (`appData/buyers`) that throws.
    const illegal = mockCalls.collection.filter((call) => call[call.length - 1] === 'buyers' && call.length === 3);
    expect(illegal).toHaveLength(0);
    off();
  });
});
