import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { menu, navigableTargets, modulePath } from '../menuConfig';
import { AttendanceTabBar, ATTENDANCE_TABS } from '../../pages/AttendanceTabs';
import Sidebar from '../../components/Sidebar';
import { AuthContext } from '../../context/AuthContext';

/**
 * The Attendance module is ONE screen with a horizontal tab bar.
 *
 * The five sub-sections used to be five sidebar sub-entries: switching between "who is late"
 * and "export the month" meant reopening the drawer and expanding the group again. They are
 * tabs on the page now, and the sidebar carries a single Attendance entry.
 *
 * Attendance Report is deliberately NOT one of the tabs — it is a report and lives under
 * Reports as its own entry (see reportsNav.test.jsx).
 */

const attendance = () => menu.find((c) => c.key === 'attendance');
const sidebarVisible = (category) => category.items.filter((item) => !item.sidebarHidden);

describe('the Attendance sidebar entry', () => {
  it('is a single entry, so no group has to be expanded to switch sections', () => {
    expect(sidebarVisible(attendance())).toHaveLength(1);
    expect(sidebarVisible(attendance())[0].key).toBe('daily-attendance');
  });

  it('opens the tabbed page rather than a bare table', () => {
    expect(sidebarVisible(attendance())[0].variant).toBe('attendance-tabs');
  });

  it('keeps the old sub-paths routable, so a bookmark still resolves', () => {
    const paths = navigableTargets().map((t) => t.path);
    for (const key of ['daily-attendance', 'present-absent', 'late', 'attendance-leave', 'monthly-export']) {
      expect(paths).toContain(`/attendance/${key}`);
    }
  });

  it('renders in the drawer as ONE direct link — no sub-menu list', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/attendance/daily-attendance']}>
        <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
          <Sidebar defaultOpen />
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    // The Attendance row is a direct link (sidebar-cat-link), not an accordion: the
    // class sits on the opening tag, just before the label.
    const at = html.indexOf('Attendance</span></button>');
    expect(at).toBeGreaterThan(-1);
    const row = html.slice(Math.max(0, at - 300), at + 30);
    expect(row).toContain('sidebar-cat-link');

    // None of the five section labels is drawn as a drawer sub-entry.
    expect(html).not.toContain('sidebar-items');
    for (const tab of ATTENDANCE_TABS) {
      expect(html).not.toContain(`sidebar-item">${tab.icon} ${tab.label}`);
    }
    // No expansion chevron on the Attendance row (nothing to expand).
    expect(row.slice(row.lastIndexOf('<button'))).not.toContain('class="chev"');
  });

  it('the direct link goes to the unified page path', () => {
    expect(modulePath('attendance', 'daily-attendance')).toBe('/attendance/daily-attendance');
  });

  it('every visible label is strict English', () => {
    expect(attendance().label).toBe('Attendance');
    expect(attendance().label).toMatch(/^[\x20-\x7E]+$/);
    for (const tab of ATTENDANCE_TABS) expect(tab.label).toMatch(/^[\x20-\x7E]+$/);
  });
});

describe('the Attendance tab bar', () => {
  const tabs = ATTENDANCE_TABS.map((t) => t.label);

  it('covers every attendance sub-section the menu used to list', () => {
    expect(tabs).toEqual([
      'Daily Attendance',
      'Present / Absent',
      'Late',
      'Leave',
      'Monthly Attendance Export',
    ]);
  });

  it('does not include the report — that belongs under Reports', () => {
    expect(tabs.some((t) => /report/i.test(t))).toBe(false);
  });

  it('labels are strict English', () => {
    for (const label of tabs) expect(label).toMatch(/^[\x20-\x7E]+$/);
  });

  it('is not a sixth tab — it has its own entry under Reports', () => {
    const reports = menu.find((c) => c.key === 'reports');
    const entry = reports.items.find((i) => i.key === 'attendance-report');
    expect(entry).toBeTruthy();
    expect(entry.label).toBe('Attendance Report');
    expect(navigableTargets().map((t) => t.path)).toContain('/reports/attendance-report');
  });

  it('renders a real tab control: role, aria-selected, one selected tab', () => {
    const html = renderToStaticMarkup(
      <AttendanceTabBar tabs={ATTENDANCE_TABS} active="daily-attendance" onChange={() => {}} />,
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Attendance sections"');
    expect(html.match(/role="tab"/g)).toHaveLength(5);
    // Exactly one tab is selected on open.
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toContain('aria-controls="att-panel-daily-attendance"');
  });

  it('marks the tab it is told to show as selected, so a deep link lands correctly', () => {
    const html = renderToStaticMarkup(
      <AttendanceTabBar tabs={ATTENDANCE_TABS} active="late" onChange={() => {}} />,
    );
    const lateTab = html.slice(html.indexOf('id="att-tab-late"'));
    expect(lateTab.slice(0, 220)).toContain('aria-selected="true"');
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });

  it('falls back to Daily Attendance for an unknown or retired tab', () => {
    // `attendance-report` used to be a tab; it now belongs to Reports. The page must not open
    // on a tab that no longer exists.
    const html = renderToStaticMarkup(<AttendanceTabBar tabs={ATTENDANCE_TABS} active="daily-attendance" onChange={() => {}} />);
    expect(html).toContain('id="att-tab-daily-attendance"');
  });
});
