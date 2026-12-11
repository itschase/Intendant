import { buildRolePanelMessage, parseRolePanelSettings, rolePanelOptionPrerequisites, type RolePanelSettings } from '../../shared/role-panels';
import { StatusBadge, type StatusTone } from './StatusBadge';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

type Choice = { id: string; name: string };
type Inventory = { channels: Choice[]; roles: Choice[]; prerequisites: Choice[]; canReadAuditLog: boolean };
type Status = 'ready' | 'change' | 'unknown' | 'publish';
type Check = { title: string; status: Status; detail: string };
type Props = {
  draft: RolePanelSettings;
  inventory?: Inventory | null;
  saved: boolean;
  message: 'new' | 'update' | 'enable';
  editable: boolean;
  busy: boolean;
  fixture: boolean;
  onPublish: () => void;
};

const statusLabel: Record<Status, { label: string; tone: StatusTone }> = {
  ready: { label: 'Ready', tone: 'success' },
  change: { label: 'Needs attention', tone: 'warning' },
  unknown: { label: 'Not verified', tone: 'unknown' },
  publish: { label: 'Checked on publish', tone: 'unknown' },
};

function publicationChecks({ draft, inventory, saved, message, editable }: Props): Check[] {
  const settings = parseRolePanelSettings({ ...draft, channelId: draft.channelId || '100000000000000000' });
  const channel = inventory?.channels.find(entry => entry.id === draft.channelId);
  const availableRoles = new Set(inventory?.roles.map(role => role.id));
  const unavailable = draft.options.filter(entry => entry.roleId && !availableRoles.has(entry.roleId));
  const prerequisite = inventory?.prerequisites.find(entry => entry.id === draft.prerequisiteRoleId);
  const optionGates = rolePanelOptionPrerequisites(draft);
  const gateNames = optionGates.map(id => inventory?.prerequisites.find(role => role.id === id)?.name);
  const roleIssues = unavailable.map(entry => entry.label.trim() || 'Role ' + (draft.options.indexOf(entry) + 1)).join(', ');
  return [
    { title: 'Panel settings', status: settings ? 'ready' : 'change', detail: settings
      ? 'Title, layout and option labels are valid.'
      : 'Set a title, choose distinct roles and add a label for every option. Buttons allow five options; dropdowns allow ten.' },
    { title: 'Destination', status: !draft.channelId ? 'change' : !inventory ? 'unknown' : channel ? 'ready' : 'change',
      detail: !draft.channelId ? 'Choose a Discord channel in Channel.'
        : !inventory ? 'Intendant could not verify this channel. Reload the workspace to refresh the Discord inventory.'
          : channel ? '#' + channel.name + ' was in the eligible channel list when loaded.'
            : message === 'new' ? 'Choose another channel, or check that Intendant can send messages and embeds in the selected channel.'
              : 'Restore Intendant’s ability to send messages and embeds in the original channel, or start a new panel in another channel.' },
    { title: 'Assignable roles', status: !inventory ? 'unknown' : unavailable.length || !settings ? 'change' : 'ready',
      detail: !inventory ? 'Intendant could not verify role availability. Reload the workspace to refresh the Discord inventory.'
        : unavailable.length ? 'Unavailable options: ' + roleIssues + '. Use ' + (draft.purpose ? 'Subscription topics' : 'Role options') +
          ' to choose ordinary roles below Intendant without elevated permissions or channel overrides.'
          : settings ? 'All options were in the assignable role list when loaded.' : 'Complete the role options first.' },
    { title: 'Required role', status: !draft.prerequisiteRoleId ? 'ready' : !inventory ? 'unknown' : prerequisite ? 'ready' : 'change',
      detail: !draft.prerequisiteRoleId ? 'No required role.'
        : !inventory ? 'The required role has not been verified.'
          : prerequisite ? prerequisite.name + ' was found in the server inventory.'
            : 'Choose a role from Required role or set it to None.' },
    ...(optionGates.length ? [{ title: 'Choice requirements', status: !inventory ? 'unknown' as const
      : gateNames.some(name => !name) ? 'change' as const : 'ready' as const,
      detail: !inventory ? 'Choice requirements have not been verified.' : gateNames.some(name => !name)
        ? 'Replace any required role that is no longer in this server.' : gateNames.join(', ') }] : []),
    { title: 'Audit log permission', status: !inventory ? 'unknown' : inventory.canReadAuditLog ? 'ready' : 'change',
      detail: !inventory ? 'View Audit Log has not been verified.'
        : inventory.canReadAuditLog ? 'Intendant had View Audit Log when the inventory was loaded.'
          : 'Give Intendant View Audit Log in Discord, then reload the workspace.' },
    ...(!saved ? [{ title: 'Saved draft', status: 'change' as const, detail: 'Use Save draft before posting.' }] : []),
    ...(!editable ? [{ title: 'Workspace access', status: 'unknown' as const, detail: 'Sign in again before posting.' }] : []),
    { title: 'Live checks', status: 'publish', detail: message === 'new'
      ? 'Intendant verifies Discord interaction setup and current permissions before posting.'
      : 'Intendant verifies Discord interaction setup, current permissions and the original message before updating it.' },
  ];
}

