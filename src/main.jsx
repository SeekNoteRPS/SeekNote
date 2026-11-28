import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { applyDocumentMeta } from './i18n/index.js';

// Global CSS (tokens, base, controls) is linked from index.html so it always precedes component CSS.
applyDocumentMeta();
// iOS Safari only applies :active (press feedback) when a touch listener exists.
document.addEventListener('touchstart', () => { }, { passive: true });

createRoot(document.getElementById('app')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import './styles/document-feedback.css';
