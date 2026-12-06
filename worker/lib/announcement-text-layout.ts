// Layout is bounded independently of rasterization. Keep the user's grapheme
// clusters together even when their display name expands an artwork variable.
const graphemes=new Intl.Segmenter('und',{granularity:'grapheme'});
const textUnitLimit=700;

export function bannerGraphemeLines(source:string,casing:'none'|'uppercase'|'lowercase') {
  const cap=textUnitLimit*4;
  const prefix=source.slice(0,cap);
  const normalized=(casing==='uppercase'?prefix.toUpperCase():casing==='lowercase'?prefix.toLowerCase():prefix)
    .replace(/\r\n?|\u2028|\u2029/g,'\n').normalize('NFC');
  const clipped=source.length>prefix.length;
  let truncated=clipped, units=0;
  const paragraphs:string[][]=[[]];
  for(const item of graphemes.segment(normalized)){
    const {segment,index}=item;
    if((clipped&&index+segment.length===normalized.length)||units+segment.length>textUnitLimit){truncated=true;break;}
    units+=segment.length;
    if(segment==='\n')paragraphs.push([]);
    else paragraphs.at(-1)!.push(segment);
  }
  return {paragraphs,truncated};
}

type Item={c:string;advance:number;left:number;right:number};
type Extent={width:number;left:number;right:number};
const zero:Extent={width:0,left:0,right:0};
function breakSpace(c:string) {
  const single=c.length===1?c.charCodeAt(0):0;
  return single===9||single===32||single===0x1680||single>=0x2000&&single<=0x2006||
    single>=0x2008&&single<=0x200a||single===0x205f||single===0x3000;
}
const marker=(c:string)=>c==='\u200b'||c==='\u00ad';
const blanks=(c:string)=>breakSpace(c)||marker(c);

function plus(extent:Extent,glyph:Item):Extent {
  return {width:extent.width+glyph.advance,left:Math.min(extent.left,extent.width+glyph.left),
    right:Math.max(extent.right,extent.width+glyph.right)};
}
function fits(extent:Extent,width:number) {
  return Math.max(extent.width,extent.right)-extent.left<=width+.00001;
}
function extentOf(line:Item[]){
  return line.reduce(plus,zero);
}

export function layoutBannerLines<T extends Item>(paragraphs:T[][],ellipsis:T,hyphen:T,width:number,max:number,wrap:boolean,truncated:boolean) {
  const rows:T[][]=[], clipped=()=>rows.length>=max;
  function compact(line:T[]) {
    while(line.length&&blanks(line.at(-1)!.c))line.pop();
    return line.filter(glyph=>!marker(glyph.c));
  }
  function shorten(line:T[]) {
    const kept=compact([...line]);
    if(kept.at(-1)===ellipsis)kept.pop();
    if(!fits(plus(zero,ellipsis),width))return [];
    const prefixes=[zero];
    for(const glyph of kept)prefixes.push(plus(prefixes.at(-1)!,glyph));
    let count=kept.length;
    while(count>0&&(blanks(kept[count-1].c)||!fits(plus(prefixes[count],ellipsis),width)))count--;
    return [...kept.slice(0,count),ellipsis];
  }
  let overflow=truncated;
  for(const paragraph of paragraphs){
    if(clipped()){
      if(paragraph.some(glyph=>!blanks(glyph.c)))overflow=true;
      continue;
    }
    const line=compact([...paragraph]);
    // Break markers do not draw, but keeping their locations matters below.
    const lastVisible=paragraph.findLastIndex(glyph=>!blanks(glyph.c))+1;
    if(!lastVisible){rows.push([]);continue;}
    if(!wrap){
      let end=0, extent=zero;
      while(end<line.length&&fits(plus(extent,line[end]),width))extent=plus(extent,line[end++]);
      rows.push(end<line.length?shorten(line.slice(0,end)):line);
      continue;
    }
    let start=0;
    while(start<lastVisible){
      if(clipped()){overflow=overflow||paragraph.slice(start,lastVisible).some(glyph=>!blanks(glyph.c));break;}
      let end=start, extent=zero, breakAt=-1, breakHyphen=false, hasInk=false;
      while(end<lastVisible){
        const glyph=paragraph[end], hidden=marker(glyph.c), blank=breakSpace(glyph.c);
        const discretionary=glyph.c==='\u00ad';
        if((hidden||blank)&&hasInk&&(!discretionary||fits(plus(extent,hyphen),width))){
          breakAt=end;breakHyphen=discretionary;
        }
        const next=hidden?extent:plus(extent,glyph);
        if(!fits(next,width))break;
        extent=next;
        if(!hidden&&!blank){
          hasInk=true;
          if(glyph.c==='-'||glyph.c==='‐'){breakAt=end+1;breakHyphen=false;}
        }
        end++;
      }
      if(end===lastVisible){rows.push(compact(paragraph.slice(start,end)));break;}
      if(breakAt>start){
        const wrapped=compact(paragraph.slice(start,breakAt));
        if(breakHyphen)wrapped.push(hyphen);
        rows.push(wrapped);
        start=breakAt;
      }else if(end>start&&hasInk){
        rows.push(compact(paragraph.slice(start,end)));start=end;
      }else if(end>start){
        // Discard an overflowing indentation before trying a glyph that may
        // still fit on its own, instead of replacing it with an ellipsis.
        start=end;
      }else{
        // A single glyph wider than its box must not spill into its neighbors.
        if(!blanks(paragraph[end].c))rows.push(fits(plus(zero,ellipsis),width)?[ellipsis]:[]);
        start=end+1;
      }
      while(start<lastVisible&&blanks(paragraph[start].c))start++;
    }
  }
  if(overflow&&rows.length)rows[rows.length-1]=shorten(rows[rows.length-1]);
  return {rows,extents:rows.map(extentOf)};
}
