import { deleteDiscordBotMessage } from '../lib/discord-api';
import {
  buildDefaultReviewCardTemplate,
  defaultOwnerPublicProfile,
  normalizeOwnerLinks,
  ownerDecorationUrl,
  type SiteAccessApplicationRecord,
  type SiteAccessGrantRecord,
  type SiteAdminServerRow,
  type SiteOwnerPublicProfile,
} from '../../shared/site-access';
import {
  DiscordApiError,
  fetchDiscordReadWithRetry,
  fetchDiscordCurrentUser,
  fetchUserGuildsLive,
  inspectBotInstallation,
  type FetchLike,
} from '../lib/discord-api';
import {
  errorResponse,
  isConfiguredValue,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  applicationRecordFromRow,
  authorizeMasterAdminRequest,
  getCutoverReadiness,
  grantRecordFromRow,
  isMasterAdministrator,
  parseOwnerPublicProfile,
  readSiteAccessSettings,
  resolveUserSiteAccessSnapshot,
  summarizeApplicantGuilds,
  type SiteAccessApplicationRow,
  type SiteAccessEventRow,
  type SiteAccessGrantRow,
  type SiteAccessNotificationDeliveryRow,
} from '../lib/site-access';
import { decideSiteApplication } from '../lib/site-decisions';
import {
  buildReviewCardV2Payload,
  dispatchOrUpdateApplicationReviewCard,
  loadApplicationFull,
  parseReviewCardTemplate,
  readNotificationConfig,
} from '../lib/site-review-card';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import type { DiscordChannel, DiscordRole, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';

async function fetchGuildChannelsForAdmin(
  env: Env,
  guildId: string,
  fetcher: FetchLike,
): Promise<DiscordChannel[]> {
  const resp = await fetchDiscordReadWithRetry(
    `https://discord.com/api/v10/guilds/${guildId}/channels`,
    { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    fetcher,
  );
  if (!resp.ok) {
    throw new DiscordApiError(resp.status, `Discord returned HTTP ${resp.status} while loading channels.`);
  }
  const data = (await resp.json().catch(() => null)) as DiscordChannel[] | null;
  return Array.isArray(data) ? data : [];
}

async function fetchGuildRolesForAdmin(
  env: Env,
  guildId: string,
  fetcher: FetchLike,
): Promise<DiscordRole[]> {
  const resp = await fetchDiscordReadWithRetry(
    `https://discord.com/api/v10/guilds/${guildId}/roles`,
    { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    fetcher,
  );
  if (!resp.ok) {
    throw new DiscordApiError(resp.status, `Discord returned HTTP ${resp.status} while loading roles.`);
  }
  const data = (await resp.json().catch(() => null)) as DiscordRole[] | null;
  return Array.isArray(data) ? data : [];
}

function resolveAppOrigin(request: Request, env: Env): string {
  if (isConfiguredValue(env.APP_ORIGIN)) {
    try {
      return new URL(env.APP_ORIGIN).origin;
    } catch {
      // fall through
    }
  }
  return new URL(request.url).origin;
}

async function readBoundedJson(request: Request, maxBytes = 16384): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get('content-length')) > maxBytes) return null;
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function verifyTurnstileToken(params: {
  secret: string;
  token: string;
  expectedHostname: string;
  fetcher: FetchLike;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { secret, token, expectedHostname, fetcher } = params;
  if (!token || token.length < 10 || token.length > 2048) {
    return { ok: false, error: 'Complete the CAPTCHA verification challenge before submitting.' };
  }

  let resp: Response;
  try {
    resp = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret,
        response: token,
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    return { ok: false, error: 'CAPTCHA verification timed out. Request a new challenge and try again.' };
  }

  if (!resp.ok) {
    return { ok: false, error: 'CAPTCHA verification service failed. Please retry.' };
  }

  const data = (await resp.json().catch(() => null)) as {
    success?: boolean;
    hostname?: string;
    action?: string;
    'error-codes'?: string[];
  } | null;

  if (!data?.success) {
    const codes = Array.isArray(data?.['error-codes']) ? data['error-codes'].join(', ') : 'unknown';
    return { ok: false, error: `CAPTCHA verification failed or expired (${codes}). Complete a fresh challenge.` };
  }

  if (data.hostname?.toLowerCase() !== expectedHostname.toLowerCase()) {
    return { ok: false, error: 'CAPTCHA token hostname mismatch.' };
  }

  if (data.action !== 'site_access_apply') {
    return { ok: false, error: 'CAPTCHA action mismatch.' };
  }

  return { ok: true };
}

export async function handleGetAccessStatus(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  let auth;
  try {
    auth = await resolveAuthenticatedSession(request, env);
  } catch {
    return errorResponse(503, 'Authentication store unavailable.', 'SITE_ACCESS_UNAVAILABLE');
  }
  if (!auth) {
    return errorResponse(401, 'Sign in with Discord to view your application status.', 'UNAUTHENTICATED');
  }

  const snapshot = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
  const url = new URL(request.url);
  const includeGuilds = url.searchParams.get('includeGuilds') === '1';

  let guildOptions: Array<{ id: string; name: string; authority: string }> | undefined;
  if (includeGuilds && !snapshot.isMaster) {
    try {
      const liveGuilds = await fetchUserGuildsLive(auth.accessToken, fetcher);
      const { snapshot: summarized } = summarizeApplicantGuilds(liveGuilds);
      guildOptions = summarized.map((g) => ({ id: g.id, name: g.name, authority: g.authority }));
    } catch {
      guildOptions = [];
    }
  }

  const history = url.searchParams.get('includeHistory') === '1'
    ? (await env.DB.prepare(`SELECT id, status, purpose, public_reason AS publicReason,
        submitted_at AS submittedAt, decided_at AS decidedAt FROM site_access_applications
        WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 20`).bind(auth.session.user_id).all()).results
    : undefined;
  return jsonResponse({
    access: snapshot,
    ...(guildOptions !== undefined ? { guildOptions } : {}),
    ...(history !== undefined ? { history } : {}),
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function handleSubmitAccessApplication(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
  context?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  let auth;
  try {
    auth = await resolveAuthenticatedSession(request, env);
  } catch {
    return errorResponse(503, 'Authentication store unavailable.', 'SITE_ACCESS_UNAVAILABLE');
  }
  if (!auth) {
    return errorResponse(401, 'Sign in with Discord before applying.', 'UNAUTHENTICATED');
  }
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const master = isMasterAdministrator(auth.session.user_id, env);
  const body = await readBoundedJson(request, 8192);
  if (!body) {
    return errorResponse(400, 'Invalid or oversized application payload.', 'INVALID_APPLICATION_PAYLOAD');
  }

  if (body.ownerTest === true && !master) return errorResponse(403, 'Only the service administrator can test this form.', 'OWNER_TEST_FORBIDDEN');
  if (master && body.ownerTest !== true) return errorResponse(400, 'Use the test form for the service administrator account.', 'MASTER_BYPASS');

  const purpose = typeof body.purpose === 'string' ? body.purpose.trim() : '';
  if (purpose.length < 10 || purpose.length > 600) {
    return errorResponse(
      400,
      'Describe how you plan to use Intendant in 10 to 600 characters.',
      'INVALID_PURPOSE',
    );
  }

  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) || null : null;
  const rawGuildId = typeof body.selectedGuildId === 'string' ? body.selectedGuildId.trim() : '';
  if (rawGuildId && !isValidSnowflake(rawGuildId)) {
    return errorResponse(400, 'Selected Discord server ID must be a valid snowflake.', 'INVALID_GUILD_ID');
  }

  const currentSnapshot = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
  if (currentSnapshot.status === 'unavailable') {
    return errorResponse(503, 'Access store unavailable.', 'SITE_ACCESS_UNAVAILABLE');
  }

  if (body.ownerTest === true) return jsonResponse({ ok: true, test: true, access: currentSnapshot }, { headers: { 'Cache-Control': 'no-store' } });

  // Idempotent retry if pending already exists
  if (currentSnapshot.status === 'pending' && currentSnapshot.application) {
    return jsonResponse({
      ok: true,
      deduplicated: true,
      access: currentSnapshot,
    });
  }

  if (currentSnapshot.status === 'approved') {
    return errorResponse(409, 'Your account already has dashboard access.', 'ALREADY_APPROVED');
  }

  if ((currentSnapshot.status === 'denied' || currentSnapshot.status === 'revoked') && !currentSnapshot.canApply) {
    if (currentSnapshot.cooldownUntil && Date.parse(currentSnapshot.cooldownUntil) > Date.now()) {
      return errorResponse(
        429,
        `You can submit a new application after ${currentSnapshot.cooldownUntil}.`,
        'REAPPLY_COOLDOWN_ACTIVE',
      );
    }
    return errorResponse(
      403,
      'Reapplication is not enabled for this account unless reopened by the service administrator.',
      'REAPPLICATION_NOT_ENABLED',
    );
  }

  // Never allow submissions with absent or half-configured verification.
  if (!isConfiguredValue(env.TURNSTILE_SECRET_KEY) || !isConfiguredValue(env.TURNSTILE_SITE_KEY)) {
    return errorResponse(503, 'Applications are temporarily unavailable while verification is configured.', 'TURNSTILE_NOT_CONFIGURED');
  }
  {
    const token = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
    const appOrigin = resolveAppOrigin(request, env);
    const expectedHostname = new URL(appOrigin).hostname;
    const captchaCheck = await verifyTurnstileToken({
      secret: env.TURNSTILE_SECRET_KEY,
      token,
      expectedHostname,
      fetcher,
    });
    if (!captchaCheck.ok) {
      return errorResponse(400, captchaCheck.error, 'TURNSTILE_FAILED');
    }
  }

  let guildSnapshot: ReturnType<typeof summarizeApplicantGuilds>;
  let guildSnapshotAt: string | null = null;
  try {
    const liveGuilds = await fetchUserGuildsLive(auth.accessToken, fetcher);
    guildSnapshot = summarizeApplicantGuilds(liveGuilds);
    guildSnapshotAt = new Date().toISOString();
  } catch {
    guildSnapshot = { snapshot: [], partial: true };
  }

  let selectedGuildName: string | null = null;
  if (rawGuildId) {
    const matched = guildSnapshot.snapshot.find((g) => g.id === rawGuildId);
    if (!matched && !guildSnapshot.partial) {
      return errorResponse(400, 'Selected server must come from your Discord servers.', 'GUILD_NOT_IN_SNAPSHOT');
    }
    selectedGuildName = matched?.name ?? null;
  }

  const nowIso = new Date().toISOString();
  const appId = `sapp_${crypto.randomUUID()}`;

  try {
    const insertRes = await env.DB.prepare(
      `INSERT INTO site_access_applications (
         id, user_id, status, revision, username, global_name, avatar_hash,
         purpose, selected_guild_id, selected_guild_name, notes, answers_json,
         guild_snapshot_json, guild_snapshot_partial, guild_snapshot_at, snapshot_redacted_at,
         internal_note, public_reason, can_reapply, cooldown_until,
         decided_by_user_id, decided_source, decided_at, submitted_at, created_at, updated_at
       ) VALUES (?, ?, 'pending', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, NULL, NULL, NULL, NULL, ?, ?, ?)`,
    )
      .bind(
        appId,
        auth.session.user_id,
        auth.session.username,
        auth.session.global_name,
        auth.session.avatar_hash,
        purpose,
        rawGuildId || null,
        selectedGuildName,
        notes,
        JSON.stringify({ purpose, selectedGuildId: rawGuildId || null, notes }),
        JSON.stringify(guildSnapshot.snapshot),
        guildSnapshot.partial ? 1 : 0,
        guildSnapshotAt,
        nowIso,
        nowIso,
        nowIso,
      )
      .run();

    if ((insertRes.meta?.changes ?? 0) !== 1) {
      const refreshed = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
      return jsonResponse({ ok: true, deduplicated: true, access: refreshed });
    }
  } catch {
    // Unique partial index caught concurrent pending insert — return existing pending safely
    const existingPending = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
    if (existingPending.status === 'pending') {
      return jsonResponse({ ok: true, deduplicated: true, access: existingPending });
    }
    return errorResponse(503, 'Could not persist your application.', 'APPLICATION_WRITE_FAILED');
  }

  await env.DB.prepare(
    `INSERT INTO site_access_events (
       id, application_id, target_user_id, actor_user_id, actor_source, action,
       prior_status, new_status, internal_note, public_reason, created_at
     ) VALUES (?, ?, ?, ?, 'web', 'application.submitted', ?, 'pending', NULL, NULL, ?)`,
  )
    .bind(
      `sae_${crypto.randomUUID()}`,
      appId,
      auth.session.user_id,
      auth.session.user_id,
      currentSnapshot.status === 'unapplied' ? null : currentSnapshot.status,
      nowIso,
    )
    .run();

  const appOrigin = resolveAppOrigin(request, env);
  const dispatchPromise = dispatchOrUpdateApplicationReviewCard({
    env,
    applicationId: appId,
    appOrigin,
    fetcher,
  });

  if (context?.waitUntil) {
    context.waitUntil(dispatchPromise);
  } else {
    await dispatchPromise;
  }

  const nextSnapshot = await resolveUserSiteAccessSnapshot(env, auth.session.user_id);
  return jsonResponse({ ok: true, deduplicated: false, access: nextSnapshot }, { status: 201 });
}

// --- Master-only Site Administration endpoints ---

export async function handleAdminGetOverview(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const [readiness, settings] = await Promise.all([
    getCutoverReadiness(env),
    readSiteAccessSettings(env.DB),
  ]);

  return jsonResponse({
    readiness,
    ownerProfile: settings.ownerProfile,
    reapplyCooldownHours: settings.reapplyCooldownHours,
  });
}

export async function handleAdminCutover(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 4096);
  if (!body || typeof body.gateEnabled !== 'boolean') {
    return errorResponse(400, 'gateEnabled boolean is required.', 'INVALID_PAYLOAD');
  }

  const readiness = await getCutoverReadiness(env);
  if (body.gateEnabled && (!readiness.masterConfigured || !readiness.migrationReady ||
    !readiness.captchaConfigured || !readiness.notificationConfigured || !readiness.notificationPrivacyReady ||
    !readiness.liveReleaseTag || !readiness.staticPrimaryOrigin || !readiness.staticFallbackOrigin)) {
    return errorResponse(409, 'Complete owner, database, verification, private review destination and verified static release setup before enabling access enforcement.', 'CUTOVER_PRECONDITION_FAILED');
  }

  const nowIso = new Date().toISOString();
  const existing = await readSiteAccessSettings(env.DB);
  const ownerProfileJson = JSON.stringify(existing.ownerProfile);

  await env.DB.prepare(
    `INSERT INTO site_access_settings (
       id, gate_enabled, reapply_cooldown_hours, public_primary_origin, public_fallback_origin,
       owner_profile_json, cutover_enabled_at, cutover_by_user_id, updated_by_user_id, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       gate_enabled = excluded.gate_enabled,
       cutover_enabled_at = COALESCE(site_access_settings.cutover_enabled_at, excluded.cutover_enabled_at),
       cutover_by_user_id = COALESCE(site_access_settings.cutover_by_user_id, excluded.cutover_by_user_id),
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`,
  )
    .bind(
      body.gateEnabled ? 1 : 0,
      existing.reapplyCooldownHours,
      existing.publicPrimaryOrigin,
      existing.publicFallbackOrigin,
      ownerProfileJson,
      body.gateEnabled ? nowIso : null,
      body.gateEnabled ? admin.auth.session.user_id : null,
      admin.auth.session.user_id,
      nowIso,
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO site_access_events (
       id, application_id, target_user_id, actor_user_id, actor_source, action,
       prior_status, new_status, internal_note, public_reason, created_at
     ) VALUES (?, NULL, ?, ?, 'web', ?, ?, ?, NULL, NULL, ?)`,
  )
    .bind(
      `sae_${crypto.randomUUID()}`,
      admin.auth.session.user_id,
      admin.auth.session.user_id,
      body.gateEnabled ? 'cutover.enabled' : 'cutover.disabled',
      readiness.gateEnabled ? 'enforced' : 'staged',
      body.gateEnabled ? 'enforced' : 'staged',
      nowIso,
    )
    .run();

  return jsonResponse({ readiness: await getCutoverReadiness(env) });
}

export async function handleAdminUpdateOwnerProfile(request: Request, env: Env, fetcher: FetchLike = fetch): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 8192);
  if (!body) return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');

  const existing = await readSiteAccessSettings(env.DB);
  const current = existing.ownerProfile ?? defaultOwnerPublicProfile();
  if (body.socialLinks !== undefined && (!Array.isArray(body.socialLinks) || body.socialLinks.length > 12 || normalizeOwnerLinks(body.socialLinks).length !== body.socialLinks.length)) {
    return errorResponse(400, 'Choose a platform and enter a valid HTTPS URL for each link (up to 12).', 'INVALID_OWNER_LINKS');
  }
  const next: SiteOwnerPublicProfile = parseOwnerPublicProfile(
    JSON.stringify({
      enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
      displayName: typeof body.displayName === 'string' ? body.displayName : current.displayName,
      username: typeof body.username === 'string' ? body.username : current.username,
      avatarUrl: body.avatarUrl !== undefined ? body.avatarUrl : current.avatarUrl,
      bannerUrl: body.bannerUrl !== undefined ? body.bannerUrl : current.bannerUrl,
      avatarDecorationAsset: current.avatarDecorationAsset,
      socialLinks: body.socialLinks ?? current.socialLinks,
      accentColorHex: typeof body.accentColorHex === 'string' ? body.accentColorHex : current.accentColorHex,
      bio: body.bio !== undefined ? body.bio : current.bio,
      profileUrl: body.profileUrl !== undefined ? body.profileUrl : current.profileUrl,
      roleLabel: typeof body.roleLabel === 'string' ? body.roleLabel : current.roleLabel,
      source: body.syncFromSession ? 'cached_projection' : current.source,
      updatedAt: new Date().toISOString(),
    }),
  );

  if (body.syncFromSession === true) {
    const profile = await fetchDiscordCurrentUser(admin.auth.accessToken, fetcher, 4000).catch(() => null);
    if (!profile || profile.id !== admin.auth.session.user_id) {
      return errorResponse(503, 'Discord did not return your profile. Your saved card is unchanged. Try syncing again.', 'DISCORD_PROFILE_UNAVAILABLE');
    }
    const image = (directory: 'avatars' | 'banners', hash: string | null | undefined, size: number) =>
      hash && /^(?:a_)?[a-f0-9]{32}$/i.test(hash)
        ? 'https://cdn.discordapp.com/' + directory + '/' + profile.id + '/' + hash + (hash.startsWith('a_') ? '.gif' : '.webp') + '?size=' + size
        : null;
    next.displayName = (profile.global_name || profile.username).slice(0, 64);
    next.username = profile.username.slice(0, 64);
    next.avatarUrl = image('avatars', profile.avatar, 128);
    next.bannerUrl = image('banners', profile.banner, 512);
    const decoration = profile.avatar_decoration_data?.asset;
    next.avatarDecorationAsset = ownerDecorationUrl(decoration) ? decoration : null;
    const accent = profile.accent_color;
    next.accentColorHex = typeof accent === 'number' && Number.isInteger(accent) && accent >= 0 && accent <= 0xffffff
      ? '#' + accent.toString(16).padStart(6, '0') : '#27272a';
    next.source = 'cached_projection';
  }

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO site_access_settings (
       id, gate_enabled, reapply_cooldown_hours, public_primary_origin, public_fallback_origin,
       owner_profile_json, cutover_enabled_at, cutover_by_user_id, updated_by_user_id, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       owner_profile_json = excluded.owner_profile_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`,
  )
    .bind(
      existing.gateEnabled ? 1 : 0,
      existing.reapplyCooldownHours,
      existing.publicPrimaryOrigin,
      existing.publicFallbackOrigin,
      JSON.stringify(next),
      existing.cutoverEnabledAt,
      admin.auth.session.user_id,
      nowIso,
    )
    .run();

  return jsonResponse({ ownerProfile: next });
}

interface BotGuildInventoryItem {
  id: string;
  name: string;
  icon: string | null;
  owner?: boolean;
  permissions?: string;
}

async function fetchBotInventoryPaginated(
  env: Env,
  fetcher: FetchLike,
): Promise<{
  guilds: BotGuildInventoryItem[];
  complete: boolean;
  rateLimited: boolean;
  error: string | null;
}> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      guilds: [],
      complete: false,
      rateLimited: false,
      error: 'DISCORD_BOT_TOKEN is not configured.',
    };
  }

  const seen = new Map<string, BotGuildInventoryItem>();
  let after: string | null = null;
  let complete = false;

  for (let page = 0; page < 5; page += 1) {
    const qs = new URLSearchParams({ limit: '200' });
    if (after) qs.set('after', after);
    let resp: Response;
    try {
      resp = await fetcher(`https://discord.com/api/v10/users/@me/guilds?${qs.toString()}`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(4500),
      });
    } catch {
      return {
        guilds: Array.from(seen.values()),
        complete: false,
        rateLimited: false,
        error: 'Timed out contacting Discord bot inventory endpoint.',
      };
    }

    if (resp.status === 429) {
      return {
        guilds: Array.from(seen.values()),
        complete: false,
        rateLimited: true,
        error: 'Discord rate limited bot server inventory.',
      };
    }

    if (!resp.ok) {
      return {
        guilds: Array.from(seen.values()),
        complete: false,
        rateLimited: false,
        error: `Discord returned HTTP ${resp.status} while loading bot guilds.`,
      };
    }

    const batch = (await resp.json().catch(() => null)) as BotGuildInventoryItem[] | null;
    if (!Array.isArray(batch)) {
      return {
        guilds: Array.from(seen.values()),
        complete: false,
        rateLimited: false,
        error: 'Unexpected Discord bot guild inventory response.',
      };
    }

    for (const item of batch) {
      if (item && typeof item.id === 'string' && isValidSnowflake(item.id) && !seen.has(item.id)) {
        seen.set(item.id, item);
      }
    }

    if (batch.length < 200) {
      complete = true;
      break;
    }
    after = batch[batch.length - 1]?.id ?? null;
    if (!after) {
      complete = true;
      break;
    }
  }

  return {
    guilds: Array.from(seen.values()),
    complete,
    rateLimited: false,
    error: null,
  };
}

