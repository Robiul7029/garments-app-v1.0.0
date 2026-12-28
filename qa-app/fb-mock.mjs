import React from "react";

/**
 * A minimal Firebase Auth + Firestore: enough for the app's own providers to mount, with
 * an in-memory document store that real onSnapshot listeners listen to.
 *
 * Only the SDK is faked. DataContext, appDataStore, the rules of the sync, the seed, the
 * migration and the write path are all the REAL code.
 */
export const docStore = new Map(); // path -> fields
const snapListeners = [];          // { isRootOf(path), path, next }

function pathOf(...parts) {
  return parts
    .map((p) => (p && typeof p === "object" && (p.__path || p.path) ? (p.__path || p.path) : String(p ?? "")))
    .filter((p) => p !== "" && p !== "undefined")
    .join("/");
}
export function ref(path) { return { __path: path }; }
export function collection(parent, ...parts) { return ref(pathOf(parent?.__path ?? parent, ...parts)); }
export function doc(parent, ...parts) { return ref(pathOf(parent?.__path ?? parent, ...parts)); }

function docsUnder(path) {
  const prefix = path ? `${path}/` : "";
  const out = [];
  docStore.forEach((fields, fullPath) => {
    if (!fullPath.startsWith(prefix)) return;
    if (fullPath.slice(prefix.length).includes("/")) return;
    out.push({ id: fullPath.slice(prefix.length), data: () => fields, exists: () => true });
  });
  return out;
}
function emit(path) {
  snapListeners.filter((l) => l.path === path).forEach((l) => l.next({ docs: docsUnder(path) }));
}
export async function getDocs(target) { return { docs: docsUnder(target.__path) }; }
export async function getDoc(target) {
  const fields = docStore.get(target.__path);
  return { id: target.__path.split("/").pop(), exists: () => Boolean(fields), data: () => fields || {} };
}
export async function setDoc(target, data, options) {
  const existing = docStore.get(target.__path) || {};
  docStore.set(target.__path, options?.merge ? { ...existing, ...data } : { ...data });
  emit(target.__path);
}
export async function updateDoc(target, data) { return setDoc(target, data, { merge: true }); }
export async function deleteDoc(target) { docStore.delete(target.__path); emit(target.__path); }
export function onSnapshot(target, next) {
  const l = { path: target.__path, next };
  snapListeners.push(l);
  next({ docs: docsUnder(target.__path) });
  return () => { const i = snapListeners.indexOf(l); if (i >= 0) snapListeners.splice(i, 1); };
}
export function writeBatch() {
  const queued = [];
  return {
    set: (t, d, o) => queued.push([t, d, o]),
    delete: (t) => queued.push([t, null, null]),
    commit: async () => { queued.forEach(([t, d, o]) => { if (d) { const e = docStore.get(t.__path) || {}; docStore.set(t.__path, o?.merge ? { ...e, ...d } : { ...d }); } else { docStore.delete(t.__path); } emit(t.__path); }); },
  };
}
export const serverTimestamp = () => ({ __ts: true });
export const where = (...a) => ({ where: a });
export const query = (c) => c;
export const orderBy = (...a) => ({ orderBy: a });
export const limit = (n) => ({ limit: n });
export const arrayUnion = (...v) => ({ __arrayUnion: v });
export const deleteField = () => ({ __deleteField: true });
export const increment = (n) => ({ __increment: n });
export const Timestamp = { now: () => ({ seconds: 0 }), fromDate: (d) => ({ seconds: d.getTime() / 1000 }) };
export const enableIndexedDbPersistence = async () => {};
export const initializeFirestore = (...a) => ({ __a: a });

/* ---- Auth ---- */
const authListeners = [];
const fakeUser = { uid: "qa-user", email: "qa@example.com", emailVerified: true, displayName: "QA" };
export const auth = { currentUser: fakeUser, onAuthStateChanged: (cb) => { authListeners.push(cb); cb(fakeUser); return () => {}; } };
export function onAuthStateChanged(_a, cb) { authListeners.push(cb); setTimeout(() => cb(fakeUser), 0); return () => {}; }
export async function signInWithEmailAndPassword() { return { user: fakeUser }; }
export async function createUserWithEmailAndPassword() { return { user: fakeUser }; }
export async function sendEmailVerification() { return undefined; }
export async function sendPasswordResetEmail() { return undefined; }
export async function signOut() { return undefined; }
export async function updateProfile() { return undefined; }
export async function getIdToken() { return "qa-token"; }
export const setPersistence = async () => {};
export const browserLocalPersistence = "local";
export const browserSessionPersistence = "session";
export function initializeApp() { return { name: "qa" }; }
export function getAuth() { return auth; }
export function getFirestore() { return { __firestore: true }; }

/* Anything else the SDK exports that the app may import. */
export const onSnapshotsInSync = () => () => {};
export const connectFirestoreEmulator = () => {};
export const connectAuthEmulator = () => {};
export const persistentLocalCache = () => ({});
export const memoryLocalCache = () => ({});
export const getFirestore2 = undefined;
export const collectionGroup = (db, id) => ({ __path: id });
export const runTransaction = async (db, fn) => fn({ get: async () => ({ exists: () => false, data: () => ({}) }), set: () => {}, update: () => {} });
export const startAfter = (v) => ({ startAfter: v });
export const endBefore = (v) => ({ endBefore: v });
export const setLogLevel = () => {};
export const setDoc2 = undefined;
export async function addDoc(col, data) { const id = "auto-" + Math.random().toString(36).slice(2, 8); const t = { __path: (col?.__path || "") + "/" + id }; await setDoc(t, data); return t; }
export const getCountFromServer = async () => ({ data: () => ({ count: 0 }) });
export const enableNetwork = async () => {};
export const disableNetwork = async () => {};
export const waitForPendingWrites = async () => {};
export const terminate = async () => {};
export const clearIndexedDbPersistence = async () => {};
export const useEmulator = () => {};
export const sendSignInLinkToEmail = async () => {};
export const isSignInWithEmailLink = () => false;
export const signInWithEmailLink = async () => ({ user: fakeUser });
