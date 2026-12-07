import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchBrandPlacement } from '@/lib/brand-kits-client';
import { isBrandTarget, resolveBrandStyle, type BrandKitStyle, type BrandSurface } from '../../shared/brand-kits';

interface Props {
  guildId: string;
  surface: BrandSurface;
  target: string;
  isFixture?: boolean;
  disabled?: boolean;
  onApply: (style: BrandKitStyle) => void;
}

/** Explicitly copy a pinned brand into the caller's unsent draft. Does not persist or send. */
export function BrandKitApplyButton(props: Props) {
  return <ApplyButton key={props.guildId + ':' + props.surface + ':' + props.target} {...props} />;
}

function ApplyButton({ guildId, surface, target, isFixture, disabled, onApply }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function apply() {
    if (busy || disabled || !isBrandTarget(target)) return;
    const request = new AbortController();
    pending.current = request;
    setBusy(true); setResult('');
    try {
      let placement = await fetchBrandPlacement(guildId, surface, target, isFixture, request.signal);
      if (!placement && surface === 'studio' && target !== 'default') placement = await fetchBrandPlacement(guildId, surface, 'default', isFixture, request.signal);
      if (request.signal.aborted) return;
      if (!placement) { setResult('No kit assigned.'); return; }
      onApply(resolveBrandStyle(placement.kit, placement.overrides));
      setResult(placement.kit.name + ' v' + placement.version + ' applied.');
    } catch (error) {
      if (!request.signal.aborted) setResult(error instanceof Error ? error.message : 'Could not apply the kit.');
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    <Button type="button" size="sm" variant="outline" disabled={busy || disabled || !isBrandTarget(target)} onClick={() => void apply()}>
      {busy ? 'Applying…' : 'Apply brand kit'}
    </Button>
    {result && <span role="status" className="text-xs text-muted-foreground">{result}</span>}
  </div>;
}
