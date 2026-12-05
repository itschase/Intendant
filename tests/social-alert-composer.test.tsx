// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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


afterEach(cleanup);

it('previews sanitized composer text, selected role names, and the actual historical event in order', () => {
  function Fixture() {
    const [message, setMessage] = useState({ ...socialMessagePreset('youtube'), introText: 'Thanks for watching, ' });
    return <SocialAlertComposer provider="youtube" value={message} onChange={(next) => setMessage({ ...next, introText: next.introText ?? '' })}
      senderName="YouTube" previewRoles={[{ id: 'role-one', name: 'Video alerts' }]}
      previewVariables={{ 'author.name': 'Actual channel', 'event.title': 'Original upload', 'event.url': 'https://www.youtube.com/watch?v=jNQXAC9IVRw' }} />;
  }
  render(<Fixture />);
  const field = screen.getByRole('textbox', { name: /Text above the alert/ }) as HTMLTextAreaElement;
  field.setSelectionRange(21, 21);
  fireEvent.focus(field);
  fireEvent.click(screen.getByRole('button', { name: 'Creator' }));
  expect(field.value).toBe('Thanks for watching, {{author.name}}');
  expect(screen.getByText('Sent event')).toBeTruthy();
  expect(screen.queryByText('Example data')).toBeNull();
  const intro = screen.getByText('Thanks for watching, Actual channel');
  const role = screen.getByLabelText('Preview of selected Discord roles');
  const title = screen.getByText('Original upload');
  expect(intro.compareDocumentPosition(role) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(role.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(role.textContent).toBe('@Video alerts');
});

