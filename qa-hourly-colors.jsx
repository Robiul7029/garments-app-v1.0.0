import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthContext } from './src/context/AuthContext';
import { DataContext } from './src/context/DataContext';
import HourlyTimesheet from './src/components/HourlyTimesheet';
import './src/index.css';

// QA-ONLY preview: the unified entry form opened in QC Product Check mode, with an
// approved admin session and two order colours, so the Color multi-select and its
// per-colour entry boxes can be looked at in a browser.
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
  color: 'Navy, White', wash_type: 'Wash',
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
              check_type: '',
              qc_colors: ['Navy', 'White'],
              qc_color_data: {
                Navy: { alter_pcs: 12, defect_pcs: 3, rework_pcs: 5 },
                White: { alter_pcs: 4, defect_pcs: 1, rework_pcs: 0 },
              },
            }}
          />
        </div>
      </DataContext.Provider>
    </AuthContext.Provider>
  </React.StrictMode>,
);
