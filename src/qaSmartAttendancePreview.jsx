import React, { useEffect } from 'react';
import { AuthContext } from './context/AuthContext';
import SmartAttendance from './pages/SmartAttendance';
import * as attendance from './utils/attendance';

// QA-only: an approved admin session, so the entry form renders instead of the
// "Manager access required" panel. `useRole` reads the session through this.
const QA_AUTH = {
  user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true, name: 'QA Admin' },
  loading: false,
  authReady: true,
  usersVersion: 0,
  getLiveStatus: () => 'approved',
  logout: () => { },
};

// QA-only fixture data: one worker with a partly-filled month, so the Monthly View,
// Export Excel and Print buttons all have real rows to work with.
const TODAY = new Date();
const THIS_MONTH = `${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}`;
const WORKER = { id: 'w1', workerId: 'W-001', employeeId: 'EMP-001', name: 'Salma Khatun', department: 'Sewing', active: true };

const RECORDS = Array.from({ length: 12 }, (_, i) => {
  const day = String(i + 1).padStart(2, '0');
  const status = i % 5 === 4 ? 'Absent' : i % 3 === 2 ? 'Late' : 'Present';
  return {
    id: `r${i}`,
    workerId: WORKER.workerId,
    userName: WORKER.name,
    date: `${THIS_MONTH}-${day}`,
    department: 'Sewing',
    inTime: status === 'Absent' ? '' : i % 3 === 2 ? '08:45' : '08:00',
    outTime: status === 'Absent' ? '' : '18:30',
    status,
    lateMinutes: i % 3 === 2 ? 45 : 0,
  };
});

export default function QaSmartAttendancePreview() {
  return (
    <AuthContext.Provider value={QA_AUTH}>
      <div className="app-content" style={{ padding: 20, background: '#0b0f14', minHeight: '100vh' }}>
        <SmartAttendance />
      </div>
    </AuthContext.Provider>
  );
}
