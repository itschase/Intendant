import {
  buildDefaultReviewCardTemplate,
  type SiteAccessApplicationRecord,
  type SiteAccessGrantRecord,
  type SiteAccessNotificationDeliveryRecord,
  type SiteAdminCutoverReadiness,
  type SiteAdminServerRow,
  type SiteNotificationConfig,
  type SiteOwnerPublicProfile,
} from '../../shared/site-access';
import {
  createStarterPageDocument,
  defaultSiteDocument,
  type SiteDocument,
  type SiteMediaAsset,
  type SitePageRecord,
  type SitePageRevisionRecord,
  type SiteRedirectRecord,
  type SiteReleaseRecord,
} from '../../shared/site-pages';
import { buildStaticSiteArtifacts } from '../../shared/site-static-build';

export function buildFixtureOwnerProfile(): SiteOwnerPublicProfile {
  return {
    enabled: true,
    displayName: 'Chase (Service administrator)',
    username: 'chase_owner',
    avatarUrl: null,
    bannerUrl: null,
    accentColorHex: '#27272a',
    bio: 'Operates Intendant and manually reviews operator access applications before dashboard entry.',
    profileUrl: null,
    roleLabel: 'Service administrator',
    source: 'cached_projection',
    updatedAt: '2026-12-08T18:00:00.000Z',
  };
}

export function buildFixtureApplications(): SiteAccessApplicationRecord[] {
  return [
    {
      id: 'sapp_pending_1',
      userId: '900000000000000011',
      status: 'pending',
      revision: 1,
      username: 'maple_curator',
      globalName: 'Maple Community Lead',
      avatarHash: null,
      purpose: 'Configure creator live stream alerts and color role panels for our 4,200-member art collective.',
      selectedGuildId: '100000000000000001',
      selectedGuildName: 'Alder Community',
      notes: 'Replacing custom legacy webhook scripts with Embed Studio.',
      guildSnapshot: [
        { id: '100000000000000001', name: 'Alder Community', iconHash: null, authority: 'administrator', permissions: '8' },
        { id: '300000000000000003', name: 'Maple Sketchbook', iconHash: null, authority: 'owner', permissions: '8' },
      ],
      guildSnapshotPartial: false,
      guildSnapshotAt: '2026-12-09T14:22:00.000Z',
      snapshotRedactedAt: null,
      internalNote: null,
      publicReason: null,
      canReapply: false,
      cooldownUntil: null,
      decidedByUserId: null,
      decidedSource: null,
      decidedAt: null,
      submittedAt: '2026-12-09T14:22:00.000Z',
      createdAt: '2026-12-09T14:22:00.000Z',
      updatedAt: '2026-12-09T14:22:00.000Z',
      delivery: {
        id: 'sand_pending_1',
        applicationId: 'sapp_pending_1',
        guildId: '100000000000000001',
        channelId: '100000000000000902',
        discordMessageId: '888000000000000101',
        discordMessageUrl: 'https://discord.com/channels/100000000000000001/100000000000000902/888000000000000101',
        isSyntheticTest: false,
        status: 'sent',
        syncedStatus: 'pending',
        errorMessage: null,
        attemptCount: 1,
        lastAttemptAt: '2026-12-09T14:22:01.000Z',
        createdAt: '2026-12-09T14:22:00.000Z',
        updatedAt: '2026-12-09T14:22:01.000Z',
      },
      events: [
        {
          id: 'sae_pending_1',
          applicationId: 'sapp_pending_1',
          targetUserId: '900000000000000011',
          actorUserId: '900000000000000011',
          actorSource: 'web',
          action: 'application.submitted',
          priorStatus: null,
          newStatus: 'pending',
          internalNote: null,
          publicReason: null,
          createdAt: '2026-12-09T14:22:00.000Z',
        },
      ],
    },
    {
      id: 'sapp_denied_1',
      userId: '900000000000000012',
      status: 'denied',
      revision: 2,
      username: 'cedar_guest',
      globalName: 'Cedar Guest',
      avatarHash: null,
      purpose: 'Testing automation features for a temporary event server.',
      selectedGuildId: null,
      selectedGuildName: null,
      notes: null,
      guildSnapshot: [
        { id: '400000000000000004', name: 'Public Hangout', iconHash: null, authority: 'member', permissions: '1024' },
      ],
      guildSnapshotPartial: false,
      guildSnapshotAt: '2026-12-07T09:10:00.000Z',
      snapshotRedactedAt: null,
      internalNote: 'Account holds only member authority on listed servers.',
      publicReason: 'Access is currently reserved for active community server administrators.',
      canReapply: false,
      cooldownUntil: null,
      decidedByUserId: '900000000000000099',
      decidedSource: 'web',
      decidedAt: '2026-12-07T11:30:00.000Z',
      submittedAt: '2026-12-07T09:10:00.000Z',
      createdAt: '2026-12-07T09:10:00.000Z',
      updatedAt: '2026-12-07T11:30:00.000Z',
      delivery: null,
      events: [
        {
          id: 'sae_denied_2',
          applicationId: 'sapp_denied_1',
          targetUserId: '900000000000000012',
          actorUserId: '900000000000000099',
          actorSource: 'web',
          action: 'application.denied',
          priorStatus: 'pending',
          newStatus: 'denied',
          internalNote: 'Account holds only member authority on listed servers.',
          publicReason: 'Access is currently reserved for active community server administrators.',
          createdAt: '2026-12-07T11:30:00.000Z',
        },
      ],
    },
    {
      id: 'sapp_revoked_1',
      userId: '900000000000000013',
      status: 'revoked',
      revision: 3,
      username: 'former_mod',
      globalName: 'Former Operator',
      avatarHash: null,
      purpose: 'Managing scheduled announcements during Q4 creator campaign.',
      selectedGuildId: '200000000000000002',
      selectedGuildName: 'Birch Workshop',
      notes: null,
      guildSnapshot: [],
      guildSnapshotPartial: false,
      guildSnapshotAt: '2026-11-20T10:00:00.000Z',
      snapshotRedactedAt: '2026-12-05T08:00:00.000Z',
      internalNote: 'Stepped down from staff roster.',
      publicReason: 'Operator access closed after campaign handoff.',
      canReapply: false,
      cooldownUntil: null,
      decidedByUserId: '900000000000000099',
      decidedSource: 'discord',
      decidedAt: '2026-12-05T08:00:00.000Z',
      submittedAt: '2026-11-20T10:00:00.000Z',
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-12-05T08:00:00.000Z',
      delivery: null,
      events: [],
    },
  ];
}

