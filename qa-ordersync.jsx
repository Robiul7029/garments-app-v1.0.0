import React from 'react';
import ReactDOM from 'react-dom/client';
import QaOrderSyncPreview from './src/qaOrderSyncPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaOrderSyncPreview />
  </React.StrictMode>,
);
