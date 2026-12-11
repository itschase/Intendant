import { handleMemberRoleBatch } from './routes/member-role-batch';
import { handleRoleReorder } from './routes/role-reorder';
import { handleBatchRoleDisplay } from './routes/batch-role-display';
import { handleDeliveryDiagnostics } from './routes/delivery-diagnostics';
import { youtubeAlertCron, runYouTubeAlerts } from './lib/youtube-alert-maintenance';
import { scheduledTasksCron } from './lib/studio-schedule-delivery';
import { handleCreatorTeams } from './routes/creator-teams';
import { handleMemberPerks, handleMemberPerkClaim } from './routes/member-perks';
import { handleDiscordDestinations } from './routes/discord-destinations';
import { handleStickyMessages } from './routes/sticky-messages';
import { handleChannelAutomations } from './routes/channel-automations';
import { handleContentBundleCollection, handleDeleteContentBundle } from './routes/content-bundles';
import { handleNetworkRoleSync } from './routes/network-role-sync';
import { handleCreatorHub } from './routes/creator-hub';
import { creatorHubRefreshCron, runCreatorHubRefresh } from './lib/creator-hub-refresh';
import { handleNetworkConsole } from './routes/network-console';
import { handleNetworkProfiles } from './routes/network-profiles';
import { handleNetworkEventLogging } from './routes/network-event-logging';
import { handleRolePanels } from './routes/role-panels';
import { handleColorRoles } from './routes/color-roles';
import { handleBrandKits } from './routes/brand-kits';
import { runJoinRoleReadback } from './lib/role-delivery-readback';
import { runStatsCounterRefresh } from './lib/stats-counter-refresh';
import { runReactionRoleTick } from './lib/reaction-role-tick';
import { handleReactionRoles } from './routes/reaction-roles';
import { handleColorPalettes } from './routes/color-palettes';
import { communityIntakePath, receiverPairingPath } from '../shared/community-ingest-auth';
import { handleReceiverPairing } from './routes/community-receiver-pairing';
import { handleCommunityIngest } from './routes/community-ingest';
import { handlePersistentRoles } from './routes/persistent-roles';
import { handleCommunityAutoRoles } from './routes/community-auto-roles';
import { createAutoRoleDiscord } from './lib/community-auto-role-discord';
import { runAutoRoleTick } from './lib/community-auto-role-tick';
import { handleCommunityStats } from './routes/community-stats';
import { runCommunityMaintenance } from './lib/community-maintenance';
import { handleAnnouncements } from './routes/announcements';
import { runAnnouncementTick } from './lib/announcement-tick';
import type { FetchLike } from './lib/discord-api';
import { errorResponse, isValidSnowflake } from './lib/http';
import { handleModeration } from './routes/moderation';
import { runScheduledTasks } from './lib/social-providers';
import {
  handleAuthCallback,
  handleAuthLogin,
  handleAuthLogout,
  handleAuthSession,
} from './routes/auth';
import {
  handleGetGuildAppearance,
  handleResetGuildAppearance,
  handleUpdateGuildAppearance,
} from './routes/appearance';
import {
  handleCreateEmbedTemplate,
  handleDeleteEmbedPublication,
  handleDuplicateEmbedTemplate,
  handleEditEmbedPublication,
  handleGetEmbedPublication,
  handleExportEmbedTemplate,
  handleGetEmbedsWorkspace,
  handleManageScheduledPublication,
  handlePublishEmbedToDiscord,
  handlePublishTemplateRevision,
  handleReconcileEmbedPublication,
  handleUpdateEmbedTemplate,
} from './routes/embeds';
import {
  authorizeGuildLive,
  handleAcknowledgeGuildIssue,
  handleGetAuditEventDetail,
  handleGetDiscordNativeAuditLog,
  handleGetGuildDetail,
  handleGetGuildRoles,
  handleGetInstallUrl,
  handleListGuildIssues,
  handleListGuilds,
  handleRefreshDiagnostics,
  handleReopenGuildIssue,
  handleUpdateGuildSettings,
} from './routes/guilds';
import { handleDiscordInteraction } from './routes/interactions';
import {
  handleGetGuildMembers,
  handleGetMemberChannelAccess,
} from './routes/members';
import {
  handleGetNotifications,
  handleMarkNotificationRead,
  handleSendStaffNotification,
  handleUpdateNotificationPreferences,
} from './routes/notifications';
import { handleSocialDeliveryMessageEdit } from './routes/social-delivery-edit';
import {
  handleCreateSocialRule,
  handleDeleteSocialDeliveryMessage,
  handleSocialDeliveryHistory,
  handleGetSocialWorkspace,
  handleYouTubeUploads,
  handleTestOrCheckSocialRule,
  handleTwitchEventSubWebhook,
  handleUpdateOrDeleteSocialRule,
  handleYouTubePubSubWebhook,
} from './routes/social';
import {
  handleCreateManagedWebhook,
  handleGuildMediaUploadOrDelete,
  handleSenderProfiles,
  handleServeGuildMediaContent,
  handleUpdateOrDeleteWebhook,
  handleVerifyExistingWebhook,
} from './routes/webhooks';
import {
  handleAdminAllowlistUser,
  handleAdminCutover,
  handleAdminDecideApplication,
  handleAdminGetNotificationChannels,
  handleAdminGetOrUpdateNotifications,
  handleAdminGetOverview,
  handleAdminInspectServer,
  handleAdminListApplications,
  handleAdminListServers,
  handleAdminListUsers,
  handleAdminRedactApplicationSnapshot,
  handleAdminDeleteApplication,
  handleAdminRetryApplicationNotify,
  handleAdminRevokeUser,
  handleAdminSendTestNotification,
  handleAdminUpdateOwnerProfile,
  handleGetAccessStatus,
  handleSubmitAccessApplication,
} from './routes/site-access';
import {
  handleAdminCreatePage,
  handleAdminDeletePage,
  handleAdminDeleteSiteMedia,
  handleAdminExportSiteArchive,
  handleAdminGetPageDetail,
  handleAdminGetPagesWorkspace,
  handleAdminImportSiteArchive,
  handleAdminPublishRelease,
  handleAdminActivateRelease,
  handleAdminEditorPublisherStatus,
  handleAdminEditorPublishStep,
  handleAdminRedirects,
  handleAdminRollbackRelease,
  handleAdminUpdatePage,
  handleAdminUpdateSiteLayout,
  handleAdminUploadSiteMedia,
  handlePublicSiteProjection,
  handleServeSiteMedia,
} from './routes/site-pages';
import { handleNetworkSocialDestinations } from './routes/network-social-alerts';
import { createServerPermissionCheck, isServerRecoveryRequest, serverPermissionResponse } from './lib/server-permission-lock';
import { authorizeProtectedSiteRequest } from './lib/site-access';
import type { Env } from './types';

