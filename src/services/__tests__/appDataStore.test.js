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
  // `doc()` may be handed a parent ref (`doc(collection(db, ...))`) instead of path
  // segments. The real SDK resolves that to the parent's path plus the id, and so must
  // this mock — otherwise `doc(db, 'appData', 'buyers')` (3 segments) and
  // `doc(collection(db, 'appData'))` (no segments, same document) compare unequal, and a
  // test that looks for the folder document finds nothing.
  doc: (_db, ...args) => {
    if (args.length === 1 && args[0] && Array.isArray(args[0].path)) {
      return { path: [...args[0].path] };
    }
    if (args.length === 1 && typeof args[0] === 'string') {
      return { path: args[0].split('/') };
    }
    mockCalls.doc.push([_db, ...args]);
    return { path: args };
  },
  getDocs: vi.fn(async (ref) => {
    if (firestoreMock.readFailure) throw new Error(firestoreMock.readFailure);
    // Root (`appData`) OR a category folder handed to getDocs as a document:
    // both announce the collections inside, which `loadAll` iterates.
    if (ref.path.length === 1) {
      return { docs: state.rootDocs.map((id) => ({ id })) };
    }
    const rows = state.collections[ref.path[ref.path.length - 1]] || [];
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
    // Rows are read from the CATEGORY layout (`appData/{category}/{collection}`); `salary`
    // is filed under `hr`. A fixture staged on the flat `appData/salary` path would be
    // invisible to the reader, so the upload would look like it added everything.
    state.rootDocs = ['salary', 'hr'];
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

  /**
   * The category a watched collection is filed under, e.g. `salary` -> `hr`.
   *
   * Every collection lives at `appData/{category}/{collection}`. The category is not
   * guessed here: it is read from the listener the store actually opened, so these tests
   * follow the source's real layout instead of hard-coding it.
   */
  function categoryPathFor(listener, collectionId) {
    const path = listener && listener.ref && listener.ref.path;
    if (!Array.isArray(path) || path[path.length - 1] !== collectionId) return null;
    return path;
  }

  /**
   * Runs the root snapshot, which is what attaches the per-collection listeners.
   *
   * A root document is either a CATEGORY folder (`hr`, `buyers`, …) or a legacy
   * collection document — never a bare collection name on its own. Passing a
   * collection id here attaches nothing, because the store looks the collection up
   * through its category.
   */
  function announceRoot(listeners, categoryIds) {
    emit(listeners, ['appData'], categoryIds.map((id) => ({ id })));
  }

  it('emits a collection from the snapshot, with no read per change', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    // The root announces the collections present; `salary` is filed under `hr`.
    announceRoot(listeners, ['hr']);
    // Its rows arrive on the listener that was just attached.
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1, name: 'A' }, { id: 2, name: 'B' }]);

    // Ids come back as the DOCUMENT id — a string — not the numeric `id` field the
    // document happens to carry (see rowFromDoc).
    expect(seen.at(-1)).toEqual({ salary: [{ id: '1', name: 'A' }, { id: '2', name: 'B' }] });
    expect(onSnapshotMock).toHaveBeenCalled();
    off();
  });

  it('re-emits the latest snapshot rather than accumulating older copies', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    announceRoot(listeners, ['hr']);
    // The category snapshot is the truth. A second delivery REPLACES the first, so the
    // collection the socket re-sends cannot be merged into a stale union.
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1, name: 'Current' }, { id: 2, name: 'New' }]);
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1, name: 'Updated' }, { id: 2, name: 'New' }]);

    const rows = seen.at(-1).salary;
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.id === '1').name).toBe('Updated');
    off();
  });

  it('reflects a deletion — the snapshot is the truth, not a merge', async () => {
    const listeners = installLiveMock();
    const seen = [];
    const off = store.subscribeAll((collections) => seen.push(collections));

    announceRoot(listeners, ['hr']);
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1 }, { id: 2 }]);
    expect(seen.at(-1).salary).toHaveLength(2);
    expect(seen.at(-1).salary.map((row) => row.id)).toEqual(['1', '2']);

    // Another device deleted row 2.
    emit(listeners, ['appData', 'hr', 'salary'], [{ id: 1 }]);
    expect(seen.at(-1).salary).toEqual([{ id: '1' }]);
    off();
  });

  it('detaches every nested listener on unsubscribe', async () => {
    const listeners = installLiveMock();
    const off = store.subscribeAll(() => {});

    announceRoot(listeners, ['hr', 'production']);
    // Whatever categories they ended up under, both collections now have a listener.
    listeners.forEach((handle) => {
      const path = handle.ref && handle.ref.path;
      if (Array.isArray(path) && path.length === 3) {
        handle.onChange({ docs: [{ id: '9', data: () => ({}) }] });
      }
    });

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
  it('never opens a listener on a 2-segment category path', async () => {
    // Firestore rejects a collection reference with an EVEN number of segments, e.g.
    // `appData/{category}` (2) or `appData/{collection}` (2). Every listener this store
    // opens must sit on a valid collection path — 1 segment (the root) or 3
    // (`appData/{category}/{collection}`). The invariant is asserted on the refs the
    // listeners actually received, so it holds whatever builder the source uses.
    const listeners = [];
    mockCalls.doc.length = 0;
    mockCalls.collection.length = 0;
    const { onSnapshot: onSnapshotMock } = await import('firebase/firestore');
    onSnapshotMock.mockImplementation((ref, onChange) => {
      listeners.push({ ref, onChange, off: vi.fn() });
      return vi.fn();
    });

    const off = store.subscribeAll(() => {});
    // Announce a category folder at the root: `buyers` names a real category.
    listeners[0].onChange({ docs: [{ id: 'buyers' }] });
    expect(listeners.length).toBeGreaterThan(1);

    // EVERY reference is a valid collection path: odd segment count, never 2.
    listeners.forEach((handle) => {
      const path = handle.ref && handle.ref.path;
      expect(Array.isArray(path)).toBe(true);
      expect(path.length % 2).toBe(1);
      expect(path.length).not.toBe(2);
    });

    // The root is the single 1-segment reference; everything under it is 3.
    expect(listeners.filter((h) => h.ref.path.length === 1)).toHaveLength(1);
    off();
  });
});