export async function handleAdminListServers(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const query = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const pageRaw = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const pageSize = 25;

  const inventory = await fetchBotInventoryPaginated(env, fetcher);
  const guildIds = inventory.guilds.map((g) => g.id);

  // Batch read cached guild evidence without fanning out Discord HTTP probes per server
  const cachedGuilds = new Map<
    string,
    {
      bot_has_administrator: number;
      last_diagnostic_status: string | null;
      last_diagnostic_at: string | null;
      last_successful_diagnostic_at: string | null;
    }
  >();
  const intakeMap = new Map<string, { enabled: number; receiver_mode: string | null }>();
  const openIssueCounts = new Map<string, number>();

  for (let i = 0; i < guildIds.length; i += 80) {
    const slice = guildIds.slice(i, i + 80);
    const placeholders = slice.map(() => '?').join(',');
    const [gRows, iRows, issRows] = await Promise.all([
      env.DB.prepare(
        `SELECT id, bot_has_administrator, last_diagnostic_status, last_diagnostic_at, last_successful_diagnostic_at
         FROM guilds WHERE id IN (${placeholders})`,
      )
        .bind(...slice)
        .all<{
          id: string;
          bot_has_administrator: number;
          last_diagnostic_status: string | null;
          last_diagnostic_at: string | null;
          last_successful_diagnostic_at: string | null;
        }>(),
      env.DB.prepare(
        `SELECT guild_id, enabled FROM community_event_intake WHERE guild_id IN (${placeholders})`,
      )
        .bind(...slice)
        .all<{ guild_id: string; enabled: number }>(),
      env.DB.prepare(
        `SELECT guild_id, COUNT(*) AS cnt FROM guild_issues
         WHERE guild_id IN (${placeholders}) AND status IN ('open', 'reopened')
         GROUP BY guild_id`,
      )
        .bind(...slice)
        .all<{ guild_id: string; cnt: number }>(),
    ]);
    for (const r of gRows.results) cachedGuilds.set(r.id, r);
    for (const r of iRows.results) intakeMap.set(r.guild_id, { enabled: r.enabled, receiver_mode: null });
    for (const r of issRows.results) openIssueCounts.set(r.guild_id, Number(r.cnt));
  }

  const allRows: SiteAdminServerRow[] = inventory.guilds.map((g) => {
    const perms = parseRawBits(g.permissions);
    const hasAdminFromInventory = (perms & (1n << 3n)) !== 0n;
    const cached = cachedGuilds.get(g.id);
    const intake = intakeMap.get(g.id);
    const openIssues = openIssueCounts.get(g.id) ?? 0;

    const issuesSummary: string[] = [];
    if (!hasAdminFromInventory) {
      issuesSummary.push('Bot inventory permissions do not include Administrator');
    }
    if (openIssues > 0) {
      issuesSummary.push(`${openIssues} open diagnostic issue(s)`);
    }

    const diagStatus = cached?.last_diagnostic_status;
    const diagnosticStatus: SiteAdminServerRow['diagnosticStatus'] = !hasAdminFromInventory
      ? 'missing_permissions'
      : diagStatus === 'healthy'
        ? 'healthy'
        : diagStatus === 'missing_permissions'
          ? 'missing_permissions'
          : diagStatus === 'unavailable'
            ? 'unavailable'
            : 'unknown';

    return {
      id: g.id,
      name: g.name,
      iconHash: g.icon ?? null,
      owner: Boolean(g.owner),
      botPermissions: g.permissions ?? '0',
      hasAdministrator: hasAdminFromInventory,
      accessibleMembership: cached ? 'verified' : 'partial',
      diagnosticStatus,
      announcementIntakeEnabled: intake ? intake.enabled === 1 : null,
      receiverConfigured: null,
      issuesSummary,
      lastCheckedAt: cached?.last_diagnostic_at ?? null,
      freshness: cached?.last_diagnostic_at ? 'cached' : 'unknown',
    };
  });

  const filtered = query
    ? allRows.filter(
        (r) => r.name.toLowerCase().includes(query) || r.id.toLowerCase().includes(query),
      )
    : allRows;

  const total = filtered.length;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return jsonResponse({
    servers: paged,
    total,
    page,
    pageSize,
    complete: inventory.complete,
    rateLimited: inventory.rateLimited,
    error: inventory.error,
  });
}

