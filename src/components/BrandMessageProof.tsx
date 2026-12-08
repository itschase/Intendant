import type { BrandKitStyle } from '../../shared/brand-kits';
import { brandProofContrast } from '@/lib/brand-proof';

export function BrandMessageProof({ label, style }: { label: string; style: BrandKitStyle }) {
  const contrast = brandProofContrast(style.colors);

  return <section aria-label={label} className="space-y-2 rounded-md border border-border p-3">
    <p className="text-sm font-medium">{label}</p>
    {!contrast ? <p className="text-sm text-muted-foreground">Finish entering the hex colors to preview.</p> : <>
      <div className="min-w-0 rounded-md p-3" style={{
        background: style.colors.gradientEnd ? `linear-gradient(130deg in srgb, ${style.colors.background}, ${style.colors.gradientEnd})` : style.colors.background,
        color: style.colors.foreground,
      }}>
        {style.assets.cover && style.layout !== 'compact' && <div className="mb-3 rounded-md border border-current px-2 py-2 text-xs">Cover image slot</div>}
        <div className={style.layout === 'horizontal' ? 'flex items-start gap-3' : 'space-y-2'}>
          {(style.assets.avatar || style.assets.logo) && <div className="inline-flex shrink-0 rounded-full border border-current px-2 py-1 text-xs">{style.assets.avatar ? 'Avatar' : 'Logo'}</div>}
          <div className="min-w-0 space-y-1 break-words">
            <p className="text-sm font-semibold">New this week</p>
            {style.layout !== 'compact' && <p className="text-sm">See the latest updates and what’s coming next.</p>}
            {!!style.cta.trim() && <span className="mt-1 inline-block max-w-full rounded-md px-2 py-1 text-sm font-medium" style={{ backgroundColor: style.colors.accent }}>{style.cta}</span>}
          </div>
        </div>
      </div>
      <ul aria-label="Contrast checks" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <ContrastItem label={style.colors.gradientEnd ? 'Text at gradient ends' : 'Message text'} ratio={contrast.text} />
        {!!style.cta.trim() && <ContrastItem label="Button text" ratio={contrast.button} />}
      </ul>
    </>}
  </section>;
}

function ContrastItem({ label, ratio }: { label: string; ratio: number }) {
  return <li>{label}: {(Math.floor(ratio * 100) / 100).toFixed(2)}:1 {ratio < 4.5 ? '(low contrast)' : '(passes 4.5:1)'}</li>;
}
