import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles/globals.css';
import { BlockApp } from '@/ui/block/BlockApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BlockApp />
  </React.StrictMode>,
);
