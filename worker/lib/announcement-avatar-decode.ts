import createDecoder, { type WebPModule } from '@jsquash/webp/codec/dec/webp_dec.js';
import wasm from '@jsquash/webp/codec/dec/webp_dec.wasm?module';
import { decodeBannerPng, type BannerRaster } from './announcement-png-input';

export const avatarDecodeLimit=512;
let decoder: Promise<WebPModule>|undefined;
const bounded=(w:number,h:number)=>w>0&&h>0&&w<=avatarDecodeLimit&&h<=avatarDecodeLimit;

function webpDimensions(bytes:Uint8Array):[number,number]|null {
  if(bytes.length<20)return null;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(0)!==0x52494646||view.getUint32(8)!==0x57454250||view.getUint32(4,true)+8!==bytes.length)return null;
  let canvas:[number,number]|null=null, frame:[number,number]|null=null;
  for(let p=12;p+8<=bytes.length;){
    const type=view.getUint32(p),size=view.getUint32(p+4,true),start=p+8,end=start+size;
    p=end+size%2;
    if(p>bytes.length)return null;
    if(type===0x56503858){ // VP8X
      if(canvas||size!==10||bytes[start]&2)return null; // never decode an animation
      const n=(i:number)=>1+bytes[i]+(bytes[i+1]<<8)+(bytes[i+2]<<16);
      canvas=[n(start+4),n(start+7)];
      if(!bounded(...canvas))return null;
    }else if(type===0x5650384c){ // VP8L
      if(frame||size<5||bytes[start]!==0x2f)return null;
      const packed=view.getUint32(start+1,true);
      frame=[1+(packed&0x3fff),1+((packed>>>14)&0x3fff)];
      if(!bounded(...frame))return null;
    }else if(type===0x56503820){ // VP8
      if(frame||size<10||bytes[start]&1||bytes[start+3]!==0x9d||bytes[start+4]!==1||bytes[start+5]!==0x2a)return null;
      frame=[view.getUint16(start+6,true)&0x3fff,view.getUint16(start+8,true)&0x3fff];
      if(!bounded(...frame))return null;
    }else if(type===0x414e494d||type===0x414e4d46)return null; // ANIM, ANMF
  }
  if(frame&&canvas&&(frame[0]!==canvas[0]||frame[1]!==canvas[1]))return null;
  return frame;
}

export async function decodeDiscordAvatar(bytes:Uint8Array):Promise<BannerRaster|null> {
  if(bytes[0]===137&&bytes[1]===80)return decodeBannerPng(bytes,avatarDecodeLimit);
  const dimensions=webpDimensions(bytes);
  if(!dimensions)return null;
  try {
    const module=await (decoder??=createDecoder({noInitialRun:true,
      instantiateWasm(imports:WebAssembly.Imports,done:(instance:WebAssembly.Instance)=>void){
        const instance=new WebAssembly.Instance(wasm,imports);done(instance);return instance.exports;
      },
    }).catch((error:unknown)=>{decoder=undefined;throw error;}));
    const raster=module.decode(bytes);
    if(!raster||raster.width!==dimensions[0]||raster.height!==dimensions[1]||raster.data.length!==raster.width*raster.height*4)return null;
    return {width:raster.width,height:raster.height,rgba:Uint8Array.from(raster.data)};
  }catch{return null;}
}
