import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  IconArrowBackUp as Undo,
  IconArrowForwardUp as Redo,
  IconArrowLeft as ArrowLeft,
  IconArrowUp as ArrowUp,
  IconArrowDown as ArrowDown,
  IconArrowRight as ArrowRight,
  IconCopy as Copy,
  IconDeviceDesktop as DesktopIcon,
  IconDeviceMobile as MobileIcon,
  IconDeviceTablet as TabletIcon,
  IconDownload as Download,
  IconExternalLink as ExternalLink,
  IconHistory as HistoryIcon,
  IconPhoto as PhotoIcon,
  IconPlus as Plus,
  IconRocket as Rocket,
  IconTrash as Trash2,
  IconUpload as Upload,
} from '@tabler/icons-react';
import { toast } from 'sonner';
import {
  contrastRatioHex,
  normalizePublicSlug,
  validatePageForPublish,
  type PageDocument,
  type SiteBlock,
  type SiteDeviceBreakpoint,
  type SiteDocument,
  type SiteIconName,
  type SiteMediaAsset,
  type SitePageRecord,
  type SitePageRevisionRecord,
  type SiteRedirectRecord,
  type SiteReleaseRecord,
} from '../../shared/site-pages';
import { SiteEditorSelect } from '@/components/SiteEditorSelect';
import { cloneSiteBlock, indentSiteBlock, outdentSiteBlock } from '../../shared/site-editor-operations';
import { SiteBlockView } from '@/components/SiteBlockView';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';

export interface SitePagesEditorProps {
  adapter: IntendantAdapter;
  recoveryScope: string;
  selectedPageId: string | null;
  onNavigateAdminPages: (pageId?: string | null) => void;
  onNavigatePublic: (slug: string) => void;
}

const INSERTABLE_BLOCK_TYPES: Array<{ type: SiteBlock['type']; label: string }> = [
  { type: 'hero', label: 'Hero banner' },
  { type: 'heading', label: 'Heading' },
  { type: 'rich_text', label: 'Rich text' },
  { type: 'card', label: 'Feature card' },
  { type: 'container', label: 'Grid / container' },
  { type: 'callout', label: 'Callout box' },
  { type: 'list', label: 'Bulleted / ordered list' },
  { type: 'faq', label: 'FAQ accordion' },
  { type: 'image', label: 'Image' },
  { type: 'gallery', label: 'Image gallery' },
  { type: 'button_group', label: 'Button group' },
  { type: 'banner', label: 'Notice banner' },
  { type: 'icon_block', label: 'Icon feature' },
  { type: 'tag_group', label: 'Tag badges' },
  { type: 'divider', label: 'Divider' },
  { type: 'spacer', label: 'Spacer' },
  { type: 'service_admin_card', label: 'Service admin card' },
  { type: 'apply_portal', label: 'Apply portal' },
  { type: 'shared_section', label: 'Shared section' },
];

const SITE_ICONS: SiteIconName[] = [
  'shield',
  'bell',
  'layers',
  'users',
  'sparkles',
  'check',
  'terminal',
  'lock',
  'globe',
  'palette',
];

