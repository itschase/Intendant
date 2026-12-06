export const bannerUploadMax = 740_000;
const maxSourcePixels = 720_000;
export type BannerRaster = { width: number; height: number; rgba: Uint8Array };

export async function limitedBytes(stream: ReadableStream<Uint8Array> | null, limit: number) {
  if (!stream) return null;
  const reader = stream.getReader();
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

export async function decodeBannerPng(bytes: Uint8Array): Promise<BannerRaster | null> {
  if (bytes.length < 45 || bytes.length > bannerUploadMax ||
      ![137,80,78,71,13,10,26,10].every((byte, i) => bytes[i] === byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  const width = view.getUint32(16), height = view.getUint32(20), bits = bytes[24], color = bytes[25];
  const channels = color === 6 ? 4 : color === 2 ? 3 : color === 4 ? 2 : color === 0 || color === 3 ? 1 : 0;
  if (!width || !height || width > 1200 || height > 900 || width * height > maxSourcePixels ||
      !(bits===8 || ((color===0 || color===3) && (bits===1 || bits===2 || bits===4))) ||
      bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0 || !channels) return null;
  const deflated = new Uint8Array(bytes.length); let size = 0, done = false;
  let palette: Uint8Array | undefined, transparency: Uint8Array | undefined;
  for (let p = 33; p + 12 <= bytes.length;) {
    const length = view.getUint32(p), kind = view.getUint32(p + 4);
    if (length > bytes.length - p - 12) return null;
    const chunk = bytes.subarray(p + 8, p + 8 + length); p += length + 12;
    if (kind === 0x49444154) { deflated.set(chunk, size); size += chunk.length; }
    else if (kind === 0x504c5445 && length <= 768 && length % 3 === 0) palette = chunk;
    else if (kind === 0x74524e53 && length <= 256) transparency = chunk;
    else if (kind === 0x49454e44) { done = length === 0; break; }
  }
  if (!done || !size || (color === 3 && !palette)) return null;
  const pixelBytes=Math.max(1,Math.ceil(channels*bits/8)), stride=Math.ceil(width*channels*bits/8)+1, expected=stride*height;
  let raw: Uint8Array | null;
  try { raw = await limitedBytes(new Response(deflated.subarray(0,size)).body!.pipeThrough(new DecompressionStream('deflate')), expected); }
  catch { return null; }
  if (!raw || raw.length !== expected) return null;
  const rgba = new Uint8Array(width * height * 4); let target = 0;
  for (let row = 0; row < height; row++) {
    const start = row * stride, filter = raw[start];
    if (filter > 4) return null;
    if (filter) for (let x = 1; x < stride; x++) {
      const i = start + x, left = x > pixelBytes ? raw[i - pixelBytes] : 0;
      const above = row ? raw[i - stride] : 0, diagonal = row && x > pixelBytes ? raw[i - stride - pixelBytes] : 0;
      raw[i] += filter === 1 ? left : filter === 2 ? above : filter === 3 ? (left + above) >> 1 : paeth(left, above, diagonal);
    }
    for(let x=0;x<width;x++){
      const i=start+1+Math.floor(x*channels*bits/8);
      const sample=bits===8?raw[i]:((raw[i]>>(8-bits-x*bits%8))&((1<<bits)-1));
      let red=color===0&&bits<8?Math.round(sample*255/((1<<bits)-1)):sample;
      let green=red,blue=red,alpha=255;
      if (color === 2 || color === 6) {
        green = raw[i+1]; blue = raw[i+2];
        if (color === 6) alpha = raw[i+3];
        else if (transparency?.length === 6 && red === transparency[1] && green === transparency[3] && blue === transparency[5]) alpha = 0;
      } else if (color === 3) {
        const slot = sample * 3; if (slot + 2 >= palette!.length) return null;
        alpha = transparency?.[red] ?? 255;
        red = palette![slot]; green = palette![slot+1]; blue = palette![slot+2];
      } else if (color === 4) alpha = raw[i+1];
      else if (transparency?.length === 2 && sample === ((transparency[0]<<8)|transparency[1])) alpha = 0;
      rgba[target++] = red; rgba[target++] = green; rgba[target++] = blue; rgba[target++] = alpha;
    }
  }
  return { width, height, rgba };
}
