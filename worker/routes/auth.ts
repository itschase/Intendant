import type { SessionResponse } from '../../shared/types';
import {
  constantTimeEqual,
  decryptString,
  encryptString,
  randomToken,
  sha256Base64Url,
  sha256Hex,
} from '../lib/crypto';
import {
  exchangeDiscordCode,
  fetchDiscordCurrentUser,
  type FetchLike,
} from '../lib/discord-api';
import {
  buildCookie,
  errorResponse,
  isConfiguredValue,
  isHttpsRequest,
  isOAuthConfigured,
  jsonResponse,
  parseCookies,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import { resolveUserSiteAccessSnapshot } from '../lib/site-access';
import { sanitizeAppReturnPath } from '../../src/lib/routing';
import type { Env, SessionRow } from '../types';

export const SESSION_COOKIE_NAME = 'intendant_session';
export const OAUTH_NONCE_COOKIE_NAME = 'intendant_oauth_nonce';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface AuthenticatedContext {
  session: SessionRow;
  accessToken: string;
  csrfToken: string;
}

export async function deriveCsrfToken(
  sessionToken: string,
  sessionSecret: string,
): Promise<string> {
  return sha256Base64Url(`csrf:${sessionToken}:${sessionSecret}`);
}

export async function resolveAuthenticatedSession(
  request: Request,
  env: Env,
): Promise<AuthenticatedContext | null> {
  if (!isOAuthConfigured(env) || !env.SESSION_SECRET || !env.TOKEN_ENCRYPTION_KEY) {
    return null;
  }

  const cookies = parseCookies(request.headers.get('cookie'));
  const sessionToken = cookies[SESSION_COOKIE_NAME];
  if (!sessionToken || sessionToken.length < 24) {
    return null;
  }

  const sessionId = await sha256Hex(sessionToken);
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT id, user_id, username, global_name, avatar_hash,
            access_token_encrypted, refresh_token_encrypted,
            token_expires_at, csrf_token_hash, expires_at, revoked_at
     FROM sessions
     WHERE id = ?`,
  )
    .bind(sessionId)
    .first<SessionRow>();

  if (!row || row.revoked_at !== null || row.expires_at <= now || !row.access_token_encrypted) {
    return null;
  }

  try {
    const accessToken = await decryptString(
      row.access_token_encrypted,
      env.TOKEN_ENCRYPTION_KEY,
    );
    const csrfToken = await deriveCsrfToken(sessionToken, env.SESSION_SECRET);
    const expectedCsrfHash = await sha256Hex(csrfToken);
    if (!constantTimeEqual(expectedCsrfHash, row.csrf_token_hash)) {
      return null;
    }
    return { session: row, accessToken, csrfToken };
  } catch {
    return null;
  }
}

export async function handleAuthLogin(request: Request, env: Env): Promise<Response> {
  if (!isOAuthConfigured(env) || !env.DISCORD_CLIENT_ID || !env.DISCORD_REDIRECT_URI || !env.TOKEN_ENCRYPTION_KEY) {
    return errorResponse(
      503,
      'Discord OAuth is not configured in this Worker environment.',
      'OAUTH_NOT_CONFIGURED',
    );
  }

  const state = randomToken(32);
  const codeVerifier = randomToken(32);
  const browserNonce = randomToken(32);

  const [stateHash, browserNonceHash, codeChallenge, encryptedVerifier] = await Promise.all([
    sha256Hex(state),
    sha256Hex(browserNonce),
    sha256Base64Url(codeVerifier),
    encryptString(codeVerifier, env.TOKEN_ENCRYPTION_KEY),
  ]);

  const reqUrl = new URL(request.url);
  const safeReturnTo = sanitizeAppReturnPath(reqUrl.searchParams.get('returnTo'));

  const now = Date.now();
  const expiresAt = now + OAUTH_STATE_TTL_MS;

  await env.DB.prepare(
    `INSERT INTO oauth_states (
       state_hash, code_verifier_encrypted, browser_nonce_hash, return_to, expires_at, consumed_at, created_at
     )
     VALUES (?, ?, ?, ?, ?, NULL, ?)`,
  )
    .bind(stateHash, encryptedVerifier, browserNonceHash, safeReturnTo, expiresAt, now)
    .run();

  const authorizeUrl = new URL('https://discord.com/oauth2/authorize');
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('client_id', env.DISCORD_CLIENT_ID);
  authorizeUrl.searchParams.set('scope', 'identify guilds');
  authorizeUrl.searchParams.set('redirect_uri', env.DISCORD_REDIRECT_URI);
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('code_challenge', codeChallenge);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');

  const secure = isHttpsRequest(request, env);
  const headers = new Headers();
  headers.set('Location', authorizeUrl.toString());
  headers.set('Cache-Control', 'no-store');
  headers.append(
    'Set-Cookie',
    buildCookie(OAUTH_NONCE_COOKIE_NAME, browserNonce, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/api/auth',
      maxAge: Math.floor(OAUTH_STATE_TTL_MS / 1000),
    }),
  );

  return new Response(null, { status: 302, headers });
}

export async function handleAuthCallback(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isOAuthConfigured(env) || !env.SESSION_SECRET || !env.TOKEN_ENCRYPTION_KEY) {
    return errorResponse(503, 'Discord OAuth is not configured.', 'OAUTH_NOT_CONFIGURED');
  }

  const url = new URL(request.url);
  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    return errorResponse(400, 'Discord authorization was canceled or denied.', 'OAUTH_DENIED');
  }

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const cookies = parseCookies(request.headers.get('cookie'));
  const browserNonce = cookies[OAUTH_NONCE_COOKIE_NAME];

  if (!code || !state || !browserNonce) {
    return errorResponse(400, 'Missing OAuth state, code, or session binding.', 'INVALID_OAUTH_CALLBACK');
  }

  const [stateHash, browserNonceHash] = await Promise.all([
    sha256Hex(state),
    sha256Hex(browserNonce),
  ]);

  const now = Date.now();
  const stateRow = await env.DB.prepare(
    `SELECT state_hash, code_verifier_encrypted, browser_nonce_hash, return_to, expires_at, consumed_at
     FROM oauth_states
     WHERE state_hash = ?`,
  )
    .bind(stateHash)
    .first<{
      state_hash: string;
      code_verifier_encrypted: string;
      browser_nonce_hash: string;
      return_to: string | null;
      expires_at: number;
      consumed_at: number | null;
    }>();

  if (
    !stateRow ||
    stateRow.consumed_at !== null ||
    stateRow.expires_at <= now ||
    !constantTimeEqual(browserNonceHash, stateRow.browser_nonce_hash)
  ) {
    return errorResponse(400, 'OAuth state is invalid, expired, or already used.', 'INVALID_OAUTH_STATE');
  }

  const consumeResult = await env.DB.prepare(
    `UPDATE oauth_states
     SET consumed_at = ?
     WHERE state_hash = ? AND consumed_at IS NULL AND expires_at > ?`,
  )
    .bind(now, stateHash, now)
    .run();

  if ((consumeResult.meta?.changes ?? 0) !== 1) {
    return errorResponse(400, 'OAuth state could not be consumed.', 'OAUTH_STATE_REPLAY');
  }

  let codeVerifier: string;
  try {
    codeVerifier = await decryptString(
      stateRow.code_verifier_encrypted,
      env.TOKEN_ENCRYPTION_KEY,
    );
  } catch {
    return errorResponse(500, 'Failed to unwrap OAuth PKCE verifier.', 'OAUTH_VERIFIER_ERROR');
  }

  let tokenPayload: {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope: string;
  };
  let discordUser;
  try {
    tokenPayload = await exchangeDiscordCode(env, code, codeVerifier, fetcher);
    discordUser = await fetchDiscordCurrentUser(tokenPayload.access_token, fetcher);
  } catch {
    return errorResponse(502, 'Could not complete Discord sign-in.', 'DISCORD_TOKEN_EXCHANGE_FAILED');
  }

  const sessionToken = randomToken(32);
  const sessionId = await sha256Hex(sessionToken);
  const csrfToken = await deriveCsrfToken(sessionToken, env.SESSION_SECRET);
  const csrfTokenHash = await sha256Hex(csrfToken);

  const [encryptedAccess, encryptedRefresh] = await Promise.all([
    encryptString(tokenPayload.access_token, env.TOKEN_ENCRYPTION_KEY),
    tokenPayload.refresh_token
      ? encryptString(tokenPayload.refresh_token, env.TOKEN_ENCRYPTION_KEY)
      : Promise.resolve(null),
  ]);

  const tokenExpiresAt = now + tokenPayload.expires_in * 1000;
  const sessionExpiresAt = now + SESSION_TTL_MS;

  await env.DB.prepare(
    `INSERT INTO sessions (
       id, user_id, username, global_name, avatar_hash,
       access_token_encrypted, refresh_token_encrypted, token_expires_at,
       csrf_token_hash, expires_at, revoked_at, created_at, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(
      sessionId,
      discordUser.id,
      discordUser.username,
      discordUser.global_name ?? null,
      discordUser.avatar ?? null,
      encryptedAccess,
      encryptedRefresh,
      tokenExpiresAt,
      csrfTokenHash,
      sessionExpiresAt,
      now,
      now,
    )
    .run();

  const secure = isHttpsRequest(request, env);
  const redirectTarget = env.APP_ORIGIN && !env.APP_ORIGIN.startsWith('REPLACE_WITH_')
    ? env.APP_ORIGIN.replace(/\/+$/, '')
    : url.origin;
  let safeReturnTo = sanitizeAppReturnPath(stateRow.return_to);

  // Enforce site access gate on post-login destination
  const access = await resolveUserSiteAccessSnapshot(env, discordUser.id, { nowMs: now });
  if (safeReturnTo.startsWith('/admin') && !access.isMaster) {
    safeReturnTo = access.allowed ? '/app' : '/apply';
  } else if (safeReturnTo.startsWith('/app') && !access.allowed) {
    safeReturnTo = '/apply';
  } else if (safeReturnTo === '/' && access.allowed && !stateRow.return_to) {
    safeReturnTo = '/app';
  }

  const headers = new Headers();
  headers.set('Location', `${redirectTarget}${safeReturnTo}`);
  headers.set('Cache-Control', 'no-store');
  headers.append(
    'Set-Cookie',
    buildCookie(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    }),
  );
  headers.append(
    'Set-Cookie',
    buildCookie(OAUTH_NONCE_COOKIE_NAME, '', {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/api/auth',
      maxAge: 0,
    }),
  );

  return new Response(null, { status: 302, headers });
}

export async function handleAuthSession(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const configured = isOAuthConfigured(env);
  const turnstileSiteKey = isConfiguredValue(env.TURNSTILE_SITE_KEY) ? env.TURNSTILE_SITE_KEY! : null;

  if (!configured) {
    const access = await resolveUserSiteAccessSnapshot(env, null);
    const body: SessionResponse = {
      authenticated: false,
      configured: false,
      user: null,
      csrfToken: null,
      access,
      turnstileSiteKey,
    };
    return jsonResponse(body, { headers: { 'Cache-Control': 'no-store' } });
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    const access = await resolveUserSiteAccessSnapshot(env, null);
    const body: SessionResponse = {
      authenticated: false,
      configured: true,
      user: null,
      csrfToken: null,
      access,
      turnstileSiteKey,
    };
    return jsonResponse(body, { headers: { 'Cache-Control': 'no-store' } });
  }

  const includePendingCount = new URL(request.url).searchParams.get('includePendingCount') === '1';

  // Profile cosmetics are optional. A slow or unavailable Discord API cannot invalidate the local session.
  const [profile, access] = await Promise.all([
    fetchDiscordCurrentUser(auth.accessToken, fetcher, 1300).catch(() => null),
    resolveUserSiteAccessSnapshot(env, auth.session.user_id, { includePendingCount }),
  ]);
  const appearance = profile?.id === auth.session.user_id ? profile : null;
  const hash = (value: unknown) => typeof value === 'string' && /^(?:a_)?[a-f0-9]{32}$/i.test(value) ? value : null;
  const decoration = appearance?.avatar_decoration_data?.asset;
  const accent = appearance?.accent_color;
  const body: SessionResponse = {
    authenticated: true,
    configured: true,
    user: {
      id: auth.session.user_id,
      username: auth.session.username,
      globalName: auth.session.global_name,
      avatarHash: appearance ? hash(appearance.avatar) : auth.session.avatar_hash,
      bannerHash: hash(appearance?.banner),
      accentColor: typeof accent === 'number' && Number.isInteger(accent) && accent >= 0 && accent <= 0xffffff ? accent : null,
      avatarDecorationAsset: typeof decoration === 'string' && /^a_[a-f0-9]{32}$/i.test(decoration) ? decoration : null,
    },
    csrfToken: auth.csrfToken,
    access,
    turnstileSiteKey,
  };
  return jsonResponse(body, { headers: { 'Cache-Control': 'no-store' } });
}

export async function handleAuthLogout(
  request: Request,
  env: Env,
): Promise<Response> {
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Not authenticated.', 'UNAUTHENTICATED');
  }

  if (!verifySameOrigin(request, env)) {
    return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  }

  const csrfValid = await verifyCsrfHeader(request, auth.session.csrf_token_hash);
  if (!csrfValid) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }

  const now = Date.now();
  const allSessions = new URL(request.url).searchParams.get('scope') === 'account';
  await env.DB.prepare(
    `UPDATE sessions
     SET revoked_at = ?, access_token_encrypted = '', refresh_token_encrypted = NULL, updated_at = ?
     WHERE ${allSessions ? 'user_id' : 'id'} = ? AND revoked_at IS NULL`,
  )
    .bind(now, now, allSessions ? auth.session.user_id : auth.session.id)
    .run();

  const secure = isHttpsRequest(request, env);
  const headers = new Headers();
  headers.append(
    'Set-Cookie',
    buildCookie(SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: 0,
    }),
  );

  return jsonResponse({ ok: true }, { headers });
}
