export function insertBannerVariable(value:string,token:string,start:number,end:number,limit=120) {
  const before=value.slice(0,start), after=value.slice(end);
  const left=/[\p{L}\p{N}}]$/u.test(before)?' ':'';
  const right=/^[\p{L}\p{N}{]/u.test(after)?' ':'';
  const next=before+left+token+right+after;
  return next.length>limit?null:{value:next,caret:(before+left+token+right).length};
}