export async function handleAdminInspectServer(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  }

  const inspection = await inspectBotInstallation(env, guildId, fetcher);
  const [intake, issues] = await Promise.all([
    env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?')
      .bind(guildId)
      .first<{ enabled: number }>(),
    env.DB.prepare(
      `SELECT title, severity FROM guild_issues
       WHERE guild_id = ? AND status IN ('open', 'reopened')
       ORDER BY created_at DESC LIMIT 10`,
    )
      .bind(guildId)
      .all<{ title: string; severity: string }>(),
  ]);

  const nowIso = new Date().toISOString();
  const row: SiteAdminServerRow = {
    id: guildId,
    name: inspection.guildNameFromBot ?? `Guild ${guildId}`,
    iconHash: inspection.guildIconFromBot,
    owner: false,
    botPermissions: inspection.hasAdministratorGrant ? '8' : '0',
    hasAdministrator: inspection.hasAdministratorGrant === true,
    accessibleMembership: inspection.installationStatus === 'installed' ? 'verified' : 'unknown',
    diagnosticStatus:
      inspection.diagnosticStatus === 'healthy'
        ? 'healthy'
        : inspection.diagnosticStatus === 'missing_permissions'
          ? 'missing_permissions'
          : 'unavailable',
    announcementIntakeEnabled: intake ? intake.enabled === 1 : false,
    receiverConfigured: null,
    issuesSummary: issues.results.map((i) => i.title),
    lastCheckedAt: nowIso,
    freshness: 'live',
  };

  return jsonResponse({
    server: row,
    summary: inspection.summary,
    roleHierarchy: inspection.roleHierarchy ?? null,
    permissions: inspection.permissions,
  });
}

