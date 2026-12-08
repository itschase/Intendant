import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { LiveWorkerAdapter } from './lib/live-adapter';

const claimRoute = /^\/perks\/(\d{17,20})\/([a-f0-9]{32})$/.exec(window.location.pathname);
const creatorTeamRoute = /^\/creator-team\/(\d{17,20})\/([a-f0-9]{32})$/.exec(window.location.pathname);
const root = createRoot(document.getElementById('root')!);

if (claimRoute) {
  document.title = 'Intendant | Member Perks';
  const [, guildId, perkId] = claimRoute;
  root.render(<main className="p-6" role="status">Opening perk…</main>);
  void import('./components/MemberPerkClaimPage').then(({ MemberPerkClaimPage }) =>
    root.render(<StrictMode><MemberPerkClaimPage guildId={guildId} perkId={perkId} /></StrictMode>),
  () => root.render(<main className="p-6" role="alert">Could not open this perk. Reload to try again.</main>));
} else if (creatorTeamRoute) {
  document.title = 'Intendant | Creator Teams';
  const [, guildId, teamId] = creatorTeamRoute;
  root.render(<main className="p-6" role="status">Opening creator team.</main>);
  void import('./components/CreatorTeamPortal').then(({ CreatorTeamPortal }) =>
    root.render(<StrictMode><CreatorTeamPortal guildId={guildId} teamId={teamId} /></StrictMode>),
  () => root.render(<main className="p-6" role="alert">Could not open the creator team. Reload to try again.</main>));
} else {
  root.render(<StrictMode><App adapter={new LiveWorkerAdapter()} /></StrictMode>);
}
