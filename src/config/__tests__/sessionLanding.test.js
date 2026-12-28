import { describe, it, expect, beforeEach } from 'vitest';
import {
  HOME_PATH, IDLE_RETURN_MS, SIGN_IN_MARKER,
  markSignedIn, consumeSignedIn, clearSignedInMarker,
  landingPathForSession, shouldReturnFromIdle, isSubPage,
} from '../sessionLanding';

/**
 * Where a session lands, and when an idle visitor goes home.
 *
 *   · sign-in  -> dashboard, whatever the address bar held
 *   · reload   -> the page they were on
 *   · idle     -> dashboard, from a sub-page only
 *
 * The sign-in/reload distinction is the marker below, so it is exercised on a real
 * storage object rather than on a bare boolean.
 */
function memoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    size: () => data.size,
  };
}

describe('the sign-in marker', () => {
  let store;
  beforeEach(() => { store = memoryStorage(); });

  it('is consumed exactly once, so a reload is a reload', () => {
    markSignedIn(store);
    expect(store.getItem(SIGN_IN_MARKER)).not.toBeNull();
    expect(consumeSignedIn(store)).toBe(true);
    // The second call — the reload — finds nothing.
    expect(consumeSignedIn(store)).toBe(false);
  });

  it('is written again by the next sign-in', () => {
    markSignedIn(store);
    consumeSignedIn(store);
    markSignedIn(store);
    expect(consumeSignedIn(store)).toBe(true);
  });

  it('does not survive a sign-out', () => {
    markSignedIn(store);
    clearSignedInMarker(store);
    expect(consumeSignedIn(store)).toBe(false);
  });

  it('never throws when storage is unavailable', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    expect(() => markSignedIn(broken)).not.toThrow();
    expect(consumeSignedIn(broken)).toBe(false);
    expect(() => clearSignedInMarker(broken)).not.toThrow();
  });
});

describe('landing after sign-in', () => {
  it('always goes home from a sub-page, sign-in or not a sign-in', () => {
    expect(landingPathForSession('/cutting/cutting-plan', HOME_PATH, true)).toBe(HOME_PATH);
    expect(landingPathForSession('/erp/orders', HOME_PATH, true)).toBe(HOME_PATH);
  });

  it('does not navigate when already home', () => {
    expect(landingPathForSession(HOME_PATH, HOME_PATH, true)).toBeNull();
  });

  it('keeps the current page on a refresh / deep link / in-app navigation', () => {
    expect(landingPathForSession('/cutting/cutting-plan', HOME_PATH, false)).toBeNull();
    expect(landingPathForSession('/erp/orders/order-input', HOME_PATH, false)).toBeNull();
  });

  it('leaves an admin-entry session to its own landing rule', () => {
    // A session whose home is the admin area is not settled by this rule.
    expect(landingPathForSession('/admin/workers', null, true)).toBeNull();
  });
});

describe('the idle return', () => {
  it('returns the visitor home from a sub-page', () => {
    expect(shouldReturnFromIdle('/sewing/daily-production', HOME_PATH)).toBe(true);
    expect(isSubPage('/sewing/daily-production')).toBe(true);
  });

  it('does nothing when the visitor is already home', () => {
    expect(shouldReturnFromIdle(HOME_PATH, HOME_PATH)).toBe(false);
    expect(isSubPage(HOME_PATH)).toBe(false);
  });

  it('uses a window shorter than the session timeout', () => {
    // AuthContext signs out at 15 minutes; the idle return is earlier, so an idle tab
    // is brought to a known page before the session ends.
    expect(IDLE_RETURN_MS).toBeGreaterThan(0);
    expect(IDLE_RETURN_MS).toBeLessThan(15 * 60 * 1000);
  });
});