export async function handleAdminListApplications(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status') ?? 'all';
  const search = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const pageRaw = Number.parseInt(url.searchParams.get('page') ?? '1', 10);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
  const pageSize = 20;

  const validStatuses = new Set(['pending', 'approved', 'denied', 'revoked']);
  const whereStatus = validStatuses.has(statusFilter) ? statusFilter : null;

  const [countsRows, appRows] = await Promise.all([
    env.DB.prepare(
      `SELECT status, COUNT(*) AS cnt FROM site_access_applications GROUP BY status`,
    ).all<{ status: string; cnt: number }>(),
    whereStatus
      ? env.DB.prepare(
          `SELECT * FROM site_access_applications
           WHERE status = ?
           ORDER BY submitted_at DESC, id DESC
           LIMIT 200`,
        )
          .bind(whereStatus)
          .all<SiteAccessApplicationRow>()
      : env.DB.prepare(
          `SELECT * FROM site_access_applications
           ORDER BY (status = 'pending') DESC, submitted_at DESC, id DESC
           LIMIT 200`,
        ).all<SiteAccessApplicationRow>(),
  ]);

  const counts: Record<string, number> = { all: 0, pending: 0, approved: 0, denied: 0, revoked: 0 };
  for (const r of countsRows.results) {
    counts[r.status] = Number(r.cnt);
    counts.all += Number(r.cnt);
  }

  const filteredRows = search
    ? appRows.results.filter(
        (r) =>
          r.username.toLowerCase().includes(search) ||
          (r.global_name ?? '').toLowerCase().includes(search) ||
          r.user_id.includes(search) ||
          r.id.toLowerCase().includes(search),
      )
    : appRows.results;

  const total = filteredRows.length;
  const pagedRows = filteredRows.slice((page - 1) * pageSize, page * pageSize);

  const applications: SiteAccessApplicationRecord[] = await Promise.all(
    pagedRows.map(async (row) => {
      const [deliveryRow, eventsRes] = await Promise.all([
        env.DB.prepare(
          `SELECT * FROM site_access_notification_deliveries
           WHERE application_id = ? AND is_synthetic_test = 0 LIMIT 1`,
        )
          .bind(row.id)
          .first<SiteAccessNotificationDeliveryRow>(),
        env.DB.prepare(
          `SELECT * FROM site_access_events
           WHERE application_id = ? ORDER BY created_at DESC, id DESC LIMIT 20`,
        )
          .bind(row.id)
          .all<SiteAccessEventRow>(),
      ]);
      return applicationRecordFromRow(row, deliveryRow ?? null, eventsRes.results);
    }),
  );

  return jsonResponse({
    applications,
    counts,
    total,
    page,
    pageSize,
  });
}

