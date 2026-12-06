import { normalizeReactionRoleDispatch, type ReactionRoleEvent } from './reaction-role-events';
import { normalizeCommunityDispatch, type CommunityEvent } from './community-events';

export interface GatewayCheckpoint {
  sessionId: string;
  sequence: number;
  resumeUrl: string;
}

// The transport calls this serially, persists each returned checkpoint, and resumes
// from the last committed checkpoint when delivery throws.
export async function consumeGatewayDispatch(
  frame: unknown,
  checkpoint: GatewayCheckpoint | null,
  deliver: (event: CommunityEvent) => Promise<void>,
  observedAt = Date.now(),
  deliverReaction?: (event: ReactionRoleEvent) => Promise<void>,
): Promise<GatewayCheckpoint | null> {
  if (!frame || typeof frame !== 'object') return checkpoint;
  const packet = frame as { op?: unknown; s?: unknown; t?: unknown; d?: Record<string, unknown> };
  const sequence = packet.s;
  if (packet.op !== 0 || typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 0) return checkpoint;

  if (packet.t === 'READY') {
    const sessionId = packet.d?.session_id;
    const resumeUrl = packet.d?.resume_gateway_url;
    if (typeof sessionId !== 'string' || !/^[\w-]{1,128}$/.test(sessionId) ||
        typeof resumeUrl !== 'string' || !/^wss:\/\/gateway(?:-[a-z0-9-]+)?\.discord\.gg\/?$/.test(resumeUrl)) {
      throw new Error('Discord Gateway returned invalid resume data');
    }
    return { sessionId, sequence, resumeUrl };
  }
  if (!checkpoint || sequence <= checkpoint.sequence) return checkpoint;

  const event = normalizeCommunityDispatch(frame, checkpoint.sessionId, observedAt);
  if (event) await deliver(event);
  else if (deliverReaction) {
    const reaction = normalizeReactionRoleDispatch(frame, checkpoint.sessionId, observedAt);
    if (reaction) await deliverReaction(reaction);
  }
  return { ...checkpoint, sequence };
}
