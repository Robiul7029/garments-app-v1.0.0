import React from 'react';
import ReactDOM from 'react-dom/client';
import { DataProvider, useData } from '../src/context/DataContext';
import { docStore } from './fb-mock.mjs';

/**
 * QA harness for the REAL data engine in the real tree (`../src`): DataContext and
 * appDataStore exactly as they ship, with only Firebase, auth and the bell feed stubbed.
 *
 * `window.__QA_DATA__` exposes what a screen gets from `useData()`, so the browser test can
 * save, read and wait for the cloud the same way the screens do.
 */
function Probe() {
  const data = useData();
  window.__QA_DATA__ = data;
  return (
    <pre id="state">
      {JSON.stringify({
        cloudReady: data.cloudReady,
        cloudError: data.cloudError,
        orders: data.getData('order-model').length,
        employees: data.getData('employees').length,
        sequence: data.getData('employee-sequence'),
      })}
    </pre>
  );
}

window.__QA_STORE__ = docStore;

ReactDOM.createRoot(document.getElementById('root')).render(
  <DataProvider>
    <Probe />
  </DataProvider>,
);

