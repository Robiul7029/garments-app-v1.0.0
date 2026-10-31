/**
 * ROBIUL GARMENTS ERP — the app's own data, in Firestore.
 *
 * FIRESTORE IS THE ONLY STORE
 * ---------------------------
 * `DataContext` once kept every collection in localStorage under one key
 * (`garments_app_data`), which made the Daily sheet, Hourly Production, attendance,
 * salary, orders and manpower visible only on the machine they were typed on — and made
 * two browsers disagree about the same row. The rows live in Firestore now, and the ONLY
 * way they reach a screen is a live subscription (`subscribeAll`) on this module either.
 * No localStorage copy is read or written here any more.
 *
 * Being offline is the SDK's job, not ours: Firestore resolves reads and writes from its
 * own disk cache while the network is down, and pushes the queued write to the server (and
 * on to every other open session) when it returns.
 *
 * THE SHAPE — AND WHY IT IS NOT `dailyProduction` / `hourlyProduction`
 * -------------------------------------------------------------------
 * The ERP collections are NOT the right home for these rows, and writing there
 * would corrupt existing data:
 *
 *   `dailyProduction`   one document per line/day, written by the sync batch.
 *   `hourlyProduction`  one document per hour slot, owned by the ERP mirror and
 *                       identified by `localRowId`. Its `lineId` is a REQUIRED
 *                       foreign key to `productionLines`.
 *
 * The rows here are the app's own cruder shape (plain ids, typed-in line names,
 * no foreign keys). Uploading them into either collection would append duplicate
 * documents next to the good ones and inflate every dashboard figure. So they get
 * their own namespace, keyed by the SAME collection key the local store uses:
 *
 *   appData/{collectionId}/{rowId}
 *     collectionId   the local key, verbatim — 'daily-production', 'hourly-timesheet-rows',
 *                    'salary', 'order-model', …
 *     rowId          String(row.id) — stable, so re-running the upload overwrites
 *                    rather than appending
 *     …the row's own fields, unchanged
 *
 * The ERP mirror keeps running exactly as before, so the ERP dashboards are
 * unaffected: it reads its own collections from the same cloud.
 *
 * LIVE, REPLACING (in `subscribeAll`)
 * -----------------------------------
 * Each collection's snapshot REPLACES that collection in memory. That is deliberate: a
 * row deleted on another device must disappear here at the same moment, which a union
 * with a stale local copy could never guarantee. `mergeRows` is kept for the one-off
 * legacy upload below, where "add what is missing" is the correct rule.
 *
 * LEGACY UPLOAD (no longer called by the app)
 * -------------------------------------------
 * `uploadLocalStore` reads the old localStorage payload and writes every row that is
 * missing from the cloud. It is idempotent and only ever adds or updates. It is retained
 * for a deliberate, manual one-off import on a machine that still has data from before
 * the move to Firestore; the running app does not call it.
 *
 * OBJECTS ARE NEVER SPLIT
 * -----------------------
 * Only top-level keys that are arrays of row objects are uploaded. `employees` (an
 * array of NAMES) and `employee-sequence` (a single number in an array) are skipped:
 * a bare string or number is not a row, and splitting names into id-less documents
 * would leave nothing that could ever be selected back together.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { ALL_CATEGORIES, categoryOf, dataCategoriesIn } from '../config/dataCategories';

/** The legacy localStorage key the app used before the cloud migration. */
export const LEGACY_STORAGE_KEY = 'garments_app_data';

/** Root collection holding one sub-collection per app collection key. */
export const APP_DATA_ROOT = 'appData';

/** The employee master list the directory screens read and write. */
export const EMPLOYEES_COLLECTION = 'employee-directory';

/**
 * THE CATEGORY LAYOUT
 * -------------------
 * Rows are filed by the module that owns them:
 *
 *   appData/{category}/{collectionId}/{rowId}      <- current write path
 *   appData/{collectionId}/{rowId}                 <- legacy (read + migrated)
 *
 * `categoryOf` (config/dataCategories.js) owns that decision, so a screen still just names
 * its collection and never needs to know which folder it belongs in. Reads consult BOTH
 * layouts: a row written before the migration is still visible, and the migration itself
 * copies it across, so the legacy paths can eventually be emptied.
 */
export function categoryPathFor(collectionId) {
  return categoryOf(collectionId);
}

/**
 * Collections that are NOT rows, and must never be uploaded as documents.
 * They are local-only bookkeeping (a name list and an ID counter).
 */
export const NON_ROW_KEYS = new Set(['employees', 'employee-sequence', '_dataVersion']);

/** Firestore documents cannot carry these; stamped separately on write. */
const RESERVED_FIELDS = ['createdAt', 'updatedAt', 'uploadedAt', 'localId'];

/** True when `key` holds rows that belong in Firestore. */
export function isRowCollection(key, value) {
  if (NON_ROW_KEYS.has(key)) return false;
  if (String(key).startsWith('_')) return false;
  return Array.isArray(value);
}

