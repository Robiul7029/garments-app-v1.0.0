import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { useActivity } from './ActivityContext';
import { aggregateDaily } from '../config/productionAggregation';
import {
  NON_ROW_KEYS,
  describeWriteError,
  ensureCategories,
  migrateFlatCollections,
  removeRow,
  rowIdOf,
  subscribeAll,
  writeRow,
} from '../services/appDataStore';
import { db, probeFirestoreConnection } from '../firebase';
import { onSnapshotsInSync } from 'firebase/firestore';

// Keys that are local bookkeeping, not rows: a name list and an ID counter. They are
// derived from the roster/Smart Attendance, so they stay on the device.
const NON_CLOUD_KEYS = new Set([...NON_ROW_KEYS]);

// FIRESTORE IS THE ONLY STORE.
//
// Nothing in this provider reads or writes localStorage any more. Every collection is
// filled from a live `onSnapshot` (services/appDataStore.js `subscribeAll`), and every
// write goes straight to Firestore. The SDK's own on-disk cache handles a dropped
// connection: reads and writes still resolve locally, and the queued write is pushed to
// the server the moment the connection returns. So there is no second copy of the data
// that could drift between devices — which is exactly what localStorage used to do.
const CLOUD_SYNC_FAILED = 'Cloud storage is unreachable right now. Firestore is queuing your changes and will sync them as soon as the connection returns.';

/**
 * Only a CONNECTION failure is "offline".
 *
 * A refused write (`permission-denied`) used to raise the same banner, which told the user
 * their entry was local-only when the real problem was access — and left the misleading
 * "Offline" indicator on screen while the app was perfectly online. The banner is now
 * gated on the actual transport state; an access error is a different, accurate message.
 */
const ACCESS_DENIED = 'Your account is not allowed to save this entry to the cloud. Ask an administrator for access.';

/** The database is missing an index a query needs — a deployment problem, never "offline". */
const INDEX_MISSING = 'The database index this operation needs has not been created yet. Ask an administrator to add it.';

/** A write the server rejected for a reason that is not about the connection. */
const SERVER_REJECTED = 'The server rejected this change. Please reload and try again; if it repeats, send this message to an administrator.';

/**
 * A LISTENER that could not read — not a save.
 *
 * Every read failure used to feed the same banner the write failures used, so a broken read
 * told the user "Could not save" while they were not saving anything. Reads and writes now
 * have their own wording, and the banner states which one failed.
 */
const READ_REJECTED = 'Live data could not be read from the server, so this screen may be showing stale or partial records. Nothing was saved or changed by this. Reload to retry; if it repeats, send this message to an administrator.';

/** The same distinction for an access refusal on a READ. */
const READ_DENIED = 'Your account is not allowed to read some live data, so parts of this screen may be empty. Ask an administrator for access. Nothing was saved or changed by this.';

/** Codes that genuinely mean "the server could not be reached". */
const CONNECTION_CODES = new Set(['unavailable', 'deadline-exceeded', 'network-request-failed']);

/**
 * The message to show for a failed read or write.
 *
 * ONLY a transport failure may read as "offline". This used to fall through to the
 * connection message for every code it did not name, so `failed-precondition` (a missing
 * Firestore index) and `invalid-argument` each put "Offline — showing cached data" on
 * screen while the connection was perfectly healthy and the server was answering. That
 * sends the reader to check their Wi-Fi instead of the actual cause, so each family of
 * error now gets its own accurate message.
 */
function syncErrorFor(error, operation = 'write') {
  const reading = operation === 'read';
  const code = String(error?.code || '');
  if (code === 'permission-denied' || code === 'unauthenticated') {
    return reading ? READ_DENIED : ACCESS_DENIED;
  }
  if (code === 'failed-precondition') return INDEX_MISSING;
  if (CONNECTION_CODES.has(code)) return CLOUD_SYNC_FAILED;
  // A recognised error code that is neither access, index nor transport: the server
  // answered and refused, so it is still NOT "offline".
  if (code) return reading ? READ_REJECTED : SERVER_REJECTED;
  // No code at all: most often a genuine network-level failure.
  return CLOUD_SYNC_FAILED;
}

function isConnectionError(error) {
  const code = String(error?.code || '');
  return CONNECTION_CODES.has(code);
}

export const DataContext = createContext(null);