function createDefaultBlock(type: SiteBlock['type'], sharedSectionId?: string): SiteBlock {
  const id = `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'hero':
      return {
        id,
        type: 'hero',
        layerName: 'Hero',
        eyebrow: 'Announcement',
        title: 'Build and operate your community cleanly',
        subtitle: 'Add clear context and direct calls to action.',
        align: 'left',
        primaryCta: { label: 'Apply for access', href: '/apply', actionKind: 'apply' },
        secondaryCta: { label: 'Features', href: '/features', actionKind: 'link' },
      };
    case 'heading':
      return { id, type: 'heading', layerName: 'Heading', level: 2, text: 'Section heading' };
    case 'rich_text':
      return {
        id,
        type: 'rich_text',
        layerName: 'Rich text',
        nodes: [{ id: `n_${id}`, kind: 'paragraph', spans: [{ text: 'Write structured copy for visitors.' }] }],
      };
    case 'list':
      return {
        id,
        type: 'list',
        layerName: 'List',
        ordered: false,
        items: [{ id: `li_${id}`, title: 'Key capability', detail: 'Short explanation for operators.' }],
      };
    case 'callout':
      return {
        id,
        type: 'callout',
        layerName: 'Callout',
        style: { surfaceVariant: 'card' },
        tone: 'neutral',
        title: 'Important note',
        body: 'Highlight operational rules or status expectations.',
        cta: null,
      };
    case 'card':
      return {
        id,
        type: 'card',
        layerName: 'Card',
        style: { surfaceVariant: 'card' },
        eyebrow: 'Feature',
        title: 'Card headline',
        description: 'Explain this capability in one or two concise sentences.',
        iconName: 'shield',
        cta: null,
      };
    case 'container':
      return {
        id,
        type: 'container',
        layerName: 'Grid container',
        direction: 'grid',
        columnsDesktop: 2,
        columnsTablet: 2,
        columnsMobile: 1,
        children: [
          createDefaultBlock('card'),
          createDefaultBlock('card'),
        ],
      };
    case 'divider':
      return { id, type: 'divider', layerName: 'Divider', spacing: 'md' };
    case 'spacer':
      return { id, type: 'spacer', layerName: 'Spacer', heightPx: 24 };
    case 'image':
      return {
        id,
        type: 'image',
        layerName: 'Image',
        assetId: null,
        alt: '',
        decorative: true,
        caption: '',
        aspect: '16:9',
        focalX: 50,
        focalY: 50,
        objectFit: 'cover',
      };
    case 'gallery':
      return {
        id,
        type: 'gallery',
        layerName: 'Gallery',
        columns: 2,
        items: [],
      };
    case 'faq':
      return {
        id,
        type: 'faq',
        layerName: 'FAQ',
        heading: 'Frequently asked questions',
        items: [{ id: `fq_${id}`, question: 'How do I apply?', answer: 'Sign in with Discord and complete the application.' }],
      };
    case 'tag_group':
      return {
        id,
        type: 'tag_group',
        layerName: 'Tags',
        items: [{ id: `tg_${id}`, label: 'Verified', tone: 'neutral' }],
      };
    case 'icon_block':
      return {
        id,
        type: 'icon_block',
        layerName: 'Icon feature',
        icon: 'sparkles',
        title: 'Automated delivery',
        description: 'Deliver Discord cards automatically with permission verification.',
      };
    case 'button_group':
      return {
        id,
        type: 'button_group',
        layerName: 'Buttons',
        align: 'left',
        buttons: [{ id: `btn_${id}`, label: 'Apply for access', href: '/apply', variant: 'primary' }],
      };
    case 'banner':
      return {
        id,
        type: 'banner',
        layerName: 'Banner',
        tone: 'neutral',
        text: 'Applications are reviewed manually by the service administrator.',
        ctaLabel: 'Apply now',
        ctaHref: '/apply',
      };
    case 'service_admin_card':
      return {
        id,
        type: 'service_admin_card',
        layerName: 'Service admin card',
        compact: false,
      };
    case 'apply_portal':
      return {
        id,
        type: 'apply_portal',
        layerName: 'Apply portal',
        style: { surfaceVariant: 'card' },
        signedOutHeading: 'Sign in with Discord to apply',
        signedOutBody: 'Signing in verifies your Discord identity for manual access review.',
        signInButtonLabel: 'Sign in with Discord',
        purposeLabel: 'What do you want to use Intendant for?',
        purposePlaceholder: 'Describe your Discord community and workflow needs.',
        guildFieldLabel: 'Primary Discord server (optional)',
        guildFieldRequired: false,
        includeGuildField: true,
        notesLabel: 'Additional notes (optional)',
        notesPlaceholder: 'Extra context for the service administrator.',
        includeNotesField: true,
        submitButtonLabel: 'Submit application',
        disclosureCopy: 'Your Discord ID, username, avatar, answers, and authorized server summary are shared with the service administrator.',
        pendingHeading: 'Application pending review',
        pendingBody: 'Your application is queued for review.',
        approvedHeading: 'Access approved',
        approvedBody: 'You now have access to the Intendant dashboard.',
        deniedHeading: 'Application denied',
        deniedBody: 'Your application was not approved.',
        revokedHeading: 'Access revoked',
        revokedBody: 'Your dashboard access has been revoked.',
      };
    case 'shared_section':
      return {
        id,
        type: 'shared_section',
        layerName: 'Shared section',
        sharedSectionId: sharedSectionId ?? '',
      };
  }
}

function findBlockById(blocks: SiteBlock[], targetId: string | null): SiteBlock | null {
  if (!targetId) return null;
  for (const b of blocks) {
    if (b.id === targetId) return b;
    if ((b.type === 'container' || b.type === 'card') && b.children) {
      const found = findBlockById(b.children, targetId);
      if (found) return found;
    }
  }
  return null;
}

function updateBlockById(blocks: SiteBlock[], targetId: string, updater: (b: SiteBlock) => SiteBlock): SiteBlock[] {
  return blocks.map((b) => {
    if (b.id === targetId) return updater(b);
    if ((b.type === 'container' || b.type === 'card') && b.children) {
      return { ...b, children: updateBlockById(b.children, targetId, updater) };
    }
    return b;
  });
}

function deleteBlockById(blocks: SiteBlock[], targetId: string): SiteBlock[] {
  const next: SiteBlock[] = [];
  for (const b of blocks) {
    if (b.id === targetId) continue;
    if ((b.type === 'container' || b.type === 'card') && b.children) {
      next.push({ ...b, children: deleteBlockById(b.children, targetId) });
    } else {
      next.push(b);
    }
  }
  return next;
}

function moveBlockInList(blocks: SiteBlock[], targetId: string, dir: -1 | 1): SiteBlock[] {
  const idx = blocks.findIndex((b) => b.id === targetId);
  if (idx >= 0) {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= blocks.length) return blocks;
    const copy = [...blocks];
    const [item] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, item);
    return copy;
  }
  return blocks.map((b) => {
    if ((b.type === 'container' || b.type === 'card') && b.children) {
      return { ...b, children: moveBlockInList(b.children, targetId, dir) };
    }
    return b;
  });
}

function duplicateBlockInList(blocks: SiteBlock[], targetId: string): SiteBlock[] {
  const out: SiteBlock[] = [];
  for (const b of blocks) {
    if (b.id === targetId) {
      out.push(b);
      const clone = cloneSiteBlock(b);
      clone.layerName = `${b.layerName ?? b.type} copy`;
      out.push(clone);
    } else if ((b.type === 'container' || b.type === 'card') && b.children) {
      out.push({ ...b, children: duplicateBlockInList(b.children, targetId) });
    } else {
      out.push(b);
    }
  }
  return out;
}

export function SitePagesEditor({
  adapter,
  recoveryScope,
  selectedPageId,
  onNavigateAdminPages,
  onNavigatePublic,
}: SitePagesEditorProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [site, setSite] = useState<SiteDocument | null>(null);
  const [pages, setPages] = useState<SitePageRecord[]>([]);
  const [redirects, setRedirects] = useState<SiteRedirectRecord[]>([]);
  const [media, setMedia] = useState<SiteMediaAsset[]>([]);
  const [releases, setReleases] = useState<SiteReleaseRecord[]>([]);
  const [liveReleaseId, setLiveReleaseId] = useState<string | null>(null);

  // Route table filters & dialogs
  const [pageSearch, setPageSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'unpublished' | 'archived'>('all');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newSlug, setNewSlug] = useState('/guide');
  const [newTitle, setNewTitle] = useState('Community guide');
  const [newTemplate, setNewTemplate] = useState<'blank' | 'features' | 'apply'>('blank');
  const [creatingPage, setCreatingPage] = useState(false);

  // Rename slug dialog
  const [renameTarget, setRenameTarget] = useState<SitePageRecord | null>(null);
  const [renameSlugValue, setRenameSlugValue] = useState('');
  const [renameAutoRedirect, setRenameAutoRedirect] = useState(true);

  // Redirect form
  const [redirFrom, setRedirFrom] = useState('');
  const [redirTo, setRedirTo] = useState('/');
  const [redirCode, setRedirCode] = useState<301 | 302>(301);

  // Media dialog
  const [mediaDialogOpen, setMediaDialogOpen] = useState(false);
  const [mediaAltInput, setMediaAltInput] = useState('');
  const [mediaDecorativeInput, setMediaDecorativeInput] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  // Editor state
  const [activePage, setActivePage] = useState<SitePageRecord | null>(null);
  const [revisions, setRevisions] = useState<SitePageRevisionRecord[]>([]);
  const [draftDoc, setDraftDoc] = useState<PageDocument | null>(null);
  const [pastDocs, setPastDocs] = useState<PageDocument[]>([]);
  const [futureDocs, setFutureDocs] = useState<PageDocument[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [devicePreview, setDevicePreview] = useState<SiteDeviceBreakpoint>('desktop');
  const [leftTab, setLeftTab] = useState<'layers' | 'layout'>('layers');
  const [rightTab, setRightTab] = useState<'block' | 'page' | 'revisions'>('block');
  const [breakpointEdit, setBreakpointEdit] = useState<SiteDeviceBreakpoint>('desktop');
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'unsaved' | 'saving' | 'conflict' | 'local_recovery'>('saved');
  const [conflictServerPage, setConflictServerPage] = useState<SitePageRecord | null>(null);
  const [localRecoveryDoc, setLocalRecoveryDoc] = useState<PageDocument | null>(null);
  const [localRecoveryRevision, setLocalRecoveryRevision] = useState<number | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishPhase, setPublishPhase] = useState<string | null>(null);
  const [directPublishingAvailable, setDirectPublishingAvailable] = useState(false);
  const [pendingEditorReleaseId, setPendingEditorReleaseId] = useState<string | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);
  const [activationTarget, setActivationTarget] = useState<SiteReleaseRecord | null>(null);
  const [activating, setActivating] = useState(false);
  const mutationVersion = useRef(0);
  const archiveInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!dirty || !activePage || !draftDoc) return;
    try {
      window.localStorage.setItem(`intendant:site-page-draft:${recoveryScope}:${activePage.id}`,
        JSON.stringify({ baseRevision: activePage.draftRevision, doc: draftDoc }));
    } catch { /* The visible unsaved state remains truthful if device storage fails. */ }
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, activePage, draftDoc, recoveryScope]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ws = await adapter.getAdminPagesWorkspace();
      setSite(ws.site);
      setPages(ws.pages);
      setRedirects(ws.redirects);
      setMedia(ws.media);
      setReleases(ws.releases);
      setLiveReleaseId(ws.liveReleaseId);
      setDirectPublishingAvailable(ws.directPublishingAvailable === true);
      setPendingEditorReleaseId(ws.pendingEditorReleaseId ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load site pages workspace.');
    } finally {
      setLoading(false);
    }
  }, [adapter]);

  useEffect(() => {
    const request = window.setTimeout(() => { void loadWorkspace(); }, 0);
    return () => window.clearTimeout(request);
  }, [loadWorkspace]);

  // Load selected page detail when editing
  useEffect(() => {
    if (!selectedPageId) return;

    let cancelled = false;
    void adapter
      .getAdminPageDetail(selectedPageId)
      .then((res) => {
        if (cancelled) return;
        setActivePage(res.page);
        setRevisions(res.revisions);
        setDraftDoc(res.page.draftDoc);
        setPastDocs([]);
        setFutureDocs([]);
        setSelectedBlockId(res.page.draftDoc.blocks[0]?.id ?? null);
        setDirty(false);
        setSaveState('saved');
        setConflictServerPage(null);
        setLocalRecoveryDoc(null);

        try {
          const cached = window.localStorage.getItem(`intendant:site-page-draft:${recoveryScope}:${res.page.id}`);
          if (cached) {
            const parsed = JSON.parse(cached) as { baseRevision?: number; doc?: PageDocument };
            if (parsed?.doc) {
              setLocalRecoveryDoc(parsed.doc);
              setLocalRecoveryRevision(parsed.baseRevision ?? null);
            }
          }
        } catch {
          // Ignore storage error
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open page editor.');
      });

    return () => {
      cancelled = true;
    };
  }, [adapter, selectedPageId, recoveryScope]);

  const applyDraftMutation = useCallback(
    (nextDoc: PageDocument) => {
      mutationVersion.current += 1;
      setDraftDoc((prev) => {
        if (prev) setPastDocs((p) => [...p.slice(-24), prev]);
        return nextDoc;
      });
      setFutureDocs([]);
      setDirty(true);
      setSaveState('unsaved');
      if (activePage) {
        try {
          window.localStorage.setItem(
            `intendant:site-page-draft:${recoveryScope}:${activePage.id}`,
            JSON.stringify({ baseRevision: activePage.draftRevision, doc: nextDoc }),
          );
        } catch {
          // Ignore quota error
        }
      }
    },
    [activePage, recoveryScope],
  );

  const handleUndo = () => {
    if (!pastDocs.length || !draftDoc) return;
    mutationVersion.current += 1;
    const prev = pastDocs[pastDocs.length - 1];
    setPastDocs((p) => p.slice(0, -1));
    setFutureDocs((f) => [draftDoc, ...f]);
    setDraftDoc(prev);
    setDirty(true);
    setSaveState('unsaved');
  };

  const handleRedo = () => {
    if (!futureDocs.length || !draftDoc) return;
    mutationVersion.current += 1;
    const next = futureDocs[0];
    setFutureDocs((f) => f.slice(1));
    setPastDocs((p) => [...p, draftDoc]);
    setDraftDoc(next);
    setDirty(true);
    setSaveState('unsaved');
  };

  const handleSaveDraft = async (notify = true) => {
    if (!activePage || !draftDoc) return false;
    const savingVersion = mutationVersion.current;
    setSaveState('saving');
    setError(null);
    try {
      const res = await adapter.updateAdminPage(activePage.id, {
        doc: draftDoc,
        expectedDraftRevision: activePage.draftRevision,
        recordRevision: true,
        summary: 'Visual editor save',
      });
      if (res.page) {
        setActivePage(res.page);
        if (savingVersion === mutationVersion.current) setDraftDoc(res.page.draftDoc);
      }
      if (res.revisions) setRevisions(res.revisions);
      setPages(res.pages);
      const savedCurrent = Boolean(res.page) && savingVersion === mutationVersion.current;
      setDirty(!savedCurrent);
      setSaveState(savedCurrent ? 'saved' : 'unsaved');
      setConflictServerPage(null);
      try {
        if (savedCurrent) window.localStorage.removeItem(`intendant:site-page-draft:${recoveryScope}:${activePage.id}`);
      } catch {
        // Ignore storage error
      }
      if (notify) toast.success('Page draft saved.');
      return savedCurrent && res.page ? res.page.draftRevision : false;
    } catch (err) {
      if (err instanceof AdapterError && err.status === 409) {
        setSaveState('conflict');
        try {
          const fresh = await adapter.getAdminPageDetail(activePage.id);
          setConflictServerPage(fresh.page);
        } catch {
          // Ignore
        }
        toast.error('Draft save conflict: another edit was saved first.');
      } else {
        setSaveState('local_recovery');
        setError(err instanceof Error ? err.message : 'Failed to save draft.');
      }
      return false;
    }
  };

  const saveLatestDraft = useEffectEvent(() => { void handleSaveDraft(false); });
  useEffect(() => {
    if (!dirty || saveState !== 'unsaved' || localRecoveryDoc) return;
    const timer = window.setTimeout(() => saveLatestDraft(), 1500);
    return () => window.clearTimeout(timer);
  }, [dirty, draftDoc, saveState, localRecoveryDoc]);

  const continueDirectPublish = async (id: string) => {
    if (!adapter.publishAdminPageStep) return;
    setPendingEditorReleaseId(id);
    const phases: Record<string, string> = { stage: 'Staging your page', preview: 'Checking the previews',
      promote: 'Publishing to both hosts', activate: 'Verifying the public pages', propagating: 'Waiting for Pages' };
    for (let step = 0; step < 24; step++) {
      const result = await adapter.publishAdminPageStep(id);
      if (!result.pending) {
        setPendingEditorReleaseId(null);
        setLiveReleaseId(id);
        const ws = await adapter.getAdminPagesWorkspace();
        setReleases(ws.releases);
        setPages(ws.pages);
        toast.success('Page published to both sites.');
        return;
      }
      setPublishPhase(phases[result.phase] ?? 'Preparing publication');
      if (result.phase === 'propagating') await new Promise(resolve => window.setTimeout(resolve, 1500));
    }
    toast.info('Pages is still publishing. Resume publication to finish.');
  };

  const handlePublishRelease = async (fromEditor = false, resumeId?: string) => {
    if (publishing || saveState === 'saving') return;
    const page = fromEditor ? activePage : null;
    if (fromEditor && (!page || page.id !== selectedPageId || localRecoveryDoc || saveState === 'conflict')) return;
    setPublishing(true);
    setError(null);
    try {
      if (resumeId) { await continueDirectPublish(resumeId); return; }
      let revision = page?.draftRevision;
      if (dirty && activePage?.id === selectedPageId && draftDoc) {
        const saved = await handleSaveDraft(false);
        if (saved === false) return;
        if (page) revision = saved;
      }
      setPublishPhase(fromEditor ? 'Preparing your page' : null);
      const res = await adapter.publishAdminRelease({
        idempotencyKey: 'pub_' + crypto.randomUUID(),
        ...(page ? { pageIds: [page.id], expectedPageDraftRevision: revision } : {}),
        expectedParentReleaseId: liveReleaseId,
      });
      setReleases(res.releases);
      setPages(res.pages);
      if (res.release.status === 'live') setLiveReleaseId(res.release.id);
      if (activePage) {
        const refreshed = res.pages.find((p) => p.id === activePage.id);
        if (refreshed) setActivePage(refreshed);
      }
      if (page && directPublishingAvailable && adapter.publishAdminPageStep && res.release.status !== 'live') {
        await continueDirectPublish(res.release.id);
        return;
      }
      toast.success(res.release.status === 'live' ? `Release ${res.release.revisionTag} is live.` : `Release ${res.release.revisionTag} prepared. Download and deploy it before activation.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to publish release.';
      setError(message);
      toast.error(message);
      const ws = await adapter.getAdminPagesWorkspace().catch(() => null);
      if (ws) setPendingEditorReleaseId(ws.pendingEditorReleaseId ?? null);
    } finally {
      setPublishPhase(null);
      setPublishing(false);
    }
  };

  const validationIssues = useMemo(() => {
    if (!activePage || !draftDoc || !site) return [];
    const mediaIds = new Set(media.map((m) => m.id));
    const publishedSlugs = new Set(pages.filter((p) => p.status === 'published').map((p) => p.slug));
    return validatePageForPublish({
      page: { slug: activePage.slug, systemKey: activePage.systemKey, doc: draftDoc },
      site,
      mediaIds,
      knownPublishedSlugs: publishedSlugs,
    });
  }, [activePage, draftDoc, site, media, pages]);

  const blockingErrors = validationIssues.filter((i) => i.severity === 'error');

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizePublicSlug(newSlug);
    if (!norm) {
      setError('Enter a valid route starting with / (letters, numbers, hyphens).');
      return;
    }
    setCreatingPage(true);
    setError(null);
    try {
      const res = await adapter.createAdminPage({
        slug: norm,
        title: newTitle.trim() || undefined,
        navLabel: newTitle.trim() || undefined,
        template: newTemplate,
      });
      setPages(res.pages);
      setCreateDialogOpen(false);
      toast.success(`Created draft page ${res.page.slug}`);
      onNavigateAdminPages(res.page.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create page.');
    } finally {
      setCreatingPage(false);
    }
  };

  const handleSaveSiteLayout = async () => {
    if (!site) return;
    setSavingLayout(true);
    setError(null);
    try {
      const res = await adapter.updateAdminSiteLayout({
        theme: site.theme,
        layout: site.layout,
        sharedSections: site.sharedSections,
      });
      setSite(res.site);
      toast.success('Site layout and theme saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save site layout.');
    } finally {
      setSavingLayout(false);
    }
  };

  const handleUploadMediaFile = (file: File) => {
    setUploadingMedia(true);
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUri = typeof reader.result === 'string' ? reader.result : '';
      void adapter
        .uploadAdminSiteMedia({
          name: file.name,
          filename: file.name,
          dataUri,
          altDefault: mediaAltInput.trim(),
          decorative: mediaDecorativeInput,
        })
        .then((res) => {
          setMedia(res.media);
          setMediaAltInput('');
          toast.success(`Uploaded ${res.asset.filename}`);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Media upload failed.');
        })
        .finally(() => setUploadingMedia(false));
    };
    reader.onerror = () => {
      setUploadingMedia(false);
      setError('Could not read selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleExportArchive = async (releaseId?: string) => {
    try {
      const archive = await adapter.exportAdminSiteArchive(releaseId);
      const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = releaseId ? `intendant-release-${releaseId}.json` : `intendant-private-drafts-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(releaseId ? 'Exported exact release archive.' : 'Exported private draft backup.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Archive export failed.');
    }
  };

  const handleImportArchiveFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Record<string, unknown>;
        void adapter
          .importAdminSiteArchive(parsed)
          .then((res) => {
            setPages(res.pages);
            setSite(res.site);
            toast.success('Imported archive drafts.');
            void loadWorkspace();
          })
          .catch((err) => setError(err instanceof Error ? err.message : 'Archive import failed.'));
      } catch {
        setError('Selected file is not valid archive JSON.');
      }
    };
    reader.readAsText(file);
  };

  if (loading && !site) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        Loading site editor and release catalog...
      </div>
    );
  }

  // ROUTE EDITOR VIEW
  if (selectedPageId && activePage?.id === selectedPageId && draftDoc && site) {
    const selectedBlock = findBlockById(draftDoc.blocks, selectedBlockId);
    const canvasWidthCls =
      devicePreview === 'mobile'
        ? 'mx-auto w-full max-w-[390px]'
        : devicePreview === 'tablet'
          ? 'mx-auto w-full max-w-[820px]'
          : 'w-full';

    const renderLayerItems = (blocks: SiteBlock[], depth = 0): React.ReactNode =>
      blocks.map((blk) => {
        const isSel = blk.id === selectedBlockId;
        return (
          <div key={blk.id} className="space-y-1">
            <div
              className={`flex items-center justify-between gap-1 rounded-md border px-2 py-1.5 text-xs transition-colors ${
                isSel ? 'border-zinc-400 bg-popover text-foreground' : 'border-transparent hover:bg-popover/60 text-muted-foreground'
              }`}
              style={{ marginLeft: `${depth * 12}px` }}
            >
              <button
                type="button"
                className="flex-1 truncate text-left font-medium"
                onClick={() => {
                  setSelectedBlockId(blk.id);
                  setRightTab('block');
                }}
              >
                {blk.layerName || blk.type}
              </button>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Move block up"
                  className="inline-flex size-6 items-center justify-center rounded hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => applyDraftMutation({ ...draftDoc, blocks: moveBlockInList(draftDoc.blocks, blk.id, -1) })}
                >
                  <ArrowUp className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label="Move block down"
                  className="inline-flex size-6 items-center justify-center rounded hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => applyDraftMutation({ ...draftDoc, blocks: moveBlockInList(draftDoc.blocks, blk.id, 1) })}
                >
                  <ArrowDown className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label="Duplicate block"
                  className="inline-flex size-6 items-center justify-center rounded hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => applyDraftMutation({ ...draftDoc, blocks: duplicateBlockInList(draftDoc.blocks, blk.id) })}
                >
                  <Copy className="size-3" />
                </button>
                <button type="button" aria-label="Move block into previous container" className="inline-flex size-6 items-center justify-center rounded hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => applyDraftMutation({ ...draftDoc, blocks: indentSiteBlock(draftDoc.blocks, blk.id) })}>
                  <ArrowRight className="size-3" aria-hidden="true" />
                </button>
                {depth > 0 ? <button type="button" aria-label="Move block out of container" className="inline-flex size-6 items-center justify-center rounded hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => applyDraftMutation({ ...draftDoc, blocks: outdentSiteBlock(draftDoc.blocks, blk.id) })}>
                  <ArrowLeft className="size-3" aria-hidden="true" />
                </button> : null}
                <button
                  type="button"
                  aria-label="Delete block"
                  className="rounded p-0.5 text-destructive hover:bg-background"
                  onClick={() => {
                    const nextBlocks = deleteBlockById(draftDoc.blocks, blk.id);
                    applyDraftMutation({ ...draftDoc, blocks: nextBlocks });
                    if (selectedBlockId === blk.id) setSelectedBlockId(nextBlocks[0]?.id ?? null);
                  }}
                >
                  <Trash2 className="size-3" />
                </button>
              </div>
            </div>
            {(blk.type === 'container' || blk.type === 'card') && blk.children?.length
              ? renderLayerItems(blk.children, depth + 1)
              : null}
          </div>
        );
      });

    return (
      <div className="space-y-4">
        {/* Top Editor Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNavigateAdminPages(null)}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Pages</span>
            </Button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-foreground">{activePage.slug}</span>
                <span className="rounded border border-border bg-popover px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {activePage.status} · rev {activePage.draftRevision}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-md border border-border bg-background p-0.5">
              <Button
                type="button"
                size="icon"
                variant={devicePreview === 'desktop' ? 'secondary' : 'ghost'}
                className="size-7"
                aria-label="Desktop preview"
                onClick={() => setDevicePreview('desktop')}
              >
                <DesktopIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={devicePreview === 'tablet' ? 'secondary' : 'ghost'}
                className="size-7"
                aria-label="Tablet preview"
                onClick={() => setDevicePreview('tablet')}
              >
                <TabletIcon className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant={devicePreview === 'mobile' ? 'secondary' : 'ghost'}
                className="size-7"
                aria-label="Mobile preview"
                onClick={() => setDevicePreview('mobile')}
              >
                <MobileIcon className="size-3.5" />
              </Button>
            </div>

            <Button type="button" size="icon" variant="outline" className="size-8" aria-label="Undo" disabled={!pastDocs.length} onClick={handleUndo}>
              <Undo className="size-3.5" />
            </Button>
            <Button type="button" size="icon" variant="outline" className="size-8" aria-label="Redo" disabled={!futureDocs.length} onClick={handleRedo}>
              <Redo className="size-3.5" />
            </Button>

            <Button type="button" size="sm" variant="outline" onClick={() => setMediaDialogOpen(true)}>
              <PhotoIcon className="size-3.5" aria-hidden="true" />
              <span>Media ({media.length})</span>
            </Button>

            <span className="px-2 text-xs text-muted-foreground">
              {saveState === 'saving'
                ? 'Saving...'
                : saveState === 'conflict'
                  ? 'Save conflict (409)'
                  : saveState === 'local_recovery'
                    ? 'Save failed; device copy retained'
                  : dirty
                    ? 'Unsaved draft'
                    : 'Saved on server'}
            </span>

            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saveState === 'saving'}
              onClick={() => void handleSaveDraft()}
            >
              <span>Save draft</span>
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={publishing || (!pendingEditorReleaseId && (blockingErrors.length > 0 || saveState === 'saving' || saveState === 'conflict' || !!localRecoveryDoc))}
              onClick={() => void handlePublishRelease(true, pendingEditorReleaseId ?? undefined)}
            >
              <Rocket className="size-3.5" aria-hidden="true" />
              <span>{publishing ? (publishPhase ?? 'Preparing…') : pendingEditorReleaseId ? 'Resume publication' : directPublishingAvailable ? 'Publish page' : 'Prepare page release'}</span>
            </Button>
          </div>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Editor error</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {localRecoveryDoc ? (
          <Alert className="bg-card">
            <AlertTitle>Unsaved local draft found</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span>{localRecoveryRevision === activePage.draftRevision ? 'An unsent draft for this revision is saved on this device.' : 'This device copy belongs to an older revision. Download it to compare before changing the server draft.'}</span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                    disabled={localRecoveryRevision !== activePage.draftRevision}
                  onClick={() => {
                      mutationVersion.current += 1;
                    setDraftDoc(localRecoveryDoc);
                    setDirty(true);
                    setSaveState('unsaved');
                    setLocalRecoveryDoc(null);
                  }}
                >
                  Restore local draft
                </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => {
                    const link = document.createElement('a');
                    link.href = URL.createObjectURL(new Blob([JSON.stringify(localRecoveryDoc, null, 2)], { type: 'application/json' }));
                    link.download = 'intendant-device-draft.json'; link.click(); URL.revokeObjectURL(link.href);
                  }}>Download device copy</Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    try {
                      window.localStorage.removeItem(`intendant:site-page-draft:${recoveryScope}:${activePage.id}`);
                    } catch {
                      // Ignore
                    }
                    setLocalRecoveryDoc(null);
                  }}
                >
                  Discard
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}

        {saveState === 'conflict' && conflictServerPage ? (
          <Alert variant="destructive">
            <AlertTitle>Revision conflict (409)</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span>
                  The server draft is now at revision {conflictServerPage.draftRevision}. Download your local changes before reloading the server draft.
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setActivePage(conflictServerPage);
                    setDraftDoc(conflictServerPage.draftDoc);
                    setDirty(false);
                    setSaveState('saved');
                    setConflictServerPage(null);
                  }}
                >
                  Reload server draft
                </Button>
                <Button type="button" size="sm" onClick={() => {
                  const link = document.createElement('a');
                  link.href = URL.createObjectURL(new Blob([JSON.stringify(draftDoc, null, 2)], { type: 'application/json' }));
                  link.download = 'intendant-local-page-draft.json';
                  link.click();
                  URL.revokeObjectURL(link.href);
                }}>
                  Download local draft
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}

        {blockingErrors.length > 0 ? (
          <Alert className="border-amber-500/40 bg-amber-950/20">
            <AlertTitle>Publish checks ({blockingErrors.length} error{blockingErrors.length === 1 ? '' : 's'})</AlertTitle>
            <AlertDescription className="space-y-1 pt-1 text-xs">
              {blockingErrors.map((issue, idx) => (
                <div key={idx}>• {issue.message}</div>
              ))}
            </AlertDescription>
          </Alert>
        ) : null}

        {/* 3-Column Editor Workspace */}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(175px,16vw)_minmax(0,1fr)_minmax(215px,19vw)] xl:grid-cols-[minmax(220px,16vw)_minmax(0,1fr)_minmax(260px,19vw)]">
          {/* Left Panel: Layers & Site Layout */}
          <aside className="min-w-0 rounded-lg border border-border bg-card p-3 space-y-3 self-start">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-border bg-background p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLeftTab('layers')}
                className={`rounded py-1 font-medium ${leftTab === 'layers' ? 'bg-popover text-foreground' : 'text-muted-foreground'}`}
              >
                Layers
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('layout')}
                className={`rounded py-1 font-medium ${leftTab === 'layout' ? 'bg-popover text-foreground' : 'text-muted-foreground'}`}
              >
                Site layout
              </button>
            </div>

            {leftTab === 'layers' ? (
              <div className="space-y-3">
                <div className="space-y-1 max-h-80 overflow-y-auto pr-0.5">
                  {renderLayerItems(draftDoc.blocks)}
                </div>

                <div className="border-t border-border pt-3 space-y-2">
                  <label htmlFor="add-block-select" className="text-xs font-medium text-foreground">
                    Add block
                  </label>
                  <div className="flex gap-1.5">
                    <SiteEditorSelect aria-label="Add block"
                      id="add-block-select"
                      defaultValue="card"
                      onChange={(e) => {
                        const type = e.target.value as SiteBlock['type'];
                        if (!type) return;
                        const blk = createDefaultBlock(type, site.sharedSections[0]?.id);
                        applyDraftMutation({ ...draftDoc, blocks: [...draftDoc.blocks, blk] });
                        setSelectedBlockId(blk.id);
                        setRightTab('block');
                      }}
                      className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      <option value="">Choose block type...</option>
                      {INSERTABLE_BLOCK_TYPES.map((opt) => (
                        <option key={opt.type} value={opt.type}>
                          + {opt.label}
                        </option>
                      ))}
                    </SiteEditorSelect>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(['hero', 'card', 'heading', 'callout', 'faq'] as const).map((quick) => (
                      <Button
                        key={quick}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => {
                          const blk = createDefaultBlock(quick);
                          applyDraftMutation({ ...draftDoc, blocks: [...draftDoc.blocks, blk] });
                          setSelectedBlockId(blk.id);
                          setRightTab('block');
                        }}
                      >
                        + {quick}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Brand name</label>
                  <Input
                    value={site.layout.brandName}
                    onChange={(e) => setSite({ ...site, layout: { ...site.layout, brandName: e.target.value } })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Footer copyright</label>
                  <Input
                    value={site.layout.footerCopyright}
                    onChange={(e) => setSite({ ...site, layout: { ...site.layout, footerCopyright: e.target.value } })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="font-medium text-foreground">Background</label>
                    <Input
                      value={site.theme.backgroundHex}
                      onChange={(e) => setSite({ ...site, theme: { ...site.theme, backgroundHex: e.target.value } })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-medium text-foreground">Accent</label>
                    <Input
                      value={site.theme.accentHex}
                      onChange={(e) => setSite({ ...site, theme: { ...site.theme, accentHex: e.target.value } })}
                    />
                  </div>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Text contrast: {contrastRatioHex(site.theme.textHex, site.theme.backgroundHex).toFixed(2)}:1
                </div>
                <Button type="button" size="sm" className="w-full" disabled={savingLayout} onClick={() => void handleSaveSiteLayout()}>
                  {savingLayout ? 'Saving layout...' : 'Save site layout & theme'}
                </Button>
              </div>
            )}
          </aside>

          {/* Center Canvas */}
          <div className="min-w-0 rounded-lg border border-border bg-zinc-950 p-4 overflow-x-auto">
            <div className={canvasWidthCls}>
              <div className="rounded-lg border border-border bg-background p-5 sm:p-8 space-y-6">
                <SiteBlockView
                  blocks={draftDoc.blocks}
                  site={site}
                  media={media}
                  devicePreview={devicePreview}
                  selectedBlockId={selectedBlockId}
                  onSelectBlock={(id) => {
                    setSelectedBlockId(id);
                    setRightTab('block');
                  }}
                />
              </div>
            </div>
          </div>

          {/* Right Inspector */}
          <aside className="rounded-lg border border-border bg-card p-3.5 space-y-4 self-start">
            <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-background p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setRightTab('block')}
                className={`rounded py-1 font-medium ${rightTab === 'block' ? 'bg-popover text-foreground' : 'text-muted-foreground'}`}
              >
                Block
              </button>
              <button
                type="button"
                onClick={() => setRightTab('page')}
                className={`rounded py-1 font-medium ${rightTab === 'page' ? 'bg-popover text-foreground' : 'text-muted-foreground'}`}
              >
                Page SEO
              </button>
              <button
                type="button"
                onClick={() => setRightTab('revisions')}
                className={`rounded py-1 font-medium ${rightTab === 'revisions' ? 'bg-popover text-foreground' : 'text-muted-foreground'}`}
              >
                History
              </button>
            </div>

            {rightTab === 'block' ? (
              selectedBlock ? (
                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-border pb-2">
                    <span className="font-semibold text-foreground">{selectedBlock.type}</span>
                    {selectedBlock.type !== 'shared_section' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => {
                          const newSecId = `sec_${Date.now().toString(36)}`;
                          const nextSite: SiteDocument = {
                            ...site,
                            sharedSections: [
                              ...site.sharedSections,
                              {
                                id: newSecId,
                                name: selectedBlock.layerName || selectedBlock.type,
                                blocks: [selectedBlock],
                                updatedAt: new Date().toISOString(),
                              },
                            ],
                          };
                          setSite(nextSite);
                          toast.success('Added block as a Shared Section. Save site layout to persist.');
                        }}
                      >
                        Save as shared
                      </Button>
                    ) : null}
                  </div>

                  <div className="space-y-1">
                    <label className="font-medium text-foreground">Layer label</label>
                    <Input
                      value={selectedBlock.layerName ?? ''}
                      onChange={(e) =>
                        applyDraftMutation({
                          ...draftDoc,
                          blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) => ({
                            ...b,
                            layerName: e.target.value,
                          })),
                        })
                      }
                    />
                  </div>

                  {selectedBlock.type === 'hero' ? (
                    <>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Eyebrow</label>
                        <Input
                          value={selectedBlock.eyebrow ?? ''}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'hero' ? { ...b, eyebrow: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Headline</label>
                        <Input
                          value={selectedBlock.title}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'hero' ? { ...b, title: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Subtitle</label>
                        <Textarea
                          rows={3}
                          value={selectedBlock.subtitle}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'hero' ? { ...b, subtitle: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="font-medium text-foreground">Primary CTA</label>
                          <Input
                            value={selectedBlock.primaryCta?.label ?? ''}
                            placeholder="Label"
                            onChange={(e) =>
                              applyDraftMutation({
                                ...draftDoc,
                                blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                  b.type === 'hero'
                                    ? {
                                        ...b,
                                        primaryCta: e.target.value
                                          ? { label: e.target.value, href: b.primaryCta?.href ?? '/apply' }
                                          : null,
                                      }
                                    : b,
                                ),
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="font-medium text-foreground">Primary URL</label>
                          <Input
                            value={selectedBlock.primaryCta?.href ?? ''}
                            placeholder="/apply"
                            onChange={(e) =>
                              applyDraftMutation({
                                ...draftDoc,
                                blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                  b.type === 'hero' && b.primaryCta
                                    ? { ...b, primaryCta: { ...b.primaryCta, href: e.target.value } }
                                    : b,
                                ),
                              })
                            }
                          />
                        </div>
                      </div>
                    </>
                  ) : null}

                  {selectedBlock.type === 'heading' ? (
                    <>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Heading text</label>
                        <Input
                          value={selectedBlock.text}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'heading' ? { ...b, text: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Level</label>
                        <SiteEditorSelect aria-label="Level"
                          value={selectedBlock.level}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'heading'
                                  ? { ...b, level: Number(e.target.value) as 1 | 2 | 3 | 4 }
                                  : b,
                              ),
                            })
                          }
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value={1}>H1</option>
                          <option value={2}>H2</option>
                          <option value={3}>H3</option>
                          <option value={4}>H4</option>
                        </SiteEditorSelect>
                      </div>
                    </>
                  ) : null}

                  {selectedBlock.type === 'card' ? (
                    <>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Card title</label>
                        <Input
                          value={selectedBlock.title}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'card' ? { ...b, title: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Description</label>
                        <Textarea
                          rows={3}
                          value={selectedBlock.description}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'card' ? { ...b, description: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="font-medium text-foreground">Eyebrow</label>
                          <Input
                            value={selectedBlock.eyebrow ?? ''}
                            onChange={(e) =>
                              applyDraftMutation({
                                ...draftDoc,
                                blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                  b.type === 'card' ? { ...b, eyebrow: e.target.value } : b,
                                ),
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="font-medium text-foreground">Icon</label>
                          <SiteEditorSelect aria-label="Icon"
                            value={selectedBlock.iconName ?? ''}
                            onChange={(e) =>
                              applyDraftMutation({
                                ...draftDoc,
                                blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                  b.type === 'card'
                                    ? { ...b, iconName: (e.target.value || null) as SiteIconName | null }
                                    : b,
                                ),
                              })
                            }
                            className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                          >
                            <option value="">None</option>
                            {SITE_ICONS.map((ic) => (
                              <option key={ic} value={ic}>
                                {ic}
                              </option>
                            ))}
                          </SiteEditorSelect>
                        </div>
                      </div>
                    </>
                  ) : null}

                  {selectedBlock.type === 'callout' ? (
                    <>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Callout title</label>
                        <Input
                          value={selectedBlock.title}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'callout' ? { ...b, title: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Body</label>
                        <Textarea
                          rows={3}
                          value={selectedBlock.body}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'callout' ? { ...b, body: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                    </>
                  ) : null}

                  {selectedBlock.type === 'rich_text' ? (
                    <div className="space-y-1">
                      <label className="font-medium text-foreground">Paragraph copy</label>
                      <Textarea
                        rows={4}
                        value={selectedBlock.nodes[0]?.spans.map((s) => s.text).join('') ?? ''}
                        onChange={(e) =>
                          applyDraftMutation({
                            ...draftDoc,
                            blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                              b.type === 'rich_text'
                                ? {
                                    ...b,
                                    nodes: [{ id: b.nodes[0]?.id ?? 'node-1', kind: 'paragraph', spans: [{ text: e.target.value }] }],
                                  }
                                : b,
                            ),
                          })
                        }
                      />
                    </div>
                  ) : null}

                  {selectedBlock.type === 'image' ? (
                    <>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Media asset</label>
                        <SiteEditorSelect aria-label="Media asset"
                          value={selectedBlock.assetId ?? ''}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'image' ? { ...b, assetId: e.target.value || null } : b,
                              ),
                            })
                          }
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value="">Select uploaded image...</option>
                          {media.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.filename}
                            </option>
                          ))}
                        </SiteEditorSelect>
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Alt text</label>
                        <Input
                          value={selectedBlock.alt}
                          disabled={selectedBlock.decorative}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'image' ? { ...b, alt: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </div>
                      <label className="flex items-center gap-2 text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={selectedBlock.decorative}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'image' ? { ...b, decorative: e.target.checked } : b,
                              ),
                            })
                          }
                        />
                        <span>Decorative image (empty alt)</span>
                      </label>
                    </>
                  ) : null}

                  {selectedBlock.type === 'container' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Layout</label>
                        <SiteEditorSelect aria-label="Layout"
                          value={selectedBlock.direction}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'container' ? { ...b, direction: e.target.value as 'stack' | 'row' | 'grid' } : b,
                              ),
                            })
                          }
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value="grid">Grid</option>
                          <option value="stack">Stack</option>
                          <option value="row">Row</option>
                        </SiteEditorSelect>
                      </div>
                      <div className="space-y-1">
                        <label className="font-medium text-foreground">Desktop cols</label>
                        <SiteEditorSelect aria-label="Desktop cols"
                          value={selectedBlock.columnsDesktop}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'container' ? { ...b, columnsDesktop: Number(e.target.value) as 1 | 2 | 3 | 4 } : b,
                              ),
                            })
                          }
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                        >
                          <option value={1}>1 col</option>
                          <option value={2}>2 cols</option>
                          <option value={3}>3 cols</option>
                          <option value={4}>4 cols</option>
                        </SiteEditorSelect>
                      </div>
                    </div>
                  ) : null}

                  {/* Shared Surface & Responsive Breakpoint Overrides */}
                  <div className="border-t border-border pt-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">Responsive & Surface</span>
                      <div className="flex gap-1">
                        {(['desktop', 'tablet', 'mobile'] as const).map((bp) => (
                          <button
                            key={bp}
                            type="button"
                            onClick={() => setBreakpointEdit(bp)}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              breakpointEdit === bp ? 'bg-popover text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            {bp}
                            {selectedBlock.style?.[bp] ? ' •' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBlock.style?.[breakpointEdit]?.hidden)}
                          onChange={(e) =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) => ({
                                ...b,
                                style: {
                                  ...(b.style ?? {}),
                                  [breakpointEdit]: {
                                    ...(b.style?.[breakpointEdit] ?? {}),
                                    hidden: e.target.checked,
                                  },
                                },
                              })),
                            })
                          }
                        />
                        <span>Hide on {breakpointEdit}</span>
                      </label>
                      {selectedBlock.style?.[breakpointEdit] ? (
                        <button
                          type="button"
                          className="text-[11px] text-muted-foreground underline hover:text-foreground"
                          onClick={() =>
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) => {
                                const nextStyle = { ...(b.style ?? {}) };
                                delete nextStyle[breakpointEdit];
                                return { ...b, style: nextStyle };
                              }),
                            })
                          }
                        >
                          Reset {breakpointEdit}
                        </button>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <label className="font-medium text-foreground">Surface</label>
                      <SiteEditorSelect aria-label="Surface"
                        value={selectedBlock.style?.surfaceVariant ?? 'transparent'}
                        onChange={(e) =>
                          applyDraftMutation({
                            ...draftDoc,
                            blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) => ({
                              ...b,
                              style: {
                                ...(b.style ?? {}),
                                surfaceVariant: e.target.value as 'transparent' | 'card' | 'muted' | 'bordered',
                              },
                            })),
                          })
                        }
                        className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        <option value="transparent">Transparent</option>
                        <option value="card">Card surface</option>
                        <option value="muted">Muted surface</option>
                        <option value="bordered">Bordered</option>
                      </SiteEditorSelect>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Select a block on the canvas or in Layers to edit its properties.</p>
              )
            ) : rightTab === 'page' ? (
              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Page title</label>
                  <Input
                    value={draftDoc.title}
                    onChange={(e) => applyDraftMutation({ ...draftDoc, title: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Meta description</label>
                  <Textarea
                    rows={2}
                    value={draftDoc.description}
                    onChange={(e) => applyDraftMutation({ ...draftDoc, description: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-foreground">Nav label</label>
                  <Input
                    value={draftDoc.navLabel}
                    onChange={(e) => applyDraftMutation({ ...draftDoc, navLabel: e.target.value })}
                  />
                </div>
                <label className="flex items-center gap-2 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={draftDoc.noindex}
                    onChange={(e) => applyDraftMutation({ ...draftDoc, noindex: e.target.checked })}
                  />
                  <span>Exclude from search engines (noindex)</span>
                </label>
              </div>
            ) : (
              <div className="space-y-2 text-xs">
                {revisions.length === 0 ? (
                  <p className="text-muted-foreground">No saved revisions yet.</p>
                ) : (
                  revisions.map((rev) => (
                    <div key={rev.id} className="rounded-md border border-border bg-background p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-foreground">Revision {rev.revisionNumber}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {new Date(rev.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                      {rev.summary ? <p className="text-muted-foreground">{rev.summary}</p> : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 w-full text-[11px]"
                        onClick={() => {
                          applyDraftMutation(rev.doc);
                          toast.info(`Loaded revision ${rev.revisionNumber} into draft. Click Save draft to persist.`);
                        }}
                      >
                        Restore into draft
                      </Button>
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>
        </div>

        {/* Media Library Modal */}
        <Dialog open={mediaDialogOpen} onOpenChange={setMediaDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Site media library</DialogTitle>
              <DialogDescription>Upload PNG, JPEG, GIF, or WebP images for static site pages.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid gap-2 rounded-md border border-border bg-popover/50 p-3 sm:grid-cols-2">
                <Input
                  placeholder="Default alt description"
                  value={mediaAltInput}
                  onChange={(e) => setMediaAltInput(e.target.value)}
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={mediaDecorativeInput}
                      onChange={(e) => setMediaDecorativeInput(e.target.checked)}
                    />
                    <span>Decorative</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-popover">
                    <Upload className="size-3.5" aria-hidden="true" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Upload file'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/gif,image/webp"
                      className="sr-only"
                      disabled={uploadingMedia}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadMediaFile(f);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="grid max-h-72 gap-3 overflow-y-auto sm:grid-cols-2">
                {media.map((asset) => (
                  <div key={asset.id} className="rounded-md border border-border bg-background p-2.5 space-y-2">
                    <div className="aspect-video overflow-hidden rounded border border-border bg-popover">
                      <img src={asset.previewUrl} alt={asset.altDefault} className="h-full w-full object-cover" />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-foreground">{asset.filename}</span>
                      <span className="text-muted-foreground">{Math.round(asset.byteSize / 1024)} KB</span>
                    </div>
                    <div className="flex gap-1.5">
                      {selectedBlock?.type === 'image' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 flex-1 text-xs"
                          onClick={() => {
                            applyDraftMutation({
                              ...draftDoc,
                              blocks: updateBlockById(draftDoc.blocks, selectedBlock.id, (b) =>
                                b.type === 'image' ? { ...b, assetId: asset.id, alt: asset.altDefault || b.alt } : b,
                              ),
                            });
                            setMediaDialogOpen(false);
                          }}
                        >
                          Use image
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-destructive"
                        onClick={() => {
                          void adapter
                            .deleteAdminSiteMedia(asset.id)
                            .then((res) => {
                              setMedia(res.media);
                              toast.success('Deleted media asset.');
                            })
                            .catch((err) => toast.error(err instanceof Error ? err.message : 'Cannot delete media asset.'));
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
                {media.length === 0 ? (
                  <p className="col-span-2 py-6 text-center text-xs text-muted-foreground">No media uploaded yet.</p>
                ) : null}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ROUTE CATALOG & RELEASES VIEW
  const filteredPages = pages.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (pageSearch.trim()) {
      const q = pageSearch.trim().toLowerCase();
      return p.slug.toLowerCase().includes(q) || p.title.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Pages error</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Public pages & releases</h2>
          <p className="text-sm text-muted-foreground">
            Edit public routes visually, compile static bundles, and manage redirects or release rollbacks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void handleExportArchive()}>
            <Download className="size-3.5" aria-hidden="true" />
            <span>Export archive</span>
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => archiveInputRef.current?.click()}>
            <Upload className="size-3.5" aria-hidden="true" />
            <span>Import archive</span>
          </Button>
          <input
            ref={archiveInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportArchiveFile(file);
            }}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => setCreateDialogOpen(true)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>New page</span>
          </Button>
          <Button type="button" size="sm" disabled={publishing} onClick={() => void handlePublishRelease()}>
            <Rocket className="size-3.5" aria-hidden="true" />
            <span>{publishing ? 'Preparing...' : 'Prepare release'}</span>
          </Button>
        </div>
      </div>

      {/* Pages Table */}
      <div className="rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <Input
            placeholder="Filter by route or title..."
            value={pageSearch}
            onChange={(e) => setPageSearch(e.target.value)}
            className="max-w-xs"
          />
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'published', 'draft', 'unpublished', 'archived'] as const).map((st) => (
              <Button
                key={st}
                type="button"
                size="sm"
                variant={statusFilter === st ? 'secondary' : 'ghost'}
                onClick={() => setStatusFilter(st)}
              >
                {st}
              </Button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-border">
          {filteredPages.map((pg) => (
            <div key={pg.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-medium text-foreground">{pg.slug}</span>
                  <span className="rounded border border-border bg-popover px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {pg.status}
                  </span>
                  {pg.hasPendingChanges ? (
                    <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-300">
                      Unpublished changes
                    </span>
                  ) : null}
                  {pg.isSystem ? (
                    <span className="rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      system
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-xs text-muted-foreground">{pg.title}</p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => onNavigateAdminPages(pg.id)}>
                  Edit page
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onNavigatePublic(pg.slug)}
                >
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  <span>View</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void adapter
                      .updateAdminPage(pg.id, { action: 'duplicate' })
                      .then((res) => {
                        setPages(res.pages);
                        toast.success(`Duplicated ${pg.slug}`);
                      })
                      .catch((err) => toast.error(err instanceof Error ? err.message : 'Duplicate failed.'));
                  }}
                >
                  Duplicate
                </Button>
                {!pg.isSystem ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRenameTarget(pg);
                        setRenameSlugValue(pg.slug);
                      }}
                    >
                      Rename
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => {
                        void adapter
                          .deleteAdminPage(pg.id)
                          .then((res) => {
                            setPages(res.pages);
                            toast.success(`Deleted ${pg.slug}`);
                          })
                          .catch((err) => toast.error(err instanceof Error ? err.message : 'Delete failed.'));
                      }}
                    >
                      Delete
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Redirects & Releases Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Redirects */}
        <div className="rounded-lg border border-border bg-card p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Route redirects</h3>
            <p className="text-xs text-muted-foreground">Manage 301/302 redirects published into Cloudflare Pages _redirects.</p>
          </div>
          <form
            className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              void adapter
                .upsertAdminRedirect({ fromPath: redirFrom, toPath: redirTo, statusCode: redirCode })
                .then((res) => {
                  setRedirects(res.redirects);
                  setRedirFrom('');
                  toast.success('Redirect saved.');
                })
                .catch((err) => toast.error(err instanceof Error ? err.message : 'Could not save redirect.'));
            }}
          >
            <Input placeholder="/old-path" value={redirFrom} onChange={(e) => setRedirFrom(e.target.value)} required />
            <Input placeholder="/new-path" value={redirTo} onChange={(e) => setRedirTo(e.target.value)} required />
            <SiteEditorSelect aria-label="Page editor option"
              value={redirCode}
              onChange={(e) => setRedirCode(Number(e.target.value) as 301 | 302)}
              className="h-9 rounded-md border border-input bg-background px-2 text-xs text-foreground"
            >
              <option value={301}>301</option>
              <option value={302}>302</option>
            </SiteEditorSelect>
            <Button type="submit" size="sm">Add</Button>
          </form>

          <div className="divide-y divide-border">
            {redirects.map((r) => (
              <div key={r.fromPath} className="flex items-center justify-between gap-2 py-2 text-xs">
                <span className="font-mono text-foreground">
                  {r.fromPath} → {r.toPath} ({r.statusCode})
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-destructive"
                  onClick={() => {
                    void adapter.deleteAdminRedirect(r.fromPath).then((res) => setRedirects(res.redirects));
                  }}
                >
                  Remove
                </Button>
              </div>
            ))}
            {redirects.length === 0 ? <p className="text-xs text-muted-foreground">No active redirects.</p> : null}
          </div>
        </div>

        {/* Releases & Rollbacks */}
        <div className="rounded-lg border border-border bg-card p-4 space-y-4">
          <div className="flex items-center gap-2">
            <HistoryIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-foreground">Static releases</h3>
              <p className="text-xs text-muted-foreground">Deterministic HTML/CSS bundles & rollback targets.</p>
            </div>
          </div>

          <div className="divide-y divide-border">
            {releases.map((rel) => {
              const isLive = rel.id === liveReleaseId;
              return (
                <div key={rel.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium text-foreground">{rel.revisionTag}</span>
                      <span className="rounded border border-border bg-popover px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {isLive ? 'active release' : rel.status}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {rel.manifest.routes.length} routes · {new Date(rel.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => void handleExportArchive(rel.id)}>Download release</Button>
                    {!isLive && (rel.status === 'prepared' || rel.status === 'partial' || rel.status === 'publishing') ? (
                      <Button type="button" size="sm" disabled={publishing} onClick={() => rel.id === pendingEditorReleaseId ? void handlePublishRelease(false, rel.id) : setActivationTarget(rel)}>{rel.id === pendingEditorReleaseId ? 'Resume publication' : 'Verify and activate'}</Button>
                    ) : null}
                  {!isLive && rel.publishedAt ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void adapter
                          .rollbackAdminRelease(rel.id)
                          .then((res) => {
                            setReleases(res.releases);
                            setPages(res.pages);
                            toast.success(`Rollback archive for ${rel.revisionTag} prepared. Deploy and verify it to activate.`);
                          })
                          .catch((err) => toast.error(err instanceof Error ? err.message : 'Rollback failed.'));
                      }}
                    >
                      Prepare rollback
                    </Button>
                  ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Create Page Dialog */}
      <Dialog open={Boolean(activationTarget)} onOpenChange={(open) => { if (!open && !activating) setActivationTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Verify and activate this release?</DialogTitle>
            <DialogDescription>Stage and verify immutable candidates at both sites before any public promotion. After an approved promotion, this action checks public routes, assets, redirects and headers in resumable batches before recording the release as live. It does not upload or promote files.</DialogDescription>
          </DialogHeader>
          {activationTarget?.errorMessage ? <p role="alert" className="text-sm text-destructive">{activationTarget.errorMessage}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={activating} onClick={() => setActivationTarget(null)}>Cancel</Button>
            <Button type="button" disabled={activating} onClick={() => {
              if (!activationTarget) return;
              setActivating(true);
              void adapter.activateAdminRelease(activationTarget.id).then(result => {
                setReleases(result.releases); setLiveReleaseId(result.release.id); setActivationTarget(null);
                toast.success('Both static sites verified. Release activated.');
              }).catch(error => {
                const message = error instanceof Error ? error.message : 'Release could not be verified.';
                toast.error(message);
                setActivationTarget(previous => previous ? { ...previous, errorMessage: message } : null);
              }).finally(() => setActivating(false));
            }}>{activating ? 'Verifying both sites...' : 'Verify and activate'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create public page</DialogTitle>
            <DialogDescription>Reserved dashboard and API prefixes are blocked automatically.</DialogDescription>
          </DialogHeader>
          <form className="space-y-3" onSubmit={(e) => void handleCreatePage(e)}>
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Route slug</label>
              <Input value={newSlug} onChange={(e) => setNewSlug(e.target.value)} placeholder="/guide" required />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Title</label>
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground">Starter template</label>
              <SiteEditorSelect aria-label="Starter template"
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value as 'blank' | 'features' | 'apply')}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="blank">Blank page</option>
                <option value="features">Features layout</option>
                <option value="apply">Access application layout</option>
              </SiteEditorSelect>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingPage}>
                {creatingPage ? 'Creating...' : 'Create draft'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Slug Dialog */}
      <Dialog open={Boolean(renameTarget)} onOpenChange={(o) => { if (!o) setRenameTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename route {renameTarget?.slug}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={renameSlugValue} onChange={(e) => setRenameSlugValue(e.target.value)} />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={renameAutoRedirect}
                onChange={(e) => setRenameAutoRedirect(e.target.checked)}
              />
              <span>Create 301 redirect from {renameTarget?.slug} to new route</span>
            </label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button
              type="button"
              onClick={() => {
                if (!renameTarget) return;
                void adapter
                  .updateAdminPage(renameTarget.id, {
                    action: 'rename_slug',
                    newSlug: renameSlugValue,
                    createRedirect: renameAutoRedirect,
                  })
                  .then((res) => {
                    setPages(res.pages);
                    if (res.redirects) setRedirects(res.redirects);
                    setRenameTarget(null);
                    toast.success('Route renamed.');
                  })
                  .catch((err) => toast.error(err instanceof Error ? err.message : 'Rename failed.'));
              }}
            >
              Rename route
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
