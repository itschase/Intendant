import type { CreatorHubRefreshState, CreatorHubSourceHealth } from '../../shared/creator-hub';
import type { SocialAlertRuleRecord, SocialWorkspaceResponse } from '../../shared/types';
import type { CreatorSourceEntry } from './creator-sources';

type State = 'observed' | 'attention' | 'waiting' | 'manual';
export type SourceEvidence = { state: State; label: string; checkedAt?: string; succeededAt?: string; deliveredAt?: string };
const sourceStates: Record<CreatorHubSourceHealth['status'], Pick<SourceEvidence, 'state' | 'label'>> = {
  current: { state: 'observed', label: 'Last feed check succeeded' },
  unavailable: { state: 'attention', label: 'Last feed check failed' },
  not_connected: { state: 'attention', label: 'Feed connection needed' },
  deferred: { state: 'waiting', label: 'Feed check deferred' },
};

export function observedTime(value: string | null | undefined, now: number): string | undefined {
  const clean = value?.replace(/ \(simulated\)$/, '');
  if (!clean) return undefined;
  const at = Date.parse(clean);
  return Number.isFinite(at) && at <= now ? new Date(at).toISOString() : undefined;
}

export function creatorHubEvidence(entry: CreatorSourceEntry, refresh: CreatorHubRefreshState | null | undefined, now: number): SourceEvidence | null {
  if (!entry.hubMode) return null;
  if (entry.hubMode !== 'feed') return { state: 'manual', label: entry.hubMode === 'profile link' ? 'Profile link only' : 'Curated posts' };
  const source = refresh?.sources?.find(row => row.sourceUrl === entry.profileUrl);
  const checkedAt = observedTime(source?.lastCheckedAt, now);
  const succeededAt = observedTime(source?.lastSuccessAt, now);
  const times = { checkedAt, succeededAt };
  if (!refresh) return { state: 'waiting', label: 'No saved feed check' };
  if (!refresh.enabled) return { ...times, state: 'manual', label: 'Automatic refresh off' };
  if (!source || !Object.hasOwn(sourceStates, source.status)) return { ...times, state: 'waiting', label: 'No profile-specific feed check' };
  if (source.status === 'current' && !(checkedAt && succeededAt))
    return { ...times, state: 'waiting', label: 'Feed check time unverified' };
  return { ...times, ...sourceStates[source.status] };
}

export function creatorAlertEvidence(rule: SocialAlertRuleRecord, workspace: SocialWorkspaceResponse, now: number): SourceEvidence {
  const times = { checkedAt: observedTime(rule.source.lastCheckedAt, now),
    succeededAt: observedTime(rule.lastReceivedAt, now), deliveredAt: observedTime(rule.lastDeliveredAt, now) };
  const result = (state: State, label: string) => ({ ...times, state, label });
  if (!rule.enabled) return result('manual', 'Alert paused');
  const capability = workspace.capabilities.find(row => row.provider === rule.provider);
  if (!capability) return result('waiting', 'Provider readiness unavailable');
  if (!capability.ready) return result('attention', 'Alert provider setup needed');
  if (rule.source.subscriptionStatus === 'setup_required' || rule.source.subscriptionStatus === 'revoked' ||
    rule.source.subscriptionStatus === 'disconnected') return result('attention', 'Alert source connection needed');
  if (rule.source.subscriptionStatus === 'degraded' || rule.source.subscriptionStatus === 'rate_limited')
    return result('attention', rule.source.subscriptionStatus === 'rate_limited' ? 'Provider rate limited the source' : 'Provider reported a source problem');
  const expiry = rule.source.leaseExpiresAt ? Date.parse(rule.source.leaseExpiresAt) : NaN;
  if (Number.isFinite(expiry) && expiry <= now) return result('attention', 'Saved source lease expired');
  if (rule.lastError) return result('attention', 'Last saved alert attempt reported a problem');
  if (rule.source.lastError) return result('attention', 'Last saved source check reported a problem');
  if (workspace.channelsStatus !== 'available') return result('waiting', 'Destination check unavailable');
  const channel = workspace.availableChannels.find(row => row.id === (rule.threadId ?? rule.channelId) &&
    (rule.threadId ? row.isThread && row.parentId === rule.channelId : !row.isThread));
  // Threads are fetched separately inside the alert editor. Absent from this snapshot is not proof of denial.
  if (!channel) return result('waiting', 'Destination not in this check');
  if (!channel.botCanSend || !channel.botCanEmbed) return result('attention', 'Destination permissions need review');
  if (rule.source.subscriptionStatus !== 'active') return result('waiting', 'Waiting for source activation');
  if (!times.deliveredAt) return result('waiting', 'No saved delivery receipt');
  return result('observed', 'Last delivery recorded');
}
