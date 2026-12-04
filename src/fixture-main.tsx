import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { FixtureAppRoot } from './fixture/FixtureAppRoot';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <FixtureAppRoot />
  </StrictMode>,
);
