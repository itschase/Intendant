import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import wasm from '@jsquash/webp/codec/dec/webp_dec.wasm?module';

const ready=createDecoder({noInitialRun:true,instantiateWasm(imports:WebAssembly.Imports,done:(instance:WebAssembly.Instance)=>void){
  const instance=new WebAssembly.Instance(wasm,imports);done(instance);return instance.exports;
}});
export async function decodeBannerWebp(bytes:Uint8Array){
  const raster=(await ready).decode(bytes);
  if(!raster)throw new Error('WebP decode failed');
  return {width:raster.width,height:raster.height,rgba:Uint8Array.from(raster.data)};
}
