import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/ui/styles/globals.css';
import { PromptApp } from '@/ui/prompt/PromptApp';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PromptApp />
  </React.StrictMode>,
);
