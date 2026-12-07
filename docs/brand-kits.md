# Brand Kits

Open **Operations → Brand Kits** in a server workspace. A kit stores colors, HTTPS artwork references, a CTA label and a layout preset. **New version** saves a separate copy. Compare versions before upgrading placements; upgrades affect only checked placements and keep their overrides.

## Embed Studio

Add a **Studio** placement with ID `default` for Compose, or use a saved template’s ID to give that template its own placement. When an unsent draft has an embed, button, or styleable Components V2 block, **Apply brand kit** copies the pinned version’s supported fields into the draft:

- Classic: accent, eligible author icon, thumbnail and image, and the first existing link button label.
- Components V2: container accent, first existing thumbnail and gallery image, and first existing link label.

Normal Discord limits, supported fields and send review still apply. Applying a kit does not rearrange existing blocks, change destinations, rewrite sent messages or publish a draft. Brand Kits stores layout and full palette values for consumers that support them.

## Storage and usage

Migration `0026_brand_kits.sql` is additive. Apply it before enabling the new Worker routes. No background queue, polling, image proxy, additional binding, or existing message rewrite is required. Kit assets are HTTPS references, not uploads. Brand Kits does not fetch or verify those URLs server-side. All changes are guild-scoped and require the server owner; managers can read placements. The guild caps are 20 kits and 60 placements, with up to 30 versions per kit and 12 placements per upgrade.