export function buildFixtureGrants(): SiteAccessGrantRecord[] {
  return [
    {
      userId: '900000000000000001',
      status: 'approved',
      source: 'manual_id',
      applicationId: null,
      username: 'operator_example',
      globalName: 'Example Operator',
      avatarHash: null,
      internalNote: 'Primary dual-server operator.',
      publicReason: null,
      grantedByUserId: '900000000000000099',
      grantedAt: '2026-11-15T12:00:00.000Z',
      revokedByUserId: null,
      revokedAt: null,
      updatedAt: '2026-11-15T12:00:00.000Z',
    },
    {
      userId: '900000000000000002',
      status: 'approved',
      source: 'application',
      applicationId: null,
      username: 'alder_owner',
      globalName: 'Alder Owner (Fixture)',
      avatarHash: null,
      internalNote: 'Alder server owner.',
      publicReason: null,
      grantedByUserId: '900000000000000099',
      grantedAt: '2026-11-18T12:00:00.000Z',
      revokedByUserId: null,
      revokedAt: null,
      updatedAt: '2026-11-18T12:00:00.000Z',
    },
    {
      userId: '900000000000000013',
      status: 'revoked',
      source: 'application',
      applicationId: 'sapp_revoked_1',
      username: 'former_mod',
      globalName: 'Former Operator',
      avatarHash: null,
      internalNote: 'Stepped down from staff roster.',
      publicReason: 'Operator access closed after campaign handoff.',
      grantedByUserId: '900000000000000099',
      grantedAt: '2026-11-21T10:00:00.000Z',
      revokedByUserId: '900000000000000099',
      revokedAt: '2026-12-05T08:00:00.000Z',
      updatedAt: '2026-12-05T08:00:00.000Z',
    },
  ];
}

export function buildFixtureAdminServers(): SiteAdminServerRow[] {
  return [
    {
      id: '100000000000000001',
      name: 'Alder Community',
      iconHash: null,
      owner: false,
      botPermissions: '8',
      hasAdministrator: true,
      accessibleMembership: 'verified',
      diagnosticStatus: 'healthy',
      announcementIntakeEnabled: true,
      receiverConfigured: true,
      issuesSummary: ['1 open diagnostic issue(s)'],
      lastCheckedAt: '2026-12-04T19:42:00Z',
      freshness: 'cached',
    },
    {
      id: '200000000000000002',
      name: 'Birch Workshop',
      iconHash: null,
      owner: false,
      botPermissions: '268435456',
      hasAdministrator: false,
      accessibleMembership: 'verified',
      diagnosticStatus: 'missing_permissions',
      announcementIntakeEnabled: false,
      receiverConfigured: false,
      issuesSummary: ['Bot inventory permissions do not include Administrator'],
      lastCheckedAt: '2026-12-04T19:38:00Z',
      freshness: 'cached',
    },
  ];
}

