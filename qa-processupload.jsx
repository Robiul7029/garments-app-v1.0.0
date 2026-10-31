import React from 'react';
import ReactDOM from 'react-dom/client';
import QaProcessUploadPreview from './src/qaProcessUploadPreview';
import './src/index.css';

ReactDOM.createRoot(document.getElementById('qa-root')).render(
  <React.StrictMode>
    <QaProcessUploadPreview />
  </React.StrictMode>,
);
