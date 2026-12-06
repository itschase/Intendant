# Announcement typefaces

The preview faces (WOFF2 subsets renamed to Intendant Banner under the SIL Open
Font License) and renderer atlases are generated from the following Google Fonts
sources at git commit `4662aa00aa3cbe69de11428b65ead922c2ab9683`. Every bundled family has a distinct Worker atlas; the three preexisting Noto
atlases continue to use the original compiled coverage and licensing. Noto Sans
also offers real 700 and 900 weights alongside its regular atlas.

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

To rebuild the extended assets, install `Pillow` and `fonttools[woff]`.
Save the source files together in a directory, naming the three Noto files
`NotoSans-Regular.ttf`, `NotoSerif-Regular.ttf`, and `NotoSansMono-Regular.ttf`,
then run `python scripts/build-announcement-fonts.py path/to/font-sources`.
To regenerate just these four faces, append `--faces=bungee,saira,fraunces,caveat`.
Enable `--rebuild-noto` only when deliberately refreshing the original Noto atlas pixels.
The generator fixes variable-font axes before building both outputs and renames
the browser subsets to avoid redistributing modifications under reserved names.
The browser files and Worker atlases are served locally; Discord previews and
announcements never need to fetch a font from an external service.
