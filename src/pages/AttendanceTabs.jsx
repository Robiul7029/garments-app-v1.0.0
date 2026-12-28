import { useMemo, useState } from 'react';
import SmartAttendance from './SmartAttendance';
import LateAttendance from './LateAttendance';
import LeaveAttendance from './LeaveAttendance';
import AttendanceExport from './AttendanceExport';
import AttendanceSummaryDashboard from '../components/AttendanceSummaryDashboard';
import { usePageTitle } from '../components/Header';

/**
 * Attendance — one screen with a horizontal tab bar.
 *
 * The five things an attendance clerk does were five sidebar sub-entries, so switching
 * between "who is late" and "export the month" meant reopening the drawer and expanding the
 * group again. They are now tabs on the page itself, which is the pattern Order Management,
 * Manpower Management and Operator Performance already use.
 *
 * WHY STATE AND NOT THE URL: the router builds one route per sidebar entry from
 * `navigableTargets()`. Keeping five routes alive just to move the tab selection would mean a
 * second list of tabs that could drift from the first. The tab lives in component state, and
 * the sidebar keeps exactly ONE Attendance entry — which is the point of the change. The old
 * deeper paths still resolve (the router still generates them) so a bookmark does not 404;
 * they just land on the same screen.
 *
 * Only the active tab is mounted. Two of these screens (Daily Attendance, Monthly Export)
 * subscribe to Firestore, so mounting all five would open five listeners the user is not
 * looking at.
 */

/**
 * The tab definitions.
 *
 * Each tab names the ONE screen it shows (`render`), and that screen is the same component
 * the old sidebar entry opened — Daily Attendance is SmartAttendance, Late is LateAttendance,
 * and so on. The screens are imported directly rather than routed back through `DataModule`:
 * `DataModule` resolves
 *
 *     item.variant === 'attendance-tabs' || category?.key === 'attendance'
 *
 * to THIS page. A tab whose item still carried the `attendance` category would therefore
 * re-enter AttendanceTabs from inside AttendanceTabs and render until the browser froze —
 * which is exactly the freeze this page had. One layer only: the tabs mount the panel
 * components, never the router's dispatcher.
 *
 * `attendance-report` is deliberately absent: the report lives under Reports (menuConfig.js).
 */
const TABS = [
  {
    key: 'daily-attendance',
    label: 'Daily Attendance',
    icon: '📅',
    render: () => <SmartAttendance />,
  },
  {
    key: 'present-absent',
    label: 'Present / Absent',
    icon: '✅',
    render: () => (
      <div className="module">
        <AttendanceSummaryDashboard />
      </div>
    ),
  },
  {
    key: 'late',
    label: 'Late',
    icon: '⏰',
    render: () => <LateAttendance />,
  },
  {
    key: 'attendance-leave',
    label: 'Leave',
    icon: '🗓️',
    render: () => <LeaveAttendance />,
  },
  {
    key: 'monthly-export',
    label: 'Monthly Attendance Export',
    icon: '📈',
    render: () => <AttendanceExport />,
  },
];

export default function AttendanceTabs({ initialTab = 'daily-attendance' } = {}) {
  const start = TABS.some((t) => t.key === initialTab) ? initialTab : 'daily-attendance';
  const [active, setActive] = useState(start);

  const current = useMemo(() => TABS.find((t) => t.key === active) || TABS[0], [active]);

  // The page name lives in the TOP HEADER, not in the body: one title for the screen, and the
  // body starts straight at the tab bar. Every panel used to draw its own "Smart Attendance"
  // module header, which stacked two headings over the same page.
  usePageTitle('Smart Attendance');

  return (
    <div className="module oi-tabs-module attendance-tabs-module">
      {/* Only the tab bar here — no "Attendance" heading. The tabs stay the first thing in
          the body, so switching between the five screens is one click on the page. */}
      <div className="attendance-tabs-header">
        <AttendanceTabBar tabs={TABS} active={current.key} onChange={setActive} />
      </div>

      <div
        className="oi-tabpanel"
        role="tabpanel"
        id={`att-panel-${current.key}`}
        aria-labelledby={`att-tab-${current.key}`}
      >
        {/* `key` remounts the panel when the tab changes, so each screen starts clean rather
            than inheriting the previous tab's scroll position or open dialog. */}
        <div key={current.key}>{current.render()}</div>
      </div>
    </div>
  );
}

/**
 * The tab bar on its own.
 *
 * Split out so it can be rendered without mounting the data screens: the panels need the
 * app's data context, so a test that wanted to check the tab bar had to drag Firestore in
 * with it. This half is pure markup plus a callback.
 */
export function AttendanceTabBar({ tabs, active, onChange }) {
  return (
    <div className="oi-tabbar" role="tablist" aria-label="Attendance sections">
      {tabs.map((tab, i) => {
        const on = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`att-tab-${tab.key}`}
            aria-selected={on}
            aria-controls={`att-panel-${tab.key}`}
            tabIndex={on ? 0 : -1}
            className={`oi-tab${on ? ' active' : ''}`}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
              event.preventDefault();
              const next = tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
              onChange(next.key);
              document.getElementById(`att-tab-${next.key}`)?.focus();
            }}
          >
            <span aria-hidden="true">{tab.icon}</span> {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export { TABS as ATTENDANCE_TABS };