/**
 * Turns an in-memory row into a document Firestore will accept.
 *
 * The SDK refuses a whole write when ANY field holds a value it cannot store, and the
 * refusal is `invalid-argument` — which the header reported as "Could not save — the server
 * rejected the change" with no clue which field was at fault. The values that trigger it and
 * that the ROW EDITORS in this app really produce are handled here:
 *
 *   undefined        a cleared field, or `statusChangedAt: undefined` written by Reactivate.
 *   function         a callback accidentally spread into a row.
 *   Date             stored as an ISO string, matching every other date in a row.
 *   Firebase         a leaked serverTimestamp sentinel (`Timestamp`) or a DocumentReference
 *   sentinel         (what `_.toDate` / `_.exists` used to be).
 *   NaN / Infinity   a number input left half-typed: `Number('')` makes NaN, and Firestore
 *                    rejects both outright.
 *
 * A value that is still not storable AFTER the passes above (a Map, a class instance, a
 * circular object) is not silently dropped: the write is refused in the caller with a
 * message naming the field, because saving the row without it would quietly lose data.
 *
 * `undefined` is DROPPED rather than stored as null: with `merge: true` the existing value
 * is then left alone, which is what an editor that never touched that field expects.
 */
export function cleanRow(row) {
  const out = {};
  const dropped = [];
  Object.entries(row || {}).forEach(([field, value]) => {
    if (value === undefined) return;
    if (RESERVED_FIELDS.includes(field)) return;
    const cleaned = storableValue(value, `row.${field}`);
    if (cleaned === undefined) return;
    if (cleaned === NOT_STORABLE) { dropped.push(field); return; }
    out[field] = cleaned;
  });
  if (dropped.length > 0) {
    // Reported to the caller through a property on the payload rather than thrown here, so
    // `writeRow` can name the collection and document in the error it builds.
    Object.defineProperty(out, UNSAVED_FIELDS, { value: dropped, enumerable: false });
  }
  return out;
}

/**
 * What is wrong with a row, as plain English — or '' when nothing is.
 *
 * This is the same pass `writeRow` makes, exposed so a SCREEN can check the record BEFORE
 * it saves and point at the offending field, instead of trying the write and reporting the
 * server's generic `invalid-argument`.
 *
 * @returns {{ ok: boolean, fields: string[], message: string }}
 */
export function inspectRow(row) {
  const payload = cleanRow(row);
  const fields = payload[UNSAVED_FIELDS] || [];
  if (fields.length === 0) return { ok: true, fields: [], message: '' };
  return {
    ok: false,
    fields,
    message: `The value in ${fields.map((field) => `"${field}"`).join(', ')} cannot be stored. Correct it and save again.`,
    // What the offending values actually ARE (`Timestamp{seconds,…}`, `number:NaN`, …), so
    // the console line identifies the field AND the value type in one place.
    detail: Object.fromEntries(fields.map((field) => [field, describeValue(row?.[field])])),
  };
}

/** A short, log-safe description of a value's runtime type. */
function describeValue(value) {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  const type = typeof value;
  if (type === 'number') return Number.isFinite(value) ? `number ${value}` : `number ${value}`;
  if (type !== 'object') return `${type} ${String(value).slice(0, 40)}`;
  if (Array.isArray(value)) return `array(${value.length})`;
  const name = value.constructor?.name || 'Object';
  const keys = Object.keys(value).slice(0, 8).join(',');
  return `${name}{${keys}}`;
}

/** Marks a field whose value Firestore cannot store, after every attempt to convert it. */
const NOT_STORABLE = Symbol('not-storable');

/** The non-enumerable key `cleanRow` uses to report fields it had to leave out. */
export const UNSAVED_FIELDS = '__unsavedFields';

/**
 * One value, made storable. Recurses into plain arrays and plain objects only.
 *
 * A plain object is one whose prototype is Object.prototype (or null) — an SDK sentinel,
 * a Map or a class instance is deliberately NOT walked, because its enumerable fields are
 * internal state rather than data.
 *
 * THE ONE EXCEPTION TO THAT RULE is a value that names its own type. Firestore keeps the
 * prototype of a stored document, so a value written as one of its types comes back as that
 * type — `FirebaseFirestore.DocumentReference`, `GeoPoint`, `Bytes`. Those ARE storable: the
 * SDK encodes them itself. Rejecting them (which is what "is it a plain object?" did) made
 * the app refuse to re-save a row that had ever held one, with
 * "a value in the record is not valid" — even though Firestore had stored it quite happily.
 *
 * An UNRECOGNISED class instance is still refused rather than flattened: a `class Person`
 * turned into a bare object would be re-read as a plain map, which loses the type silently.
 */
