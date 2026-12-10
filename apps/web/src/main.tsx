import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@padlab/ui-kit';
import './app.css';
import { App } from './App';
import { registerPwa } from './start/pwa';
import { installAndroidDownloads } from './platform';

registerPwa();
installAndroidDownloads();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
