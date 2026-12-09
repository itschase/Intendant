"""Generate announcement glyph atlases and web preview fonts from locally supplied OFL sources."""
from pathlib import Path
from base64 import b64encode
from gzip import compress
from json import dumps
from struct import pack
from sys import argv
from io import BytesIO
from fontTools import subset
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

font_dir = Path(argv[1]) if len(argv) > 1 else Path('/usr/share/fonts/truetype/noto')
out = Path(__file__).resolve().parent.parent / 'worker/lib/announcement-font-data'
out.mkdir(exist_ok=True)
chars = set(range(32, 0x180)) | set(range(0x370, 0x400)) | set(range(0x400, 0x500)) | {0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x25a1}
web = Path(__file__).resolve().parent.parent / 'src/assets/banner-fonts'
web.mkdir(parents=True, exist_ok=True)
noto = [('sans', 'NotoSans-Regular.ttf'), ('serif', 'NotoSerif-Regular.ttf'), ('mono', 'NotoSansMono-Regular.ttf')]
extra = [
    ('manrope', 'Manrope[wght].ttf'),
    ('oswald', 'Oswald[wght].ttf'),
    ('baskerville', 'LibreBaskerville[wght].ttf'),
    ('playfair', 'PlayfairDisplay[wght].ttf'),
    ('pacifico', 'Pacifico-Regular.ttf'),
    ('space', 'SpaceGrotesk[wght].ttf'),
    ('anton', 'Anton-Regular.ttf'),
    ('archivo', 'ArchivoBlack-Regular.ttf'),
    ('barlow', 'BarlowCondensed-Black.ttf'),
    ('bungee', 'Bungee-Regular.ttf'),
    ('saira', 'SairaCondensed-Bold.ttf'),
    ('fraunces', 'Fraunces[SOFT,WONK,opsz,wght].ttf'),
    ('caveat', 'Caveat[wght].ttf'),
    ('spartan', 'LeagueSpartan[wght].ttf'),
    ('oxanium', 'Oxanium[wght].ttf'),
    ('cormorant', 'CormorantGaramond[wght].ttf'),
    ('greatvibes', 'GreatVibes-Regular.ttf'),
    ('mrdafoe', 'MrDafoe-Regular.ttf'),
    ('kalam', 'Kalam-Bold.ttf'),
    ('unbounded', 'Unbounded[wght].ttf'),
    ('dmserif', 'DMSerifDisplay-Regular.ttf'),
    ('lilita', 'LilitaOne-Regular.ttf'),
    ('sans-bold', 'NotoSans-Regular.ttf'),
    ('sans-heavy', 'NotoSans-Regular.ttf'),
    ('sans-display', 'NotoSans-Regular.ttf'),
    ('sans-bold-display', 'NotoSans-Regular.ttf'),
    ('sans-heavy-display', 'NotoSans-Regular.ttf'),
    ('spartan-display', 'LeagueSpartan[wght].ttf'),
    ('greatvibes-display', 'GreatVibes-Regular.ttf'),
    ('archivo-display', 'ArchivoBlack-Regular.ttf'),
    ('bungee-display', 'Bungee-Regular.ttf'),
    ('anton-display', 'Anton-Regular.ttf'),
    ('caveat-display', 'Caveat[wght].ttf'),
    ('barlow-display', 'BarlowCondensed-Black.ttf'),
]
# Generate display masks for the remaining preview faces from the same
# checked-in outline masters. They already carry the intended static weight.
preview_faces = ('serif', 'mono', 'manrope', 'space', 'oswald', 'baskerville',
                 'playfair', 'pacifico', 'saira', 'fraunces', 'oxanium',
                 'cormorant', 'mrdafoe', 'kalam', 'unbounded', 'dmserif', 'lilita')
from_preview = {face + '-display': face + '.woff2' for face in preview_faces}
extra.extend(from_preview.items())

