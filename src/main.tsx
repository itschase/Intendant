import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { LiveWorkerAdapter } from './lib/live-adapter';

const liveAdapter = new LiveWorkerAdapter();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App adapter={liveAdapter} />
  </StrictMode>,
);