export function RolePanelPublicationReview(props: Props) {
  const { draft, message, busy, saved, fixture, onPublish } = props;
  const checks = publicationChecks(props);
  const valid = checks.every(check => check.status === 'ready' || check.status === 'publish');
  const settings = parseRolePanelSettings({ ...draft, channelId: draft.channelId || '100000000000000000' });
  const rendered = settings && buildRolePanelMessage(settings, 'review', 'local');
  const action = fixture ? 'Apply in fixture' : message === 'update' ? 'Confirm update' : message === 'enable' ? 'Confirm enable' : 'Post to Discord';
  return <AlertDialog>
    <AlertDialogTrigger asChild><Button variant={saved ? "default" : "outline"} disabled={busy}>Review publication</Button></AlertDialogTrigger>
    <AlertDialogContent className="max-h-[min(85dvh,48rem)] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
      <AlertDialogHeader>
        <AlertDialogTitle className="text-balance">Review role panel</AlertDialogTitle>
        <AlertDialogDescription className="text-pretty">
          {fixture ? 'This preview uses fixture permissions and never posts to Discord.' : 'Review the draft and the last loaded Discord inventory. Nothing is posted until you confirm.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {rendered && <section aria-label="Draft message" className="min-w-0 space-y-2 rounded-md border bg-muted/30 p-3 text-sm">
        <p className="break-words font-medium">{rendered.embeds[0].title}</p>
        {rendered.embeds[0].description && <p className="max-h-36 overflow-y-auto whitespace-pre-wrap break-words">{rendered.embeds[0].description}</p>}
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{draft.layout === 'select' ? 'Dropdown choices' : 'Buttons'}</p>
          <ul className="flex flex-wrap gap-2" aria-label="Draft option labels">
            {rendered.components[0].components.flatMap(control => 'options' in control
              ? control.options.map(option => option.label) : [control.label])
              .map((label, i) => <li key={i} className="max-w-full break-words rounded-md border px-2 py-1">{label}</li>)}
          </ul>
        </div>
      </section>}
      <ul aria-label="Publication checks" className="divide-y">
        {checks.map(check => <li key={check.title} className="space-y-1 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">{check.title}</p>
            <StatusBadge {...statusLabel[check.status]} />
          </div>
          <p className="break-words text-pretty text-xs text-muted-foreground">{check.detail}</p>
        </li>)}
      </ul>
      <AlertDialogFooter>
        <AlertDialogCancel>Back to settings</AlertDialogCancel>
        <AlertDialogAction disabled={!valid || busy} onClick={() => { if (valid && !busy) onPublish(); }}>{action}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