// Employee master list — feeds every "Employee Name" dropdown across the app.
//
// This stays a plain ARRAY OF NAMES on purpose: roughly a dozen screens read it
// as `getData('employees').map((e) => <option value={e}>{e}</option>)`, so
// turning it into objects would break every one of those dropdowns at once.
//
// The people come from SMART ATTENDANCE's roster — the same names the attendance
// screen clocks in — rather than a second, separate list of made-up employees.
// Entering a person twice, in two places, is how the two screens end up
// disagreeing about who works here.
//
// The ID'd records live alongside it in `employee-directory`, which Manpower
// Management → Line Deployment maintains. Each seeded person gets an Employee ID
// whose numeric tail matches their Smart Attendance `workerId`, so an attendance
// row and a directory row refer to the same human being by the same key.
import { STANDARD_WORKERS } from '../utils/attendance';

const EMPLOYEES = STANDARD_WORKERS.map((worker) => worker.name);

// The Smart Attendance roster as directory records. EMP-001 ↔ workerId 1, and so
// on — the numbering is aligned deliberately, so a person created here is
// immediately clockable and their history stays attached to one record.
const EMPLOYEE_DIRECTORY = STANDARD_WORKERS.map((worker) => ({
  id: `emp-seed-${worker.workerId}`,
  employeeId: `EMP-${String(worker.workerId).padStart(3, '0')}`,
  workerId: worker.workerId,
  name: worker.name,
  status: 'active',
  archived: false,
  createdAt: '2026-08-01',
  active: true,
}));

// Sample starter data so the app isn't empty on first run.
// Replace with real API calls when you connect a backend.
const seed = {
  employees: EMPLOYEES,
  'employee-directory': EMPLOYEE_DIRECTORY,
  // The high-water mark of issued Employee IDs. Held as a one-element array to
  // match the `getData(key)` contract, which always returns a list. Seeded to
  // the last ID above so the first new hire continues the sequence rather than
  // restarting at EMP-001 and colliding with the existing roster.
  'employee-sequence': [EMPLOYEE_DIRECTORY.length],
  // The designations a user ADDED by hand on Line Deployment with the "+ Add"
  // button. Empty by default — the preset grades come from the code list — and
  // appended to as grades are added, so an added grade is selectable for the
  // next person without having to be typed again.
  'designation-options': [],

  // Production, attendance and payroll rows deliberately start EMPTY.
  //
  // They used to be seeded with made-up people (Salma, Rina, Karim…), which
  // looked like a working factory but was worse than an empty screen: a name in
  // a production row is supposed to have come from the employee directory, and a
  // seeded row implied somebody had entered work that never happened. The
  // directory below is the only place a person is created; these collections
  // fill up from real entries.
  'daily-production': [],
  'worker-production': [],
  'quality-control': [
    { id: 1, date: '2026-08-19', line: 'Line-1', process: 'Collar Attach', checked: 300, defect_qty: 14 },
    { id: 2, date: '2026-08-19', line: 'Line-1', process: 'Collar Attach', checked: 280, defect_qty: 18 },
  ],
  'order-model': [
    { id: 1, buyer: 'H&M', style: 'STY-1001', order_no: 'PO-1001', qty: 5000, start_date: '2026-08-10', ship_date: '2026-09-20' },
    { id: 2, buyer: 'Zara', style: 'STY-1002', qty: 1500, start_date: '2026-08-05', ship_date: '2026-08-30' },
  ],
  'cutting-plan': [
    { id: 1, style: 'STY-1001', start_date: '2026-08-10', colors: 3, daily_qty: 800, note: 'Cut Parma before Tilo — Parma ships first' },
  ],
  'cutting-production': [],
  'fabric-material': [
    { id: 1, fabric: 'Cotton Twill', lot_no: 'LOT-22', received_qty: 2000, issued_qty: 1200 },
  ],
  'daily-attendance': [],
  late: [],
  'attendance-leave': [],
  'finishing-production': [],
  'quality-check': [
    { id: 1, date: '2026-08-19', hour_slot: '10:00-11:00', target: 120, checked: 100, altered: 6, final: 94, faulty: 6 },
  ],
  'washing-plan': [
    { id: 1, style: 'STY-1001', washable: 'Yes', ready_qty: 400, pending_qty: 120 },
  ],
  'send-to-washing': [
    { id: 1, date: '2026-08-19', style: 'STY-1001', order_no: 'PO-1001', color: 'Black', qty_sent: 400 },
  ],
  'received-from-washing': [
    { id: 1, date: '2026-08-18', style: 'STY-1000', color: 'Navy', qty_received: 350 },
  ],
  'washing-status': [
    { id: 1, style: 'STY-1001', color: 'Black', status: 'In Process' },
    { id: 2, style: 'STY-1000', color: 'Navy', status: 'Approved' },
  ],
  'delivery-plan': [
    { id: 1, style: 'STY-1001', qty: 5000, ship_date: '2026-09-20', urgency: 'Normal' },
  ],
  'ready-for-delivery': [
    { id: 1, style: 'STY-1000', qty: 3000, date_ready: '2026-08-18' },
  ],
  delivered: [
    { id: 1, style: 'STY-0999', qty: 4500, delivery_date: '2026-08-15', carrier: 'DHL' },
  ],
  'pending-delivery': [
    { id: 1, style: 'STY-1001', qty: 5000, status: 'In Process' },
  ],
  'leave-requests': [],
  salary: [],
  'hourly-timesheet-rows': [],
  // Manual Line Output overrides, keyed by style + date. Empty by default: the
  // line output is aggregated from operator entries until somebody deliberately
  // overrides it (see the Line Output panel's confirmation dialog).
  'line-output-overrides': [],
};