export function buildFixtureNotificationConfig(): {
  config: SiteNotificationConfig;
  recentDeliveries: SiteAccessNotificationDeliveryRecord[];
} {
  return {
    config: {
      guildId: '100000000000000001',
      guildName: 'Alder Community',
      channelId: '100000000000000902',
      channelName: 'owner-access-review',
      privacyVerified: true,
      privacyAcknowledged: true,
      privacyNote: '@everyone is denied View Channel on this destination.',
      template: buildDefaultReviewCardTemplate(),
      updatedAt: '2026-12-08T12:00:00.000Z',
    },
    recentDeliveries: [
      {
        id: 'sand_pending_1',
        applicationId: 'sapp_pending_1',
        guildId: '100000000000000001',
        channelId: '100000000000000902',
        discordMessageId: '888000000000000101',
        discordMessageUrl: 'https://discord.com/channels/100000000000000001/100000000000000902/888000000000000101',
        isSyntheticTest: false,
        status: 'sent',
        syncedStatus: 'pending',
        errorMessage: null,
        attemptCount: 1,
        lastAttemptAt: '2026-12-09T14:22:01.000Z',
        createdAt: '2026-12-09T14:22:00.000Z',
        updatedAt: '2026-12-09T14:22:01.000Z',
      },
    ],
  };
}

export function buildFixtureSiteWorkspace(): {
  site: SiteDocument;
  siteDraftRevision: number;
  pages: SitePageRecord[];
  revisionsByPage: Record<string, SitePageRevisionRecord[]>;
  redirects: SiteRedirectRecord[];
  media: SiteMediaAsset[];
  releases: SiteReleaseRecord[];
  liveReleaseId: string | null;
  readiness: SiteAdminCutoverReadiness;
} {
  const ownerProfile = buildFixtureOwnerProfile();
  const site = defaultSiteDocument(ownerProfile);

  const specs: Array<{ id: string; slug: string; key: SitePageRecord['systemKey'] }> = [
    { id: 'pg_sys_home', slug: '/', key: 'home' },
    { id: 'pg_sys_features', slug: '/features', key: 'features' },
    { id: 'pg_sys_apply', slug: '/apply', key: 'apply' },
    { id: 'pg_sys_not_found', slug: '/404', key: 'not_found' },
  ];

  const nowIso = '2026-12-08T18:00:00.000Z';
  const pages: SitePageRecord[] = [];
  const revisionsByPage: Record<string, SitePageRevisionRecord[]> = {};

  for (const spec of specs) {
    const doc = createStarterPageDocument(spec.key ?? 'blank', spec.slug);
    const revId = `rev_${spec.id}_1`;
    pages.push({
      id: spec.id,
      slug: spec.slug,
      title: doc.title,
      status: 'published',
      isSystem: true,
      systemKey: spec.key,
      draftDoc: doc,
      draftRevision: 1,
      publishedRevisionId: revId,
      publishedRevisionNumber: 1,
      hasPendingChanges: false,
      lastEditorUserId: '900000000000000099',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    revisionsByPage[spec.id] = [
      {
        id: revId,
        pageId: spec.id,
        revisionNumber: 1,
        doc,
        summary: 'Initial release',
        createdByUserId: '900000000000000099',
        createdAt: nowIso,
      },
    ];
  }

  const artifacts = buildStaticSiteArtifacts({
    revisionTag: 'rel_fixture_initial',
    site,
    pages: pages.map((p) => ({
      id: p.id,
      slug: p.slug,
      revisionNumber: 1,
      systemKey: p.systemKey,
      doc: p.draftDoc,
    })),
    redirects: [],
    media: [],
    primaryOrigin: 'https://intendant.example',
    fallbackOrigin: 'https://pages.intendant.example',
    createdAt: nowIso,
  });

  const initialRelease: SiteReleaseRecord = {
    id: 'rel_fixture_1',
    revisionTag: 'rel_fixture_initial',
    status: 'prepared',
    parentReleaseId: null,
    manifest: artifacts.manifest,
    targetReceipts: [
      {
        target: 'local_bundle',
        status: 'prepared',
        url: null,
        deploymentId: 'rel_fixture_initial',
        verifiedAt: nowIso,
        errorMessage: null,
      },
      {
        target: 'cloudflare_pages',
        status: 'not_configured',
        url: null,
        deploymentId: null,
        verifiedAt: null,
        errorMessage: 'Cloudflare Pages Direct Upload is disabled in fixture preview.',
      },
    ],
    errorMessage: null,
    createdByUserId: '900000000000000099',
    createdAt: nowIso,
    publishedAt: nowIso,
  };

  return {
    site,
    siteDraftRevision: 1,
    pages,
    revisionsByPage,
    redirects: [],
    media: [],
    releases: [initialRelease],
    liveReleaseId: initialRelease.id,
    readiness: {
      gateEnabled: true,
      masterConfigured: true,
      migrationReady: true,
      notificationConfigured: true,
      notificationPrivacyReady: true,
      captchaConfigured: true,
      turnstileSiteKeyConfigured: true,
      approvedUserCount: 2,
      pendingCount: 1,
      staticPrimaryOrigin: 'https://intendant.example',
      staticFallbackOrigin: 'https://pages.intendant.example',
      liveReleaseTag: 'rel_fixture_initial',
      cutoverEnabledAt: '2026-12-08T18:00:00.000Z',
    },
  };
}
