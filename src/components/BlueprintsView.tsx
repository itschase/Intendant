import { useRef, useState } from 'react';
import type { BrandKitRevision } from '../../shared/brand-kits';
import { CONTENT_BUNDLE_PLATFORM_LABELS, type ContentBundle, type ContentBundleDraft } from '../../shared/content-bundles';
import type { CreatorHub } from '../../shared/creator-hub';
import { BLUEPRINT_LIMIT, makeBrandBlueprint, makeBundleBlueprint, makeCreatorBlueprint, parsePortableBlueprint, prepareBlueprintHub,
  type PortableBlueprint } from '../../shared/portable-blueprints';
import { applyBlueprint, loadBlueprintHub, loadBlueprintBundles, makeBlueprintPreview } from '@/lib/blueprint-workspace';
import { buildBlueprintReviewPlan, formatBlueprintReviewPlan, type BlueprintChange, type BlueprintReview } from '@/lib/blueprint-review-plan';
import { loadBrandWorkspace } from '@/lib/brand-kits-workspace';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

interface Props { guildId: string; guildName?: string; csrfToken?: string | null; isFixture?: boolean }
const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : 'Could not complete the blueprint operation.';

export function BlueprintsView(props: Props) {
  return <BlueprintsWorkspace key={props.guildId + ':' + !!props.isFixture} {...props} />;
}