// Row ids start above the seed ids so a new row can never collide with a seeded one.
let nextId = 1000;

/**
 * Names that were only ever demo data.
 *
 * They shipped in the seed, and `loadData` merges what is already stored over
 * the seed — so clearing the seed alone would NOT remove them from a browser that
 * had already run the app. Somebody who opened this yesterday would still see
 * Salma in the production and salary lists, and conclude nothing had changed.
 * The migration below is what actually purged them from stored payloads.
 *
 * RETAINED ONLY as documentation of what the old localStorage migration removed;
 * nothing reads it now that Firestore is the only store.
 */
const DEMO_NAMES = [
  'Salma', 'Rina', 'Karim', 'Jasmin', 'Rahim', 'Nasrin', 'Zakir',
];

/** True when a value is one of the old placeholder names. */
function isDemoName(value) {
  const clean = String(value || '').trim().toLowerCase();
  return DEMO_NAMES.some((demo) => demo.toLowerCase() === clean);
}

/**
 * Collections whose rows belong to a person, and the field that names them.
 * A row naming a demo person is placeholder data and is dropped with them.
 */
const PERSON_FIELDS = {
  'daily-production': ['employee', 'supervisor'],
  'worker-production': ['employee'],
  'cutting-production': ['employee'],
  'finishing-production': ['employee'],
  'daily-attendance': ['employee'],
  late: ['name'],
  'attendance-leave': ['employee'],
  'leave-requests': ['employee'],
  salary: ['name'],
  'hourly-timesheet-rows': ['employee'],
};

/**
 * Removes demo data from a stored payload, once.
 *
 * Historical: this ran on the localStorage payload at startup. Kept out of the live
 * path — Firestore rows are the record of what actually happened, so rewriting them
 * from the client is not this provider's business.
 *
 * Two jobs:
 *   1. drop every row that names a demo person, from the collections that hold
 *      personal records (production, attendance, salary, leave)
 *   2. drop any directory record whose name is a demo name, and rebuild the
 *      shared name list without them
 *
 * Real entries are left completely alone — only rows that name one of the
 * placeholder people are touched, so a factory that has been using the app keeps
 * every genuine record.
 */
function migrate(stored) {
  if (!stored || typeof stored !== 'object') return stored;
  if (Number(stored._dataVersion || 0) >= DATA_VERSION) return stored;

  const next = { ...stored };

  Object.entries(PERSON_FIELDS).forEach(([key, fields]) => {
    if (!Array.isArray(next[key])) return;
    next[key] = next[key].filter(
      (row) => !row || !fields.some((field) => isDemoName(row[field])),
    );
  });

  // The directory and the name list it feeds.
  if (Array.isArray(next['employee-directory'])) {
    next['employee-directory'] = next['employee-directory'].filter(
      (record) => record && !isDemoName(record.name),
    );
  }
  if (Array.isArray(next.employees)) {
    next.employees = next.employees.filter((name) => !isDemoName(name));
  }

  next._dataVersion = DATA_VERSION;
  return next;
}