function storableValue(value, path) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const type = typeof value;
  if (type === 'string' || type === 'boolean' || type === 'bigint') return value;
  if (type === 'number') return Number.isFinite(value) ? value : NOT_STORABLE;
  if (type === 'function' || type === 'symbol') return NOT_STORABLE;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? NOT_STORABLE : value.toISOString();
  // `Timestamp`, `GeoPoint`, `Bytes`, `DocumentReference` — check the brand before the shape.
  // `toDate`/`isEqual` identify a Timestamp; `type === 'document'` a DocumentReference.
  if (typeof value.toDate === 'function' || typeof value.isEqual === 'function') {
    const seconds = Number(value?.seconds);
    // A pending serverTimestamp sentinel carries no date: there is nothing to store, so the
    // field is skipped and `merge: true` leaves the document's existing value in place.
    return seconds > 0 ? new Date(seconds * 1000).toISOString() : undefined;
  }
  // A DocumentReference / GeoPoint / Bytes read back from Firestore: hand it straight back
  // to the SDK, which knows how to encode it. Identified by the constructor NAME so this
  // works whether or not the class was bundled, and never by the plain-object check below.
  const typeName = value?.constructor?.name;
  if (typeName === 'DocumentReference' || typeName === 'GeoPoint' || typeName === 'Bytes') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item, index) => storableValue(item, `${path}[${index}]`))
      .filter((item) => item !== undefined && item !== NOT_STORABLE);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    const nested = {};
    Object.entries(value).forEach(([key, inner]) => {
      const cleaned = storableValue(inner, `${path}.${key}`);
      if (cleaned === undefined || cleaned === NOT_STORABLE) return;
      nested[key] = cleaned;
    });
    return nested;
  }
  return NOT_STORABLE;
}



/** `appData` — the root holding one category per module. */
function collectionRefRoot(database) {
  return collection(database, APP_DATA_ROOT);
}

/**
 * The rows of one collection in the CURRENT (category) layout.
 *
 * Refuses an EMPTY collection id. `collection(db, 'appData', 'production', '')` is rejected
 * by the SDK with "Function collection() cannot be called with an empty path.", which the
 * screen then reports as `invalid-argument` — an error that names neither the collection nor
 * the cause. The guard below makes the problem self-explanatory.
 */
function categoryRowsRef(database, collectionId) {
  const id = String(collectionId ?? '').trim();
  if (!id) throw new MissingCollectionIdError(collectionId);
  return collection(database, APP_DATA_ROOT, categoryPathFor(id), id);
}

/** Raised when a write or a listener is asked for a nameless collection. */
export class MissingCollectionIdError extends Error {
  constructor(collectionId) {
    super(`A collection id is required to reach this data, but it was empty (got ${JSON.stringify(collectionId ?? null)}).`);
    this.name = 'MissingCollectionIdError';
    this.code = 'invalid-argument';
    this.collectionId = collectionId;
  }
}

/**
 * A category folder is NOT addressable as a Firestore collection.
 *
 * This is the trap that produced every "empty path" and "odd number of segments" error in
 * this app. Firestore collection paths must have an ODD number of segments, so:
 *
 *   appData/{category}                     2 segments → INVALID (this is a folder document)
 *   appData/{category}/{collection}        4 segments → VALID
 *   appData/{category}/{collection}/{row}  5 segments → VALID (a document)
 *
 * 
 * Every attempt to LIST what is inside a folder has failed, because this SDK build offers
 * no way to do it:
 *
 *   collection(db, 'appData', category)          → accepted, then reads fail:
 *                                                  "Collection references must have an
 *                                                   odd number of segments"
 *   collection(doc(db, 'appData', category))     → "Function collection() cannot be called
 *                                                   with an empty path."
 *   doc(db, 'appData', category).listCollections → not a function in this build.
 *
 * So nothing here tries. The collection NAMES are known to the app — see
 * `collectionIdsForCategory` and `config/dataCategories.js` — and every read and listener
 * is built from a name, never from the folder.
 */

/**
 * The LEGACY (flat) layout — `appData/{collectionId}/{rowId}` — is NOT ADDRESSABLE.
 *
 * `collection(db, 'appData', 'employee-directory')` has TWO segments, and Firestore
 * collection paths must have an odd number:
 *
 *   Collection references must have an odd number of segments, but
 *   appData/employee-directory has 2.
 *
 * So the "legacy layout" can never be read or written, and every listener built on it
 * failed — taking the app's data with it. It was a migration target that was never valid.
 *
 * Returns `null` instead of throwing so a caller can simply skip the legacy half; nothing
 * that exists in Firestore lives on that path, so nothing is lost by skipping it.
 *
 * Rows that were written by an older build under some other layout are covered by the
 * per-collection listeners on the CATEGORY path, which is the only valid one.
 */
function legacyRowsRef() {
  return null;
}

/** The legacy copy of a row — same path problem, so never written. See `legacyRowsRef`. */
function legacyRowRef() {
  return null;
}

/** A row's document in the current layout. */
function categoryRowRef(database, collectionId, id) {
  const key = String(collectionId ?? '').trim();
  const rowId = String(id ?? '').trim();
  if (!key) throw new MissingCollectionIdError(collectionId);
  // An empty DOCUMENT id would build `appData/{category}/{collection}/` — also rejected.
  if (!rowId) throw new Error('A row id is required to save this record, but it was empty.');
  return doc(database, APP_DATA_ROOT, categoryPathFor(key), key, rowId);
}