export async function handleAdminDecideApplication(
  request: Request,
  env: Env,
  applicationId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 4096);
  if (!body) return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');

  const decision = body.decision;
  if (decision !== 'approve' && decision !== 'deny' && decision !== 'revoke' && decision !== 'reopen') {
    return errorResponse(400, 'Decision must be approve, deny, revoke, or reopen.', 'INVALID_DECISION');
  }

  const expectedRevision = typeof body.expectedRevision === 'number' && Number.isInteger(body.expectedRevision)
    ? body.expectedRevision
    : undefined;

  const result = await decideSiteApplication({
    env,
    applicationId,
    action: decision,
    actorUserId: admin.auth.session.user_id,
    actorSource: 'web',
    expectedRevision,
    internalNote: typeof body.internalNote === 'string' ? body.internalNote : null,
    publicReason: typeof body.publicReason === 'string' ? body.publicReason : null,
    allowReapply: Boolean(body.allowReapply),
    cooldownHours: typeof body.cooldownHours === 'number' ? body.cooldownHours : undefined,
    appOrigin: resolveAppOrigin(request, env),
    fetcher,
  });

  if (!result.ok) {
    return jsonResponse(
      {
        error: result.message,
        code: result.code,
        currentStatus: result.currentStatus,
        currentRevision: result.currentRevision,
      },
      { status: result.httpStatus },
    );
  }

  return jsonResponse({
    ok: true,
    application: result.application,
    discordSyncError: result.discordSyncError,
  });
}

export async function handleAdminRetryApplicationNotify(
  request: Request,
  env: Env,
  applicationId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 2048);
  const allowRetryAmbiguous = Boolean(body?.reconcileConfirm);

  const delivery = await dispatchOrUpdateApplicationReviewCard({
    env,
    applicationId,
    appOrigin: resolveAppOrigin(request, env),
    fetcher,
    allowRetryAmbiguous,
  });

  const app = await loadApplicationFull(env.DB, applicationId);
  return jsonResponse({
    ok: delivery.ok,
    deliveryStatus: delivery.status,
    error: delivery.error,
    application: app,
  });
}

