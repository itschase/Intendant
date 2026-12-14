# Announcement typefaces

![Use: Check bundled font attribution](https://img.shields.io/badge/Use-Check%20bundled%20font%20attribution-315CA8?style=for-the-badge&labelColor=24283B)
![Docs: Bundled typefaces](https://img.shields.io/badge/Docs-Bundled%20typefaces-49566D?style=for-the-badge&labelColor=24283B)
![Font licenses: SIL OFL](https://img.shields.io/badge/Font%20licenses-SIL%20OFL-49566D?style=for-the-badge&labelColor=24283B)

The preview faces (WOFF2 subsets renamed to Intendant Banner under the SIL Open
Font License) and renderer atlases are generated from the following Google Fonts
sources at git commit `4662aa00aa3cbe69de11428b65ead922c2ab9683`. Every bundled family has a distinct Worker atlas; the three preexisting Noto
atlases continue to use the original compiled coverage and licensing. Noto Sans
also offers real 700 and 900 weights alongside its regular atlas. Large Latin text uses 144-pixel ASCII detail atlases. Other characters use the base atlas for the selected font where available, or the existing Noto Sans fallback. Unbounded keeps Latin-1 and the bundled punctuation in both preview and exact WebP; it uses Noto Sans for other glyphs.

| Typeface | Source under [google/fonts](https://github.com/google/fonts/tree/4662aa00aa3cbe69de11428b65ead922c2ab9683/ofl) | License |
| --- | --- | --- |
| Noto Sans | `notosans/NotoSans[wdth,wght].ttf` | [OFL](notosans.txt) |
| Noto Serif | `notoserif/NotoSerif[wdth,wght].ttf` | [OFL](notoserif.txt) |
| Noto Sans Mono | `notosansmono/NotoSansMono[wdth,wght].ttf` | [OFL](notosansmono.txt) |
| Manrope | `manrope/Manrope[wght].ttf` | [OFL](manrope.txt) |
| Oswald | `oswald/Oswald[wght].ttf` | [OFL](oswald.txt) |
| Libre Baskerville | `librebaskerville/LibreBaskerville[wght].ttf` | [OFL](librebaskerville.txt) |
| Playfair Display | `playfairdisplay/PlayfairDisplay[wght].ttf` | [OFL](playfairdisplay.txt) |
| Pacifico | `pacifico/Pacifico-Regular.ttf` | [OFL](pacifico.txt) |
| Space Grotesk | `spacegrotesk/SpaceGrotesk[wght].ttf` | [OFL](spacegrotesk.txt) |
| Anton | `anton/Anton-Regular.ttf` | [OFL](anton.txt) |
| Archivo Black | `archivoblack/ArchivoBlack-Regular.ttf` | [OFL](archivoblack.txt) |
| Barlow Condensed Black | `barlowcondensed/BarlowCondensed-Black.ttf` | [OFL](barlowcondensed.txt) |
| Bungee | `bungee/Bungee-Regular.ttf` | [OFL](bungee.txt) |
| Saira Condensed Bold | `sairacondensed/SairaCondensed-Bold.ttf` | [OFL](sairacondensed.txt) |
| Fraunces | `fraunces/Fraunces[SOFT,WONK,opsz,wght].ttf` | [OFL](fraunces.txt) |
| Caveat Bold | `caveat/Caveat[wght].ttf` (weight 700) | [OFL](caveat.txt) |
| League Spartan Black | `leaguespartan/LeagueSpartan[wght].ttf` (weight 900) | [OFL](leaguespartan.txt) |
| Oxanium Bold | `oxanium/Oxanium[wght].ttf` (weight 700) | [OFL](oxanium.txt) |
| Cormorant Garamond Semibold | `cormorantgaramond/CormorantGaramond[wght].ttf` (weight 600) | [OFL](cormorantgaramond.txt) |
| Great Vibes | `greatvibes/GreatVibes-Regular.ttf` | [OFL](greatvibes.txt) |
| Mr Dafoe | `mrdafoe/MrDafoe-Regular.ttf` | [OFL](mrdafoe.txt) |
| Kalam Bold | `kalam/Kalam-Bold.ttf` | [OFL](kalam.txt) |
| Unbounded Semibold | `unbounded/Unbounded[wght].ttf` (weight 600) | [OFL](unbounded.txt) |
| DM Serif Display | `dmserifdisplay/DMSerifDisplay-Regular.ttf` | [OFL](dmserifdisplay.txt) |
| Lilita One | `lilitaone/LilitaOne-Regular.ttf` | [OFL](lilitaone.txt) |

To rebuild the extended assets, install `Pillow` and `fonttools[woff]`.
Save the source files together in a directory, naming the three Noto files
`NotoSans-Regular.ttf`, `NotoSerif-Regular.ttf`, and `NotoSansMono-Regular.ttf`,
then run `python scripts/build-announcement-fonts.py path/to/font-sources`.
To generate just the Unbounded, DM Serif Display, and Lilita One preview, base and detail assets, append `--faces=unbounded,dmserif,lilita,unbounded-display,dmserif-display,lilita-display`.
To regenerate the earlier six-face set, append `--faces=spartan,oxanium,cormorant,greatvibes,mrdafoe,kalam`.
For detail-only atlases, use `--faces=sans-display,sans-bold-display,sans-heavy-display,spartan-display,greatvibes-display,archivo-display,bungee-display,anton-display,caveat-display,barlow-display`.
Enable `--rebuild-noto` only when deliberately refreshing the original Noto atlas pixels.
The generator fixes variable-font axes before building both outputs and renames
the browser subsets to avoid redistributing modifications under reserved names.
The browser files and Worker atlases are served locally; Discord previews and
announcements never need to fetch a font from an external service.
