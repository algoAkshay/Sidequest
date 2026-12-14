import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles/globals.css';
import { OptionsApp } from '@/ui/options/OptionsApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OptionsApp />
  </React.StrictMode>,
);
