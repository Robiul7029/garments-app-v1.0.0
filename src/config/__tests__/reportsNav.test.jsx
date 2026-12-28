import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { menu, navigableTargets } from '../menuConfig';
import Sidebar from '../../components/Sidebar';
import { AuthContext } from '../../context/AuthContext';
import { LIVE_ERP_MODULES } from '../erpMenu';
import { MODULE } from '../erpRoles';

/**
 * Reports in the MAIN sidebar (menuConfig.js).
 *
 * It used to be reachable only from the "ROBIUL GARMENTS ERP" group. The main
 * menu now owns the entry — directly below Inventory & Stock — and opens the same
 * report hub, so the ERP group no longer repeats it.
 */
const reportsCategory = () => menu.find((c) => c.key === 'reports');
const reportsItem = () => reportsCategory().items[0];

describe('Reports in the main sidebar menu', () => {
  it('sits at the top level, directly below Inventory & Stock', () => {
    const keys = menu.map((c) => c.key);
    const at = keys.indexOf('reports');
    expect(at).toBeGreaterThan(-1);
    expect(keys[at - 1]).toBe('inventory');
  });

  it('holds the report hub, the Attendance Report, the daily email report and the Quality Reports', () => {
    expect(reportsCategory().label).toBe('Reports');
    expect(reportsItem().label).toBe('Reports');
    expect(reportsItem().variant).toBe('report-hub');
    // Moved here from the Attendance sub-menu: a report belongs with the reports.
    const attendanceReport = reportsCategory().items.find((i) => i.key === 'attendance-report');
    expect(attendanceReport).toBeTruthy();
    expect(attendanceReport.label).toBe('Attendance Report');
    expect(attendanceReport.variant).toBe('report');
    // The daily emailed report reads every module, so it belongs to no single
    // category: it is its own screen under Reports.
    const dailyReport = reportsCategory().items.find((i) => i.key === 'daily-production-report');
    expect(dailyReport).toBeTruthy();
    expect(dailyReport.label).toBe('Daily Production & Quality Report');
    expect(dailyReport.variant).toBe('daily-report-mailer');
    // Moved here from the Quality Control tab bar: the quality reports are a
    // REPORT, so they sit with the other reports.
    const qualityReports = reportsCategory().items.find((i) => i.key === 'quality-reports');
    expect(qualityReports).toBeTruthy();
    expect(qualityReports.label).toBe('Quality Reports');
    expect(qualityReports.variant).toBe('quality-reports');
  });

  it('no longer offers the Attendance Report under Attendance', () => {
    const attendance = menu.find((c) => c.key === 'attendance');
    expect(attendance.items.some((i) => i.key === 'attendance-report')).toBe(false);
  });

  it('has a route the drawer can navigate to', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).toContain('/reports/report-hub');
    expect(paths).toContain('/reports/attendance-report');
    expect(paths).toContain('/reports/daily-production-report');
    expect(paths).toContain('/reports/quality-reports');
  });

  it('lists every report screen in the drawer once the group is opened', () => {
    // Four items means the drawer draws Reports as a group: the hub, the
    // Attendance Report, the daily email report and the Quality Reports, all
    // under the one section.
    const items = reportsCategory().items.filter((i) => i.key && !i.sidebarHidden);
    expect(items.map((i) => i.label)).toEqual([
      'Reports',
      'Attendance Report',
      'Daily Production & Quality Report',
      'Quality Reports',
    ]);
    expect(new Set(items.map((i) => i.label)).size).toBe(items.length);
  });

  it('renders in the drawer', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/reports/report-hub']}>
        <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
          <Sidebar defaultOpen />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(html).toContain('Reports');
  });

  it('is not repeated under the ROBIUL GARMENTS ERP group', () => {
    const erpReports = LIVE_ERP_MODULES.find((m) => m.key === MODULE.REPORTS);
    expect(erpReports.hideInSidebar).toBe(true);
  });
});
