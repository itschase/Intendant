import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { reactionEmojiKey } from '../../shared/reaction-role-events';
import { filterRoleChoices } from '@/lib/picker-filters';
import type { AutoRoleOption } from './AutoRolesCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type Rule = { channel_id: string; message_id: string; emoji_key: string; role_id: string };
type Data = { rules: Rule[]; nextCursor: string | null; active: boolean };
type Props = { guildId: string; roles: AutoRoleOption[]; csrfToken: string | null; fixture: boolean };
const ruleKey = (rule: Rule) => JSON.stringify([rule.channel_id, rule.message_id, rule.emoji_key]);
const emojiDisplay = (key: string) => key.slice(key.indexOf(':') + 1);

function messageLink(value: string, guildId: string) {
  const fields = /^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/.exec(value.trim());
  return fields && fields[1] === guildId ? { channelId: fields[2], messageId: fields[3] } : null;
}

export function ReactionRolesCard({ guildId, roles, csrfToken, fixture }: Props) {
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/community/reaction-roles';
  const storage = 'intendant:fixture:reaction-role-rules:' + guildId;
  const [target, setTarget] = useState('');
  const [emoji, setEmoji] = useState('');
  const [roleId, setRoleId] = useState('');
  const [roleQuery, setRoleQuery] = useState('');
  const [cursor, setCursor] = useState('');
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Data>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const location = messageLink(target, guildId);
  const parsed = reactionEmojiKey(emoji);
  const baseline = roles.find(role => role.isEveryone)?.rawPermissions ?? '0';
  const options = roles.filter(role => role.manageability === 'manageable' && !role.hasAdministrator &&
    hasNeutralAutoRolePermissions(role.rawPermissions, baseline) && role.channelOverwrites.length === 0);
  const visibleOptions = filterRoleChoices(options, roleQuery);

  useEffect(() => {
    let current = true;
    const query = cursor ? '?' + new URLSearchParams({ after: cursor }) : '';
    const task = fixture ? Promise.resolve().then((): Data => {
      const all = (JSON.parse(localStorage.getItem(storage) ?? '[]') as Rule[])
        .filter(rule => ruleKey(rule) > cursor).sort((a, b) => ruleKey(a).localeCompare(ruleKey(b)));
      return { rules: all.slice(0, 25), nextCursor: all.length > 25 ? ruleKey(all[24]) : null, active: false };
    }) : fetch(path + query, { credentials: 'same-origin' }).then(async response => {
      if (!response.ok) throw new Error('Could not load Reaction Roles.');
      return response.json() as Promise<Data>;
    });
    void task.then(value => { if (current) setData(value); }, () => { if (current) setError('Could not load Reaction Roles.'); });
    return () => { current = false; };
  }, [cursor, fixture, path, reload, storage]);

  async function save(rule: Rule, forget: boolean) {
    setBusy(true); setNotice(''); setError('');
    try {
      if (fixture) {
        const previous = JSON.parse(localStorage.getItem(storage) ?? '[]') as Rule[];
        const next = previous.filter(item => ruleKey(item) !== ruleKey(rule));
        if (!forget) next.push(rule);
        localStorage.setItem(storage, JSON.stringify(next));
      } else {
        const response = await fetch(path, {
          method: forget ? 'DELETE' : 'PUT', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ channelId: rule.channel_id, messageId: rule.message_id,
            emoji: emojiDisplay(rule.emoji_key), roleId: rule.role_id }),
        });
        if (!response.ok) {
          const detail = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(detail?.error ?? 'Reaction Roles request failed.');
        }
      }
      setCursor(''); setReload(value => value + 1);
      const nextNotice = forget ? 'Setting removed. Existing roles were not changed.' : 'Reaction setting saved. It applies to new reactions only.';
      setNotice(nextNotice);
      toast.success(forget ? 'Reaction setting removed.' : 'Reaction setting saved.');
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Reaction Roles request failed.';
      setError(msg);
      toast.error(msg);
    } finally { setBusy(false); }
  }

  return <Card className="mt-4">
    <CardHeader>
      <CardTitle>Reaction Roles</CardTitle>
      <CardDescription>Give members a role when they react to an existing Intendant message. Removing the reaction never removes a role they already have.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}
        <Button size="sm" variant="outline" onClick={() => { setError(''); setReload(value => value + 1); }}>Reload reaction settings</Button>
      </AlertDescription></Alert>}
      {!data && !error && <p role="status">Loading Reaction Roles…</p>}
      {data && <>
        {!data.active && <p className="text-sm text-muted-foreground">Reaction grants are paused. Settings can still be saved or removed.</p>}
        <label className="grid min-w-0 gap-1 text-sm">Intendant message link
          <Input type="url" value={target} maxLength={140} disabled={busy} placeholder="https://discord.com/channels/…" onChange={e => setTarget(e.target.value)} />
        </label>
        {target && !location && <p className="text-xs text-muted-foreground">Copy a message link from this server.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-sm">Emoji or custom emoji ID
            <Input value={emoji} maxLength={80} disabled={busy} onChange={e => setEmoji(e.target.value)} />
          </label>
          <div className="grid min-w-0 gap-1.5 text-sm">
            {options.length > 5 && (
              <Input type="search" aria-label="Filter grant roles" placeholder="Filter eligible roles..."
                value={roleQuery} onChange={e => setRoleQuery(e.target.value)} className="h-8 text-xs" />
            )}
            <label className="grid min-w-0 gap-1 text-sm">Role to grant
              <select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs" value={roleId} disabled={busy}
                onChange={e => setRoleId(e.target.value)}>
                <option value="">Select a role</option>
                {visibleOptions.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            </label>
          </div>
        </div>
        <Button className="justify-self-start" disabled={busy || !location || !parsed || !options.some(role => role.id === roleId)}
          onClick={() => location && parsed && void save({ channel_id: location.channelId,
            message_id: location.messageId, emoji_key: parsed, role_id: roleId }, false)}>Save reaction setting</Button>
        <p className="text-xs text-muted-foreground">Members use a normal reaction, not a Super Reaction. A pending grant is cancelled if that reaction disappears before verification.</p>
        {data.rules.length ? <ul aria-label="Saved reaction settings" className="grid gap-2 text-sm">
          {data.rules.map(rule => <li key={ruleKey(rule)} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
            <span className="min-w-0 break-words">
              <code>{emojiDisplay(rule.emoji_key)}</code> · {roles.find(role => role.id === rule.role_id)?.name ?? rule.role_id}
              <a className="block text-xs underline" href={'https://discord.com/channels/' + guildId + '/' + rule.channel_id + '/' + rule.message_id}
                target="_blank" rel="noreferrer">Open message {rule.message_id}</a>
            </span>
            <Button size="sm" variant="outline" disabled={busy} aria-label={'Remove reaction setting ' + emojiDisplay(rule.emoji_key) + ' from ' + rule.message_id}
              onClick={() => void save(rule, true)}>Remove setting</Button>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">No reaction settings on this page.</p>}
        {(cursor || data.nextCursor) && <div className="flex flex-wrap gap-2">
          {cursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setData(undefined); setCursor(''); }}>First reaction settings</Button>}
          {data.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setData(undefined); setCursor(data.nextCursor!); }}>Next reaction settings</Button>}
        </div>}
      </>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
    </CardContent>
  </Card>;
}