export async function handleAdminDeleteApplication(
  request: Request, env: Env, applicationId: string, fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }
  const body = await readBoundedJson(request, 1024);
  if (!body || typeof body.expectedRevision !== 'number' || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 1) {
    return errorResponse(400, 'Refresh the application before deleting it.', 'INVALID_REVISION');
  }
  const claim = crypto.randomUUID();
  const now = new Date().toISOString();
  const claimResult = await env.DB.prepare(`INSERT INTO site_access_application_deletion_claims
      (application_id, claim_token, expires_at)
    SELECT a.id, ?, ? FROM site_access_applications a WHERE a.id = ? AND a.revision = ?
      AND NOT EXISTS (SELECT 1 FROM site_access_notification_deliveries d WHERE d.application_id = a.id
        AND d.is_synthetic_test = 0 AND d.discord_message_id IS NULL AND d.status IN ('queued','ambiguous','sent'))
    ON CONFLICT(application_id) DO UPDATE SET claim_token = excluded.claim_token, expires_at = excluded.expires_at
    WHERE site_access_application_deletion_claims.expires_at < ?`)
    .bind(claim, new Date(Date.now() + 90000).toISOString(), applicationId, body.expectedRevision, now).run();
  if (claimResult.meta.changes !== 1) {
    return errorResponse(409, 'Refresh the application and resolve any pending or uncertain Discord delivery before deleting it.', 'APPLICATION_DELETE_BLOCKED');
  }

  try {
    const delivery = await env.DB.prepare(`SELECT channel_id, discord_message_id FROM site_access_notification_deliveries
      WHERE application_id = ? AND is_synthetic_test = 0`).bind(applicationId)
      .first<{ channel_id: string; discord_message_id: string | null }>();
    if (delivery?.discord_message_id) {
      if (!isValidSnowflake(delivery.channel_id) || !isValidSnowflake(delivery.discord_message_id)) {
        return errorResponse(409, 'The Discord review card reference is invalid. No application was deleted.', 'APPLICATION_CARD_INVALID');
      }
      const result = await deleteDiscordBotMessage(env, { targetChannelOrThreadId: delivery.channel_id, messageId: delivery.discord_message_id }, fetcher);
      if (!result.ok) return errorResponse(502, 'The Discord review card could not be removed. The application was kept.', 'APPLICATION_CARD_DELETE_FAILED');
    }
    const owned = 'EXISTS (SELECT 1 FROM site_access_application_deletion_claims WHERE application_id = ? AND claim_token = ?)';
    const results = await env.DB.batch([
      env.DB.prepare(`INSERT INTO site_access_revoked_reapply (user_id, revoked_at, can_reapply, cooldown_until)
        SELECT g.user_id, g.revoked_at, a.can_reapply, a.cooldown_until
        FROM site_access_grants g JOIN site_access_applications a ON g.application_id = a.id
        WHERE a.id = ? AND g.status = 'revoked' AND g.revoked_at IS NOT NULL AND ${owned}
        ON CONFLICT(user_id) DO UPDATE SET revoked_at = excluded.revoked_at,
          can_reapply = excluded.can_reapply, cooldown_until = excluded.cooldown_until`)
        .bind(applicationId, applicationId, claim),
      env.DB.prepare(`UPDATE site_access_grants SET application_id = NULL, internal_note = NULL, public_reason = NULL
        WHERE application_id = ? AND ${owned}`).bind(applicationId, applicationId, claim),
      env.DB.prepare(`DELETE FROM site_access_events WHERE application_id = ? AND ${owned}`).bind(applicationId, applicationId, claim),
      env.DB.prepare(`DELETE FROM site_access_notification_deliveries WHERE application_id = ? AND ${owned}`).bind(applicationId, applicationId, claim),
      env.DB.prepare(`DELETE FROM site_access_applications WHERE id = ? AND revision = ? AND ${owned}`)
        .bind(applicationId, body.expectedRevision, applicationId, claim),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1) {
      return errorResponse(409, 'The application changed before the deletion finished. Refresh and retry.', 'APPLICATION_DELETE_BLOCKED');
    }
    return jsonResponse({ ok: true });
  } finally {
    await env.DB.prepare('DELETE FROM site_access_application_deletion_claims WHERE application_id = ? AND claim_token = ?')
      .bind(applicationId, claim).run();
  }
}

export async function handleAdminRedactApplicationSnapshot(
  request: Request,
  env: Env,
  applicationId: string,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `UPDATE site_access_applications
     SET guild_snapshot_json = '[]', guild_snapshot_partial = 0, snapshot_redacted_at = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(nowIso, nowIso, applicationId)
    .run();

  if ((res.meta?.changes ?? 0) !== 1) {
    return errorResponse(404, 'Application not found.', 'APPLICATION_NOT_FOUND');
  }

  return jsonResponse({ ok: true, application: await loadApplicationFull(env.DB, applicationId) });
}

export async function handleAdminListUsers(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const statusFilter = url.searchParams.get('status') ?? 'all';
  const search = (url.searchParams.get('q') ?? '').trim().toLowerCase();

  const rows = await env.DB.prepare(
    `SELECT * FROM site_access_grants ORDER BY updated_at DESC, user_id LIMIT 200`,
  ).all<SiteAccessGrantRow>();

  const grants: SiteAccessGrantRecord[] = rows.results
    .map(grantRecordFromRow)
    .filter((g) => (statusFilter === 'approved' || statusFilter === 'revoked' ? g.status === statusFilter : true))
    .filter((g) =>
      search
        ? g.userId.includes(search) ||
          (g.username ?? '').toLowerCase().includes(search) ||
          (g.globalName ?? '').toLowerCase().includes(search)
        : true,
    );

  return jsonResponse({ users: grants });
}

export async function handleAdminAllowlistUser(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 4096);
  if (!body || typeof body.userId !== 'string') {
    return errorResponse(400, 'Discord user ID is required.', 'INVALID_USER_ID');
  }

  const userId = body.userId.trim();
  if (!isValidSnowflake(userId)) {
    return errorResponse(400, 'Enter a valid 17–20 digit Discord user ID.', 'INVALID_USER_ID');
  }

  if (isMasterAdministrator(userId, env)) {
    return errorResponse(
      400,
      'The service administrator identity is managed via MASTER_ADMINISTRATOR and cannot be altered.',
      'CANNOT_MUTATE_MASTER',
    );
  }

  // Optional live Discord readback via Bot token
  let username: string | null = null;
  let globalName: string | null = null;
  let avatarHash: string | null = null;
  let discordReadbackVerified = false;

  if (isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    try {
      const resp = await fetcher(`https://discord.com/api/v10/users/${userId}`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
      });
      if (resp.status === 404) {
        return errorResponse(404, 'No Discord user found with that ID.', 'DISCORD_USER_NOT_FOUND');
      }
      if (resp.ok) {
        const u = (await resp.json()) as {
          id?: string;
          username?: string;
          global_name?: string | null;
          avatar?: string | null;
          bot?: boolean;
        };
        if (u.bot) {
          return errorResponse(400, 'Bot accounts cannot be approved as site operators.', 'DISCORD_BOT_REJECTED');
        }
        username = u.username ?? null;
        globalName = u.global_name ?? null;
        avatarHash = u.avatar ?? null;
        discordReadbackVerified = true;
      }
    } catch {
      // Non-fatal: still allow explicit owner allowlisting by validated ID with readback false
    }
  }

  const nowIso = new Date().toISOString();
  const internalNote = typeof body.internalNote === 'string' ? body.internalNote.trim().slice(0, 500) || null : null;

  await env.DB.prepare(
    `INSERT INTO site_access_grants (
       user_id, status, source, application_id, username, global_name, avatar_hash,
       internal_note, public_reason, granted_by_user_id, granted_at, revoked_by_user_id, revoked_at, updated_at
     ) VALUES (?, 'approved', 'manual_id', NULL, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       status = 'approved',
       source = 'manual_id',
       username = COALESCE(excluded.username, site_access_grants.username),
       global_name = COALESCE(excluded.global_name, site_access_grants.global_name),
       avatar_hash = COALESCE(excluded.avatar_hash, site_access_grants.avatar_hash),
       internal_note = COALESCE(excluded.internal_note, site_access_grants.internal_note),
       public_reason = NULL,
       granted_by_user_id = excluded.granted_by_user_id,
       granted_at = excluded.granted_at,
       revoked_by_user_id = NULL,
       revoked_at = NULL,
       updated_at = excluded.updated_at`,
  )
    .bind(userId, username, globalName, avatarHash, internalNote, admin.auth.session.user_id, nowIso, nowIso)
    .run();

  await env.DB.prepare(
    `INSERT INTO site_access_events (
       id, application_id, target_user_id, actor_user_id, actor_source, action,
       prior_status, new_status, internal_note, public_reason, created_at
     ) VALUES (?, NULL, ?, ?, 'web', 'grant.manual_id', NULL, 'approved', ?, NULL, ?)`,
  )
    .bind(
      `sae_${crypto.randomUUID()}`,
      userId,
      admin.auth.session.user_id,
      internalNote,
      nowIso,
    )
    .run();

  const row = await env.DB.prepare('SELECT * FROM site_access_grants WHERE user_id = ?')
    .bind(userId)
    .first<SiteAccessGrantRow>();

  return jsonResponse({
    ok: true,
    discordReadbackVerified,
    user: grantRecordFromRow(row!),
  }, { status: 201 });
}

