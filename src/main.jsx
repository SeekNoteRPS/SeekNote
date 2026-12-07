import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { applyDocumentMeta } from './i18n/index.js';
import { detectDevice } from './lib/deviceInfo.js';

// Global CSS (tokens, base, controls) is linked from index.html so it always precedes component CSS.
applyDocumentMeta();
// iOS Safari only applies :active (press feedback) when a touch listener exists.
document.addEventListener('touchstart', () => { }, { passive: true });

// Hardware probe first (bounded at 50 ms): WebGPU + shader-f16 routes auto mode to FP16.
detectDevice().finally(() => {
  createRoot(document.getElementById('app')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
