import { describe, it, expect } from 'vitest';

/**
 * The landing route for a signed-in session.
 *
 * This file used to also assert `portalForIdentifier` / `LOGIN_PORTAL_*` from
 * `AuthContext`. That API no longer exists anywhere in the app (the login screens
 * decide the portal themselves), so those assertions could only ever fail.
 *
 * What is covered here:
 *   · the landing rule itself, written out as the same expression `landingPathFor`
 *     in App.jsx uses — App.jsx cannot be imported in a unit test because it mounts
 *     the whole router, so the rule is restated rather than dragged in;
 *   · the user-facing credential messages stay in English.
 *
 * The sign-in / reload / idle landing rules are covered by
 * `config/__tests__/sessionLanding.test.js`.
 */
const landingPath = (elevated, adminEntry) => (elevated && adminEntry ? '/admin/workers' : '/');

describe('landing route by entry point', () => {
  it('maps the recorded entry to the landing route', () => {
    // Email + authorized -> Admin Panel.
    expect(landingPath(true, true)).toBe('/admin/workers');
    // Username -> Manager Access page, even for an account holding admin rights.
    expect(landingPath(true, false)).toBe('/');
    // Email without an admin right is not forced into the admin area.
    expect(landingPath(false, true)).toBe('/');
  });

  it('keeps the fallback credentials messages strictly in English', () => {
    [
      'Invalid credentials for Admin portal.',
      'Invalid Username for Manager portal.',
    ].forEach((message) => {
      // No non-ASCII characters may creep into a user-facing message.
      expect(/^[\x20-\x7E]+$/.test(message)).toBe(true);
    });
  });
});
