import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { menu, navigableTargets } from '../../config/menuConfig';
import { ATTENDANCE_TABS } from '../AttendanceTabs';

/**
 * The Attendance module must not be able to lock the browser up.
 *
 * A freeze in the UI is almost always one of three things in source: a hook whose
 * dependency array changes on every render, a state write during render, or a
 * listener that re-subscribes forever. This file guards those three directly on the
 * attendance screens, plus the menu wiring for the unified page.
 *
 * (Rendering the real screens is covered by the browser QA pass and by the
 * component-markup tests; react-dom's server renderer cannot build the deep,
 * provider-heavy tree data screens need, so the guards here read the source.)
 */
const read = (rel) => fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
const tabsPage = read('../AttendanceTabs.jsx');
const reportPage = read('../AttendanceReport.jsx');
const smartPage = read('../SmartAttendance.jsx');
const editAttendance = smartPage.slice(
  smartPage.indexOf('function AttendanceEditModal'),
  smartPage.indexOf('function AttendanceDetailModal')
);
const attendanceDetail = smartPage.slice(
  smartPage.indexOf('function AttendanceDetailModal'),
  smartPage.indexOf('function WorkerCombobox')
);
const latePage = read('../LateAttendance.jsx');
const leavePage = read('../LeaveAttendance.jsx');
const exportPage = read('../AttendanceExport.jsx');
const reportHub = read('../erp/reports/ReportHub.jsx');
const subscriptions = read('../../utils/attendance.js');

const PAGES = {
  'AttendanceTabs.jsx': tabsPage,
  'AttendanceReport.jsx': reportPage,
  'SmartAttendance.jsx': smartPage,
  'LateAttendance.jsx': latePage,
  'LeaveAttendance.jsx': leavePage,
  'AttendanceExport.jsx': exportPage,
  'ReportHub.jsx': reportHub,
};