export const communityAnnouncementCron = '* * * * *';
export const communityMaintenanceCron = '17 * * * *';
export { scheduledTasksCron };

export interface WorkerHandlerDeps {
  fetcher?: FetchLike;
  nowMs?: number;
}

export function createWorkerHandler(deps: WorkerHandlerDeps = {}) {
  const baseFetcher = deps.fetcher ?? fetch;

  return {
    async scheduled(event: Pick<ScheduledController, 'cron'> & Partial<Pick<ScheduledController, 'scheduledTime'>>, env: Env): Promise<void> {
      const fetcher = baseFetcher;
      if (event.cron === youtubeAlertCron) {
        await runYouTubeAlerts(env, fetcher, deps.nowMs ?? Date.now());
        return;
      }
      if (event.cron === creatorHubRefreshCron) {
        await runCreatorHubRefresh(env, fetcher, event.scheduledTime ?? deps.nowMs, deps.nowMs);
        return;
      }
      if (event.cron === communityAnnouncementCron) {
        await runAnnouncementTick(env, fetcher, deps.nowMs);
        await runAutoRoleTick(env, fetcher, deps.nowMs);
        await runJoinRoleReadback(env, fetcher, deps.nowMs);
        await runReactionRoleTick(env, fetcher, deps.nowMs);
        await runStatsCounterRefresh(env, fetcher, deps.nowMs);
        return;
      }
      if (event.cron === communityMaintenanceCron) {
        await runCommunityMaintenance(env, deps.nowMs);
        return;
      }
      if (event.cron === scheduledTasksCron) await runScheduledTasks(env, fetcher);
    },

    async fetch(
      request: Request,
      env: Env,
      ctx?: { waitUntil(promise: Promise<unknown>): void },
    ): Promise<Response> {
      const url = new URL(request.url);
      const { pathname } = url;
      // The permission lock and feature handler both verify the operator. Share
      // only the successful, identical Discord guild-list read within this request.
      const guildLists = new Map<string, Promise<Response>>();
      const fetcher: FetchLike = async (input, init) => {
        if (typeof input !== 'string' || input !== 'https://discord.com/api/v10/users/@me/guilds?with_counts=false'
          || (init?.method && init.method !== 'GET')) return baseFetcher(input, init);
        const authorization = new Headers(init?.headers).get('Authorization');
        if (!authorization?.startsWith('Bearer ')) return baseFetcher(input, init);
        let pending = guildLists.get(authorization);
        if (!pending) {
          pending = baseFetcher(input, init);
          guildLists.set(authorization, pending);
        }
        try {
          const response = await pending;
          if (!response.ok) guildLists.delete(authorization);
          return response.ok ? response.clone() : response;
        } catch (error) {
          guildLists.delete(authorization);
          throw error;
        }
      };

      if (pathname === '/.well-known/discord' && (request.method === 'GET' || request.method === 'HEAD')) {
        return new Response(request.method === 'HEAD' ? null : 'dh=96c01a04dd8781af9dcb5d73b26b3b2a9fef128a', {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        });
      }

      // URL preserves malformed percent sequences. Reject them before any
      // route decodes an ID or token, without changing valid route matching.
      if (pathname.startsWith('/api/') && pathname.includes('%')) {
        try {
          decodeURI(pathname);
        } catch {
          return errorResponse(400, 'Invalid URL path encoding.', 'INVALID_PATH_ENCODING');
        }
      }

      if (pathname === receiverPairingPath && request.method === 'POST') {
        return handleReceiverPairing(request, env, deps.nowMs);
      }
      if (pathname === communityIntakePath && request.method === 'POST') {
        return handleCommunityIngest(request, env, deps.nowMs, {
          waitUntil: ctx?.waitUntil ? (promise) => ctx.waitUntil(promise) : undefined,
          fetcher,
        });
      }

      // --- Public Website Projection & Safe Site Media ---
      if (pathname === '/api/site/public' && request.method === 'GET') {
        return handlePublicSiteProjection(request, env);
      }
      const siteMediaMatch = /^\/api\/site\/media\/([^/]+)$/.exec(pathname);
      if (siteMediaMatch && request.method === 'GET') {
        return handleServeSiteMedia(request, env, decodeURIComponent(siteMediaMatch[1]));
      }

      // --- Site Access Application & Status (authenticated non-admin users) ---
      if (pathname === '/api/access/status' && request.method === 'GET') {
        return handleGetAccessStatus(request, env, fetcher);
      }
      if (pathname === '/api/access/apply' && request.method === 'POST') {
        return handleSubmitAccessApplication(request, env, fetcher, ctx);
      }

      // --- Owner-Only Site Administration & Page Builder ---
      if (pathname === '/api/admin/overview' && request.method === 'GET') {
        return handleAdminGetOverview(request, env);
      }
      if (pathname === '/api/admin/access/cutover' && request.method === 'POST') {
        return handleAdminCutover(request, env);
      }
      if (pathname === '/api/admin/owner-profile' && request.method === 'PATCH') {
        return handleAdminUpdateOwnerProfile(request, env, fetcher);
      }
      if (pathname === '/api/admin/servers' && request.method === 'GET') {
        return handleAdminListServers(request, env, fetcher);
      }
      const adminServerInspect = /^\/api\/admin\/servers\/([^/]+)\/inspect$/.exec(pathname);
      if (adminServerInspect && request.method === 'GET') {
        return handleAdminInspectServer(request, env, adminServerInspect[1], fetcher);
      }
      if (pathname === '/api/admin/access/applications' && request.method === 'GET') {
        return handleAdminListApplications(request, env);
      }
      const adminAppDelete = /^\/api\/admin\/access\/applications\/([^/]+)$/.exec(pathname);
      if (adminAppDelete && request.method === 'DELETE') {
        return handleAdminDeleteApplication(request, env, decodeURIComponent(adminAppDelete[1]), fetcher);
      }
      const adminAppDecide = /^\/api\/admin\/access\/applications\/([^/]+)\/decide$/.exec(pathname);
      if (adminAppDecide && request.method === 'POST') {
        return handleAdminDecideApplication(request, env, decodeURIComponent(adminAppDecide[1]), fetcher);
      }
      const adminAppRetry = /^\/api\/admin\/access\/applications\/([^/]+)\/retry-notify$/.exec(pathname);
      if (adminAppRetry && request.method === 'POST') {
        return handleAdminRetryApplicationNotify(request, env, decodeURIComponent(adminAppRetry[1]), fetcher);
      }
      const adminAppRedact = /^\/api\/admin\/access\/applications\/([^/]+)\/redact-snapshot$/.exec(pathname);
      if (adminAppRedact && request.method === 'POST') {
        return handleAdminRedactApplicationSnapshot(request, env, decodeURIComponent(adminAppRedact[1]));
      }
      if (pathname === '/api/admin/access/users' && request.method === 'GET') {
        return handleAdminListUsers(request, env);
      }
      if (pathname === '/api/admin/access/users' && request.method === 'POST') {
        return handleAdminAllowlistUser(request, env, fetcher);
      }
      const adminUserRevoke = /^\/api\/admin\/access\/users\/([^/]+)\/revoke$/.exec(pathname);
      if (adminUserRevoke && request.method === 'POST') {
        return handleAdminRevokeUser(request, env, adminUserRevoke[1], fetcher);
      }
      if (pathname === '/api/admin/access/notifications/channels' && request.method === 'GET') {
        return handleAdminGetNotificationChannels(request, env, fetcher);
      }
      if (pathname === '/api/admin/access/notifications' && (request.method === 'GET' || request.method === 'PATCH')) {
        return handleAdminGetOrUpdateNotifications(request, env, fetcher);
      }
      if (pathname === '/api/admin/access/notifications/test' && request.method === 'POST') {
        return handleAdminSendTestNotification(request, env, fetcher);
      }

      if (pathname === '/api/admin/pages' && request.method === 'GET') {
        return handleAdminGetPagesWorkspace(request, env);
      }
      if (pathname === '/api/admin/pages' && request.method === 'POST') {
        return handleAdminCreatePage(request, env);
      }
      if (pathname === '/api/admin/pages/site' && request.method === 'PATCH') {
        return handleAdminUpdateSiteLayout(request, env);
      }
      if (pathname === '/api/admin/pages/redirects' && (request.method === 'POST' || request.method === 'DELETE')) {
        return handleAdminRedirects(request, env);
      }
      if (pathname === '/api/admin/pages/media' && request.method === 'POST') {
        return handleAdminUploadSiteMedia(request, env);
      }
      const adminMediaDelete = /^\/api\/admin\/pages\/media\/([^/]+)$/.exec(pathname);
      if (adminMediaDelete && request.method === 'DELETE') {
        return handleAdminDeleteSiteMedia(request, env, decodeURIComponent(adminMediaDelete[1]));
      }
      if (pathname === '/api/admin/pages/releases' && request.method === 'POST') {
        return handleAdminPublishRelease(request, env, fetcher);
      }
      const adminReleaseRollback = /^\/api\/admin\/pages\/releases\/([^/]+)\/rollback$/.exec(pathname);
      if (pathname === '/api/admin/pages/publisher' && request.method === 'GET') {
        return handleAdminEditorPublisherStatus(request, env, fetcher);
      }
      const adminDirectPublish = /^\/api\/admin\/pages\/releases\/([^/]+)\/publish$/.exec(pathname);
      if (adminDirectPublish && request.method === 'POST') {
        return handleAdminEditorPublishStep(request, env, decodeURIComponent(adminDirectPublish[1]), fetcher, ctx);
      }
      const adminReleaseActivate = /^\/api\/admin\/pages\/releases\/([^/]+)\/activate$/.exec(pathname);
      if (adminReleaseActivate && request.method === 'POST') {
        return handleAdminActivateRelease(request, env, decodeURIComponent(adminReleaseActivate[1]), fetcher);
      }
      if (adminReleaseRollback && request.method === 'POST') {
        return handleAdminRollbackRelease(request, env, decodeURIComponent(adminReleaseRollback[1]), fetcher);
      }
      if (pathname === '/api/admin/pages/export' && request.method === 'GET') {
        return handleAdminExportSiteArchive(request, env);
      }
      if (pathname === '/api/admin/pages/import' && request.method === 'POST') {
        return handleAdminImportSiteArchive(request, env);
      }
      const adminPageDetail = /^\/api\/admin\/pages\/([^/]+)$/.exec(pathname);
      if (adminPageDetail) {
        const pid = decodeURIComponent(adminPageDetail[1]);
        if (request.method === 'GET') return handleAdminGetPageDetail(request, env, pid);
        if (request.method === 'PATCH') return handleAdminUpdatePage(request, env, pid);
        if (request.method === 'DELETE') return handleAdminDeletePage(request, env, pid);
      }

      // Centralized default-deny site access gate on all operator /api/guilds* routes.
      // Preserves member-facing claim portals (/member-perks/:perkId, /creator-teams/:teamId)
      // and /api/media/public/* / interactions / webhooks / gateway intake outside /api/guilds*.
      if (pathname === '/api/guilds' || pathname.startsWith('/api/guilds/')) {
        const isMemberPerkClaim = /^\/api\/guilds\/[^/]+\/community\/member-perks\/[^/]+$/.test(pathname);
        const isMemberCreatorTeamPortal = /^\/api\/guilds\/[^/]+\/creator-teams\/[^/]+$/.test(pathname);
        if (!isMemberPerkClaim && !isMemberCreatorTeamPortal) {
          const siteAuth = await authorizeProtectedSiteRequest(request, env);
          if (!siteAuth.ok) return siteAuth.response;
          const guildPath = /^\/api\/guilds\/([^/]+)(\/.*)?$/.exec(pathname);
          if (env.REQUIRE_BOT_ADMINISTRATOR === 'true' && guildPath && !isServerRecoveryRequest(request.method, guildPath[2] ?? '')) {
            const guildId = guildPath[1];
            if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
            const auth = siteAuth.auth;
            if (!auth) return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
            const authority = await authorizeGuildLive(auth, env, guildId, fetcher, { recoverWhenGuildListUnavailable: true });
            if (!authority.ok) return authority.response;
            const blocked = serverPermissionResponse(await createServerPermissionCheck(env, fetcher)(guildId));
            if (blocked) return blocked;
          }
        }
      }

      const discordDestinations = /^\/api\/guilds\/([^/]+)\/discord-destinations$/.exec(pathname);
      if (discordDestinations) return handleDiscordDestinations(request, env, discordDestinations[1], fetcher);

      const stickyMessages = /^\/api\/guilds\/([^/]+)\/sticky-messages$/.exec(pathname);
      if (stickyMessages) return handleStickyMessages(request, env, stickyMessages[1], fetcher, deps.nowMs);
      const channelAutomations = /^\/api\/guilds\/([^/]+)\/channel-automations$/.exec(pathname);
      if (channelAutomations) return handleChannelAutomations(request, env, channelAutomations[1], fetcher, deps.nowMs);

      const creatorTeams = /^\/api\/guilds\/([^/]+)\/creator-teams(?:\/([^/]+))?$/.exec(pathname);
      if (creatorTeams) return handleCreatorTeams(request, env, creatorTeams[1], creatorTeams[2] ?? null, fetcher);
      const creatorHub = /^\/api\/guilds\/([^/]+)\/creator-hub$/.exec(pathname);
      if (creatorHub) return handleCreatorHub(request, env, creatorHub[1], fetcher);
      const networkLogging = /^\/api\/guilds\/([^/]+)\/network\/logging$/.exec(pathname);
      if (networkLogging) return handleNetworkEventLogging(request, env, networkLogging[1], fetcher);
      const networks = /^\/api\/guilds\/([^/]+)\/network$/.exec(pathname);
      if (networks) return handleNetworkConsole(request, env, networks[1], fetcher);
      const networkProfiles = /^\/api\/guilds\/([^/]+)\/network-profile$/.exec(pathname);
      if (networkProfiles) return handleNetworkProfiles(request, env, networkProfiles[1], fetcher);
      const perks = /^\/api\/guilds\/([^/]+)\/community\/member-perks(?:\/([^/]+))?$/.exec(pathname);
      if (perks) {
        return perks[2] ? handleMemberPerkClaim(request, env, perks[1], perks[2], fetcher) : handleMemberPerks(request, env, perks[1], fetcher);
      }
      const rolePanels = /^\/api\/guilds\/([^/]+)\/community\/role-panels$/.exec(pathname);
      if (rolePanels) return handleRolePanels(request, env, rolePanels[1], fetcher);
      const colorRoles = /^\/api\/guilds\/([^/]+)\/community\/color-roles$/.exec(pathname);
      if (colorRoles) return handleColorRoles(request, env, colorRoles[1], fetcher);
      const brandKits = /^\/api\/guilds\/([^/]+)\/brand-kits$/.exec(pathname);
      if (brandKits) return handleBrandKits(request, env, brandKits[1], fetcher);

      const bundleCollection = /^\/api\/guilds\/([^/]+)\/content-bundles$/.exec(pathname);
      if (bundleCollection) return handleContentBundleCollection(request, env, bundleCollection[1], fetcher);
      const bundleItem = /^\/api\/guilds\/([^/]+)\/content-bundles\/([^/]+)$/.exec(pathname);
      if (bundleItem && request.method === 'DELETE') return handleDeleteContentBundle(request, env, bundleItem[1], bundleItem[2], fetcher);
      const roleSync = /^\/api\/guilds\/([^/]+)\/network\/role-sync$/.exec(pathname);
      if (roleSync) return handleNetworkRoleSync(request, env, roleSync[1], fetcher);

      const announcements = /^\/api\/guilds\/([^/]+)\/announcements$/.exec(pathname);
      if (announcements && ['GET', 'POST', 'PATCH'].includes(request.method)) {
        return handleAnnouncements(request, env, announcements[1], fetcher);
      }

      const palettes = /^\/api\/guilds\/([^/]+)\/color-palettes$/.exec(pathname);
      if (palettes) return handleColorPalettes(request, env, palettes[1], fetcher);

      const autoRoles = /^\/api\/guilds\/([^/]+)\/community\/auto-roles$/.exec(pathname);
      if (autoRoles) return handleCommunityAutoRoles(request, env, autoRoles[1], fetcher,
        createAutoRoleDiscord(env, fetcher), deps.nowMs);

      const persistentRoles = /^\/api\/guilds\/([^/]+)\/community\/persistent-roles$/.exec(pathname);
      if (persistentRoles) return handlePersistentRoles(request, env, persistentRoles[1], fetcher,
        createAutoRoleDiscord(env, fetcher), deps.nowMs);

      const reactionRoles = /^\/api\/guilds\/([^/]+)\/community\/reaction-roles$/.exec(pathname);
      if (reactionRoles) return handleReactionRoles(request, env, reactionRoles[1], fetcher, deps.nowMs);

      const stats = /^\/api\/guilds\/([^/]+)\/stats$/.exec(pathname);
      if (stats) return handleCommunityStats(request, env, stats[1], fetcher, deps.nowMs);

      if (pathname === '/interactions') {
        if (request.method !== 'POST') {
          return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
        }
        return handleDiscordInteraction(request, env, {
          fetcher,
          nowMs: deps.nowMs,
          context: ctx,
        });
      }

      if (pathname === '/api/webhooks/twitch' && request.method === 'POST') {
        return handleTwitchEventSubWebhook(request, env, fetcher, deps.nowMs);
      }

      if (pathname === '/api/webhooks/youtube' && (request.method === 'GET' || request.method === 'POST')) {
        return handleYouTubePubSubWebhook(request, env, fetcher);
      }

      const publicMediaMatch = pathname.match(/^\/api\/media\/public\/([^/]+)\/([^/]+)$/);
      if (publicMediaMatch && request.method === 'GET') {
        return handleServeGuildMediaContent(
          request,
          env,
          { assetId: decodeURIComponent(publicMediaMatch[1]), publicToken: decodeURIComponent(publicMediaMatch[2]) },
          fetcher,
        );
      }

      if (pathname === '/api/auth/login' && request.method === 'GET') {
        return handleAuthLogin(request, env);
      }

      if (pathname === '/api/auth/callback' && request.method === 'GET') {
        return handleAuthCallback(request, env, fetcher);
      }

      if (pathname === '/api/auth/session' && request.method === 'GET') {
        return handleAuthSession(request, env, fetcher);
      }

      if (pathname === '/api/auth/logout' && request.method === 'POST') {
        return handleAuthLogout(request, env);
      }

      if (pathname === '/api/install-url' && request.method === 'GET') {
        return handleGetInstallUrl(request, env, fetcher);
      }

      if (pathname === '/api/guilds' && request.method === 'GET') {
        return handleListGuilds(request, env, fetcher);
      }

      const guildMatch = pathname.match(/^\/api\/guilds\/([^/]+)$/);
      if (guildMatch && request.method === 'GET') {
        return handleGetGuildDetail(request, env, guildMatch[1], fetcher);
      }

      const memberRoleBatch = /^\/api\/guilds\/([^/]+)\/roles\/member-batch$/.exec(pathname);
      if (memberRoleBatch) return handleMemberRoleBatch(request, env, memberRoleBatch[1], fetcher);

      const roleReorder = /^\/api\/guilds\/([^/]+)\/roles\/reorder$/.exec(pathname);
      if (roleReorder) return handleRoleReorder(request, env, roleReorder[1], fetcher);

      const roleDisplayBatch = /^\/api\/guilds\/([^/]+)\/roles\/batch-display$/.exec(pathname);
      if (roleDisplayBatch) return handleBatchRoleDisplay(request, env, roleDisplayBatch[1], fetcher);

      const rolesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/roles$/);
      if (rolesMatch && request.method === 'GET') {
        return handleGetGuildRoles(request, env, rolesMatch[1], fetcher);
      }

      const refreshMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/diagnostics\/refresh$/);
      if (refreshMatch && request.method === 'POST') {
        return handleRefreshDiagnostics(request, env, refreshMatch[1], fetcher);
      }

      const settingsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/settings$/);
      if (settingsMatch && request.method === 'PATCH') {
        return handleUpdateGuildSettings(request, env, settingsMatch[1], fetcher);
      }

      const issuesListMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues$/);
      if (issuesListMatch && request.method === 'GET') {
        return handleListGuildIssues(request, env, issuesListMatch[1], fetcher);
      }

      const issueAckMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues\/([^/]+)\/acknowledge$/);
      if (issueAckMatch && request.method === 'POST') {
        return handleAcknowledgeGuildIssue(request, env, issueAckMatch[1], decodeURIComponent(issueAckMatch[2]), fetcher);
      }

      const issueReopenMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/issues\/([^/]+)\/reopen$/);
      if (issueReopenMatch && request.method === 'POST') {
        return handleReopenGuildIssue(request, env, issueReopenMatch[1], decodeURIComponent(issueReopenMatch[2]), fetcher);
      }

      const discordAuditMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/discord-audit-log$/);
      if (discordAuditMatch && request.method === 'GET') {
        return handleGetDiscordNativeAuditLog(request, env, discordAuditMatch[1], fetcher);
      }

      const auditDetailMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/audit\/([^/]+)$/);
      if (auditDetailMatch && request.method === 'GET') {
        return handleGetAuditEventDetail(request, env, auditDetailMatch[1], decodeURIComponent(auditDetailMatch[2]), fetcher);
      }

      const notifGetMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications$/);
      if (notifGetMatch && request.method === 'GET') {
        return handleGetNotifications(request, env, notifGetMatch[1], fetcher);
      }

      const notifPrefsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/preferences$/);
      if (notifPrefsMatch && request.method === 'PATCH') {
        return handleUpdateNotificationPreferences(request, env, notifPrefsMatch[1], fetcher);
      }

      const notifReadMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/([^/]+)\/read$/);
      if (notifReadMatch && request.method === 'POST') {
        return handleMarkNotificationRead(request, env, notifReadMatch[1], decodeURIComponent(notifReadMatch[2]), fetcher);
      }

      const notifTestMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/test$/);
      if (notifTestMatch && request.method === 'POST') {
        return handleSendStaffNotification(request, env, notifTestMatch[1], 'test', fetcher);
      }

      const notifDeliverMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/notifications\/deliver$/);
      if (notifDeliverMatch && request.method === 'POST') {
        return handleSendStaffNotification(request, env, notifDeliverMatch[1], 'digest', fetcher);
      }

      const membersMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/members$/);
      if (membersMatch && request.method === 'GET') {
        return handleGetGuildMembers(request, env, membersMatch[1], fetcher);
      }

      const memberAccessMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/members\/([^/]+)\/access$/);
      if (memberAccessMatch && request.method === 'GET') {
        return handleGetMemberChannelAccess(request, env, memberAccessMatch[1], decodeURIComponent(memberAccessMatch[2]), fetcher);
      }

      const modWorkspaceMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/moderation$/);
      if (modWorkspaceMatch && request.method === 'GET') {
        return handleModeration(request, env, modWorkspaceMatch[1], null, null, fetcher, deps.nowMs);
      }
      const modSettingsMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/moderation\/settings$/);
      if (modSettingsMatch && request.method === 'PATCH') {
        return handleModeration(request, env, modSettingsMatch[1], null, 'settings', fetcher, deps.nowMs);
      }
      const modCasesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/moderation\/cases$/);
      if (modCasesMatch && request.method === 'POST') {
        return handleModeration(request, env, modCasesMatch[1], null, 'cases', fetcher, deps.nowMs);
      }
      const modRevokeMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/moderation\/cases\/([^/]+)\/revoke$/);
      if (modRevokeMatch && request.method === 'POST') {
        return handleModeration(request, env, modRevokeMatch[1], decodeURIComponent(modRevokeMatch[2]), 'revoke', fetcher, deps.nowMs);
      }

      const appearanceMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/appearance$/);
      if (appearanceMatch && request.method === 'GET') {
        return handleGetGuildAppearance(request, env, appearanceMatch[1], fetcher);
      }
      if (appearanceMatch && request.method === 'PATCH') {
        return handleUpdateGuildAppearance(request, env, appearanceMatch[1], fetcher);
      }

      const appearanceResetMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/appearance\/reset$/);
      if (appearanceResetMatch && request.method === 'POST') {
        return handleResetGuildAppearance(request, env, appearanceResetMatch[1], fetcher);
      }

      // --- Embed Studio & Publishing ---
      const embedsWorkspaceMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds$/);
      if (embedsWorkspaceMatch && request.method === 'GET') {
        return handleGetEmbedsWorkspace(request, env, embedsWorkspaceMatch[1], fetcher);
      }

      const embedTemplatesCreateMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/templates$/);
      if (embedTemplatesCreateMatch && request.method === 'POST') {
        return handleCreateEmbedTemplate(request, env, embedTemplatesCreateMatch[1], fetcher);
      }

      const embedTemplateUpdateMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/templates\/([^/]+)$/);
      if (embedTemplateUpdateMatch && request.method === 'PATCH') {
        return handleUpdateEmbedTemplate(request, env, embedTemplateUpdateMatch[1], decodeURIComponent(embedTemplateUpdateMatch[2]), fetcher);
      }

      const embedTemplatePublishRevMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/templates\/([^/]+)\/publish-revision$/);
      if (embedTemplatePublishRevMatch && request.method === 'POST') {
        return handlePublishTemplateRevision(request, env, embedTemplatePublishRevMatch[1], decodeURIComponent(embedTemplatePublishRevMatch[2]), fetcher);
      }

      const embedTemplateDupMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/templates\/([^/]+)\/duplicate$/);
      if (embedTemplateDupMatch && request.method === 'POST') {
        return handleDuplicateEmbedTemplate(request, env, embedTemplateDupMatch[1], decodeURIComponent(embedTemplateDupMatch[2]), fetcher);
      }

      const embedTemplateExportMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/templates\/([^/]+)\/export$/);
      if (embedTemplateExportMatch && request.method === 'GET') {
        return handleExportEmbedTemplate(request, env, embedTemplateExportMatch[1], decodeURIComponent(embedTemplateExportMatch[2]), fetcher);
      }

      const embedPublishMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/publish$/);
      if (embedPublishMatch && request.method === 'POST') {
        return handlePublishEmbedToDiscord(request, env, embedPublishMatch[1], fetcher);
      }

      const embedPubEditDeleteMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/publications\/([^/]+)$/);
      if (embedPubEditDeleteMatch && request.method === 'GET') {
        // Studio IDs are URL-safe ASCII; validate the raw segment before any reads.
        return handleGetEmbedPublication(request, env, embedPubEditDeleteMatch[1], embedPubEditDeleteMatch[2], fetcher);
      }
      if (embedPubEditDeleteMatch && request.method === 'PATCH') {
        return handleEditEmbedPublication(request, env, embedPubEditDeleteMatch[1], decodeURIComponent(embedPubEditDeleteMatch[2]), fetcher);
      }
      if (embedPubEditDeleteMatch && request.method === 'DELETE') {
        return handleDeleteEmbedPublication(request, env, embedPubEditDeleteMatch[1], decodeURIComponent(embedPubEditDeleteMatch[2]), fetcher);
      }

      const embedPubReconcileMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/publications\/([^/]+)\/reconcile$/);
      if (embedPubReconcileMatch && request.method === 'POST') {
        return handleReconcileEmbedPublication(request, env, embedPubReconcileMatch[1], decodeURIComponent(embedPubReconcileMatch[2]), fetcher);
      }

      const embedScheduleListMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/schedule$/);
      if (embedScheduleListMatch && request.method === 'POST') {
        return handleManageScheduledPublication(request, env, embedScheduleListMatch[1], null, fetcher);
      }

      const embedScheduleItemMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/embeds\/schedule\/([^/]+)$/);
      if (embedScheduleItemMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        return handleManageScheduledPublication(request, env, embedScheduleItemMatch[1], decodeURIComponent(embedScheduleItemMatch[2]), fetcher);
      }

      // --- Webhooks, Sender Profiles & Media ---
      const whManagedMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/webhooks\/managed$/);
      if (whManagedMatch && request.method === 'POST') {
        return handleCreateManagedWebhook(request, env, whManagedMatch[1], fetcher);
      }

      const whVerifyMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/webhooks\/verify-existing$/);
      if (whVerifyMatch && request.method === 'POST') {
        return handleVerifyExistingWebhook(request, env, whVerifyMatch[1], fetcher);
      }

      const whItemMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/webhooks\/([^/]+)$/);
      if (whItemMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        return handleUpdateOrDeleteWebhook(request, env, whItemMatch[1], decodeURIComponent(whItemMatch[2]), fetcher);
      }

      const senderProfilesMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/sender-profiles$/);
      if (senderProfilesMatch && request.method === 'POST') {
        return handleSenderProfiles(request, env, senderProfilesMatch[1], null, fetcher);
      }

      const senderProfileItemMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/sender-profiles\/([^/]+)$/);
      if (senderProfileItemMatch && request.method === 'DELETE') {
        return handleSenderProfiles(request, env, senderProfileItemMatch[1], decodeURIComponent(senderProfileItemMatch[2]), fetcher);
      }

      const mediaCreateMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/media$/);
      if (mediaCreateMatch && request.method === 'POST') {
        return handleGuildMediaUploadOrDelete(request, env, mediaCreateMatch[1], null, fetcher);
      }

      const mediaDeleteMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/media\/([^/]+)$/);
      if (mediaDeleteMatch && request.method === 'DELETE') {
        return handleGuildMediaUploadOrDelete(request, env, mediaDeleteMatch[1], decodeURIComponent(mediaDeleteMatch[2]), fetcher);
      }

      const mediaContentMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/media\/([^/]+)\/content$/);
      if (mediaContentMatch && request.method === 'GET') {
        return handleServeGuildMediaContent(
          request,
          env,
          { guildId: mediaContentMatch[1], assetId: decodeURIComponent(mediaContentMatch[2]) },
          fetcher,
        );
      }

      // --- Social Alerts ---
      const deliveryDiagnosticsMatch = /^\/api\/guilds\/([^/]+)\/delivery-diagnostics$/.exec(pathname);
      if (deliveryDiagnosticsMatch) return handleDeliveryDiagnostics(request, env, deliveryDiagnosticsMatch[1], fetcher);

      const socialWorkspaceMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social$/);
      if (socialWorkspaceMatch && request.method === 'GET') {
        return handleGetSocialWorkspace(request, env, socialWorkspaceMatch[1], fetcher);
      }

      const socialHistoryMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/deliveries$/);
      if (socialHistoryMatch && (request.method === 'GET' || request.method === 'POST')) {
        return handleSocialDeliveryHistory(request, env, socialHistoryMatch[1], fetcher);
      }

      const socialDeliveryMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/deliveries\/([^/]+)\/message$/);
      if (socialDeliveryMatch && (request.method === 'GET' || request.method === 'PATCH' || request.method === 'POST')) {
        return handleSocialDeliveryMessageEdit(request, env, socialDeliveryMatch[1], decodeURIComponent(socialDeliveryMatch[2]), fetcher);
      }
      if (socialDeliveryMatch && request.method === 'DELETE') {
        return handleDeleteSocialDeliveryMessage(request, env, socialDeliveryMatch[1], decodeURIComponent(socialDeliveryMatch[2]), fetcher);
      }

      const socialCreateMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules$/);
      if (socialCreateMatch && request.method === 'POST') {
        return handleCreateSocialRule(request, env, socialCreateMatch[1], fetcher);
      }

      const networkSocialMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules\/([^/]+)\/network-destinations$/);
      if (networkSocialMatch && ['GET', 'POST', 'DELETE'].includes(request.method)) {
        return handleNetworkSocialDestinations(request, env, networkSocialMatch[1], networkSocialMatch[2], fetcher);
      }

      const socialRuleMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules\/([^/]+)$/);
      if (socialRuleMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        return handleUpdateOrDeleteSocialRule(request, env, socialRuleMatch[1], decodeURIComponent(socialRuleMatch[2]), fetcher);
      }

      const socialUploadMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules\/([^/]+)\/uploads$/);
      if (socialUploadMatch && (request.method === 'GET' || request.method === 'POST')) {
        return handleYouTubeUploads(request, env, socialUploadMatch[1], decodeURIComponent(socialUploadMatch[2]), fetcher);
      }

      const socialRuleTestMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules\/([^/]+)\/test$/);
      if (socialRuleTestMatch && request.method === 'POST') {
        return handleTestOrCheckSocialRule(request, env, socialRuleTestMatch[1], decodeURIComponent(socialRuleTestMatch[2]), 'test', fetcher);
      }

      const socialRuleCheckMatch = pathname.match(/^\/api\/guilds\/([^/]+)\/social\/rules\/([^/]+)\/check$/);
      if (socialRuleCheckMatch && request.method === 'POST') {
        return handleTestOrCheckSocialRule(request, env, socialRuleCheckMatch[1], decodeURIComponent(socialRuleCheckMatch[2]), 'check', fetcher);
      }

      // Never allow /api/* routes to fall through to the SPA asset handler
      if (pathname.startsWith('/api/')) {
        return errorResponse(404, 'API endpoint not found.', 'NOT_FOUND');
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return errorResponse(404, 'Not found.', 'NOT_FOUND');
    },
  };
}

export default createWorkerHandler();
