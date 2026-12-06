// Discord VIEW_CHANNEL, SEND_MESSAGES, EMBED_LINKS, READ_MESSAGE_HISTORY, CONNECT and SPEAK.
const participation = [10n, 11n, 14n, 16n, 20n, 21n].reduce((mask, bit) => mask | (1n << bit), 0n);

/** A participation role must not grant new server-wide permissions. */
export function hasNeutralAutoRolePermissions(candidate: string, everyone: string): boolean {
  return /^\d+$/.test(candidate) && /^\d+$/.test(everyone) &&
    (BigInt(candidate) & ~(BigInt(everyone) & participation)) === 0n;
}