function BlueprintsWorkspace({ guildId, guildName, csrfToken, isFixture = false }: Props) {
  const [source, setSource] = useState<PortableBlueprint['kind']>('brand-kit');
  const [kits, setKits] = useState<BrandKitRevision[]>();
  const [hub, setHub] = useState<CreatorHub>();
  const [bundles, setBundles] = useState<ContentBundle[]>();
  const [bundleId, setBundleId] = useState('');
  const [kitId, setKitId] = useState('');
  const [blueprint, setBlueprint] = useState<PortableBlueprint>();
  const [input, setInput] = useState('');
  const [preview, setPreview] = useState<BlueprintReview & { blueprint: PortableBlueprint; reviewedAt: string }>();
  const [exportError, setExportError] = useState('');
  const [importError, setImportError] = useState('');
  const [importResult, setImportResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const applying = useRef(false);
  const activeKit = kits?.find(kit => kit.id === kitId);
  const activeBundle = bundles?.find(bundle => bundle.id === bundleId);
  const sourceReady = source === 'brand-kit' ? !!activeKit : source === 'content-bundle' ? !!activeBundle : !!hub?.sections.length;
  const destination = guildName ?? 'this server';

  async function loadSource() {
    if (exporting) return;
    setExportError(''); setBlueprint(undefined); setExporting(true);
    try {
      if (source === 'brand-kit') {
        const result = await loadBrandWorkspace(guildId, isFixture);
        setKits(result.kits);
        setKitId(current => result.kits.some(kit => kit.id === current) ? current : result.kits[0]?.id ?? '');
      } else if (source === 'content-bundle') {
        const next = await loadBlueprintBundles(guildId, isFixture);
        setBundles(next);
        setBundleId(current => next.some(bundle => bundle.id === current) ? current : next[0]?.id ?? '');
      } else {
        const result = await loadBlueprintHub(guildId, isFixture);
        setHub(result.hub);
      }
    } catch (error) { setExportError(errorMessage(error)); }
    finally { setExporting(false); }
  }

  function prepareExport() {
    setExportError(''); setBlueprint(undefined);
    try {
      if (source === 'brand-kit' && activeKit) setBlueprint(makeBrandBlueprint(activeKit));
      else if (source === 'content-bundle' && activeBundle) setBlueprint(makeBundleBlueprint(activeBundle));
      else if (source === 'creator-hub' && hub) setBlueprint(makeCreatorBlueprint(hub));
    } catch (error) { setExportError(errorMessage(error)); }
  }

  async function review() {
    if (busy) return;
    setBusy(true); setImportError(''); setImportResult(''); setPreview(undefined);
    try {
      const candidate = parsePortableBlueprint(input);
      const result = await makeBlueprintPreview(guildId, isFixture, candidate);
      setPreview({ blueprint: candidate, reviewedAt: new Date().toISOString(), ...result });
    } catch (error) { setImportError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function apply() {
    if (busy || applying.current || !preview?.canApply) return;
    applying.current = true;
    setBusy(true); setImportError(''); setImportResult(''); setPreview(undefined);
    try {
      setImportResult(await applyBlueprint(guildId, isFixture, csrfToken, preview.blueprint));
      setInput(''); setKits(undefined); setHub(undefined); setBundles(undefined); setBlueprint(undefined);
    } catch (error) { setImportError(errorMessage(error)); }
    finally { applying.current = false; setBusy(false); }
  }

  async function readFile(file?: File) {
    setPreview(undefined); setImportError(''); setImportResult(''); setInput('');
    if (!file) return;
    if (file.size > BLUEPRINT_LIMIT) { setImportError('Blueprint must be 24 KB or smaller.'); return; }
    setBusy(true);
    try { setInput(await file.text()); }
    catch (error) { setImportError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const json = blueprint ? JSON.stringify(blueprint, null, 2) : '';
  return <section className="mx-auto max-w-5xl space-y-5" aria-labelledby="blueprints-heading">
    <h1 id="blueprints-heading" className="text-2xl font-semibold">Blueprints</h1>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle>Export</CardTitle></CardHeader><CardContent className="space-y-3">
        <div className="space-y-1"><Label htmlFor="blueprint-source">Source</Label>
          <Select value={source} disabled={exporting} onValueChange={value => {
            if (value === 'brand-kit' || value === 'creator-hub' || value === 'content-bundle') { setSource(value); setBlueprint(undefined); setExportError(''); }
          }}>
            <SelectTrigger id="blueprint-source" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="brand-kit">Brand Kit</SelectItem><SelectItem value="creator-hub">Creator Hub</SelectItem><SelectItem value="content-bundle">Content Bundle</SelectItem></SelectContent>
          </Select>
        </div>
        <Button type="button" variant="outline" disabled={exporting} onClick={() => void loadSource()}>{exporting ? 'Loading…' : 'Load saved settings'}</Button>
        {source === 'brand-kit' && kits && (kits.length ? <div className="space-y-1"><Label htmlFor="blueprint-kit">Saved kit</Label>
          <Select value={kitId || undefined} onValueChange={id => { setKitId(id); setBlueprint(undefined); }} disabled={exporting}>
            <SelectTrigger id="blueprint-kit" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{kits.map(kit => <SelectItem key={kit.id} value={kit.id}>{kit.name} · v{kit.version}</SelectItem>)}</SelectContent>
          </Select></div> : <p className="text-sm text-muted-foreground">No saved Brand Kits.</p>)}
        {source === 'creator-hub' && hub && <p className="text-sm">{hub.sections.length ? hub.title : 'No saved social accounts.'}</p>}
        {source === 'content-bundle' && bundles && (bundles.length ? <div className="space-y-1">
          <Label htmlFor="blueprint-bundle">Saved bundle</Label>
          <Select value={bundleId || undefined} onValueChange={id => { setBundleId(id); setBlueprint(undefined); }} disabled={exporting}>
            <SelectTrigger id="blueprint-bundle" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{bundles.map(bundle => <SelectItem key={bundle.id} value={bundle.id}>{bundle.title}</SelectItem>)}</SelectContent>
          </Select></div> : <p className="text-sm text-muted-foreground">No saved Content Bundles.</p>)}
        {sourceReady &&
          <Button type="button" disabled={exporting} onClick={prepareExport}>Prepare JSON</Button>}
        {exportError && <p role="alert" className="text-sm text-destructive">{exportError}</p>}
        {blueprint && <div className="space-y-2">
          <Label htmlFor="blueprint-output">Portable JSON</Label>
          <Textarea id="blueprint-output" value={json} rows={6} readOnly className="font-mono text-xs" />
          <a className="text-sm font-medium underline" download={`intendant-${blueprint.kind}-v1.json`}
            href={'data:application/json;charset=utf-8,' + encodeURIComponent(json)}>Download JSON</a>
        </div>}
      </CardContent></Card>
      <Card><CardHeader><CardTitle>Import</CardTitle></CardHeader><CardContent className="space-y-3">
        <div className="space-y-1"><Label htmlFor="blueprint-file">Blueprint file</Label>
          <Input id="blueprint-file" type="file" accept=".json,application/json" disabled={busy}
            onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void readFile(file); }} /></div>
        <div className="space-y-1"><Label htmlFor="blueprint-input">Or paste JSON</Label>
          <Textarea id="blueprint-input" rows={6} value={input} disabled={busy} maxLength={BLUEPRINT_LIMIT}
            className="font-mono text-xs" onChange={event => { setInput(event.target.value); setPreview(undefined); setImportError(''); setImportResult(''); }} /></div>
        <Button type="button" variant="outline" disabled={!input.trim() || busy} onClick={() => void review()}>Preview import</Button>
        {preview && <section aria-labelledby="blueprint-review" className="min-w-0 space-y-3 rounded-md border border-border p-3">
          <h2 id="blueprint-review" className="font-medium">Review for {destination}</h2>
          <p className="font-medium">{preview.blueprint.kind === 'brand-kit' ? preview.blueprint.data.name : preview.blueprint.data.title}</p>
          {preview.blueprint.kind === 'brand-kit' ? <div className="flex gap-1" aria-label="Blueprint palette">
            {Object.entries(preview.blueprint.data.colors).map(([key, color]) =>
              <span key={key} title={key + ' ' + color} className="size-5 rounded border border-border" style={{ backgroundColor: color }} />)}
          </div> : preview.blueprint.kind === 'content-bundle'
            ? <BundleLinkReview bundle={preview.blueprint.data} />
            : <ul className="text-sm text-muted-foreground">{prepareBlueprintHub(preview.blueprint.data).sections.map((section, i) =>
            <li key={i}>{section.platform} · {section.handle} · {section.cards.length} posts</li>)}</ul>}
          <p role="status" className="text-sm text-muted-foreground">{preview.detail}</p>
          <BlueprintChangeTable caption="Destination changes" changes={preview.changes} />
          <div className="space-y-1 text-sm">
            <p className="font-medium">Not copied</p>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              {preview.excluded.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
          <BlueprintReviewDetails preview={preview} destination={destination} />
          {preview.canApply && <Button type="button" disabled={busy} onClick={() => void apply()}>Apply to {destination}</Button>}
        </section>}
        {importError && <p role="alert" className="text-sm text-destructive">{importError}</p>}
        {importResult && <p role="status" className="text-sm">{importResult}</p>}
      </CardContent></Card>
    </div>
  </section>;
}

function BundleLinkReview({ bundle }: { bundle: ContentBundleDraft }) {
  const links = [...bundle.links].sort((a, b) => Number(b.id === bundle.primaryId) - Number(a.id === bundle.primaryId));
  return <ul aria-label="Bundle links" className="space-y-1 text-sm text-muted-foreground">
    {links.map(link => <li key={link.id} className="break-words">
      <p>{CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]}: {link.label}{link.id === bundle.primaryId ? ' (primary)' : ''}</p>
      <p className="break-all text-xs">{link.url}</p>
    </li>)}
  </ul>;
}

function BlueprintChangeTable({ caption, changes }: { caption: string; changes: BlueprintChange[] }) {
  return <table className="w-full table-fixed text-left text-sm">
    <caption className="sr-only">{caption}</caption>
    <thead className="text-xs text-muted-foreground"><tr>
      <th scope="col" className="w-1/3 pb-1 font-medium">Setting</th>
      <th scope="col" className="w-1/3 px-1 pb-1 font-medium">Current</th>
      <th scope="col" className="w-1/3 px-1 pb-1 font-medium">After import</th>
    </tr></thead>
    <tbody>{changes.map(change => <tr key={change.label} className="border-t border-border align-top">
      <th scope="row" className="break-words py-1.5 pr-1 font-medium">{change.label}</th>
      <td className="break-words p-1.5 text-muted-foreground">{change.now}</td>
      <td className="break-words p-1.5">{change.after}</td>
    </tr>)}</tbody>
  </table>;
}

function BlueprintReviewDetails({
  preview, destination,
}: { preview: BlueprintReview & { blueprint: PortableBlueprint; reviewedAt: string }; destination: string }) {
  const [notes, setNotes] = useState('');
  const plan = buildBlueprintReviewPlan(preview, destination, preview.reviewedAt);
  const report = formatBlueprintReviewPlan(plan, notes);
  return <details className="rounded-md border border-border">
    <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      Review checklist and details
    </summary>
    <div className="space-y-3 px-3 pb-3">
      {plan.fields.length > 0 && <BlueprintChangeTable caption="Fields in the new copy" changes={plan.fields} />}
      <ul aria-label="Review checklist" className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
        {plan.checklist.map(item => <li key={item}>{item}</li>)}
      </ul>
      <div className="space-y-1">
        <Label htmlFor="blueprint-review-notes">Notes for reviewers (optional)</Label>
        <Textarea id="blueprint-review-notes" aria-describedby="blueprint-note-help" rows={2} maxLength={600} value={notes}
          onChange={event => setNotes(event.target.value)} />
        <p id="blueprint-note-help" className="text-xs text-muted-foreground">Only included in the downloaded review. Leave out private details.</p>
      </div>
      <Button asChild variant="outline" size="sm">
        <a download={'intendant-' + preview.blueprint.kind + '-review.txt'}
          href={'data:text/plain;charset=utf-8,' + encodeURIComponent(report)}>Download review</a>
      </Button>
    </div>
  </details>;
}
