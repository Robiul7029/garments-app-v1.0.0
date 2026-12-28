import React from 'react';
import ReactDOM from 'react-dom/client';
import QaOrderInputPreview from './src/qaOrderInputPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaOrderInputPreview />
  </React.StrictMode>,
);
