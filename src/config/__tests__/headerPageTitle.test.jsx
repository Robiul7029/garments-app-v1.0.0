import { describe, it, expect } from 'vitest';
import { menu, navigableTargets } from '../menuConfig';
import { titleForPath } from '../../utils/pageTitle';

/**
 * The application header names the page the user is on.
 *
 * The name is derived from the ROUTE, in the header itself, so it is already right on the
 * first paint of every page — no screen has to announce anything, and the ~90 menu pages are
 * covered by construction rather than one hook per page.
 */
const singleLink = (cat) => {
  const visible = (cat.items || []).filter((i) => i?.key && !i.sidebarHidden);
  return visible.length === 1 ? visible[0] : null;
};
const titleAt = (path) => titleForPath(path, menu, singleLink);

describe('the header page title', () => {
  it('names the unified Attendance page Smart Attendance', () => {
    expect(titleAt('/attendance')).toBe('Smart Attendance');
    expect(titleAt('/attendance/daily-attendance')).toBe('Daily Attendance');
  });

  it('uses the label of the screen each menu route opens', () => {
    const sewing = menu.find((c) => c.key === 'production');
    expect(titleAt(`/production/${sewing.items[0].key}`)).toBe(sewing.items[0].label);
    expect(titleAt('/attendance/late')).toBe('Late');
    expect(titleAt('/attendance/attendance-leave')).toBe('Leave');
    expect(titleAt('/attendance/monthly-export')).toBe('Monthly Attendance Export');
    expect(titleAt('/reports/attendance-report')).toBe('Attendance Report');
    expect(titleAt('/audit-log/audit-log')).toBe('Audit Log');
  });

  it('names the home route Dashboard', () => {
    expect(titleAt('/')).toBe('Dashboard');
  });

  it('prefers the deepest matching route, not the section', () => {
    // `/reports/attendance-report` must not fall back to the Reports section name.
    expect(titleAt('/reports/attendance-report')).not.toBe('Reports');
  });

  it('resolves a title for EVERY navigable menu target', () => {
    const missing = navigableTargets()
      .map((t) => t.path)
      .filter((path) => !titleAt(path));
    expect(missing).toEqual([]);
  });

  it('every resolved title is strict English', () => {
    const titles = [...new Set(navigableTargets().map((t) => titleAt(t.path)).filter(Boolean))];
    for (const title of titles) expect(title).toMatch(/^[\x20-\x7E]+$/);
  });
});