describe('no state write during render', () => {
  it('no attendance screen calls a setter in its render body', () => {
    for (const [name, src] of Object.entries(PAGES)) {
      // A setter call at column 0-ish inside the component body (not nested in a
      // callback / effect) is the shape that loops. Optional chaining is fine.
      // The render body of a component starts every statement in column 0. A line
      // that sits inside a callback — a listener, an effect, an event handler — is
      // indented, and that is exactly where a state write belongs. A same-line
      // `useState(() => …)` lazy initialiser is not a render-time write either.
      const lines = src.split('\n');
      lines.forEach((line, i) => {
        if (line.startsWith(' ') || line.startsWith('\t')) return;
        expect(line, `${name}:${i + 1} writes state during render: ${line.trim()}`)
          .not.toMatch(/^set[A-Z]\w*\(/);
      });
    }
  });
});

describe('listeners are opened once and always detached', () => {
  it('the report subscribes inside a mount-only effect', () => {
    // `[]` deps: the two Firestore listeners are opened once per mount.
    expect(reportPage).toMatch(/useEffect\(\(\) => \{[\s\S]*?subscribeToWorkers[\s\S]*?\}, \[\]\);/);
  });

  it('the report detaches both listeners on unmount', () => {
    expect(reportPage).toContain('offWorkers();');
    expect(reportPage).toContain('offAttendance();');
    expect(reportPage).toMatch(/active = false;/);
  });

  it('the subscription helpers always hand back a function to detach', () => {
    expect(subscriptions).toContain('return typeof off === \'function\' ? off : () => {};');
    // …and never let a failed subscribe throw out of the render that asked for it.
    expect(subscriptions).toContain('catch (subscribeError)');
  });
});

describe('the unified Attendance page', () => {
  it('lists exactly the five attendance sub-features', () => {
    expect(ATTENDANCE_TABS.map((t) => t.label)).toEqual([
      'Daily Attendance',
      'Present / Absent',
      'Late',
      'Leave',
      'Monthly Attendance Export',
    ]);
  });

  it('puts the tab bar first in the page body, with no repeated heading', () => {
    // The page name lives in the TOP HEADER; the body carries the tab bar and nothing else
    // above it. No `<h2>` title block, which is what used to duplicate the header.
    expect(tabsPage).not.toMatch(/<h2[^>]*>.*Attendance/i);
    expect(tabsPage).not.toContain('module-header');
    expect(tabsPage).toContain('usePageTitle(\'Smart Attendance\')');
    const header = tabsPage.slice(tabsPage.indexOf('className="attendance-tabs-header"'));
    expect(header.slice(0, 400)).toContain('AttendanceTabBar');
  });

  it('does not include the report — that has its own Reports entry', () => {
    expect(ATTENDANCE_TABS.some((t) => /report/i.test(t.label))).toBe(false);
  });

  it('every label is strict English', () => {
    for (const tab of ATTENDANCE_TABS) expect(tab.label).toMatch(/^[\x20-\x7E]+$/);
  });

  it('mounts each panel DIRECTLY — never back through DataModule', () => {
    // DataModule sends any item with the attendance category (and the `attendance-tabs`
    // variant) to THIS page. A tab routed through it re-entered AttendanceTabs from
    // inside AttendanceTabs and rendered until the browser froze. Keep the panels one
    // layer down, mounting the concrete screens.
    expect(tabsPage).not.toContain("from '../components/DataModule'");
    expect(tabsPage).not.toMatch(/<DataModule\b/);
    expect(tabsPage).not.toMatch(/category:\s*\{\s*key:\s*'attendance'/);
    for (const tab of ATTENDANCE_TABS) {
      expect(typeof tab.render, `${tab.label} must render a concrete screen`).toBe('function');
      expect(tab.item, `${tab.label} must not carry a menu item`).toBeUndefined();
    }
  });
});

describe('the Edit Attendance slot table', () => {
  it('renders the date once across a grouped set of slot rows', () => {
    expect(editAttendance).toContain('rowSpan={group.rows.length}');
    expect(editAttendance).toContain('group.rows.map((row, rowIndex)');
    expect(editAttendance).not.toContain('<td>{record.date}</td>');
  });

  it('keeps per-slot hours and row actions connected to slot-specific writes', () => {
    expect(editAttendance).toContain('<th>Hours (hrs)</th>');
    expect(editAttendance).toContain('<td>{hours.toFixed(2)} hrs</td>');
    expect(editAttendance).toContain('updateAttendanceSlot(row.record.id, row.slotIndex, draft)');
    expect(editAttendance).toContain('deleteAttendanceSlot(row.record.id, row.slotIndex)');
    expect(editAttendance).toContain('attendance-edit-actions');
  });
});

describe('the Single Day date-group border', () => {
  it('marks only the first and last department rows as the group edges', () => {
    expect(attendanceDetail).toContain('<table className="attendance-date-groups-table">');
    expect(attendanceDetail).toContain("isFirstSlot ? ' attendance-date-group-start' : ''");
    expect(attendanceDetail).toContain("isLastSlot ? ' attendance-date-group-end' : ''");
    expect(attendanceDetail).toContain('attendance-date-group-date" rowSpan={dailySlotRows.length}');
    expect(attendanceDetail).toContain('<td colSpan="5">Daily total hours</td>');
  });
});

describe('routing into the attendance module', () => {
  const attendance = menu.find((c) => c.key === 'attendance');
  const visible = attendance.items.filter((i) => !i.sidebarHidden);

  it('the drawer shows ONE Attendance entry, opening the tabbed page', () => {
    expect(visible).toHaveLength(1);
    expect(visible[0].variant).toBe('attendance-tabs');
  });

  it('the five old sub-paths still resolve to the same page', () => {
    const paths = navigableTargets().map((t) => t.path);
    for (const key of ['daily-attendance', 'present-absent', 'late', 'attendance-leave', 'monthly-export']) {
      expect(paths).toContain(`/attendance/${key}`);
    }
  });

  it('the Attendance Report sits under Reports, nowhere under Attendance', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).toContain('/reports/attendance-report');
    expect(paths).not.toContain('/attendance/attendance-report');
    expect(attendance.items.some((i) => i.key === 'attendance-report')).toBe(false);
  });

  it('the Reports entry is not gated behind the ERP data feed', () => {
    // The hub must render its attendance panel even if the ERP sources never
    // settle, so it cannot be the only branch that waits on `useErpSources`.
    expect(reportHub).toContain("if (initialReport === ATTENDANCE_KEY) return <AttendanceReport />;");
  });
});
