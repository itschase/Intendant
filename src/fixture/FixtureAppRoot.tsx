import { useMemo, useState } from 'react';
import App from '../App';
import { ExampleModerationCase } from './ExampleModerationCase';
import { ExampleTicketQueue } from './ExampleTicketQueue';
import { FixturePreviewAdapter } from './fixture-adapter';
import { FIXTURE_PERSONAS, type FixturePersonaId, type FixtureReviewState } from './fixture-data';
import {
  FixturePreviewBanner,
  FixturePreviewToolbar,
} from './FixturePreviewToolbar';

export function FixtureAppRoot() {
  const [personaId, setPersonaId] = useState<FixturePersonaId>('dual_operator');
  const [reviewState, setReviewState] = useState<FixtureReviewState>('normal');

  const adapter = useMemo(
    () => new FixturePreviewAdapter(personaId, reviewState),
    [personaId, reviewState],
  );

  const handleChangePersona = (nextPersona: FixturePersonaId) => {
    try {
      const nextPath =
        nextPersona === 'signed_out'
          ? '/'
          : nextPersona === 'pending_applicant' || nextPersona === 'denied_applicant' || nextPersona === 'revoked_operator'
            ? '/apply'
            : '/app';
      window.history.replaceState(null, '', nextPath);
    } catch {
      // Ignore
    }
    setPersonaId(nextPersona);
  };

  const handleChangeState = (nextState: FixtureReviewState) => {
    try {
      // Choosing a server-specific simulation is an explicit fixture action, not a production default.
      const targeted = nextState === 'not_installed' || nextState === 'large_roles' || nextState === 'denied' || nextState === 'unavailable';
      const target = FIXTURE_PERSONAS[personaId].allowedGuildIds[0];
      window.history.replaceState(null, '', targeted && target ? '/app/servers/' + target + '/overview' : '/app');
    } catch {
      // Ignore
    }
    setReviewState(nextState);
  };

  return (
    <App
      key={`${personaId}:${reviewState}`}
      adapter={adapter}
      renderNativeAuditAccessory={(props) => <ExampleModerationCase {...props} />}
      renderFixtureWorkspaceTools={(props) => <ExampleTicketQueue key={props.guildId} {...props} />}
      fixtureBanner={<FixturePreviewBanner />}
      fixtureToolbar={
        <FixturePreviewToolbar
          personaId={personaId}
          reviewState={reviewState}
          onChangePersona={handleChangePersona}
          onChangeState={handleChangeState}
        />
      }
    />
  );
}
