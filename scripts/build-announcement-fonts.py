"""Generate deterministic glyph atlases from unmodified Noto OFL font files (Pillow, fontTools)."""
from pathlib import Path
from base64 import b64encode
from gzip import compress
from json import dumps
from struct import pack
from sys import argv
from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont

font_dir = Path(argv[1]) if len(argv) > 1 else Path('/usr/share/fonts/truetype/noto')
out = Path(__file__).resolve().parent.parent / 'worker/lib/announcement-font-data'
out.mkdir(exist_ok=True)
chars = set(range(32, 0x180)) | set(range(0x370, 0x400)) | set(range(0x400, 0x500)) | {0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20ac, 0x25a1}
for name, stem in [('sans', 'NotoSans'), ('serif', 'NotoSerif'), ('mono', 'NotoSansMono')]:
    path = font_dir / f'{stem}-Regular.ttf'
    font = ImageFont.truetype(str(path), 48)
    with TTFont(path) as tt:
        supported = tt.getBestCmap()
    glyphs, pixels = {}, bytearray()
    for code in sorted(chars & supported.keys()):
        char = chr(code)
        x, y, right, bottom = font.getbbox(char, anchor='ls')
        w, h = right - x, bottom - y
        glyphs[char] = [round(font.getlength(char) * 64), x, y, w, h, len(pixels)]
        if w and h:
            glyph = Image.new('L', (w, h))
            ImageDraw.Draw(glyph).text((-x, -y), char, font=font, fill=255, anchor='ls')
            pixels.extend(glyph.tobytes())
    metadata = dumps(glyphs, ensure_ascii=False, separators=(',', ':')).encode()
    encoded = b64encode(compress(pack('>I', len(metadata)) + metadata + pixels, mtime=0)).decode()
    chunks = [encoded[i:i+1000] for i in range(0, len(encoded), 1000)]
    (out / f'{name}.ts').write_text('// Generated from '+stem+' Regular, SIL OFL. See docs/announcement-font-license.txt.\nexport default [\n' + ''.join('  "'+value+'",\n' for value in chunks) + '].join("");\n')
