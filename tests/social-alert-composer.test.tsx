// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { YouTubeUploadList } from '../shared/types';
import { socialMessagePreset } from '../shared/social-alert-message';
import { SocialAlertComposer } from '../src/components/SocialAlertComposer';

const video = {
  id: 'jNQXAC9IVRw', authorName: 'Actual Channel', title: 'Actual latest upload',
  url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  thumbnailUrl: 'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg',
  publishedAt: '2026-12-04T11:54:00.000Z',
};
const list: YouTubeUploadList = { videos: [video], channelId: 'c', channelName: 'alerts', roleCount: 0 };

describe('Social Alert Composer', () => {
  it('loads the public upload only once and previews the real fields, thumbnail, and safe Markdown', async () => {
    const load = vi.fn().mockResolvedValue(list);
    function Editor() {
      const [draft, setDraft] = useState(socialMessagePreset('youtube'));
      return <SocialAlertComposer provider="youtube" ruleId="rule" sourceHandle="@ActualChannel"
        value={draft} onChange={setDraft} onLoadUploads={load} />;
    }
    render(<StrictMode><Editor /></StrictMode>);
    const preview = screen.getByTestId('discord-message-preview');
    expect(await within(preview).findByRole('heading', { name: 'New video from Actual Channel' })).toBeInTheDocument();
    expect(within(preview).getByRole('img', { name: 'YouTube thumbnail: Actual latest upload' })).toHaveAttribute('src', video.thumbnailUrl);
    const body = screen.getByRole('textbox', { name: 'Message text' });
    fireEvent.change(body, { target: { value: '**{{event.title}}** {{source.handle}} {{event.summary}} {{event.type}} {{event.category}} <script>text</script>' } });
    expect(within(preview).getByText('Actual latest upload').tagName).toBe('STRONG');
    expect(preview).toHaveTextContent('@ActualChannel Upload by Actual Channel upload YouTube Upload <script>text</script>');
    expect(preview.querySelector('script')).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('labels the fallback as an example for unsaved rules without looking up a channel', () => {
    const load = vi.fn().mockResolvedValue(list);
    render(<SocialAlertComposer provider="youtube" value={socialMessagePreset('youtube')} onChange={() => {}} onLoadUploads={load} />);
    expect(screen.getByText('Example data')).toBeInTheDocument();
    expect(load).not.toHaveBeenCalled();
  });
});

