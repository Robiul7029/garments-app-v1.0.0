import React from 'react';
import ReactDOM from 'react-dom/client';
import QaDailyProductionPreview from './src/qaDailyProductionPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaDailyProductionPreview />
  </React.StrictMode>,
);
