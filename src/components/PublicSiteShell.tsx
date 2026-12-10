import { intendantBrandMark } from '../../shared/intendant-brand';
import { toast } from 'sonner';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck as Check,
  IconEdit as EditIcon,
  IconLayoutDashboard as LayoutDashboard,
  IconLogin as LogIn,
  IconMenu2 as Menu,
  IconRefresh as RefreshCw,
  IconShieldCheck as ShieldCheck,
  IconX as X,
} from '@tabler/icons-react';
import {
  defaultOwnerPublicProfile,
  type SiteAccessStatusSnapshot,
  type SiteApplicationHistoryEntry,
} from '../../shared/site-access';
import {
  defaultSiteDocument,
  normalizePublicSlug,
  sanitizePublicHref,
  type PageDocument,
  type SiteBlock,
  type SitePublicProjection,
} from '../../shared/site-pages';
import type { SessionResponse } from '../../shared/types';
import { DiscordAccountMenu } from '@/components/DiscordAccount';
import { SiteBlockView } from '@/components/SiteBlockView';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'dark' | 'light' | 'auto';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        },
      ) => string;
      reset?: (widgetId: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

export interface PublicSiteShellProps {
  adapter: IntendantAdapter;
  slug: string;
  session: SessionResponse | null;
  pendingReviewCount?: number | null;
  theme: 'dark' | 'light';
  isFixture: boolean;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  onRefreshSession: (options?: { includePendingCount?: boolean }) => Promise<SessionResponse | null>;
  onToggleTheme: () => void;
  onSignOut: () => void;
  fixtureBanner?: React.ReactNode;
  fixtureToolbar?: React.ReactNode;
}

function buildFallbackProjection(): SitePublicProjection {
  const site = defaultSiteDocument(defaultOwnerPublicProfile());
  return {
    site,
    pages: [],
    redirects: [],
    media: [],
    liveReleaseTag: null,
    primaryOrigin: null,
    fallbackOrigin: null,
  };
}

export function PublicSiteShell({
  adapter,
  slug,
  session,
  pendingReviewCount,
  theme,
  isFixture,
  onNavigate,
  onRefreshSession,
  onToggleTheme,
  onSignOut,
  fixtureBanner,
  fixtureToolbar,
}: PublicSiteShellProps) {
  const [projection, setProjection] = useState<SitePublicProjection | null>(null);
  const [publicLoadFailed, setPublicLoadFailed] = useState(false);
  const [publicRetry, setPublicRetry] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const sessionUserId = session?.user?.id;
  const sessionAccess = session?.access;
  const sessionAuthenticated = Boolean(session?.authenticated);

  // Access portal state
  const [accessUpdate, setAccessUpdate] = useState<{
    userId: string;
    baseline: SiteAccessStatusSnapshot | undefined;
    access: SiteAccessStatusSnapshot;
  } | null>(null);
  const accessState = accessUpdate && accessUpdate.userId === sessionUserId && accessUpdate.baseline === sessionAccess
    ? accessUpdate.access
    : sessionAccess ?? null;
  const [guildOptions, setGuildOptions] = useState<Array<{ id: string; name: string; authority: string }>>([]);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [history, setHistory] = useState<{ userId: string; entries: SiteApplicationHistoryEntry[] } | null>(null);
  const ownHistory = sessionAuthenticated && history?.userId === sessionUserId ? history?.entries : undefined;
  const [purpose, setPurpose] = useState('');
  const [selectedGuildId, setSelectedGuildId] = useState('');
  const [notes, setNotes] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [fixtureCaptchaChecked, setFixtureCaptchaChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [turnstileTarget, setTurnstileTarget] = useState<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);


  useEffect(() => {
    let active = true;
    void adapter
      .getPublicSite()
      .then((data) => {
        if (active) { setProjection(data); setPublicLoadFailed(false); }
      })
      .catch(() => {
        if (active) setPublicLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [adapter, publicRetry]);

  const loadAccessStatus = useCallback(async () => {
    if (!sessionAuthenticated || !sessionUserId) return;
    setLoadingStatus(true);
    try {
      const res = await adapter.getAccessStatus({ includeGuilds: true, includeHistory: true });
      if (sessionUserId) setAccessUpdate({ userId: sessionUserId, baseline: sessionAccess, access: res.access });
      if (res.guildOptions) setGuildOptions(res.guildOptions);
      if (res.history && sessionUserId) setHistory({ userId: sessionUserId, entries: res.history });
    } catch {
      // Fall back to session access snapshot
    } finally {
      setLoadingStatus(false);
    }
  }, [adapter, sessionAuthenticated, sessionAccess, sessionUserId]);

  useEffect(() => {
    const clean = normalizePublicSlug(slug) ?? '/';
    if (clean === '/apply' && session?.authenticated) {
      const request = window.setTimeout(() => { void loadAccessStatus(); }, 0);
      return () => window.clearTimeout(request);
    }
  }, [slug, session?.authenticated, loadAccessStatus]);

  // Explicit Cloudflare Turnstile widget lifecycle on /apply when configured
  const turnstileSiteKey = session?.turnstileSiteKey ?? null;
  useEffect(() => {
    const clean = normalizePublicSlug(slug) ?? '/';
    const shouldRenderWidget =
      clean === '/apply' &&
      !isFixture &&
      Boolean(turnstileSiteKey) &&
      Boolean(session?.authenticated) &&
      (accessState?.canApply ?? false);

    if (!shouldRenderWidget || !turnstileSiteKey || !turnstileTarget) return;

    let cancelled = false;
    const mountWidget = () => {
      if (cancelled || !turnstileTarget || !window.turnstile) return;
      if (turnstileWidgetIdRef.current && window.turnstile.remove) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore stale widget cleanup error
        }
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileTarget, {
        sitekey: turnstileSiteKey,
        action: 'site_access_apply',
        theme: theme === 'dark' ? 'dark' : 'light',
        callback: (token) => setTurnstileToken(token),
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>('script[data-turnstile-script="1"]');
      if (existingScript) {
        existingScript.addEventListener('load', mountWidget);
        return () => {
          cancelled = true;
          existingScript.removeEventListener('load', mountWidget);
        };
      }
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.turnstileScript = '1';
      script.addEventListener('load', mountWidget);
      document.head.appendChild(script);
      return () => {
        cancelled = true;
        script.removeEventListener('load', mountWidget);
      };
    }

    return () => {
      cancelled = true;
    };
  }, [slug, isFixture, turnstileSiteKey, session?.authenticated, accessState?.canApply, theme, turnstileTarget]);

  const effectiveProjection = projection ?? buildFallbackProjection();

  const resolvedRoute = useMemo(() => {
    const normalized = normalizePublicSlug(slug) ?? '/';
    let targetSlug = normalized;
    const seen = new Set<string>();
    while (true) {
      if (seen.has(targetSlug)) break;
      seen.add(targetSlug);
      const redir = effectiveProjection.redirects.find((r) => r.fromPath === targetSlug);
      if (!redir) break;
      targetSlug = redir.toPath;
    }

    const matched = effectiveProjection.pages.find((p) => p.slug === targetSlug);
    if (matched) {
      return { page: matched, notFound: false, redirectedTo: targetSlug !== normalized ? targetSlug : null };
    }
    const notFoundPage =
      effectiveProjection.pages.find((p) => p.systemKey === 'not_found' || p.slug === '/404') ??
      buildFallbackProjection().pages[3];
    return { page: notFoundPage, notFound: true, redirectedTo: null };
  }, [effectiveProjection, slug]);

  useEffect(() => {
    if (resolvedRoute.redirectedTo) {
      onNavigate(resolvedRoute.redirectedTo, { replace: true });
    }
  }, [resolvedRoute.redirectedTo, onNavigate]);

  const activePageDoc: PageDocument = resolvedRoute.page?.doc ?? {
    schemaVersion: 1, title: 'Intendant', description: '', navLabel: '', canonicalPath: '/',
    noindex: true, ogImageAssetId: null, blocks: [],
  };
  useEffect(() => {
    document.title = activePageDoc.title || 'Intendant';
  }, [activePageDoc.title]);

  const isMaster = Boolean(session?.access?.isMaster);
  const canOpenDashboard = Boolean(session?.authenticated && (isMaster || accessState?.allowed));
  const layout = effectiveProjection.site.layout;
  const hideHeader = Boolean(activePageDoc.layoutOverride?.useBlankLayout || activePageDoc.layoutOverride?.hideHeader);
  const hideFooter = Boolean(activePageDoc.layoutOverride?.useBlankLayout || activePageDoc.layoutOverride?.hideFooter);

  const visibleNavItems = layout.headerNav.filter((item) => {
    if (item.visibility === 'always') return true;
    if (item.visibility === 'signed_out') return !session?.authenticated;
    if (item.visibility === 'approved') return canOpenDashboard;
    if (item.visibility === 'unapproved') return Boolean(session?.authenticated) && !canOpenDashboard;
    return true;
  });

  const handleApplySubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const ownerTest = accessState?.isMaster === true;
    const failSubmission = (message: string) => { setSubmitError(message); toast.error(message); };
    if (purpose.trim().length < 10) {
      failSubmission('Describe how you plan to use Intendant (at least 10 characters).');
      return;
    }

    const tokenToSend = isFixture
      ? fixtureCaptchaChecked
        ? 'fixture-turnstile-token'
        : ''
      : turnstileSiteKey
        ? turnstileToken
          : '';

    if (!ownerTest && !tokenToSend) {
      failSubmission('Complete the verification check before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await adapter.submitAccessApplication({
        purpose: purpose.trim(),
        selectedGuildId: selectedGuildId || null,
        notes: notes.trim() || null,
        ...(ownerTest ? { ownerTest: true } : { turnstileToken: tokenToSend }),
      });
      if (ownerTest) {
        setSubmitSuccess('Test passed. No application was saved and no Discord message was sent.');
        toast.success('Test passed. Nothing was sent.');
        return;
      }
      if (sessionUserId) setAccessUpdate({ userId: sessionUserId, baseline: sessionAccess, access: res.access });
      setSubmitSuccess(
        res.deduplicated
          ? 'Your pending application is already saved.'
          : 'Application submitted. Check back here or in Discord for review updates.',
      );
      toast.success(res.deduplicated ? 'Your pending application is already saved.' : 'Application submitted');
      void onRefreshSession().catch(() => undefined);
      void loadAccessStatus();
    } catch (err) {
      if (err instanceof AdapterError) {
        failSubmission(err.message);
      } else {
        failSubmission('Could not submit application right now.');
      }
      if (turnstileWidgetIdRef.current && window.turnstile?.reset) {
        try {
          window.turnstile.reset(turnstileWidgetIdRef.current);
          setTurnstileToken('');
        } catch {
          // Ignore reset failure
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const renderApplyPortal = (block: Extract<SiteBlock, { type: 'apply_portal' }>) => {
    const signInHref = adapter.buildSignInUrl('/apply') ?? '/api/auth/login?returnTo=/apply';

    if (!session?.authenticated) {
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-4">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold text-foreground">{block.signedOutHeading}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{block.signedOutBody}</p>
          </div>
          <p className="rounded-md border border-border bg-popover/60 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
            {block.disclosureCopy}
          </p>
          <div className="flex flex-wrap gap-3">
            {isFixture ? (
              <span className="text-xs text-muted-foreground">
                Use the persona switcher above to test signed-in applicant states.
              </span>
            ) : (
              <Button asChild>
                <a href={signInHref}>
                  <LogIn className="size-4" aria-hidden="true" />
                  <span>{block.signInButtonLabel}</span>
                </a>
              </Button>
            )}
          </div>
        </section>
      );
    }

    const effectiveStatus = accessState?.status ?? 'unapplied';

    if (effectiveStatus === 'unavailable') {
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-foreground">Access verification unavailable</h2>
          <p className="text-sm text-muted-foreground">
            Intendant could not verify site access status right now. Retry in a moment.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadAccessStatus()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry status check</span>
          </Button>
        </section>
      );
    }

    const ownerTest = accessState?.isMaster === true;
    // Staged dashboard access does not mean the account has been approved.
    if (!ownerTest && effectiveStatus === 'approved') {
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 p-1.5 text-emerald-400">
              <Check className="size-4" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-foreground">
                {accessState?.isMaster ? 'Service administrator access active' : block.approvedHeading}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">{block.approvedBody}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={() => onNavigate('/app')}>
              <LayoutDashboard className="size-4" aria-hidden="true" />
              <span>Open dashboard</span>
            </Button>
            {accessState?.isMaster ? (
              <Button type="button" variant="outline" onClick={() => onNavigate('/admin/access/applications')}>
                <ShieldCheck className="size-4" aria-hidden="true" />
                <span>Site administration</span>
              </Button>
            ) : null}
          </div>
        </section>
      );
    }

    if (effectiveStatus === 'pending') {
      const app = accessState?.application;
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold text-foreground">{block.pendingHeading}</h2>
            <span className="rounded-md border border-border bg-popover px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Pending review
            </span>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{block.pendingBody}</p>
          {app ? (
            <dl className="grid gap-3 rounded-md border border-border bg-popover/50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Purpose</dt>
                <dd className="mt-0.5 text-foreground">{app.purpose}</dd>
              </div>
              {app.selectedGuildName ? (
                <div>
                  <dt className="text-xs text-muted-foreground">Server context</dt>
                  <dd className="mt-0.5 text-foreground">{app.selectedGuildName}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs text-muted-foreground">Submitted</dt>
                <dd className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {new Date(app.submittedAt).toLocaleString()}
                </dd>
              </div>
            </dl>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingStatus}
            onClick={() => {
              void loadAccessStatus();
              void onRefreshSession();
            }}
          >
            <RefreshCw className={`size-3.5 ${loadingStatus ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{loadingStatus ? 'Refreshing...' : 'Refresh status'}</span>
          </Button>
        </section>
      );
    }

    if (effectiveStatus === 'revoked' && !accessState?.canApply) {
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-foreground">{block.revokedHeading}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{block.revokedBody}</p>
          {accessState?.publicReason ? (
            <Alert>
              <AlertTitle className="text-sm">Administrator note</AlertTitle>
              <AlertDescription className="text-sm text-muted-foreground">
                {accessState.publicReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {accessState?.cooldownUntil && <p className="text-xs text-muted-foreground">You can reapply after {new Date(accessState.cooldownUntil).toLocaleString()}.</p>}
        </section>
      );
    }

    if (effectiveStatus === 'denied' && !accessState?.canApply) {
      return (
        <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6 space-y-3">
          <h2 className="text-xl font-semibold text-foreground">{block.deniedHeading}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{block.deniedBody}</p>
          {accessState?.publicReason ? (
            <Alert>
              <AlertTitle className="text-sm">Decision details</AlertTitle>
              <AlertDescription className="text-sm text-muted-foreground">
                {accessState.publicReason}
              </AlertDescription>
            </Alert>
          ) : null}
          {accessState?.cooldownUntil ? (
            <p className="text-xs text-muted-foreground">
              Reapplication cooldown until {new Date(accessState.cooldownUntil).toLocaleString()}.
            </p>
          ) : null}
        </section>
      );
    }

    // Unapplied or reopened denial -> submission form
    return (
      <section className="rounded-[var(--is-radius,10px)] border border-border bg-card p-6">
        <form className="space-y-4" onSubmit={(e) => void handleApplySubmit(e)}>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-foreground">{ownerTest ? 'Test the access application' : effectiveStatus === 'denied' || effectiveStatus === 'revoked' ? 'Reapply for access' : 'Submit an access application'}</h2>
            <p className="text-xs leading-relaxed text-muted-foreground">{ownerTest ? 'Owner-only test. Checks the form without CAPTCHA, saving an application, or sending a Discord message.' : block.disclosureCopy}</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="apply-purpose" className="text-sm font-medium text-foreground">
              {block.purposeLabel}
            </label>
            <Textarea
              id="apply-purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder={block.purposePlaceholder}
              rows={4}
              maxLength={600}
              required
            />
          </div>

          {block.includeGuildField ? (
            <div className="space-y-1.5">
              <label htmlFor="apply-guild" className="text-sm font-medium text-foreground">
                {block.guildFieldLabel}
              </label>
              {guildOptions.length > 0 ? (
                <select
                  id="apply-guild"
                  value={selectedGuildId}
                  onChange={(e) => setSelectedGuildId(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">No specific server selected</option>
                  {guildOptions.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.authority})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  id="apply-guild"
                  value={selectedGuildId}
                  onChange={(e) => setSelectedGuildId(e.target.value)}
                  placeholder="Optional Discord server ID (17-20 digits)"
                />
              )}
            </div>
          ) : null}

          {block.includeNotesField ? (
            <div className="space-y-1.5">
              <label htmlFor="apply-notes" className="text-sm font-medium text-foreground">
                {block.notesLabel}
              </label>
              <Textarea
                id="apply-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={block.notesPlaceholder}
                rows={2}
                maxLength={500}
              />
            </div>
          ) : null}

          {ownerTest ? null : isFixture ? (
            <label className="flex items-center gap-2.5 rounded-md border border-border bg-popover/60 px-3.5 py-2.5 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={fixtureCaptchaChecked}
                onChange={(e) => setFixtureCaptchaChecked(e.target.checked)}
                className="size-4 accent-zinc-100"
              />
              <span>Complete simulated Cloudflare Turnstile check</span>
            </label>
          ) : turnstileSiteKey ? (
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Human verification</span>
              <div ref={setTurnstileTarget} />
            </div>
          ) : null}

          {submitError ? (
            <p role="alert" className="text-sm text-destructive">
              {submitError}
            </p>
          ) : null}

          {submitSuccess ? (
            <p role="status" className="text-sm text-emerald-400">
              {submitSuccess}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Submitting...' : ownerTest ? 'Submit test application' : block.submitButtonLabel}
            </Button>
          </div>
        </form>
      </section>
    );
  };

  if (!projection || !resolvedRoute.page) return <main className="min-h-svh bg-background p-6 text-foreground">
    {publicLoadFailed || projection ? <Alert variant="destructive">
      <AlertTitle>Public pages could not be loaded</AlertTitle>
      <AlertDescription>The published site is unavailable through this application right now. No replacement content has been loaded.</AlertDescription>
      <Button type="button" variant="outline" className="mt-3" onClick={() => { setPublicLoadFailed(false); setPublicRetry(value => value + 1); }}>Retry public pages</Button>
    </Alert> : <p role="status">Loading public pages...</p>}
  </main>;

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      {fixtureBanner}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {!hideHeader ? (
        <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
          <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-6">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/');
                }}
                className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground"
              >
                {layout.logoVariant === 'mark' ? (
                  <img src={intendantBrandMark} alt="" width={28} height={28} className="size-7 shrink-0 rounded-md" />
                ) : null}
                <span>{layout.brandName}</span>
              </a>

              <nav className="hidden items-center gap-1 md:flex" aria-label="Public navigation">
                {visibleNavItems.map((item) => {
                  const safe = sanitizePublicHref(item.href) ?? '/';
                  const isCurrent = normalizePublicSlug(slug) === normalizePublicSlug(safe);
                  return (
                    <a
                      key={item.id}
                      href={safe}
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={(e) => {
                        if (safe.startsWith('/')) {
                          e.preventDefault();
                          onNavigate(safe);
                        }
                      }}
                      className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                        isCurrent
                          ? 'bg-popover font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-popover/60 hover:text-foreground'
                      }`}
                    >
                      {item.label}
                    </a>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2">
              {canOpenDashboard ? (
                <Button
                  type="button"
                  size="default"
                  variant="outline"
                  className="hidden h-9 sm:inline-flex"
                  onClick={() => onNavigate('/app')}
                >
                  <LayoutDashboard className="size-3.5" aria-hidden="true" />
                  <span>Open dashboard</span>
                </Button>
              ) : layout.headerPrimaryCta ? (
                <Button
                  type="button"
                  size="sm"
                  className="hidden sm:inline-flex"
                  onClick={() => onNavigate(layout.headerPrimaryCta?.href ?? '/apply')}
                >
                  {layout.headerPrimaryCta.label}
                </Button>
              ) : null}

              {session?.authenticated && session.user ? (
                <DiscordAccountMenu
                  user={session.user}
                  access={accessState ?? session.access}
                  pendingReviewCount={pendingReviewCount}
                  theme={theme}
                  isFixture={isFixture}
                  onMenuOpen={() => {
                    if (session.access?.isMaster) {
                      void onRefreshSession({ includePendingCount: true });
                    }
                  }}
                  onNavigate={(path) => onNavigate(path)}
                  onToggleTheme={onToggleTheme}
                  onSignOut={onSignOut}
                />
              ) : layout.showHeaderSignInAction && !isFixture ? (
                <Button asChild size="sm" variant="outline">
                  <a aria-label="Sign in with Discord" href={adapter.buildSignInUrl('/apply') ?? '/api/auth/login?returnTo=/apply'}>
                    <LogIn className="size-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Sign in</span>
                  </a>
                </Button>
              ) : null}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                onClick={() => setMobileMenuOpen((v) => !v)}
              >
                {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
              </Button>
            </div>
          </div>

          {mobileMenuOpen ? (
            <div className="border-t border-border bg-background px-4 py-3 md:hidden">
              <nav className="flex flex-col gap-1" aria-label="Mobile public navigation">
                {visibleNavItems.map((item) => {
                  const safe = sanitizePublicHref(item.href) ?? '/';
                  const isCurrent = normalizePublicSlug(slug) === normalizePublicSlug(safe);
                  return (
                    <a
                      key={item.id}
                      href={safe}
                      aria-current={isCurrent ? 'page' : undefined}
                      onClick={(e) => {
                        setMobileMenuOpen(false);
                        if (safe.startsWith('/')) {
                          e.preventDefault();
                          onNavigate(safe);
                        }
                      }}
                      className={`rounded-md px-3 py-2 text-sm ${
                        isCurrent ? 'bg-popover font-medium text-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {item.label}
                    </a>
                  );
                })}
                {canOpenDashboard ? (
                  <Button
                    type="button"
                    size="sm"
                    className="mt-2 justify-start"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      onNavigate('/app');
                    }}
                  >
                    <LayoutDashboard className="size-3.5" aria-hidden="true" />
                    <span>Open dashboard</span>
                  </Button>
                ) : null}
              </nav>
            </div>
          ) : null}
        </header>
      ) : null}

      {fixtureToolbar}

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10"
      >
        <SiteBlockView
          blocks={activePageDoc.blocks}
          site={effectiveProjection.site}
          media={effectiveProjection.media}
          onNavigate={(path) => onNavigate(path)}
          renderApplyPortal={block => <>
            {renderApplyPortal(block)}
            {ownHistory && ownHistory.length > 0 && (
              <section className="mt-4 space-y-3 rounded-lg border border-border bg-card p-5" aria-label="Application history">
                <h2 className="text-base font-semibold">Application history</h2>
                <ul className="divide-y divide-border">
                  {ownHistory.map(entry => <li key={entry.id} className="space-y-1 py-3 text-sm">
                    <p className="font-medium capitalize">{entry.status}</p>
                    <p className="break-words">{entry.purpose}</p>
                    {entry.publicReason && <p className="break-words text-muted-foreground">{entry.publicReason}</p>}
                    <p className="text-xs text-muted-foreground">Submitted {new Date(entry.submittedAt).toLocaleString()}
                      {entry.decidedAt && <> · Decided {new Date(entry.decidedAt).toLocaleString()}</>}
                    </p>
                  </li>)}
                </ul>
              </section>
            )}
          </>}
        />
      </main>

      {isMaster ? (
        <div className="fixed bottom-4 right-4 z-40">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="border-border bg-popover/95 shadow-lg backdrop-blur"
            onClick={() => onNavigate(`/admin/pages/${encodeURIComponent(resolvedRoute.page.id)}`)}
          >
            <EditIcon className="size-3.5" aria-hidden="true" />
            <span>Edit this page</span>
          </Button>
        </div>
      ) : null}

      {!hideFooter ? (
        <footer className="border-t border-border bg-background py-10 text-sm text-muted-foreground">
          <div className="mx-auto w-full max-w-5xl space-y-8 px-4 sm:px-6">
            <div className="grid grid-cols-2 gap-6 sm:grid-cols-3 md:grid-cols-4">
              {layout.footerColumns.map((col) => (
                <div key={col.id} className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-foreground">{col.heading}</h3>
                  <ul className="space-y-1.5">
                    {col.links.map((l) => {
                      const safe = sanitizePublicHref(l.href) ?? '/';
                      return (
                        <li key={l.id}>
                          <a
                            href={safe}
                            onClick={(e) => {
                              if (safe.startsWith('/') && !safe.startsWith('/api/')) {
                                e.preventDefault();
                                onNavigate(safe);
                              }
                            }}
                            className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                          >
                            {l.label}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6 text-xs text-muted-foreground">
              <span>{layout.footerCopyright}</span>
              <span>{layout.footerNote}</span>
            </div>
          </div>
        </footer>
      ) : null}
    </div>
  );
}
