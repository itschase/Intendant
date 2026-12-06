// Contiguous alpha morphology and blur for rasterized glyphs. Runtime scales
// linearly with the painted bounding box, not line length or outline radius.
function transform(input:Float32Array, output:Float32Array, size:number, sites:Int32Array, edges:Float64Array) {
  let last=-1;
  for(let q=0;q<size;q++){
    const value=input[q];if(!Number.isFinite(value))continue;
    let split=-Infinity;
    while(last>=0){
      const p=sites[last];
      split=((value+q*q)-(input[p]+p*p))/(2*(q-p));
      if(split>edges[last])break;
      last--;
    }
    if(last<0)split=-Infinity;
    sites[++last]=q;edges[last]=split;
  }
  if(last<0){output.fill(Infinity,0,size);return;}
  let cursor=0;
  for(let q=0;q<size;q++){
    while(cursor<last&&edges[cursor+1]<q)cursor++;
    const p=sites[cursor],delta=q-p;
    output[q]=delta*delta+input[p];
  }
}

function glyphDistance(mask:Uint8Array,w:number,h:number) {
  const area=w*h,limit=Math.max(w,h);
  const plane=new Float32Array(area),a=new Float32Array(limit),b=new Float32Array(limit);
  const sites=new Int32Array(limit),edges=new Float64Array(limit);
  for(let y=0;y<h;y++){
    const start=y*w;
    for(let x=0;x<w;x++){
      const coverage=mask[start+x]/255;
      a[x]=coverage>0?(1-coverage)**2:Infinity;
    }
    transform(a,b,w,sites,edges);
    plane.set(b.subarray(0,w),start);
  }
  for(let x=0;x<w;x++){
    for(let y=0;y<h;y++)a[y]=plane[y*w+x];
    transform(a,b,h,sites,edges);
    for(let y=0;y<h;y++)plane[y*w+x]=b[y];
  }
  return plane;
}

function boxMask(input:Uint8Array,output:Uint8Array,w:number,h:number,r:number,horizontal:boolean) {
  const size=horizontal?w:h,lines=horizontal?h:w;
  const stride=horizontal?1:w,row=horizontal?w:1,divisor=2*r+1;
  for(let line=0;line<lines;line++){
    const start=line*row;
    let sum=0;
    for(let p=0;p<=r&&p<size;p++)sum+=input[start+p*stride];
    for(let p=0;p<size;p++){
      output[start+p*stride]=Math.round(sum/divisor);
      if(p-r>=0)sum-=input[start+(p-r)*stride];
      if(p+r+1<size)sum+=input[start+(p+r+1)*stride];
    }
  }
}

export function bannerTextEffectMasks(source:Uint8Array,w:number,h:number,weight:number,outline:number,shadowBlur:number|null) {
  let fill=source,outer=source;
  if(weight>0||outline>0){
    const distance=glyphDistance(source,w,h);
    const coverage=(r:number,d:number)=>Math.round(255*Math.min(1,Math.max(0,r+.75-Math.sqrt(d))));
    if(weight>0)fill=Uint8Array.from(source,(a,i)=>Math.max(a,coverage(weight,distance[i])));
    outer=outline>0?Uint8Array.from(fill,(a,i)=>Math.max(a,coverage(weight+outline,distance[i]))):fill;
  }
  let shadow:Uint8Array|undefined;
  if(shadowBlur!==null){
    shadow=outer;
    if(shadowBlur){
      shadow=new Uint8Array(outer);
      const r=Math.ceil(shadowBlur*1.15),scratch=new Uint8Array(outer.length);
      for(let i=0;i<2;i++){
        boxMask(shadow,scratch,w,h,r,true);
        boxMask(scratch,shadow,w,h,r,false);
      }
    }
  }
  return {fill,outer,shadow};
}
