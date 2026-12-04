import { useMemo, useState } from 'react';
import App from '../App';
import { FixturePreviewAdapter } from './fixture-adapter';
import type { FixturePersonaId, FixtureReviewState } from './fixture-data';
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

  return (
    <App
      key={`${personaId}:${reviewState}`}
      adapter={adapter}
      fixtureBanner={<FixturePreviewBanner />}
      fixtureToolbar={
        <FixturePreviewToolbar
          personaId={personaId}
          reviewState={reviewState}
          onChangePersona={setPersonaId}
          onChangeState={setReviewState}
        />
      }
    />
  );
}