/**
 * Fills an empty directory (and the name list it feeds) from Smart Attendance.
 *
 * Deliberately only fills an EMPTY one. If the factory has added its own people,
 * inventing rows alongside them would be worse than leaving it alone — the merge
 * in `loadData` would also mean a user could never remove a seeded person.
 *
 * Kept alongside `applyRosterFloor` because they guard different moments: this
 * repairs the STORED payload (so it is written back), while the floor guards the
 * RESULT after the seed merge. Both are needed — repairing only the stored copy
 * still let the merge blank the result.
 *
 * Returns true when it seeded anything.
 */
/**
 * The state the provider starts in, before the first cloud snapshot arrives.
 *
 * This is a STARTING PICTURE, not a store. It exists only for the seconds between mount
 * and the first `onSnapshot`, and for an account whose reads are refused — the Employee
 * Name dropdowns would otherwise render empty. Every collection Firestore answers for is
 * REPLACED (not merged) by that snapshot, so nothing here can outlive the cloud's answer
 * or be mistaken for a saved row.
 *
 * Why not also read a localStorage copy here, as before: a stale browser copy made two
 * devices disagree — a row deleted on one machine came back on another, and a fresh
 * browser showed rows that had been removed. Firestore alone is the truth; the SDK keeps
 * its own disk cache for offline work.
 */
function initialData() {
  return {
    ...seed,
    'employee-directory': EMPLOYEE_DIRECTORY.map((record) => ({ ...record })),
    employees: [...EMPLOYEES],
    'employee-sequence': [EMPLOYEE_DIRECTORY.length],
  };
}

// A one-line summary of what was typed, so the bell notification says something useful
// instead of just "new entry added".
function summarize(action, key, entry) {
  const values = Object.entries(entry || {})
    .filter(([field, value]) => field !== 'id' && value !== '' && value !== null && value !== undefined)
    .slice(0, 4)
    .map(([field, value]) => `${field.replace(/_/g, ' ')}: ${value}`);
  const verb = { create: 'added', update: 'updated', delete: 'deleted' }[action] || 'saved';
  return values.length ? `${verb} — ${values.join(', ')}` : `${verb} an entry`;
}

