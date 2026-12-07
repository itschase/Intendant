import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { LiveWorkerAdapter } from './lib/live-adapter';

const liveAdapter = new LiveWorkerAdapter();
const MemberPerkClaimPage = lazy(() => import('./components/MemberPerkClaimPage').then(module => ({ default: module.MemberPerkClaimPage })));
const claimRoute = /^\/perks\/(\d{17,20})\/([a-f0-9]{32})$/.exec(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {claimRoute ? <Suspense fallback={<main className="p-6" role="status">Opening perk…</main>}>
      <MemberPerkClaimPage guildId={claimRoute[1]} perkId={claimRoute[2]} />
    </Suspense> : <App adapter={liveAdapter} />}
  </StrictMode>,
);
