import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles/globals.css';
import { ReportApp } from '@/ui/report/ReportApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ReportApp />
  </React.StrictMode>,
);
