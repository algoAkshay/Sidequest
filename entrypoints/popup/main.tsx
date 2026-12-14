import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles/globals.css';
import { PopupApp } from '@/ui/popup/PopupApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PopupApp />
  </React.StrictMode>,
);
