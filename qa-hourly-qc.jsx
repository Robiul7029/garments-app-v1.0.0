import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthContext } from './src/context/AuthContext';
import { DataContext } from './src/context/DataContext';
import HourlyTimesheet from './src/components/HourlyTimesheet';
import './src/index.css';

// QA-ONLY preview: the QC Product Check form with several colours ticked, so the
// colour-wise card layout (vertical stack) and the "+N more" chip popup can be
// looked at in a browser.
const QA_AUTH = {
  user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true, name: 'QA Admin' },
  loading: false,
  authReady: true,
  usersVersion: 0,
  getLiveStatus: () => 'approved',
  logout: () => { },
};
const ORDER = {
  id: 1, buyer: 'H&M', style: 'STY-1001', order_no: '35408', qty: 5000,
  color: 'Navy, White, Black, Sky Blue, Olive Green', wash_type: 'Wash',
};
const DATA = {
  getData: (key) => ({
    'hourly-timesheet-rows': [],
    employees: [],
    'order-model': [ORDER],
    'process-breakdown': [],
    'process-capacity': [],
    'employee-directory': [
      { id: 'e3', employeeId: 'EMP-003', name: 'Md Azraf Ali', designation: 'QC Inspector', status: 'active', line_no: 'Line-03' },
    ],
    'manpower-deployment': [],
  }[key] || []),
  addEntry: () => { }, updateEntry: () => { }, deleteEntry: () => { }, setRaw: () => { },
};

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <AuthContext.Provider value={QA_AUTH}>
      <DataContext.Provider value={DATA}>
        <div className="app-content" style={{ padding: 20, background: '#0b0f14', minHeight: '100vh' }}>
          <HourlyTimesheet
            defaultOpen
            defaultMode="qc"
            defaultEntry={{
              order_no: '35408',
              check_type: 'Table Body Check',
              qc_colors: ['Navy', 'White', 'Black', 'Sky Blue', 'Olive Green'],
              qc_color_data: {
                Navy: { check_qty: 500, alter_pcs: 15, defect_pcs: 9, rework_pcs: 5 },
                White: { check_qty: 420, alter_pcs: 8, defect_pcs: 3, rework_pcs: 2 },
                Black: { check_qty: 300, alter_pcs: 12, defect_pcs: 6, rework_pcs: 1 },
              },
            }}
          />
        </div>
      </DataContext.Provider>
    </AuthContext.Provider>
  </React.StrictMode>,
);