export async function handleAdminRevokeUser(
  request: Request,
  env: Env,
  targetUserId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }
  if (!isValidSnowflake(targetUserId)) {
    return errorResponse(400, 'Invalid Discord user ID.', 'INVALID_USER_ID');
  }
  if (isMasterAdministrator(targetUserId, env)) {
    return errorResponse(
      400,
      'The service administrator account cannot be revoked.',
      'CANNOT_MUTATE_MASTER',
    );
  }

  const body = await readBoundedJson(request, 4096);
  const internalNote = typeof body?.internalNote === 'string' ? body.internalNote.trim().slice(0, 500) || null : null;
  const publicReason = typeof body?.publicReason === 'string' ? body.publicReason.trim().slice(0, 300) || null : null;
  const nowIso = new Date().toISOString();

  const grantRow = await env.DB.prepare('SELECT * FROM site_access_grants WHERE user_id = ?')
    .bind(targetUserId)
    .first<SiteAccessGrantRow>();
  if (!grantRow) {
    return errorResponse(404, 'Access grant record not found for that user.', 'GRANT_NOT_FOUND');
  }

  await env.DB.prepare(
    `UPDATE site_access_grants
     SET status = 'revoked', internal_note = COALESCE(?, internal_note),
         public_reason = ?, revoked_by_user_id = ?, revoked_at = ?, updated_at = ?
     WHERE user_id = ?`,
  )
    .bind(internalNote, publicReason, admin.auth.session.user_id, nowIso, nowIso, targetUserId)
    .run();

  // Also sync any linked approved application and bound Discord card
  const approvedApp = await env.DB.prepare(
    `SELECT id FROM site_access_applications
     WHERE user_id = ? AND status = 'approved'
     ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(targetUserId)
    .first<{ id: string }>();

  let discordSyncError: string | null = null;
  if (approvedApp) {
    const decided = await decideSiteApplication({
      env,
      applicationId: approvedApp.id,
      action: 'revoke',
      actorUserId: admin.auth.session.user_id,
      actorSource: 'web',
      internalNote,
      publicReason,
      appOrigin: resolveAppOrigin(request, env),
      fetcher,
    });
    if (decided.ok) {
      discordSyncError = decided.discordSyncError;
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO site_access_events (
         id, application_id, target_user_id, actor_user_id, actor_source, action,
         prior_status, new_status, internal_note, public_reason, created_at
       ) VALUES (?, NULL, ?, ?, 'web', 'grant.revoked', ?, 'revoked', ?, ?, ?)`,
    )
      .bind(
        `sae_${crypto.randomUUID()}`,
        targetUserId,
        admin.auth.session.user_id,
        grantRow.status,
        internalNote,
        publicReason,
        nowIso,
      )
      .run();
  }

  const updatedGrant = await env.DB.prepare('SELECT * FROM site_access_grants WHERE user_id = ?')
    .bind(targetUserId)
    .first<SiteAccessGrantRow>();

  return jsonResponse({
    ok: true,
    user: grantRecordFromRow(updatedGrant!),
    discordSyncError,
  });
}

export async function handleAdminGetNotificationChannels(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const guildId = new URL(request.url).searchParams.get('guildId') ?? '';
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Select a valid Discord server ID.', 'INVALID_GUILD_ID');
  }

  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return errorResponse(503, 'DISCORD_BOT_TOKEN is not configured.', 'BOT_UNCONFIGURED');
  }

  let channels: DiscordChannel[];
  let roles: DiscordRole[];
  try {
    [channels, roles] = await Promise.all([
      fetchGuildChannelsForAdmin(env, guildId, fetcher),
      fetchGuildRolesForAdmin(env, guildId, fetcher),
    ]);
  } catch (err) {
    if (err instanceof DiscordApiError && err.status === 404) {
      return errorResponse(404, 'Intendant is not installed on that server.', 'BOT_NOT_INSTALLED');
    }
    return errorResponse(503, 'Could not load server channels from Discord.', 'DISCORD_API_UNAVAILABLE');
  }

  const textChannels = channels
    .filter((ch) => ch.type === 0 || ch.type === 5)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((ch) => {
      const everyoneCanView = canViewerSeeChannel({
        channel: ch,
        guild: { id: guildId, name: '', icon: null, owner_id: '', roles },
        viewerUserId: guildId,
        viewerMember: null,
        viewerIsOwnerFromOAuth: false,
        viewerGuildPermsFromOAuth: parseRawBits('1024'),
      });
      return {
        id: ch.id,
        name: ch.name ?? ch.id,
        type: ch.type,
        parentId: ch.parent_id ?? null,
        privacyStatus: everyoneCanView ? ('public_warning' as const) : ('private' as const),
      };
    });

  return jsonResponse({ channels: textChannels });
}

