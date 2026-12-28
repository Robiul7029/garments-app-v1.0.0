/**
 * Session landing: where a signed-in visitor belongs after a SIGN-IN or a REFRESH,
 * and what "inactive" means for the auto-return to the Dashboard.
 *
 * The three rules the app keeps, and why they are separated here rather than
 * inferred at each call site:
 *
 *   1. A fresh SIGN-IN always lands on the home dashboard — never on whatever
 *      sub-page the address bar happened to hold before the sign-in.
 *   2. A RELOAD of the browser keeps the visitor exactly where they were. A reload
 *      is not a sign-in: dropping them back to the dashboard on every F5 loses the
 *      page they were working on.
 *   3. Idle time on a sub-page returns the visitor to the dashboard (the session
 *      itself is ended by the existing inactivity timers in AuthContext; this only
 *      decides the landing page once they are back).
 *
 * The distinction between (1) and (2) is made by an explicit sign-in marker kept
 * in sessionStorage, NOT by the presence of a user:
 *
 *   - the standard login screen and the admin login screen set the marker, because
 *     only they can be the moment of a successful sign-in;
 *   - this module CONSUMES the marker the first time the landing rule runs, so a
 *     later reload has nothing to consume and keeps the current page;
 *   - `markSignedIn` is called again on a new sign-in, which is what makes the
 *     second sign-in in the same tab land on the dashboard as well.
 */

/** The dashboard every session returns to. */
export const HOME_PATH = '/';

/**
 * How long a visitor may stay idle on a sub-page before being returned to the
 * dashboard. Deliberately shorter than the session timeout in AuthContext (which
 * signs the visitor out at its own longer deadline): the user is first brought back
 * to a known page, and the session rule then applies from there.
 */
export const IDLE_RETURN_MS = 10 * 60 * 1000;

/** The sessionStorage key that records "this session just signed in". */
export const SIGN_IN_MARKER = 'erp-signed-in-at';

/** Records that a sign-in has just completed, so the next landing goes home. */
export function markSignedIn(storage) {
  try {
    (storage || window.sessionStorage).setItem(SIGN_IN_MARKER, String(Date.now()));
  } catch {
    // A browser that refuses storage simply never reports a sign-in marker; the
    // landing rule then behaves as it did before this module existed (keep the page).
  }
}

/**
 * True once per sign-in: returns whether a sign-in marker was waiting, and clears
 * it so a subsequent reload is treated as a reload.
 */
export function consumeSignedIn(storage) {
  try {
    const store = storage || window.sessionStorage;
    const had = store.getItem(SIGN_IN_MARKER) !== null;
    if (had) store.removeItem(SIGN_IN_MARKER);
    return had;
  } catch {
    return false;
  }
}

/**
 * Forgets the sign-in marker entirely.
 *
 * Called on sign-out, so the NEXT session lands on the dashboard rather than
 * inheriting the previous session's landing decision from a marker left behind.
 */
export function clearSignedInMarker(storage) {
  try {
    (storage || window.sessionStorage).removeItem(SIGN_IN_MARKER);
  } catch {
    // Nothing to clear if storage is unavailable.
  }
}

/** True when a sub-page is open (anything but the dashboard). */
export function isSubPage(pathname) {
  const path = String(pathname || '');
  return path !== '' && path !== HOME_PATH;
}

/**
 * The path a visitor should be on, given the current one.
 *
 * @param {string} pathname   the address bar's path
 * @param {string} home       the session's home dashboard (the admin area has its own)
 * @param {boolean} justSignedIn  whether this pass is the one after a sign-in
 * @returns {string|null} the path to navigate to, or null to leave the visitor alone
 */
export function landingPathForSession(pathname, home, justSignedIn) {
  if (!home) return null;
  if (justSignedIn) return pathname === home ? null : home;
  // Not a sign-in: a reload, a deep link or in-app navigation. Keep the page.
  return null;
}

/**
 * True when the idle timer should return the visitor to the dashboard: only from a
 * sub-page, and only when the dashboard is where they belong anyway.
 */
export function shouldReturnFromIdle(pathname, home) {
  return Boolean(home) && isSubPage(pathname) && pathname !== home;
}
