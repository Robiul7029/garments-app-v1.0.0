import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DataContext } from '../../context/DataContext';
import { AuthContext } from '../../context/AuthContext';
import { RoleProvider } from '../../context/RoleContext';
import DailyProductionTabs from '../DailyProductionTabs';
import DailyProductionModule from '../DailyProductionModule';
import DailyProductionEntry from '../../pages/DailyProductionEntry';
import WorkerProductionPage from '../../pages/WorkerProductionPage';
import HourlyTimesheet from '../HourlyTimesheet';

const today = new Date().toISOString().slice(0, 10);
const ORDER = { id: 1, style: 'STY-1001', order_no: 'PO-105', buyer: 'H&M', item: 'Tee', qty: 5000, line_no: 'Line-03', floor: 'Floor-2', shift: 'Morning', supervisor: 'Md Robiul Islam' };
const SHEET = { id: 10, style: 'STY-1001', order_no: 'PO-105', fileName: 's.xlsx', uploadedAt: today, totalSmv: 4.5, operations: [{ operation: 'Collar Attach', machine: 'Overlock', smv: 1.2 }] };
const ROW = { id: 1, date: today, employee: 'Md Robiul Islam', style: 'STY-1001', order_no: 'PO-105', process: 'Collar Attach', workingHours: 8, hours: { 8: 50, 9: 55 }, dailyTarget: 500 };

const data = {
  getData: (key) => ({
    'hourly-timesheet-rows': [ROW],
    'daily-production': [ROW],
    employees: ['Md Robiul Islam', 'Md Sumon'],
    'employee-directory': [{ id: 'e1', employeeId: 'EMP-001', name: 'Md Robiul Islam', status: 'active', designation: 'Supervisor' }],
    'order-model': [ORDER],
    'process-breakdown': [SHEET],
    'process-capacity': [],
  }[key] || []),
  addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { }, setRaw: () => { },
};
const auth = { user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true }, loading: false, authReady: true, usersVersion: 0, getLiveStatus: () => 'approved' };

function mount(node) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <AuthContext.Provider value={auth}>
        <DataContext.Provider value={data}>
          <RoleProvider>{node}</RoleProvider>
        </DataContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('recent components mount without throwing', () => {
  it('Daily Production tab module', () => expect(mount(<DailyProductionTabs />)).toContain('Working Day'));
  it('Daily Production module', () => expect(mount(<DailyProductionModule category={{ icon: '📋', label: 'Sewing' }} item={{ key: 'daily-production', icon: '📋', label: 'Daily Production' }} />)).toContain('Daily Production'));
  it('Daily Production Entry page', () => expect(mount(<DailyProductionEntry category={{ icon: '⏱️', label: 'Hourly' }} item={{ icon: '📝', label: 'Entry' }} />)).toContain('Hourly Production'));
  it('Worker Production page', () => expect(mount(<WorkerProductionPage category={{ icon: '👷', label: 'Manpower' }} item={{ icon: '📝', label: 'Worker Production' }} />)).toContain('Employee'));
  it('Hourly timesheet (all modes)', () => {
    ['hourly', 'daily', 'line', 'qc'].forEach((m) => {
      expect(mount(<HourlyTimesheet defaultOpen defaultMode={m} />).length).toBeGreaterThan(500);
    });
  });
});
