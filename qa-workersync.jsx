import React from 'react';
import ReactDOM from 'react-dom/client';
import QaWorkerSyncPreview from './src/qaWorkerSyncPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaWorkerSyncPreview />
  </React.StrictMode>,
);
