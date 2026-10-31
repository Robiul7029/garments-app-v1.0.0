import React from 'react';
import ReactDOM from 'react-dom/client';
import QaHourlyPreview from './src/qaHourlyPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaHourlyPreview />
  </React.StrictMode>,
);
