import React from 'react';
import ReactDOM from 'react-dom/client';
import QaOrderListPreview from './src/qaOrderListPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaOrderListPreview />
  </React.StrictMode>,
);
