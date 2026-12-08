import { useEffect, useState, type FormEvent } from 'react';
import { brandAssets, brandLayouts, brandSurfaces, diffBrandStyle, isBrandTarget, parseBrandKit, parseBrandOverrides, resolveBrandStyle,
  type BrandKitInput, type BrandKitRevision, type BrandLayout, type BrandOverrides, type BrandPlacement, type BrandSurface,
  type BrandWorkspace } from '../../shared/brand-kits';
import { paletteFields } from '../../shared/color-palettes';
import { loadBrandVersions, loadBrandWorkspace, writeBrandAction, type BrandAction } from '@/lib/brand-kits-workspace';
import { BrandMessageProof } from '@/components/BrandMessageProof';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

const surfaceNames = { studio: 'Embed Studio', 'creator-hub': 'Creator Hub', directory: 'Directory' };
const layoutNames = { stacked: 'Stacked', horizontal: 'Horizontal', compact: 'Compact' };
const assetNames = { logo: 'Logo', avatar: 'Avatar', cover: 'Cover' };
const colorNames = { background: 'Background', foreground: 'Text', accent: 'Accent', gradientEnd: 'Gradient end' };
const newDraft = (): BrandKitInput => ({ name: '', colors: { background: '#18181b', foreground: '#fafafa', accent: '#60a5fa' }, assets: {}, cta: '', layout: 'stacked' });
const keyOf = (p: Pick<BrandPlacement, 'target' | 'surface'>) => p.surface + ':' + p.target;
const placementKey = (p: BrandPlacement) => ({ surface: p.surface, target: p.target, generation: p.generation });
function copyDraft({ name, colors, assets, cta, layout }: BrandKitInput): BrandKitInput { return { name, colors, assets, cta, layout }; }
type Props = { guildId: string; csrfToken?: string | (() => Promise<string>) | null; isFixture?: boolean };

export function BrandKitsView(props: Props) {
  return <BrandKitsWorkspace key={props.guildId} {...props} />;
}