font_weights = {'sans-bold': 700, 'sans-heavy': 900, 'sans-bold-display': 700, 'sans-heavy-display': 900,
                'caveat': 700, 'caveat-display': 700, 'spartan': 900, 'spartan-display': 900, 'oxanium': 700, 'cormorant': 600, 'unbounded': 600}
only = set(next((option.split('=', 1)[1].split(',') for option in argv[2:] if option.startswith('--faces=')), []))
for name, filename in noto + extra:
    if only and name not in only:
        continue
    path = (web if name in from_preview else font_dir) / filename
    if not path.exists() and (name, filename) in noto:
        # Allow building only the extended collection with existing Noto atlases.
        continue
    with TTFont(path, recalcTimestamp=False) as tt:
        supported = tt.getBestCmap()
        # The renderer uses its own weight and italic treatment at runtime.
        if 'fvar' in tt:
            instantiateVariableFont(tt, {axis.axisTag: (font_weights.get(name,400) if axis.axisTag == 'wght' else axis.defaultValue)
                                        for axis in tt['fvar'].axes}, inplace=True)
        static = BytesIO()
        tt.flavor = None  # Pillow expects sfnt outlines even for a WOFF2 source.
        tt.save(static)
        static.seek(0)
        detail = name.endswith('-display')
        # Oversample common large lettering while capping the atlas footprint.
        # Non-ASCII characters retain the complete base-size atlas fallback.
        # Keep the wide headline face within the base atlas budget. Both outputs
        # use Noto Sans for characters outside its Latin-1 and punctuation subset.
        face_chars = {code for code in chars if code < 0x100 or code >= 0x2000} if name == 'unbounded' else chars
        atlas_chars = set(range(32, 127)) if detail else face_chars
        font = ImageFont.truetype(static, 144 if detail else 48)
        glyphs, pixels = {}, bytearray()
        for code in sorted(atlas_chars & supported.keys()):
            char = chr(code)
            x, y, right, bottom = font.getbbox(char, anchor='ls')
            w, h = right - x, bottom - y
            glyphs[char] = [round(font.getlength(char) * 64), x, y, w, h, len(pixels)]
            if w and h:
                glyph = Image.new('L', (w, h))
                ImageDraw.Draw(glyph).text((-x, -y), char, font=font, fill=255, anchor='ls')
                pixels.extend(glyph.tobytes())
        metadata = dumps(glyphs, ensure_ascii=False, separators=(',', ':')).encode()
        # Keep existing Noto atlas pixels stable; only emit their browser faces.
        if (name, filename) not in noto or '--rebuild-noto' in argv:
            encoded = b64encode(compress(pack('>I', len(metadata)) + metadata + pixels, mtime=0)).decode()
            chunks = [encoded[i:i+1000] for i in range(0, len(encoded), 1000)]
            (out / f'{name}.ts').write_text(
                '// Generated from ' + filename + ', SIL OFL. See docs/announcement-font-licenses/.\nexport default [\n'
                + ''.join('  "' + value + '",\n' for value in chunks) + '].join("");\n', encoding='utf-8', newline='\n')
        if detail:
            # Browser preview uses OpenType outlines at every size.
            continue
        # OFL reserves some upstream names. Rename modified, subset preview faces.
        short = 'Intendant Banner ' + name
        names = {1:short, 2:'Regular', 3:short+' Regular', 4:short+' Regular', 6:short.replace(' ', '') + '-Regular',
                 16:short, 17:'Regular', 18:short+' Regular', 20:short.replace(' ', '') + '-Regular',
                 21:short, 22:'Regular', 25:short.replace(' ', '')}
        for record in tt['name'].names:
            if record.nameID in names:
                record.string = names[record.nameID]
        options = subset.Options()
        options.name_IDs = ['*']
        options.layout_features = []
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=face_chars)
        subsetter.subset(tt)
        tt.flavor = 'woff2'
        tt.save(web / f'{name}.woff2')