export function DataProvider({ children }) {
  const [data, setData] = useState(initialData);
  // Set when the cloud could not be read/written. Screens surface it so an entry that has
  // not reached the server yet is never mistaken for a permanent save.
  const [cloudError, setCloudError] = useState('');
  // True once at least one snapshot has been applied. Screens can tell "still loading"
  // apart from "the cloud really has no rows".
  const [ready, setReady] = useState(false);
  // The signed-in account gates the cloud: reading before sign-in would only be refused.
  const { user } = useAuth();
  const { record } = useActivity();
  const actor = user?.username || user?.email || 'Unknown user';
  // Setup (category folders + legacy row migration) runs once per session.
  const migratedRef = useRef(false);
  // The latest banner text, read by the retry timer below. `cloudError` itself is captured
  // by the effect's closure and would stay '' forever.
  const cloudErrorRef = useRef('');

  const reportCloudError = (message) => {
    cloudErrorRef.current = message || '';
    setCloudError(message || '');
  };

  // A readable one-liner travels with the notification (bell item + email) so neither has
  // to rebuild it from the raw entry.
  const activitySummary = (action, key, entry) => summarize(action, key, entry || {});

  /**
   * Records a change notification. `record` is itself async and already swallows its own
   * failures, but a provider stub (or a test) may not return a promise — so the result is
   * normalised here and a rejection can never surface as an unhandled error.
   */
  const note = useCallback((action, details) => {
    Promise.resolve()
      .then(() => record(action, details))
      .catch(() => {});
  }, [record]);

  // ---- Firestore is the store: follow every collection live -------------------
  useEffect(() => {
    if (!user) {
      // Signed out: show the starting picture again rather than the previous account's
      // rows, and let the cleanup below detach every listener.
      setData(initialData());
      setReady(false);
      return undefined;
    }

    let active = true;
    // Row ids are numbers, and they were previously handed out per browser, so a fresh
    // device could mint an id the cloud already holds — overwriting another site's row.
    // The highest id seen in any collection is the floor, so new rows always sort above
    // everything that exists.
    const rememberIds = (collections) => {
      Object.values(collections).forEach((rows) => {
        (rows || []).forEach((row) => {
          const numeric = Number(row?.id);
          if (Number.isFinite(numeric) && numeric > nextId) nextId = numeric;
        });
      });
    };

    // One-time shape upkeep, both idempotent:
    //   1. make every category a real folder document
    //   2. copy any row still sitting in the legacy flat layout into its category
    // The live subscription picks the rows up on its own as they appear.
    if (!migratedRef.current) {
      migratedRef.current = true;
      Promise.resolve()
        .then(() => ensureCategories())
        .then(() => migrateFlatCollections())
        .then((migration) => {
          if (migration?.moved) {
            console.info(`[Data] Filed ${migration.moved} row(s) into ${migration.collections} category collection(s).`);
          }
          return null;
        })
        .catch(() => {});
    }

    // Live follow. Each snapshot IS the cloud's current truth for that collection, so it
    // REPLACES the collection: a row deleted on another device disappears here at the
    // same moment, which a merge with a stale local copy could never guarantee.
    //
    // Optimistic local state (`addEntry` etc.) writes into the same key, and the SDK's
    // snapshot for that write arrives microseconds later with the server's copy — so the
    // screen never flickers back to the old value.
    const off = subscribeAll(
      (collections) => {
        if (!active) return;
        // A snapshot that reached the client proves Firestore is answering: whatever
        // "unreachable" state an earlier, transient failure set is now stale.
        reportCloudError('');
        setReady(true);
        rememberIds(collections);
        setData((prev) => {
          const next = { ...prev };
          Object.entries(collections).forEach(([key, remoteRows]) => {
            next[key] = Array.isArray(remoteRows) ? remoteRows : [];
          });
          return next;
        });
      },
      (error, collectionId) => {
        if (!active) return;
        // ALWAYS say which collection failed and why. A listener that fails without a
        // trace is what made a missing index look like a network dropout: the code and the
        // collection are now printed, so the real cause is one console line away.
        console.error(
          `[Data] live read failed for "${collectionId || '*'}":`,
          error?.code || '(no code)',
          '-',
          error?.message || error,
        );
        // Only a transport failure changes the banner to "offline"; everything else gets
        // its own accurate wording from `syncErrorFor` — and a failed READ never claims a
        // save failed, because the banner is also what a user sees while nothing is saving.
        reportCloudError(syncErrorFor(error, 'read'));
        setReady(true);
      },
    );

    // Re-test the transport periodically while a banner is up, so the app returns to
    // "online" by itself once the connection is restored — no reload needed.
    const retryTimer = window.setInterval(() => {
      if (!active || !cloudErrorRef.current) return;
      probeFirestoreConnection(8000)
        .then((online) => { if (active && online) reportCloudError(''); })
        .catch(() => {});
    }, 20000);

    /**
     * Clears a stale banner the moment Firestore catches up.
     *
     * The per-snapshot clear above only fires for a collection that CHANGES, so a banner
     * raised while nothing was being edited sat there until the 20s probe above — and that
     * probe needed a `users/{uid}` document to exist. `onSnapshotsInSync` fires whenever the
     * client has flushed pending writes and is in sync with the server, which is exactly the
     * condition the banner is warning about, so this clears it within a second of reconnect.
     */
    let offInSync = () => {};
    try {
      offInSync = onSnapshotsInSync(db, () => {
        if (active && cloudErrorRef.current) reportCloudError('');
      });
    } catch {
      // Detecting sync is a bonus, never a reason to fail the data layer.
    }

    return () => {
      active = false;
      window.clearInterval(retryTimer);
      try { offInSync(); } catch { /* already detached */ }
      // Detaches the root listener AND every per-collection listener it opened.
      off();
    };
    // Keyed on the account only: re-subscribing on every identity change of `user` would
    // tear down and rebuild the whole tree (one full read per collection) on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  /**
   * Writes a row to Firestore, if this is a cloud collection.
   *
   * Best-effort by design: the local state has already been updated, so a failed
   * write must not throw into the screen's save handler and lose the entry.
   * Firestore resolves this promise locally first and syncs when the network allows,
   * so an offline save still lands — the snapshot carries it back and forwards it to
   * every other open session.
   */
  const persistRow = useCallback((key, row) => {
    if (NON_CLOUD_KEYS.has(key) || !row) return;
    // The raw SDK error is printed by `writeRow`; the banner gets the accurate summary.
    writeRow(key, row)
      .then(() => reportCloudError(''))
      .catch((error) => reportCloudError(syncErrorFor(error)));
  }, []);

  /**
   * A failed write in plain English, for a screen that reports the failure itself.
   *
   * `persistRow` reports through the header banner; a screen that has its own notice area
   * (the employee directory) also needs a sentence to put there. Both use this, so the same
   * refusal never reads as two different problems.
   */
  const describeError = useCallback((error) => describeWriteError(error), []);

  const getData = useCallback((key) => data[key] || [], [data]);

  /**
   * Applies one collection write to the in-memory state.
   *
   * Shared by add / update / delete / bulk-refresh so the hourly→daily derivation runs
   * the same way on every path, and a screen never observes the two collections
   * disagreeing — they change together or not at all.
   */
  const applyWrite = useCallback((prev, key, rows) => {
    const next = { ...prev, [key]: rows };
    if (key === 'hourly-timesheet-rows') {
      next['daily-production'] = syncDailyFromHourly(prev, rows);
    }
    return next;
  }, []);

  /**
   * Auto-sync: an hourly save is reflected in `daily-production` immediately.
   *
   * Hourly Production is the single-source-of-truth input form (the brief's
   * "primary input source"). The Daily all-employee sheet, the Monthly matrix and
   * the Overall Summary are all VIEWS of the same hourly rows, but a handful of
   * existing screens (Production Report, Line Status, Target vs Actual) still read
   * the legacy `daily-production` collection — so that collection has to be kept in
   * step rather than left to rot.
   *
   * Rather than a second, parallel copy that can drift, this DERIVES the daily rows
   * from the hourly rows with `aggregateDaily` and REPLACES the synced subset in
   * one pass. Rows are marked `source: 'hourly'` so a hand-entered daily-production
   * row is never touched: only the rows this sync owns are rewritten.
   *
   * It runs inside the same `setData` update as the hourly write, so a screen can
   * never observe the two collections disagreeing — they change together or not at
   * all. It is idempotent, so calling it after an edit or a delete simply produces
   * the new truth.
   */
  function syncDailyFromHourly(prev, hourlyRows) {
    const derived = aggregateDaily(hourlyRows).map((group) => ({
      id: `hp-${group.key}`,
      source: 'hourly',
      date: group.date,
      employee: group.employee,
      process: group.process,
      processes: [group.process],
      style: group.style,
      order_no: group.order_no,
      line_no: group.line,
      line: group.line,
      quantity: group.good,
      output: group.output,
      defect_qty: group.defects,
      hourlyTarget: group.target,
      daily_target: group.dailyTarget,
      target: group.dailyTarget,
      working_hours: group.workingHours,
      // Which kind of entry produced this daily line. Hourly, Daily and Total
      // Line Output rows all land here (they share one stored shape); the QC
      // Product Check deliberately does NOT, because it records inspection, not
      // production, and counting it as output would inflate every figure.
      entry_type: group.entry_type || 'hourly',
      entryIds: group.entryIds,
    }));
    // Keep any daily-production row that was NOT written by this sync (a manual
    // entry, or a row from another module such as Worker Production).
    const manual = (prev['daily-production'] || []).filter((row) => row?.source !== 'hourly');
    return [...manual, ...derived];
  }

  const addEntry = useCallback((key, entry) => {
    const row = { id: ++nextId, ...entry };
    // Optimistic: the row shows at once, and the snapshot that follows confirms it.
    // The auto-sync runs here too, so an hourly row updates the daily sheet immediately.
    setData((prev) => applyWrite(prev, key, [...(prev[key] || []), row]));
    note('create', { key, entry: row, actor, summary: activitySummary('create', key, row), actionRequired: 'Review the new entry' });
    persistRow(key, row);
    return row;
  }, [actor, note, persistRow]);

  const updateEntry = useCallback((key, id, updated) => {
    const existingRow = (data[key] || []).find((row) => row.id === id);
    setData((prev) => {
      const rows = (prev[key] || []).map((row) => (row.id === id ? { ...row, ...updated } : row));
      return applyWrite(prev, key, rows);
    });
    note('update', { key, entry: { ...updated, id }, actor, summary: activitySummary('update', key, updated), actionRequired: 'Confirm the change is correct' });
    // The classic Get→Modify→Write cycle: Firestore stores the full row, and a merge
    // write cannot remove a field the user cleared to blank.
    if (existingRow) persistRow(key, { ...existingRow, ...updated, id });
  }, [data, actor, note, persistRow, applyWrite]);

  const deleteEntry = useCallback((key, id) => {
    const normalizedId = String(id);
    const previous = (data[key] || []).find((row) => rowIdOf(row) === normalizedId) || { id };
    setData((prev) => applyWrite(
      prev,
      key,
      (prev[key] || []).filter((row) => rowIdOf(row) !== normalizedId),
    ));
    note('delete', { key, entry: previous, actor, summary: activitySummary('delete', key, previous), actionRequired: 'Confirm the removal is intended' });
    if (NON_CLOUD_KEYS.has(key)) return;
    // A row another device is writing can briefly reappear until the delete's own
    // snapshot arrives; it is the server's answer that finally decides.
    removeRow(key, normalizedId)
      .catch((error) => reportCloudError(syncErrorFor(error)));
  }, [data, actor, note, applyWrite]);

  /**
   * A bulk replace of a collection — and the one write path a SCREEN can report a refusal for.
   *
   * The employee directory saves this way (it replaces the whole list on every add, rename,
   * designation change, deactivate). Every row that is new or changed is sent to Firestore,
   * addressed by its own id; a row whose serialised value is byte-for-byte unchanged is not
   * resent, so re-saving the same list costs no writes.
   *
   * @returns {Promise<{ ok:boolean, error?:string, saved:number, failed:number }>}
   *   Resolves never rejects, so an `await` in a save handler cannot throw. `ok` is false when
   *   ANY row was refused, and `error` is the English sentence to show.
   */
  const setRaw = useCallback(async (key, value) => {
    const previous = data[key] || [];
    // A bulk replace of the hourly collection (a CSV import, say) syncs too.
    setData((prev) => applyWrite(prev, key, value));
    if (NON_CLOUD_KEYS.has(key)) return { ok: true, saved: 0, failed: 0 };

    const before = new Map((previous || []).map((row) => [String(rowIdOf(row)), JSON.stringify(row)]));
    const changed = (Array.isArray(value) ? value : []).filter((row) => {
      const id = rowIdOf(row);
      if (!row || !id) return false;
      const { updatedAt, ...rest } = row;
      void updatedAt;
      return before.get(id) !== JSON.stringify(rest);
    });
    if (changed.length === 0) return { ok: true, saved: 0, failed: 0 };

    // Settled, not short-circuited: every changed row is attempted, and the result reports
    // whether any of them was refused rather than stopping at the first failure.
    const results = await Promise.allSettled(changed.map((row) => writeRow(key, row)));
    const rejected = results.filter((result) => result.status === 'rejected');
    if (rejected.length === 0) {
      reportCloudError('');
      return { ok: true, saved: changed.length, failed: 0 };
    }
    // The FIELD that made the server refuse, taken from the first refusal. Without this the
    // console only said "invalid-argument", which names neither the record nor the value.
    const firstReason = rejected[0].reason;
    const refusedFields = [...new Set(rejected.flatMap((result) => result.reason?.fields || []))];
    if (refusedFields.length > 0) {
      console.error(
        `[Data] "${key}": the server refused ${rejected.length} row(s) because of field(s)`,
        refusedFields.join(', '),
        '- example:',
        JSON.stringify(rejected[0].reason?.sample ?? null),
      );
    }
    const reasons = rejected.map((result) => describeWriteError(result.reason));
    // A refusal that is the same for every row is reported once, not per row.
    const error = [...new Set(reasons.map((reason) => reason.message))].join(' ');
    console.error(
      `[Data] ${rejected.length} of ${changed.length} row(s) in "${key}" were not saved:`,
      rejected.map((result) => result.reason?.code || result.reason?.message || result.reason).join(', '),
    );
    reportCloudError(syncErrorFor(firstReason));
    return { ok: false, error, saved: changed.length - rejected.length, failed: rejected.length };
  }, [data, applyWrite]);

  // Stable identity: screens put these in dependency arrays, and a new function object on
  // every render would re-run their effects (and re-subscribe) on every keystroke.
  const actions = useMemo(
    () => ({ getData, addEntry, updateEntry, deleteEntry, setRaw, summarize, describeError, cloudError, ready }),
    [getData, addEntry, updateEntry, deleteEntry, setRaw, describeError, cloudError, ready],
  );

  return <DataContext.Provider value={actions}>{children}</DataContext.Provider>;
}

export function useData() {
  return useContext(DataContext);
}
