import { crc32, deflateSync } from 'node:zlib';

// Uploaded backgrounds and preview-avatar fixtures still accept PNG input.
export function solidPng(width:number,height:number,rgb:readonly number[]){
  const chunk=(kind:string,payload:Uint8Array)=>{
    const b=Buffer.alloc(12+payload.length);
    b.writeUInt32BE(payload.length); b.write(kind,4,'ascii'); b.set(payload,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
    return b;
  };
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);
  header.set([8,2],8);
  const rows=Buffer.alloc((width*3+1)*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)rows.set(rgb,y*(width*3+1)+1+x*3);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',new Uint8Array())]);
}
