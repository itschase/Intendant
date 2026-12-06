import { announcementLayerMax, announcementLayerPaintBudget, newArtworkLayer, starterArtworkLayers,
  substituteArtworkVariables, type ArtworkLayer, type ArtworkVariables } from '../../shared/announcement-layers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const kinds: Record<ArtworkLayer['kind'], string> = { rectangle: 'Rectangle', ellipse: 'Ellipse', text: 'Text', initials: 'Member initials' };
const controls = 'grid min-w-0 gap-1 text-sm';

export function AnnouncementLayerEditor({ layers, foreground, accent, onChange }: {
  layers?: ArtworkLayer[]; foreground: string; accent: string; onChange(next?: ArtworkLayer[]): void;
}) {
  const add = (kind: ArtworkLayer['kind']) => onChange([...(layers ?? []), newArtworkLayer(kind, foreground, accent)]);
  const controlsDisabled = !layers || layers.length >= announcementLayerMax;
  const painted = (layers ?? []).reduce((sum, layer) => sum +
    ((layer.kind === 'rectangle' || layer.kind === 'ellipse') ? layer.width * layer.height : 0), 0);
  const setLayer = (index: number, patch: Partial<ArtworkLayer>) => {
    if (!layers) return;
    onChange(layers.map((layer, i) => i !== index ? layer : { ...layer, ...patch }));
  };
  const move = (index: number, delta: number) => {
    if (!layers || !layers[index + delta]) return;
    const next = [...layers];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
  };

  return <div className="grid gap-3 sm:col-span-2">
    <div className="flex flex-wrap items-center gap-2">
      {layers ? <Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)}>Use preset layout</Button> :
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(starterArtworkLayers(foreground, accent))}>Use custom layers</Button>}
      {layers && <span className="text-xs text-muted-foreground">{layers.length} layers · top of this list paints first</span>}
    </div>
    {layers && <>
      <p className="text-xs text-muted-foreground">Position and size use percentages of the canvas. Add shapes, text, or initials. Use Render preview to check the actual attachment.</p>
      <div className="flex flex-wrap gap-2" aria-label="Add artwork layer">
        {(Object.keys(kinds) as ArtworkLayer['kind'][]).map(kind => <Button key={kind} type="button" variant="outline" size="sm"
          disabled={controlsDisabled} onClick={() => add(kind)}>Add {kinds[kind].toLowerCase()}</Button>)}
      </div>
      {painted > announcementLayerPaintBudget && <p role="alert" className="text-xs text-destructive">
        Shapes cover too much of the canvas in total. Reduce their size or remove an overlapping shape before saving.
      </p>}
      <ol className="grid gap-2" aria-label="Artwork layers">
        {layers.map((layer, index) => {
          const label = 'Layer ' + (index + 1);
          const numberField = (key: 'x' | 'y' | 'width' | 'height', text: string) =>
            <label className={controls} key={key}>{text}
              <Input type="number" min={key === 'x' || key === 'y' ? 0 : 1} step={1}
                max={key === 'x' ? 100 - layer.width : key === 'y' ? 100 - layer.height : key === 'width' ? 100 - layer.x : 100 - layer.y}
                aria-label={label + ' ' + text} value={layer[key]} onChange={e => {
                  const low = Number(e.target.min), high = Number(e.target.max), value = e.target.valueAsNumber;
                  if (Number.isFinite(value)) setLayer(index, { [key]: Math.max(low, Math.min(high, Math.round(value))) });
                }} />
            </label>;
          return <li className="grid gap-2 rounded-md border p-2" key={label}>
            <details>
              <summary className="cursor-pointer text-sm">{label}: {kinds[layer.kind]}</summary>
              <div className="mt-2 grid gap-3">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  {numberField('x', 'Left (%)')}{numberField('y', 'Top (%)')}
                  {numberField('width', 'Width (%)')}{numberField('height', 'Height (%)')}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className={controls}>Layer color
                    <input type="color" className="h-8 w-12 rounded-md border" aria-label={label + ' color'}
                      value={layer.color} onChange={e => setLayer(index, { color: e.target.value })} />
                  </label>
                  <label className={controls}>Opacity ({layer.opacity}%)
                    <input type="range" min={5} max={100} aria-label={label + ' opacity'} value={layer.opacity}
                      onChange={e => setLayer(index, { opacity: Number(e.target.value) })} />
                  </label>
                </div>
                {layer.kind === 'text' && <label className={controls}>Layer text
                  <Input value={layer.text ?? ''} aria-label={label + ' text'} maxLength={120}
                    onChange={e => setLayer(index, { text: e.target.value })} />
                </label>}
                {(layer.kind === 'text' || layer.kind === 'initials') && <div className="grid gap-2 sm:grid-cols-2">
                  <label className={controls}>Horizontal alignment
                    <select className="w-full rounded-md border bg-background px-2 py-1.5" value={layer.align ?? 'center'}
                      onChange={e => setLayer(index, { align: e.target.value as ArtworkLayer['align'] })}>
                      <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                    </select>
                  </label>
                  <label className={controls}>Text size ({layer.size ?? 70}%)
                    <input type="range" min={10} max={100} value={layer.size ?? 70}
                      onChange={e => setLayer(index, { size: Number(e.target.value) })} />
                  </label>
                </div>}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => move(index, -1)}>Move back</Button>
                  <Button type="button" size="sm" variant="outline" disabled={index >= layers.length - 1} onClick={() => move(index, 1)}>Move forward</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setLayer(index, {
                    x: Math.min(100 - layer.width, Math.round(layer.x / 5) * 5),
                    y: Math.min(100 - layer.height, Math.round(layer.y / 5) * 5),
                  })}>Snap position</Button>
                  <Button type="button" size="sm" variant="outline" disabled={controlsDisabled}
                    onClick={() => onChange([...layers.slice(0, index + 1), { ...layer }, ...layers.slice(index + 1)])}>Duplicate layer</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={layers.length === 1}
                    onClick={() => onChange(layers.filter((_, i) => i !== index))}>Remove layer</Button>
                </div>
              </div>
            </details>
          </li>;
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Text variables: <code>{'{member.name}'}</code>, <code>{'{server.name}'}</code>, <code>{'{event.title}'}</code>.</p>
    </>}
  </div>;
}

export function AnnouncementLayerPreview({ layers, variables }: { layers: ArtworkLayer[]; variables: ArtworkVariables }) {
  return <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-label="Layered artwork preview">
    {layers.map((layer, i) => {
      const shape = layer.kind === 'rectangle' || layer.kind === 'ellipse';
      return <div key={i} className="absolute flex min-w-0 items-center overflow-hidden whitespace-nowrap font-semibold"
        style={{ left: layer.x + '%', top: layer.y + '%', width: layer.width + '%', height: layer.height + '%',
          opacity: layer.opacity / 100, backgroundColor: shape ? layer.color : undefined, color: layer.color,
          borderRadius: layer.kind === 'ellipse' ? '50%' : undefined, fontSize: Math.max(0.65, (layer.size ?? 70) / 60) + 'rem',
          justifyContent: layer.align === 'left' ? 'flex-start' : layer.align === 'right' ? 'flex-end' : 'center' }}>
        {layer.kind === 'initials' ? 'AL' : layer.kind === 'text' ? substituteArtworkVariables(layer.text ?? '', variables) : null}
      </div>;
    })}
  </div>;
}
