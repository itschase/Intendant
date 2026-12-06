// When a matching-color outline would close an enclosed letter counter, keep
// the original mark's interior opening while preserving the full outside
// outline. Run only for compact display faces and merging fill/stroke colors.
export function preserveBannerCounters(source:Uint8Array,fill:Uint8Array,outer:Uint8Array,width:number,height:number) {
  const area=source.length, visited=new Uint8Array(area), queue=new Int32Array(area);
  let tail=0;
  function enqueue(index:number){
    if(index<0||index>=area||source[index]>=128||visited[index])return;
    visited[index]=1;queue[tail++]=index;
  }
  for(let seed=0;seed<area;seed++){
    if(visited[seed]||source[seed]>=128)continue;
    let head=0;tail=0;enqueue(seed);
    let exterior=false,cores=0,preserved=0;
    while(head<tail){
      const index=queue[head++], x=index%width;
      if(x===0||x===width-1||index<width||index>=area-width)exterior=true;
      if(source[index]<64){cores++;if(outer[index]<96)preserved++;}
      if(x>0)enqueue(index-1);if(x<width-1)enqueue(index+1);
      enqueue(index-width);enqueue(index+width);
    }
    if(exterior||height<3||cores<6||preserved*3>=cores)continue;
    for(let i=0;i<tail;i++){
      const index=queue[i],original=source[index];
      const limit=Math.round(original+(255-original)*.27);
      if(fill[index]>limit)fill[index]=limit;
      if(outer[index]>limit)outer[index]=limit;
    }
  }
}
