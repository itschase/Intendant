// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementEventRehearsal } from '../src/components/AnnouncementEventRehearsal';
import { rehearseAnnouncement } from '../shared/announcement-rehearsal';

afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('runs the real event classifier for automatic announcement scenarios',()=>{
  expect(rehearseAnnouncement('join','screening',true).eligible).toBe(false);
  expect(rehearseAnnouncement('join','screening',false).eligible).toBe(true);
  expect(rehearseAnnouncement('join','passed',true)).toMatchObject({eligible:true,explanation:expect.stringContaining('passed screening')});
  expect(rehearseAnnouncement('leave','normal',false)).toMatchObject({eligible:true,explanation:expect.stringContaining('30 seconds')});
  expect(rehearseAnnouncement('leave','banned',false).eligible).toBe(false);
  expect(rehearseAnnouncement('leave','resumed',false).eligible).toBe(false);
  expect(rehearseAnnouncement('boost','normal',false).eligible).toBe(true);
  expect(rehearseAnnouncement('boost','existing',false).eligible).toBe(false);
  expect(rehearseAnnouncement('ban','resumed',false).eligible).toBe(false);
  expect(rehearseAnnouncement('ban','closed-dm',false)).toMatchObject({eligible:true,dmClosed:true});
});

it('keeps the channel and DM results separate and never fetches or sends',()=>{
  const request=vi.fn();
  vi.stubGlobal('fetch',request);
  const {rerender}=render(<AnnouncementEventRehearsal kind="join" enabled waitForScreening
    status={{dispatchEnabled:true,intakeEnabled:true,gatewayStatus:{ready:true,reason:'ready'}}}
    channelName="welcome" dmEnabled artwork format="components_v2" />);
  fireEvent.click(screen.getByText('Rehearse an event'));
  expect(screen.getByText('Uses this draft and a simulated Discord event. Nothing is sent or saved.')).toBeVisible();
  expect(screen.getByText('Would attempt to post in #welcome.')).toBeVisible();
  expect(screen.getByText('Would attempt a separate DM; Discord may reject it.')).toBeVisible();
  expect(screen.getByText('Components V2 with the generated banner')).toBeVisible();
  rerender(<AnnouncementEventRehearsal kind="join" enabled={false} waitForScreening
    status={{dispatchEnabled:false,intakeEnabled:true}} channelIssue="Choose a channel."
    dmEnabled artwork={false} format="classic" />);
  expect(screen.getByText('This announcement is off in the draft.')).toBeVisible();
  expect(screen.getByText('No DM for this scenario.')).toBeVisible();
  expect(request).not.toHaveBeenCalled();
});