function BrandKitsWorkspace({ guildId, csrfToken, isFixture = false }: Props) {
  const [data, setData] = useState<BrandWorkspace>();
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState('');
  const [history, setHistory] = useState<BrandKitRevision[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [comparison, setComparison] = useState('');
  const [editor, setEditor] = useState<{ draft: BrandKitInput; original?: BrandKitRevision }>();
  const [pin, setPin] = useState<{ surface: BrandSurface; target: string; original?: BrandPlacement; useLatest: boolean; colors: boolean; values: BrandOverrides }>();
  const [checked, setChecked] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const kit = data?.kits.find(item => item.id === selected);
  const placements = data?.placements.filter(p => p.kitId === selected) ?? [];
  const eligible = placements.filter(p => kit && p.version < kit.version);
  const before = history.find(item => item.version === Number(comparison));
  const changes = kit && before ? diffBrandStyle(before, kit) : [];
  const pinSource = pin && kit ? (pin.original && !pin.useLatest ? pin.original.kit : kit) : undefined;
  const pinProof = pin && pinSource ? resolveBrandStyle(pinSource, { ...pin.values, colors: pin.colors ? pin.values.colors ?? pinSource.colors : undefined }) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    loadBrandWorkspace(guildId, isFixture, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setData(value);
      setSelected(current => value.kits.some(item => item.id === current) ? current : value.kits[0]?.id ?? '');
    }).catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not load brand kits.'); });
    return () => controller.abort();
  }, [guildId, isFixture, reload]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    loadBrandVersions(guildId, selected, isFixture, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      setHistory(value);
      setHistoryError('');
      setComparison(value[1] ? String(value[1].version) : '');
    }).catch(err => { if (!controller.signal.aborted) setHistoryError(err instanceof Error ? err.message : 'Could not load history.'); });
    return () => controller.abort();
  }, [guildId, selected, isFixture, reload]);

  async function save(action: BrandAction, message: string) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await writeBrandAction(guildId, isFixture, csrfToken, action);
      if (result.kit) setSelected(result.kit.id);
      setNotice(action.action === 'upgrade' ? `${result.upgraded?.length ?? 0} upgraded · ${result.unchanged?.length ?? 0} unchanged.` : message);
      setEditor(undefined); setPin(undefined); setChecked([]); setReload(i => i + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes.');
    } finally { setBusy(false); }
  }

  function saveKit(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    const draft = parseBrandKit(editor.draft);
    if (!draft) { setError('Enter a name, valid hex colors, and HTTPS links.'); return; }
    const base = editor.original;
    void save(base ? { action: 'revise', draft, kitId: base.id, version: base.version } : { action: 'create', draft }, 'Version saved.');
  }

  function savePin(event: FormEvent) {
    event.preventDefault();
    if (!pin || !kit) return;
    const target = pin.target.trim();
    if (!isBrandTarget(target)) { setError('Use 1–64 letters, numbers, hyphens or underscores for the draft ID.'); return; }
    const source = pin.original && !pin.useLatest ? pin.original.kit : kit;
    const overrides = parseBrandOverrides({ ...pin.values, colors: pin.colors ? pin.values.colors ?? source.colors : undefined });
    if (!overrides) { setError('Check the override colors and HTTPS links.'); return; }
    void save({ action: 'assign', kitId: kit.id, version: source.version, overrides,
      target: { surface: pin.surface, target, generation: pin.original?.generation ?? 0 } }, 'Placement saved.');
  }

  return <section className="mx-auto max-w-5xl space-y-5" aria-labelledby="brand-kits-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 id="brand-kits-heading" className="text-2xl font-semibold">Brand Kits</h1>
      {data?.canEdit && <Button disabled={busy} onClick={() => { setEditor({ draft: newDraft() }); setPin(undefined); }}>New kit</Button>}
    </div>
    {error && <div className="flex flex-wrap items-center gap-3" role="alert"><p className="text-sm text-destructive">{error}</p>
      <Button variant="outline" size="sm" onClick={() => { setError(''); setEditor(undefined); setPin(undefined); setChecked([]); setReload(i => i + 1); }}>Reload</Button></div>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {!data && !error && <Skeleton aria-label="Loading brand kits" className="h-44 w-full" />}
    {data && !data.kits.length && !editor && <p className="text-sm text-muted-foreground">No brand kits yet.</p>}
    {!!data?.kits.length && <div className="space-y-1">
      <Label htmlFor="brand-kit-pick">Kit</Label>
      <Select value={selected || undefined} onValueChange={id => { setSelected(id); setChecked([]); setHistory([]); setHistoryError(''); setComparison(''); setEditor(undefined); setPin(undefined); }} disabled={busy}>
        <SelectTrigger id="brand-kit-pick" className="w-full sm:max-w-xs"><SelectValue placeholder="Choose a kit" /></SelectTrigger>
        <SelectContent>{data.kits.map(item => <SelectItem key={item.id} value={item.id}>{item.name} · v{item.version}</SelectItem>)}</SelectContent>
      </Select>
    </div>}
    {editor && <Card><CardHeader><CardTitle>{editor.original ? 'New version' : 'New kit'}</CardTitle></CardHeader>
      <CardContent><form onSubmit={saveKit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="brand-name">Name</Label><Input id="brand-name" value={editor.draft.name} maxLength={64} required
            onChange={e => setEditor({ ...editor, draft: { ...editor.draft, name: e.target.value } })} /></div>
          <div className="space-y-1"><Label htmlFor="brand-cta">Button label</Label><Input id="brand-cta" value={editor.draft.cta} maxLength={80}
            onChange={e => setEditor({ ...editor, draft: { ...editor.draft, cta: e.target.value } })} /></div>
          <LayoutField id="brand-layout" value={editor.draft.layout} onChange={layout => setEditor({ ...editor, draft: { ...editor.draft, layout: layout ?? 'stacked' } })} />
        </div>
        <ColorFields prefix="kit" values={editor.draft.colors} onChange={colors => setEditor({ ...editor, draft: { ...editor.draft, colors } })} />
        <div className="grid gap-3 sm:grid-cols-3">{brandAssets.map(asset => <div className="space-y-1" key={asset}>
          <Label htmlFor={'brand-' + asset}>{assetNames[asset]} HTTPS URL</Label>
          <Input id={'brand-' + asset} type="url" maxLength={500} value={editor.draft.assets[asset] ?? ''} onChange={e => {
            const assets = { ...editor.draft.assets };
            if (e.target.value) assets[asset] = e.target.value; else delete assets[asset];
            setEditor({ ...editor, draft: { ...editor.draft, assets } });
          }} /></div>)}</div>
        <div className={editor.original ? 'grid gap-3 sm:grid-cols-2' : undefined}>
          <BrandMessageProof label="Draft preview" style={editor.draft} />
          {editor.original && <BrandMessageProof label={'Saved v' + editor.original.version} style={editor.original} />}
        </div>
        <div className="flex flex-wrap gap-2"><Button disabled={busy} type="submit">Save version</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setEditor(undefined)}>Cancel</Button></div>
      </form></CardContent></Card>}
    {kit && <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3">
      <CardTitle>{kit.name} · v{kit.version}</CardTitle>
      {data?.canEdit && <Button variant="outline" disabled={busy || kit.version >= 30} onClick={() => { setEditor({ draft: copyDraft(kit), original: kit }); setPin(undefined); }}>New version</Button>}
    </div></CardHeader><CardContent className="space-y-3">
      <KitAssetLinks kit={kit} />
      {!editor && <BrandMessageProof label="Saved preview" style={kit} />}
      {historyError && <p role="alert" className="text-sm text-destructive">{historyError}</p>}
      {history.length > 1 && <div className="space-y-2">
        <Label htmlFor="brand-compare">Compare with</Label>
        <Select value={comparison || undefined} onValueChange={setComparison}>
          <SelectTrigger id="brand-compare" className="w-full sm:max-w-xs"><SelectValue placeholder="Choose a version" /></SelectTrigger>
          <SelectContent>{history.filter(item => item.version !== kit.version).map(item =>
            <SelectItem key={item.version} value={String(item.version)}>v{item.version} · {item.createdAt.slice(0, 10)}</SelectItem>)}</SelectContent>
        </Select>
        {before && <div className="space-y-2"><p className="text-sm text-muted-foreground">{changes.length ? changes.join(', ') : 'No differences'}</p>
          <BrandMessageProof label={'Previous v' + before.version} style={before} /><KitAssetLinks kit={before} /></div>}
      </div>}
    </CardContent></Card>}
    {kit && <Card><CardHeader><div className="flex flex-wrap items-center justify-between gap-3">
      <CardTitle>Placements</CardTitle>
      {data?.canEdit && <Button variant="outline" disabled={busy} onClick={() => {
        setEditor(undefined); setPin({ surface: 'studio', target: 'default', useLatest: true, colors: false, values: {} });
      }}>Add placement</Button>}
    </div></CardHeader><CardContent className="space-y-3">
      {!placements.length && !pin && <p className="text-sm text-muted-foreground">This kit isn’t assigned yet.</p>}
      {placements.map(p => {
        const key = keyOf(p), upgradeable = Boolean(data?.canEdit && p.version < kit.version);
        const style = resolveBrandStyle(p.kit, p.overrides);
        return <div key={key} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
          <div className="flex min-w-0 items-center gap-3">
            {upgradeable && <Checkbox aria-label={'Select ' + surfaceNames[p.surface] + ' ' + p.target + ' for upgrade'} checked={checked.includes(key)}
              disabled={busy || (checked.length >= 12 && !checked.includes(key))} onCheckedChange={value => setChecked(current => value ? [...current, key] : current.filter(item => item !== key))} />}
            <div className="min-w-0 break-words text-sm"><p className="font-medium">{surfaceNames[p.surface]} · {p.target}</p>
              <p className="text-muted-foreground">v{p.version} · {layoutNames[style.layout]}{Object.keys(p.overrides).length ? ' · Overrides' : ''}</p></div>
          </div>
          {data?.canEdit && <Button variant="outline" size="sm" disabled={busy} onClick={() => {
            setEditor(undefined); setPin({ surface: p.surface, target: p.target, original: p, useLatest: false, colors: !!p.overrides.colors, values: p.overrides });
          }}>Edit placement</Button>}
        </div>;
      })}
      {!!eligible.length && <Button disabled={busy || !checked.length} onClick={() => void save({ action: 'upgrade', kitId: kit.id, version: kit.version,
        targets: eligible.filter(p => checked.includes(keyOf(p))).map(placementKey) }, '')}>Upgrade selected to v{kit.version}</Button>}
      {pin && <form className="space-y-4 rounded-md border border-border p-3" onSubmit={savePin}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="brand-surface">Surface</Label>
            <Select value={pin.surface} disabled={!!pin.original} onValueChange={value => {
              const surface = value as BrandSurface;
              setPin({ ...pin, surface, target: surface === 'studio' ? 'default' : 'main' });
            }}><SelectTrigger id="brand-surface" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{brandSurfaces.map(surface => <SelectItem key={surface} value={surface}>{surfaceNames[surface]}</SelectItem>)}</SelectContent>
            </Select></div>
          <div className="space-y-1"><Label htmlFor="brand-target">Draft or placement ID</Label>
            <Input id="brand-target" required maxLength={64} disabled={!!pin.original} value={pin.target}
              onChange={e => setPin({ ...pin, target: e.target.value })} /></div>
        </div>
        <details open={!!pin.original}><summary className="cursor-pointer text-sm font-medium">Overrides</summary>
          <div className="mt-2 space-y-3">
            <div className="flex items-center gap-2"><Checkbox id="brand-custom-colors" checked={pin.colors} onCheckedChange={value => setPin({ ...pin, colors: value === true })} />
              <Label htmlFor="brand-custom-colors">Custom palette</Label></div>
            {pin.colors && <ColorFields prefix="placement" values={pin.values.colors ?? pin.original?.kit.colors ?? kit.colors}
              onChange={colors => setPin({ ...pin, values: { ...pin.values, colors } })} />}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><div className="flex items-center gap-2"><Checkbox id="brand-custom-cta" checked={pin.values.cta !== undefined}
                onCheckedChange={value => {
                  const values = { ...pin.values };
                  if (value) values.cta = pin.original?.kit.cta ?? kit.cta; else delete values.cta;
                  setPin({ ...pin, values });
                }} /><Label htmlFor="brand-custom-cta">Custom button label</Label></div>
                {pin.values.cta !== undefined && <Input aria-label="Placement button label" value={pin.values.cta} maxLength={80}
                  onChange={e => setPin({ ...pin, values: { ...pin.values, cta: e.target.value } })} />}</div>
              <LayoutField id="brand-placement-layout" inherit value={pin.values.layout} onChange={layout => {
                const values = { ...pin.values };
                if (layout) values.layout = layout; else delete values.layout;
                setPin({ ...pin, values });
              }} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">{brandAssets.map(asset => {
              const value = pin.values.assets?.[asset];
              function update(next: string | null | undefined) {
                const assets = { ...pin?.values.assets };
                if (next === undefined) delete assets[asset]; else assets[asset] = next;
                if (pin) setPin({ ...pin, values: { ...pin.values, assets: Object.keys(assets).length ? assets : undefined } });
              }
              return <div className="space-y-1" key={asset}><Label htmlFor={'brand-placement-' + asset}>{assetNames[asset]}</Label>
                <Select value={value === undefined ? 'inherit' : value === null ? 'hide' : 'custom'}
                  onValueChange={mode => update(mode === 'inherit' ? undefined : mode === 'hide' ? null : '')}>
                  <SelectTrigger id={'brand-placement-' + asset} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="inherit">Use kit</SelectItem><SelectItem value="hide">Hide</SelectItem><SelectItem value="custom">Custom URL</SelectItem></SelectContent>
                </Select>
                {typeof value === 'string' && <Input type="url" required aria-label={assetNames[asset] + ' placement HTTPS URL'} value={value} maxLength={500} onChange={e => update(e.target.value)} />}
              </div>;
            })}</div>
          </div>
        </details>
        {pinProof && <BrandMessageProof label="Placement preview" style={pinProof} />}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>Save placement</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setPin(undefined)}>Cancel</Button>
          {pin.original && <Button type="button" variant="ghost" disabled={busy} onClick={() => {
            if (pin.original) void save({ action: 'remove', target: placementKey(pin.original) }, 'Placement removed.');
          }}>Remove placement</Button>}</div>
      </form>}
    </CardContent></Card>}
  </section>;
}