export async function handleAdminGetOrUpdateNotifications(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  if (request.method === 'GET') {
    const [config, recentDeliveries] = await Promise.all([
      readNotificationConfig(env.DB),
      env.DB.prepare(
        `SELECT * FROM site_access_notification_deliveries
         ORDER BY updated_at DESC LIMIT 30`,
      ).all<SiteAccessNotificationDeliveryRow>(),
    ]);
    return jsonResponse({
      config,
      recentDeliveries: recentDeliveries.results.map((d) => ({
        id: d.id,
        applicationId: d.application_id,
        guildId: d.guild_id,
        channelId: d.channel_id,
        discordMessageId: d.discord_message_id,
        discordMessageUrl: d.discord_message_url,
        isSyntheticTest: d.is_synthetic_test === 1,
        status: d.status,
        syncedStatus: d.synced_status,
        errorMessage: d.error_message,
        attemptCount: d.attempt_count,
        lastAttemptAt: d.last_attempt_at,
        createdAt: d.created_at,
        updatedAt: d.updated_at,
      })),
    });
  }

  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readBoundedJson(request, 8192);
  if (!body) return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');

  const existing = await readNotificationConfig(env.DB);
  const guildId = typeof body.guildId === 'string' && body.guildId.trim() ? body.guildId.trim() : existing.guildId;
  const channelId = typeof body.channelId === 'string' && body.channelId.trim() ? body.channelId.trim() : existing.channelId;

  if (!guildId || !isValidSnowflake(guildId) || !channelId || !isValidSnowflake(channelId)) {
    return errorResponse(400, 'Valid Discord server and channel IDs are required.', 'INVALID_DESTINATION');
  }

  // Server-side validation of guild installation, channel membership, and privacy
  let verifiedGuildName = typeof body.guildName === 'string' ? body.guildName.trim().slice(0, 100) : existing.guildName;
  let verifiedChannelName = typeof body.channelName === 'string' ? body.channelName.trim().slice(0, 100) : existing.channelName;
  let privacyVerified = false;
  let privacyNote = 'Privacy status checked.';

  if (isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    const [inspection, channels, roles] = await Promise.all([
      inspectBotInstallation(env, guildId, fetcher),
      fetchGuildChannelsForAdmin(env, guildId, fetcher).catch((): DiscordChannel[] => []),
      fetchGuildRolesForAdmin(env, guildId, fetcher).catch((): DiscordRole[] => []),
    ]);

    if (inspection.installationStatus === 'not_installed') {
      return errorResponse(400, 'Intendant bot is not installed on the selected server.', 'BOT_NOT_INSTALLED');
    }
    if (inspection.guildNameFromBot) verifiedGuildName = inspection.guildNameFromBot;

    const targetCh = channels.find((ch) => ch.id === channelId && (ch.type === 0 || ch.type === 5));
    if (channels.length > 0 && !targetCh) {
      return errorResponse(
        400,
        'Selected channel was not found as a text or announcement channel inside that server.',
        'CHANNEL_NOT_IN_GUILD',
      );
    }
    if (targetCh?.name) verifiedChannelName = targetCh.name;

    if (targetCh) {
      const everyoneCanView = canViewerSeeChannel({
        channel: targetCh,
        guild: { id: guildId, name: verifiedGuildName ?? '', icon: null, owner_id: '', roles },
        viewerUserId: guildId,
        viewerMember: null,
        viewerIsOwnerFromOAuth: false,
        viewerGuildPermsFromOAuth: parseRawBits('1024'),
      });
      if (!everyoneCanView) {
        privacyVerified = true;
        privacyNote = '@everyone is denied View Channel on this destination.';
      } else {
        privacyVerified = false;
        privacyNote = 'Warning: @everyone can view this channel. Restrict it to owner-only or acknowledge explicitly before sending applicant details.';
      }
    }
  }

  const privacyAcknowledged = Boolean(body.privacyAcknowledged);
  if (!privacyVerified && !privacyAcknowledged) {
    return errorResponse(
      409,
      'This channel appears visible to @everyone. Choose a private owner channel or confirm explicit privacy acknowledgement.',
      'PRIVATE_CHANNEL_REQUIRED',
    );
  }

  const nextTemplate = body.template
    ? parseReviewCardTemplate(JSON.stringify(body.template))
    : existing.template ?? buildDefaultReviewCardTemplate();
  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO site_access_notification_config (
       id, guild_id, guild_name, channel_id, channel_name,
       privacy_verified, privacy_acknowledged, privacy_note, template_json, updated_by_user_id, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       guild_id = excluded.guild_id,
       guild_name = excluded.guild_name,
       channel_id = excluded.channel_id,
       channel_name = excluded.channel_name,
       privacy_verified = excluded.privacy_verified,
       privacy_acknowledged = excluded.privacy_acknowledged,
       privacy_note = excluded.privacy_note,
       template_json = excluded.template_json,
       updated_by_user_id = excluded.updated_by_user_id,
       updated_at = excluded.updated_at`,
  )
    .bind(
      guildId,
      verifiedGuildName ?? guildId,
      channelId,
      verifiedChannelName ?? channelId,
      privacyVerified ? 1 : 0,
      privacyAcknowledged ? 1 : 0,
      privacyNote,
      JSON.stringify(nextTemplate),
      admin.auth.session.user_id,
      nowIso,
    )
    .run();

  return jsonResponse({
    ok: true,
    config: await readNotificationConfig(env.DB),
  });
}

export async function handleAdminSendTestNotification(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const config = await readNotificationConfig(env.DB);
  if (!config.guildId || !config.channelId) {
    return errorResponse(400, 'Configure and save a review channel destination first.', 'NOTIFICATION_UNCONFIGURED');
  }
  if (!config.privacyVerified && !config.privacyAcknowledged) {
    return errorResponse(409, 'Confirm review channel privacy before sending test cards.', 'PRIVATE_CHANNEL_REQUIRED');
  }
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return errorResponse(503, 'DISCORD_BOT_TOKEN is not configured.', 'BOT_UNCONFIGURED');
  }

  const nowIso = new Date().toISOString();
  const syntheticApp: SiteAccessApplicationRecord = {
    id: 'synthetic_test',
    userId: '000000000000000000',
    status: 'pending',
    revision: 1,
    username: 'synthetic_applicant',
    globalName: 'Synthetic Preview Applicant',
    avatarHash: null,
    purpose: 'Previewing Components V2 review card layout before enabling live notifications.',
    selectedGuildId: config.guildId,
    selectedGuildName: config.guildName,
    notes: 'Synthetic test payload — buttons are disabled and cannot grant access.',
    guildSnapshot: [{ id: config.guildId, name: config.guildName ?? 'Server', iconHash: null, authority: 'owner', permissions: '8' }],
    guildSnapshotPartial: false,
    guildSnapshotAt: nowIso,
    snapshotRedactedAt: null,
    internalNote: null,
    publicReason: null,
    canReapply: false,
    cooldownUntil: null,
    decidedByUserId: null,
    decidedSource: null,
    decidedAt: null,
    submittedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    delivery: null,
    events: [],
  };

  const payload = buildReviewCardV2Payload({
    application: syntheticApp,
    template: config.template,
    appOrigin: resolveAppOrigin(request, env),
    syntheticTest: true,
  });

  const resp = await fetcher(`https://discord.com/api/v10/channels/${config.channelId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    redirect: 'manual',
    signal: AbortSignal.timeout(4500),
  });

  const deliveryId = `san_test_${crypto.randomUUID()}`;
  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => null)) as { message?: string } | null;
    const msg = errJson?.message ?? `Discord returned HTTP ${resp.status}.`;
    await env.DB.prepare(
      `INSERT INTO site_access_notification_deliveries (
         id, application_id, guild_id, channel_id, discord_message_id, discord_message_url,
         is_synthetic_test, status, synced_status, error_message, attempt_count, last_attempt_at, created_at, updated_at
       ) VALUES (?, 'synthetic_test', ?, ?, NULL, NULL, 1, 'failed', NULL, ?, 1, ?, ?, ?)`,
    )
      .bind(deliveryId, config.guildId, config.channelId, msg, nowIso, nowIso, nowIso)
      .run();
    return errorResponse(502, `Test card delivery failed: ${msg}`, 'DISCORD_DELIVERY_FAILED');
  }

  const msgJson = (await resp.json().catch(() => null)) as { id?: string } | null;
  const msgId = msgJson?.id ?? null;
  const msgUrl = msgId
    ? `https://discord.com/channels/${config.guildId}/${config.channelId}/${msgId}`
    : null;

  await env.DB.prepare(
    `INSERT INTO site_access_notification_deliveries (
       id, application_id, guild_id, channel_id, discord_message_id, discord_message_url,
       is_synthetic_test, status, synced_status, error_message, attempt_count, last_attempt_at, created_at, updated_at
     ) VALUES (?, 'synthetic_test', ?, ?, ?, ?, 1, 'sent', 'pending', NULL, 1, ?, ?, ?)`,
  )
    .bind(deliveryId, config.guildId, config.channelId, msgId, msgUrl, nowIso, nowIso, nowIso)
    .run();

  return jsonResponse({ ok: true, messageId: msgId, messageUrl: msgUrl });
}