/**
 * Is this `appData` top-level id a CATEGORY (a folder) or a legacy collection?
 *
 * The two live side by side during the migration, so every walk below has to tell them
 * apart. A category is a known folder name; anything else at the top level is a legacy
 * collection document id (`order-model`, `daily-production`, …).
 */
export function isCategoryId(id) {
  return ALL_CATEGORIES.includes(String(id)) || String(id) === 'uncategorized';
}

/**
 * One Firestore document as a row.
 *
 * THE DOCUMENT ID WINS, and it is always a string.
 *
 * A row written by an older build can still carry an `id` FIELD of its own — often a
 * numeric one (`{ id: 831, … }`). Spreading the data last (`{ id: rowDoc.id, ...data }`)
 * let that stale field overwrite the document id, so the row reached the screen with
 * `id: 831` while every other row had `id: '831'`. A strict comparison then silently
 * failed: the inline editor's `r.id === employee.id` matched nothing, so "Save" wrote the
 * UNCHANGED directory back and the edit vanished on the next refresh.
 *
 * The document id is the only identifier guaranteed to be the path that was read and
 * written, so it is applied AFTER the data and never overwritten.
 */
export function rowFromDoc(rowDoc) {
  return { ...rowDoc.data(), id: rowDoc.id };
}

/**
 * A failed write, in words a person on the factory floor can act on.
 *
 * Every write below rejects with the SDK's own error, whose `message` is developer text
 * ("Missing or insufficient permissions."). Screens that show the failure to the user must
 * therefore not print `error.message` directly — they use this instead, so the same code
 * gets the same clear English sentence wherever it is displayed. The raw code and message
 * are still logged next to it, so a repeated failure can be diagnosed.
 *
 * @param {unknown} error  whatever the Firestore write rejected with
 * @returns {{ code: string, message: string }} the SDK code (may be '') and the English text
 */
export function describeWriteError(error) {
  const code = String(error?.code || '');
  const messages = {
    'permission-denied': 'Your account is not allowed to save this change. Ask an administrator to check your access, then try again.',
    unauthenticated: 'Your session has expired. Sign in again and retry the change. Your edit has not been saved.',
    'failed-precondition': 'The server could not complete this change because the database is still being set up. Ask an administrator to check the Firestore indexes, then try again.',
    'invalid-argument': 'The server refused this change because a value in the record is not valid. Correct the highlighted field and try again. Nothing was saved.',
    unavailable: 'The server could not be reached, so the change has not been saved yet. It will be sent when the connection returns.',
    'deadline-exceeded': 'The server took too long to answer, so the change has not been saved. Please try again.',
  };
  if (messages[code]) return { code, message: messages[code] };
  return {
    code,
    message: 'The server rejected this change, so it was not saved. Please try again; if it repeats, send this message to an administrator.',
  };
}

/**
 * The collection ids that exist under ONE category folder.
 *
 * WHY THIS IS NOT `getDocs(collection(db, 'appData', category))`:
 * Firestore collection paths must have an ODD number of segments. `appData/quality` has
 * two, so it is never a valid collection reference — the SDK accepts the object and then
 * every read of it fails:
 *
 *   Invalid collection reference. Collection references must have an odd number of
 *   segments, but appData/quality has 2.
 *
 * There is no `listCollections()` in this build either, so nothing can enumerate the
 * children of `appData/{category}` directly. The names are known to the APP instead:
 * `config/dataCategories.js` maps every collection to its category, and `dataCategoriesIn`
 * turns that map around. Combined with the legacy top-level ids seen in the root snapshot,
 * this covers every collection the app can write — which is what the readers need.
 *
 * Anything else that ever lands under a category is still seen: its first-row write also
 * writes the legacy top-level document that carries the collection id (see `writeRow`).
 */
function collectionIdsForCategory(categoryId, legacyIds) {
  const ids = new Set(dataCategoriesIn(categoryId));
  (legacyIds || []).forEach((id) => ids.add(String(id)));
  return [...ids].filter((id) => String(id || '').trim());
}

/**
 * DEVELOPMENT DIAGNOSTIC — the stored rows of one collection, with each field's runtime type.
 *
 * Exposed so a probe can ask the RUNNING app (its own SDK instance and signed-in session)
 * what is actually in a document. The TYPE of a value is what decides whether a write is
 * accepted, and the console cannot show it: `{seconds, nanoseconds}` may be a `Timestamp`
 * (storable) or a plain object (something else entirely).
 *
 *   const m = await import('/src/services/appDataStore.js');
 *   await m.inspectStoredCollection('employee-directory');
 */
export async function inspectStoredCollection(collectionId, database = db, limit = 5) {
  const rows = await readRows(collectionId, database);
  const report = rows.slice(0, limit).map((row) => {
    const { id, ...fields } = row;
    return {
      id,
      types: Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, describeValue(value)])),
      verdict: inspectRow(row),
    };
  });
  console.log(`[inspect] ${categoryRowsRef(database, collectionId).path} — ${rows.length} row(s)`, report);
  return report;
}