function LayoutField({ id, value, inherit, onChange }: {
  id: string; value?: BrandLayout; inherit?: boolean; onChange: (value: BrandLayout | undefined) => void;
}) {
  return <div className="space-y-1"><Label htmlFor={id}>Layout</Label>
    <Select value={value ?? 'inherit'} onValueChange={value => onChange(value === 'inherit' ? undefined : value as BrandLayout)}>
      <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent>{inherit && <SelectItem value="inherit">Use kit</SelectItem>}{brandLayouts.map(layout =>
        <SelectItem key={layout} value={layout}>{layoutNames[layout]}</SelectItem>)}</SelectContent>
    </Select></div>;
}

function ColorFields({ prefix, values, onChange }: {
  prefix: string; values: BrandKitInput['colors']; onChange: (colors: BrandKitInput['colors']) => void;
}) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{paletteFields.map(color => {
    const id = prefix + '-' + color;
    return <div key={color} className="space-y-1"><Label htmlFor={id}>{colorNames[color]}</Label>
      <Input id={id} value={values[color] ?? ''} placeholder={color === 'gradientEnd' ? 'Optional' : '#000000'} maxLength={7} required={color !== 'gradientEnd'}
        onChange={e => {
          const colors = { ...values, [color]: e.target.value };
          if (color === 'gradientEnd' && !e.target.value) delete colors.gradientEnd;
          onChange(colors);
        }} /></div>;
  })}</div>;
}

function KitAssetLinks({ kit }: { kit: BrandKitRevision }) {
  if (!brandAssets.some(asset => kit.assets[asset])) return null;
  return <ul aria-label="Saved art links" className="flex flex-wrap gap-3 text-sm">
    {brandAssets.map(asset => kit.assets[asset] && <li key={asset}><a href={kit.assets[asset]} target="_blank" rel="noreferrer" className="underline">{assetNames[asset]}</a></li>)}
  </ul>;
}
