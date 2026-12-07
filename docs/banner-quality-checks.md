# Banner quality checks

Compare at the exported image’s native size before diagnosing blur. **Fit to view** scales the image to the space available, and the editable canvas is an approximation. Neither is the file Discord receives. Check the completed exact preview at 1:1, then open the downloaded WebP at its native dimensions. Do not use a Discord test post to check image quality.

## Measured preview sizing

A 400 px fixture banner stayed 400 px wide inside a 606 px preview area on a 1,440 px viewport. At a 390 px viewport, the same banner fit the available 277 px, with no page-level horizontal overflow; both showed the checkerboard. The browser fixture does not enable exact rendering. The exact-preview tests separately verify the native width, a keyboard-focusable scroll area, no rounded CSS clip, and that download and preview use the same result.

## Reproduce without Discord

```sh
npm test -- tests/banner-webp-lossless.test.ts tests/banner-raster-quality.test.ts tests/banner-parity.test.ts tests/banner-text-layout.test.ts tests/banner-typography-regression.test.ts
```

- The codec check captures the pre-encoder pixels and compares them with the decoded lossless WebP at the original width and height. It checks both RGB input with implicit opaque alpha and RGBA input with transparent, antialiased corners. The checks follow the [WebP lossless specification](https://developers.google.com/speed/webp/docs/webp_lossless_bitstream_specification); they verify image fidelity through encoding, not whether the original compositor glyph is well shaped.
- The accented test matrix uses Baskerville at 24 px, Oswald at 96 px bold, and Caveat at 68 px, including contrast against a dark background. An existing 20/103 px sweep covers every offered font with the same short name. A separate photographic test covers high-resolution titles and rounded corners.
- At 48 px Archivo, three missing Unicode spaces previously fell back to a visible question mark. The regression verifies zero ink for those spaces and a 720 × 320 WebP with two letter strokes instead of the extra mark. The fix preserves native glyphs and the intentional legacy pixel font.
- For text with layered combining marks, the compositor now retains a supported composed letter before falling back to the unaccented base. In Archivo at 24 px and in a 720 × 320 lossless WebP at 68 px, a synthetic name ending in e + acute + macron used to match the plain e. The exact sample now matches the supported é, retaining its acute but not the unsupported extra macron. Decoded pixels match the compositor and the rounded corner stays transparent. This is a fallback, not complete script shaping or support for every accent. See [Unicode normalization](https://www.unicode.org/reports/tr15/) for the NFC distinction.
- Raster checks cover concentric frame geometry, transparency, and effects. Check glyph coverage and layout separately from the encoder; a perfect lossless result can preserve a typography defect.
- While a new design is rendering, the editor labels the displayed canvas as simulated instead of showing a stale exact preview. Report whether a problem is in the generated file itself or only in the displayed preview at a particular zoom.
- Measure compositor and encoder timings separately under the same input and environment if performance is suspected. This matrix does not estimate Cloudflare CPU, Discord recompression, or unsupported script shaping.

[Banner Studio guide](announcement-banner-studio.md) · [Operator release record](archive/releases/operator-release-waves.md)
