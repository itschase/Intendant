/**
 * Prepare only the authenticated editor's already displayed Discord avatar.
 * The exact preview may send this one disposable PNG back to Intendant if its
 * own CDN request couldn't be decoded; it is never part of a saved draft.
 */
export async function bannerBrowserAvatarPng(source:string|undefined,signal?:AbortSignal):Promise<string|undefined>{
  if(!source||signal?.aborted)return;
  let url:URL;
  try{url=new URL(source);}catch{return;}
  if(url.origin!=='https://cdn.discordapp.com'||url.username||url.password||
     !/^\/avatars\/\d{17,20}\/(?:a_)?[a-f0-9]{32}\.png$/i.test(url.pathname))return;
  const timeout=AbortSignal.timeout(3200);
  const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
    const response=await fetch(url,{mode:'cors',credentials:'omit',redirect:'error',signal:requestSignal});
    if(!response.ok||!response.body)return;
    const reader=response.body.getReader(),parts:BlobPart[]=[];
    let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>750_000){await reader.cancel();return;}
      parts.push(new Uint8Array(value));
    }
    const bitmap=await createImageBitmap(new Blob(parts));
    try{
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d');
      if(!ctx||bitmap.width*bitmap.height>1024*1024)return;
      let factor=Math.min(1,384/Math.max(bitmap.width,bitmap.height));
      for(let i=0;i<4&&!requestSignal.aborted;i++){
        canvas.width=Math.max(1,Math.round(bitmap.width*factor));
        canvas.height=Math.max(1,Math.round(bitmap.height*factor));
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
        try{
          const encoded=canvas.toDataURL('image/png').split(',')[1];
          if(encoded&&encoded.length<=350_000)return encoded;
        }catch{return;}
        factor*=0.75;
      }
    }finally{bitmap.close();}
  }catch{return;}
}