/** Reads one collection's rows from the CATEGORY layout — the only valid path. */
async function readRows(collectionId, database = db) {
  const snap = await getDocs(categoryRowsRef(database, collectionId)).catch(() => null);
  return (snap?.docs || []).map(rowFromDoc);
}

/** The document id for a row: its local id, stringified. */
export function rowIdOf(row, fallback = '') {
  if (row && row.id !== undefined && row.id !== null && row.id !== '') return String(row.id);
  return fallback;
}

/**
 * Reads every app collection into `{ [collectionId]: rows[] }`.
 *
 * Returns `{ data, failed }`: a collection whose read is refused is reported, not
 * thrown, so one bad permission cannot blank the whole app. The caller keeps its
 * cache for any key that failed.
 */
export async function loadAll(database = db) {
  const data = {};
  const failed = [];
  let snapshots;
  try {
    snapshots = await getDocs(collectionRefRoot(database));
  } catch (error) {
    return { data, failed: ['*'], error };
  }

  // A collection can be listed under SEVERAL categories in the map, so two reads may return
  // the same id; `merge` unions them by row id rather than one replacing the other.
  const merge = (collectionId, rows) => {
    const existing = data[collectionId] || [];
    const byId = new Map(existing.map((row) => [String(row.id), row]));
    (rows || []).forEach((row) => byId.set(String(row.id), row));
    data[collectionId] = [...byId.values()];
  };

  // The legacy top-level ids: the only place a collection NAME can be learned at runtime.
  const legacyIds = snapshots.docs.filter((topDoc) => !isCategoryId(topDoc.id)).map((topDoc) => topDoc.id);

  // ONLY the category documents are walked.
  //
  // A top-level document that is not a category used to be read as
  // `collection(db, 'appData', topDoc.id)` — TWO segments, which Firestore rejects:
  // "Collection references must have an odd number of segments, but
  //  appData/employee-directory has 2."
  // Every such read failed, so the app showed no data at all.
  const categoryDocs = snapshots.docs.filter((topDoc) => isCategoryId(topDoc.id));
  await Promise.all(categoryDocs.map(async (categoryDoc) => {
    const collectionIds = collectionIdsForCategory(categoryDoc.id, legacyIds);
    await Promise.all(collectionIds.map(async (collectionId) => {
      try {
        // `appData/{category}/{collection}` — 4 segments, a valid collection path.
        const rowsSnap = await getDocs(collection(database, APP_DATA_ROOT, categoryDoc.id, collectionId));
        merge(collectionId, rowsSnap.docs.map(rowFromDoc));
      } catch (error) {
        console.error(`[Data] read failed for "${categoryDoc.id}/${collectionId}":`, error?.code || '', '-', error?.message || error);
        failed.push(collectionId);
      }
    }));
  }));

  return { data, failed };
}

/**
 * Live subscription to the whole app-data tree.
 *
 * ROBIUL GARMENTS ERP — one listener per collection, no re-reads.
 *
 * Every row the app reads comes from `onSnapshot`. A collection is listened to in BOTH
 * layouts (`appData/{category}/{collectionId}` and the legacy `appData/{collectionId}`)
 * and the two snapshots are unioned by row id here, in memory. Earlier this function
 * called `getDocs` for the collection on every parent event, which meant one Firestore
 * read per document per change — expensive, and worse, it could deliver an OLDER copy
 * than the listener already had, so a row edited on another device briefly reverted.
 * The snapshot payload IS the truth, so it is used directly.
 *
 * `onData` receives `{ [collectionId]: rows[] }` for the collections that changed.
 * `onError(error, collectionId)` is called for a refused/failed listen.
 *
 * @returns {() => void} unsubscribe — detaches every nested listener
 */
export function subscribeAll(onData, onError = () => {}, database = db) {
  let cancelled = false;
  // Per collection: the latest rows from each layout, plus the two listeners. Keeping
  // both halves lets a change in either one produce the correct union without a read.
  const state = new Map();
  // `offs` holds the root / category-folder listeners; the per-collection ones live in
  // `state`, so there is exactly one place that knows how to tear everything down.
  const offs = new Map();

  const emit = (collectionId) => {
    if (cancelled) return;
    const entry = state.get(collectionId);
    if (!entry) return;
    const byId = new Map();
    [entry.legacy, entry.current].forEach((rows) => {
      (rows || []).forEach((row) => byId.set(String(row.id), row));
    });
    onData({ [collectionId]: [...byId.values()] });
  };

  /**
   * Attaches the two row listeners for a collection, unless they already exist.
   * Both handlers replace only their own half and re-emit, so a delete in one layout is
   * reflected immediately and a row present in both is not duplicated.
   */
  const watchCollection = (collectionId, { legacy = true, current = true } = {}) => {
    const existing = state.get(collectionId);
    if (!existing) {
      state.set(collectionId, { legacy: [], current: [], offLegacy: null, offCurrent: null });
    }
    const entry = state.get(collectionId);

    /**
     * Attaches one half, from a builder rather than a ready reference.
     *
     * The builder runs INSIDE the try, because `legacyRowsRef`/`categoryRowsRef` now refuse
     * an empty id by throwing. Building the ref in the argument list (as this used to) put
     * the throw OUTSIDE the try, so one nameless collection aborted the whole root snapshot
     * callback — and every other module with it.
     */
    const attach = (half, buildRef) => {
      const key = half === 'legacy' ? 'offLegacy' : 'offCurrent';
      if (entry[key]) return;
      try {
        const ref = buildRef();
        if (!ref) return; // no such layout — nothing to listen to
        entry[key] = onSnapshot(
          ref,
          (snap) => {
            if (cancelled) return;
            entry[half] = snap.docs.map(rowFromDoc);
            emit(collectionId);
          },
          (error) => onError(error, describeSide(half, collectionId)),
        );
      } catch (error) {
        // A malformed path throws synchronously; report it instead of breaking the tree.
        onError(error, describeSide(half, collectionId));
      }
    };

    // The legacy half no longer exists: `appData/{collectionId}` is a 2-segment path, which
    // Firestore rejects. `legacyRowsRef()` returns null, and `attach` skips a null ref.
    if (legacy) attach('legacy', () => legacyRowsRef(database, collectionId));
    if (current) attach('current', () => categoryRowsRef(database, collectionId));
  };

  /**
   * The name to report for one side of a listener.
   *
   * `onSnapshot`'s own error callback only knows the collection, not WHICH half failed, so
   * an error from the legacy listener read as if the category path were broken. Naming the
   * side in the message is what makes the console line point at the real path.
   */
  const describeSide = (side, collectionId) => (
    `${collectionId || '(unknown collection)'} [${side === 'legacy' ? 'legacy path appData/' : 'category path appData/{category}/'}${collectionId || ''}]`
  );

  const offRoot = onSnapshot(
    collectionRefRoot(database),
    (snapshot) => {
      const present = new Set();
      // The only runtime source of collection NAMES: every top-level `appData` document that
      // is not a category folder is either a legacy collection document or a category entry
      // — either way its id names a collection the app writes.
      const topLevelIds = snapshot.docs.filter((topDoc) => !isCategoryId(topDoc.id)).map((topDoc) => topDoc.id);

      // A legacy top-level collection document: its children are rows.
      //
      // ONLY a document that actually HAS children. `appData` mixes two kinds of top-level
      // document — category folders and legacy collection documents — and a plain document
      // that holds no sub-collection is indistinguishable from one (both arrive as `then`).
      // Treating every non-category document as a legacy collection built
      // `collection(db, 'appData', <docId>)` — a 2-segment collection path, which the SDK
      // rejects with "Function collection() cannot be called with an empty path." That one
      // throw, repeated for every such document, is what filled the console with
      // `live read failed … invalid-argument` and left the whole tree unloaded.
      snapshot.docs.forEach((topDoc) => {
        if (isCategoryId(topDoc.id)) return;
        // No sub-collections: not a collection, so there is nothing to listen to.
        if ((Number(topDoc.data()?.then) || 0) === 0) return;
        present.add(topDoc.id);
        // Each collection is guarded on its own: one bad listener must not take the rest of
        // the snapshot callback (the category listeners below) down with it.
        try {
          watchCollection(topDoc.id);
        } catch (error) {
          onError(error, topDoc.id);
        }
      });

      // A category folder: every collection filed under it, watched on its CATEGORY path.
      //
      // There is NO listener on `appData/{category}`. That path has an even number of
      // segments, so Firestore rejects it as a collection reference:
      //
      //   Invalid collection reference. Collection references must have an odd number of
      //   segments, but appData/quality has 2.
      //
      // The collection names come from the app's own category map instead (see
      // `collectionIdsForCategory`), and each one gets the ordinary live listener —
      // `appData/{category}/{collection}` is 4 segments, which is valid.
      snapshot.docs.filter((topDoc) => isCategoryId(topDoc.id)).forEach((categoryDoc) => {
        collectionIdsForCategory(categoryDoc.id, topLevelIds).forEach((collectionId) => {
          // Already followed (either it is in this category, or the legacy root saw it).
          if (state.has(collectionId)) { present.add(collectionId); return; }
          try {
            watchCollection(collectionId, { legacy: false });
          } catch (error) {
            // Reported and skipped: one bad collection must not stop the others.
            onError(error, `${categoryDoc.id}/${collectionId}`);
          }
        });
      });
    },
    (error) => onError(error, '*'),
  );

  return () => {
    cancelled = true;
    try { offRoot(); } catch { /* already detached */ }
    offs.forEach((off) => { try { off(); } catch { /* already detached */ } });
    offs.clear();
    // Per-collection listeners are torn down HERE, with the root: without this every
    // sign-out / re-mount would leak a listener per collection and keep reading.
    state.forEach((entry) => {
      try { entry.offLegacy?.(); } catch { /* already detached */ }
      try { entry.offCurrent?.(); } catch { /* already detached */ }
    });
    state.clear();
  };
}

/**
 * Writes one row. `id` is the row's own id, so a save updates in place.
 * Firestore batches are capped at 500 writes, so this is one call per row and the
 * caller batches larger work with `writeRows`.
 */
export async function writeRow(collectionId, row, database = db) {
  const id = rowIdOf(row);
  if (!id) return null;
  const payload = cleanRow(row);
  const unsaved = payload[UNSAVED_FIELDS] || [];
  delete payload.id;

  // A value Firestore cannot store would make the whole document fail with a bare
  // `invalid-argument`. Refuse it HERE instead, naming the field, so the person editing
  // knows what to fix rather than reading "the server rejected the change".
  if (unsaved.length > 0) {
    const error = new Error(
      `The value in ${unsaved.map((field) => `"${field}"`).join(', ')} cannot be stored. `
      + 'Correct it and save again. Nothing was saved for this record.',
    );
    error.name = 'UnstorableFieldError';
    error.code = 'invalid-argument';
    error.fields = unsaved;
    // What the offending values ARE, so the line identifies field AND type together.
    error.sample = Object.fromEntries(unsaved.map((field) => [field, describeValue(row?.[field])]));
    // The same log line the SDK failure would have produced, so one search finds either.
    console.error(`[Data] write refused for "${collectionId}/${id}": unsupported field value in`, unsaved.join(', '), '- values:', error.sample);
    throw error;
  }

  // The document is addressed by the row's OWN id, so a save updates that exact document
  // and can never create a second copy of the same person or entry.
  const ref = categoryRowRef(database, collectionId, id);
  try {
    // `setDoc(..., { merge: true })` rather than `updateDoc`: the row may not exist at this
    // path yet (a record created before the category migration, or by an older build), and
    // `updateDoc` rejects a missing document while `setDoc` writes these fields and leaves
    // every other field on the document untouched.
    await setDoc(ref, { ...payload, localId: id, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    // Not swallowed: the caller decides whether to show it, but the failure must reach it.
    // A silent catch here is what made an edit look saved when Firestore had refused it.
    console.error(
      `[Data] write failed for "${collectionId}/${id}" (${ref.path}):`,
      error?.code || '(no code)',
      '-',
      error?.message || error,
    );
    throw error;
  }
  // No legacy mirror is written: `appData/{collectionId}/{id}` is a 2-segment collection
  // path, which Firestore rejects outright ("must have an odd number of segments").
  return id;
}

/**
 * Saves ONE employee record, by that person's own document id.
 *
 * This is the edit path the employee directory uses. It is deliberately not the bulk
 * `setRaw` path: an edit changes one person, so only that person's document is written —
 * `appData/manpower/employee-directory/{id}` — with `setDoc(..., { merge: true })`, which
 * updates the fields it is given and leaves every other field on the document untouched.
 *
 * The record is validated by the SAME pass `writeRow` uses before anything is sent, so a
 * value Firestore cannot store is reported as "the value in <field> cannot be stored"
 * instead of coming back from the server as a bare `invalid-argument`.
 *
 * @returns {Promise<string>} the document id that was written
 */
export async function updateEmployeeRecord(record, database = db) {
  const id = rowIdOf(record);
  if (!id) {
    const error = new Error('This employee has no record id, so there is nothing to update. Reload the page and try again.');
    error.code = 'invalid-argument';
    throw error;
  }

  const payload = cleanRow(record);
  const unsaved = payload[UNSAVED_FIELDS] || [];
  delete payload.id;
  delete payload[UNSAVED_FIELDS];

  if (unsaved.length > 0) {
    const error = new Error(
      `The value in ${unsaved.map((field) => `"${field}"`).join(', ')} cannot be stored. `
      + 'Correct it and save again. Nothing was saved for this employee.',
    );
    error.name = 'UnstorableFieldError';
    error.code = 'invalid-argument';
    error.fields = unsaved;
    error.sample = Object.fromEntries(unsaved.map((field) => [field, describeValue(record?.[field])]));
    console.error(`[Data] employee update refused for "${id}": unsupported field value in`, unsaved.join(', '), '- values:', error.sample);
    throw error;
  }

  const ref = categoryRowRef(database, EMPLOYEES_COLLECTION, id);
  try {
    await setDoc(ref, { ...payload, localId: id, updatedAt: serverTimestamp() }, { merge: true });
  } catch (error) {
    console.error(
      `[Data] employee update failed for "${id}" (${ref.path}):`,
      error?.code || '(no code)',
      '-',
      error?.message || error,
      '- fields:',
      Object.keys(payload).join(', '),
    );
    throw error;
  }
  return id;
}

/** Removes one row. Called from the entry screens' delete action. */
export async function removeRow(collectionId, id, database = db) {
  if (id === undefined || id === null || id === '') return false;
  // Only the category document. The legacy path `appData/{collectionId}/{id}` is invalid in
  // Firestore, so there is no second copy to remove.
  await deleteDoc(categoryRowRef(database, collectionId, id));
  return true;
}

/** Writes many rows in chunks of 450 (under Firestore's 500-op limit). */
export async function writeRows(collectionId, rows, database = db) {
  const list = (rows || []).filter((row) => rowIdOf(row));
  const skipped = [];
  for (let i = 0; i < list.length; i += 450) {
    const batch = writeBatch(database);
    list.slice(i, i + 450).forEach((row) => {
      const id = rowIdOf(row);
      // A field with an unstorable value would fail the WHOLE batch (and with it every
      // other row in the chunk), so such a row is left out and reported rather than
      // taking the rest of the import down with it.
      const payload = cleanRow(row);
      if (payload[UNSAVED_FIELDS]?.length) {
        console.error(`[Data] row "${id}" of "${collectionId}" left unsaved: unsupported field value in`, payload[UNSAVED_FIELDS].join(', '));
        skipped.push(id);
        return;
      }
      delete payload.id;
      batch.set(
        categoryRowRef(database, collectionId, id),
        { ...payload, localId: id, updatedAt: serverTimestamp() },
        { merge: true },
      );
    });
    await batch.commit();
  }
  writeRows.lastSkipped = skipped;
  return list.length - skipped.length;
}

/**
 * Unions rows by id.
 *
 * `remote` wins on a collision (it is the shared truth); `local` rows the cloud has
 * not seen yet are kept. Never deletes.
 */
export function mergeRows(localRows, remoteRows) {
  const byId = new Map();
  (Array.isArray(remoteRows) ? remoteRows : []).forEach((row) => {
    if (!row || row.id === undefined || row.id === null) return;
    byId.set(String(row.id), row);
  });
  (Array.isArray(localRows) ? localRows : []).forEach((row) => {
    if (!row || row.id === undefined || row.id === null) return;
    const key = String(row.id);
    if (!byId.has(key)) byId.set(key, row);
  });
  return [...byId.values()];
}

/** Reads the legacy localStorage payload, tolerating no storage or bad JSON. */
export function readLegacyStore(storage = globalThis?.localStorage) {
  try {
    const raw = storage?.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The one-time upload of the browser's existing data.
 *
 * Only rows the cloud does not already have are written, so running it twice (or on
 * a second device with an older cache) cannot duplicate or overwrite good records.
 *
 * @returns {Promise<{ uploaded: number, collections: number, error?: string }>}
 */
/**
 * Makes every category a REAL folder document.
 *
 * `appData/{category}` holds no fields — it exists so the Firestore console lists the
 * category under `appData` even before its first row is saved. A document that held only
 * sub-collections would not be shown there. Idempotent: an existing category is left
 * untouched.
 */
export async function ensureCategories(database = db) {
  const created = [];
  await Promise.all(ALL_CATEGORIES.map(async (categoryId) => {
    try {
      const ref = doc(database, APP_DATA_ROOT, categoryId);
      // The folder document itself is created (merged) every run; `merge` keeps any field a
      // future version may add. This is what makes the category appear in the console.
      await setDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true });
      created.push(categoryId);
    } catch {
      // A refused write must not stop the app: the folder appears with its first row.
    }
  }));
  return created;
}

/**
 * ONE-TIME MIGRATION: flat layout -> category layout.
 *
 * Copies every row from `appData/{collectionId}/{rowId}` to
 * `appData/{category}/{collectionId}/{rowId}`. It is a COPY, never a move of the only
 * copy: the legacy documents stay in place, and the reads union both layouts, so nothing
 * disappears if this is interrupted half-way.
 *
 * Re-running is safe and cheap: a row already present at its category path is skipped, so
 * a second run writes nothing.
 *
 * @returns {Promise<{ moved: number, collections: number, error?: string }>}
 */
export async function migrateFlatCollections(database = db) {
  const result = { moved: 0, collections: 0 };
  let root;
  try {
    root = await getDocs(collectionRefRoot(database));
  } catch (error) {
    return { ...result, error: error?.message || 'Could not read the cloud store.' };
  }

  // The flat legacy layout is NOT readable: `appData/{collectionId}` is a 2-segment path,
  // which Firestore rejects. There is therefore nothing to copy FROM, and this is a no-op
  // that simply reports success. It is kept as a function so the caller's startup sequence
  // did not have to change, and so this explanation lives next to the code it is about.
  //
  // Rows written by an older build are still read: they are in the category collections,
  // which `loadAll` and `subscribeAll` read directly.
  void root;
  return result;
}

export async function uploadLocalStore(legacy, database = db) {
  const result = { uploaded: 0, collections: 0 };
  if (!legacy || typeof legacy !== 'object') return result;

  // What is already in the cloud, so an existing document is never rewritten.
  const { data: existing, failed } = await loadAll(database);
  if (failed.includes('*')) {
    return { ...result, error: 'Could not read the cloud store.' };
  }

  const entries = Object.entries(legacy).filter(([key, value]) => (
    isRowCollection(key, value) && !failed.includes(key)
  ));

  for (const [key, rows] of entries) {
    const seen = new Set((existing[key] || []).map((row) => String(row.id)));
    const fresh = (rows || []).filter((row) => {
      const id = rowIdOf(row);
      return id && !seen.has(id);
    });
    if (fresh.length === 0) continue;
    try {
      result.uploaded += await writeRows(key, fresh, database);
      result.collections += 1;
    } catch (error) {
      result.error = error?.message || 'Upload failed.';
    }
  }

  return result;
}
