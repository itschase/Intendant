import { photoDefaults, bannerTextDefaults, type BannerEvent } from '../../shared/announcement-design';
import { canvasCornerCoverage, measureBannerText, paintBannerText, paintCanvasFrame, paintPhoto, radiusAlpha } from './announcement-design-render';
import type { BannerRaster } from './announcement-png-input';
import { announcementPresetAvatarGeometry, announcementPresetTextColor, announcementTextAlignment, parseAnnouncementArtwork } from '../../shared/announcement-artwork';
import { substituteArtworkVariables, type ArtworkVariables } from '../../shared/announcement-layers';
import { encodeAnnouncementWebp } from './announcement-webp';

// Each glyph stores five columns of pixels per row, from the top row to the bottom.
const glyphs: Record<string, number[]> = {
  A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14],
  D: [30,17,17,17,17,17,30], E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16],
  G: [14,17,16,23,17,17,14], H: [17,17,17,31,17,17,17], I: [31,4,4,4,4,4,31],
  J: [7,2,2,2,18,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31],
  M: [17,27,21,21,17,17,17], N: [17,25,21,19,17,17,17], O: [14,17,17,17,17,17,14],
  P: [30,17,17,30,16,16,16], Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17],
  S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4], U: [17,17,17,17,17,17,14],
  V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,27,17], X: [17,17,10,4,10,17,17],
  Y: [17,17,10,4,4,4,4], Z: [31,1,2,4,8,16,31],
  0: [14,17,19,21,25,17,14], 1: [4,12,4,4,4,4,14], 2: [14,17,1,2,4,8,31],
  3: [30,1,1,14,1,1,30], 4: [2,6,10,18,31,2,2], 5: [31,16,16,30,1,1,30],
  6: [14,16,16,30,17,17,14], 7: [31,1,2,4,8,8,8], 8: [14,17,17,14,17,17,14],
  9: [14,17,17,15,1,1,14], ' ': [0,0,0,0,0,0,0], '.': [0,0,0,0,0,0,4],
  ',': [0,0,0,0,0,4,8], '!': [4,4,4,4,4,0,4], '?': [14,17,1,2,4,0,4],
  '-': [0,0,0,14,0,0,0], '_': [0,0,0,0,0,0,31], "'": [4,4,8,0,0,0,0],
  ':': [0,4,0,0,4,0,0], '#': [10,10,31,10,31,10,10], '/': [1,2,2,4,8,8,16],
  '…': [0,0,0,0,0,0,21],
};

function cardText(value: string) {
  return Array.from(value.slice(0, 160).normalize('NFKD').replace(/\p{Mark}/gu, '').toUpperCase().replace(/\s+/gu, ' ').trim(),
    (char) => Object.hasOwn(glyphs, char) ? char : '?');
}

function fitText(chars: string[], available: number, preferred: number, minimum: number) {
  const scale = Math.max(minimum, Math.min(preferred, Math.floor(available / Math.max(1, chars.length * 6 - 1))));
  const max = Math.max(1, Math.floor((available / scale + 1) / 6));
  const text = chars.length > max ? [...chars.slice(0, max - 1), '…'] : chars;
  return { text, scale, width: Math.max(0, text.length * 6 - 1) * scale };
}

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function pngChunk(type: string, data: Uint8Array) {
  const result = new Uint8Array(12 + data.length);
  const view = new DataView(result.buffer);
  view.setUint32(0, data.length);
  result.set(new TextEncoder().encode(type), 4);
  result.set(data, 8);
  view.setUint32(8 + data.length, crc32(result.subarray(4, 8 + data.length)));
  return result;
}

export async function renderAnnouncementArtwork(settings: unknown, input: { title: string; subtitle?: string; initials?: string; variables?: ArtworkVariables; background?: BannerRaster | null; imageLayers?: Record<string,BannerRaster>; avatar?: BannerRaster | null; kind?: BannerEvent },
  encodeWebp = encodeAnnouncementWebp) {
  const card = parseAnnouncementArtwork(settings);
  if (!card) throw new Error('Invalid announcement artwork settings.');
  const { width, height, layout } = card;
  const filename = input.kind === 'leave' ? 'goodbye-card' : input.kind === 'boost' ? 'boost-card' : input.kind === 'ban' ? 'ban-card' : 'welcome-card';
  const foreground = rgb(card.foreground);
  const accent = rgb(card.accent);
  const background = rgb(card.background);
  const stride = width * 3 + 1;
  const rows = new Uint8Array(stride * height);
  if (card.pattern || (card.gradientEnd && card.gradientEnd !== card.background)) {
    const end = card.gradientEnd ? rgb(card.gradientEnd) : background;
    const direction = card.gradientDirection ?? 'down';
    const ink = rgb(card.patternColor ?? card.accent);
    const spacing = card.patternSpacing ?? 24;
    const opacity = (card.patternOpacity ?? 20) / 100;
    for (let y = 0; y < height; y += 1) {
      const row = y * stride + 1;
      const dy = y % spacing;
      const vertical = y / (height - 1);
      for (let x = 0; x < width; x += 1) {
        const horizontal = x / (width - 1);
        const t = direction === 'right' ? horizontal : direction === 'diagonal' ? (horizontal + vertical) / 2 : vertical;
        const dx = x % spacing;
        const patterned = card.pattern === 'grid' ? dx === 0 || dy === 0 :
          card.pattern === 'dots' ? (dx - 2) ** 2 + (dy - 2) ** 2 <= 2 :
          card.pattern === 'diagonal' && (x + y) % spacing === 0;
        const pixel = row + x * 3;
        for (let i = 0; i < 3; i += 1) {
          const base = background[i] + (end[i] - background[i]) * t;
          rows[pixel + i] = Math.round(patterned ? base + (ink[i] - base) * opacity : base);
        }
      }
    }
  } else {
    for (let x = 0; x < width; x += 1) rows.set(background, 1 + x * 3);
    for (let y = 1; y < height; y += 1) rows.copyWithin(y * stride, 0, stride);
  }

  function rectangle(x: number, y: number, w: number, h: number, color: number[], opacity = 1) {
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row += 1) {
      for (let col = Math.max(0, x); col < Math.min(width, x + w); col += 1) {
        const pixel = row * stride + 1 + col * 3;
        if (opacity === 1) rows.set(color, pixel);
        else for (let i = 0; i < 3; i++) rows[pixel + i] = Math.round(rows[pixel + i] + (color[i] - rows[pixel + i]) * opacity);
      }
    }
  }

  const paint = (x:number,y:number,ink:readonly number[],opacity:number) => {
    if(x<0||y<0||x>=width||y>=height||opacity<=0)return;
    const pixel=y*stride+1+x*3;
    if(opacity>=1){rows[pixel]=ink[0];rows[pixel+1]=ink[1];rows[pixel+2]=ink[2];return;}
    for(let i=0;i<3;i++)rows[pixel+i]=Math.round(rows[pixel+i]+(ink[i]-rows[pixel+i])*opacity);
  };
  if(card.backgroundImage && input.background) {
    paintPhoto(paint,input.background,0,0,width,height,card.backgroundImage,width,height);
    if(card.backgroundImage.overlayOpacity)rectangle(0,0,width,height,rgb(card.backgroundImage.overlayColor),card.backgroundImage.overlayOpacity/100);
  }

  function draw(text: ReturnType<typeof fitText>, x: number, y: number, color = foreground, opacity = 1) {
    for (const [index, char] of text.text.entries()) {
      for (const [row, bits] of glyphs[char].entries()) {
        for (let col = 0; col < 5; col += 1) {
          if (bits & (1 << (4 - col))) rectangle(x + (index * 6 + col) * text.scale, y + row * text.scale,
            text.scale, text.scale, color, opacity);
        }
      }
    }
  }

  if (card.layers) {
    const variables = input.variables ?? { rule: input.title, server: input.subtitle ?? '' };
    for (const layer of card.layers) {
      const x = Math.round(width * layer.x / 100), y = Math.round(height * layer.y / 100);
      const w = Math.round(width * (layer.x + layer.width) / 100) - x;
      const h = Math.round(height * (layer.y + layer.height) / 100) - y;
      const color = rgb(layer.color);
      const alpha = layer.opacity / 100;
      if(layer.kind==='image'){
        const image=layer.assetId?input.imageLayers?.[layer.assetId]:undefined;
        if(image)paintPhoto(paint,image,x,y,w,h,{...photoDefaults,...layer.photo,opacity:(layer.photo?.opacity??100)*alpha},width,height);
      } else if (layer.kind === 'avatar') {
        if(input.avatar)paintPhoto(paint,input.avatar,x,y,w,h,{...photoDefaults,radius:100,...layer.photo,opacity:(layer.photo?.opacity??100)*alpha},width,height);
        else {
          if(layer.photo)paintPhoto(paint,{width:1,height:1,rgba:Uint8Array.of(...color,255)},x,y,w,h,{...layer.photo,opacity:layer.photo.opacity*alpha},width,height);
          else for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)paint(x+xx,y+yy,color,alpha*radiusAlpha(xx,yy,w,h,100));
          await paintBannerText(paint,input.initials??'',{x,y,w,h},foreground,{...bannerTextDefaults,fontSize:Math.max(10,Math.floor(h*.38))},'center',alpha*(layer.photo?.opacity??100)/100);
        }
      } else if (layer.kind === 'rectangle') {
        if(layer.radius)for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++)paint(x+xx,y+yy,color,alpha*radiusAlpha(xx,yy,w,h,layer.radius));
        else rectangle(x, y, w, h, color, alpha);
      } else if (layer.kind === 'ellipse'||layer.kind==='triangle'||layer.kind==='diamond') {
        for (let dy = 0; dy < h; dy++) {
          const offset = (dy + 0.5 - h / 2) / (h / 2);
          const half = w / 2 * (layer.kind==='triangle'?(dy+.5)/h:layer.kind==='diamond'?1-Math.abs(offset):Math.sqrt(Math.max(0, 1 - offset * offset)));
          const left = Math.max(0, Math.ceil(w / 2 - half - 0.5));
          const right = Math.min(w, Math.floor(w / 2 + half - 0.5) + 1);
          rectangle(x + left, y + dy, right - left, 1, color, alpha);
        }
      } else if (w >= 5 && h >= 7) {
        const typography=layer.typography??{...bannerTextDefaults,fontSize:Math.min(140,Math.max(6,Math.round(h*(layer.size??70)/100)))};
        if(typography.font!=='pixel'){
          await paintBannerText(paint,layer.kind==='initials'?(input.initials??''):substituteArtworkVariables(layer.text??'',variables),
            {x,y,w,h},color,typography,layer.align??'center',alpha);
          continue;
        }
        const value = layer.kind === 'initials' ? cardText(input.initials ?? '').slice(0, 2) :
          cardText(substituteArtworkVariables(layer.text ?? '', variables));
        const text = fitText(value, w, Math.max(1, Math.floor(h * (layer.size ?? 70) / 700)), 1);
        const align = layer.align ?? 'center';
        const offset = align === 'left' ? 0 : align === 'right' ? w - text.width : Math.floor((w - text.width) / 2);
        draw(text, x + offset, y + Math.floor((h - text.scale * 7) / 2), color, alpha*(typography.textOpacity??100)/100);
      }
    }
  } else {
    const hasBadge = layout !== 'text-only' && card.badge !== 'hidden';
    const side = hasBadge && (layout === 'left' || layout === 'right');
    const {padding,radius}=announcementPresetAvatarGeometry(card);
    const gap = card.avatarGap ?? Math.max(10, Math.floor(height / 16));
    const available = width - padding * 2 - (side ? radius * 2 + gap : 0);
    const scale = card.textSize === 'small' ? 0.75 : card.textSize === 'large' ? 1.3 : 1;
    let title = fitText(cardText(input.title), available, Math.max(3, Math.floor(height * scale / 36)), 2);
    let subtitle = fitText(cardText(input.subtitle ?? ''), available, Math.max(2, Math.floor(height * scale / 63)), 2);
    let titleStyle=card.titleStyle??{...bannerTextDefaults,fontSize:Math.max(24,Math.floor(height*.12*scale))};
    let subtitleStyle=card.subtitleStyle??{...bannerTextDefaults,fontSize:Math.max(16,Math.floor(height*.065*scale)),fontWeight:400};
    let [titlePlan,subtitlePlan]=await Promise.all([
      input.title&&titleStyle.font!=='pixel'?measureBannerText(input.title,available,height*.45,titleStyle):undefined,
      input.subtitle&&subtitleStyle.font!=='pixel'?measureBannerText(input.subtitle,available,height*.32,subtitleStyle):undefined,
    ]);
    let titleHeight=input.title?Math.ceil(titlePlan?.height??title.scale*7):0;
    let subtitleHeight=input.subtitle?Math.ceil(subtitlePlan?.height??subtitle.scale*7):0;
    let lineGap=titleHeight&&subtitleHeight?card.textGap??Math.max(10,Math.floor(height/16)):0;
    const portraitHeight=hasBadge&&layout==='centered'?radius*2:0;
    let badgeGap=portraitHeight&&(titleHeight||subtitleHeight)?gap:0;
    if(layout==='centered'&&portraitHeight+badgeGap+lineGap+titleHeight+subtitleHeight>height){
      // A square portrait and both type rows share one vertical footprint.
      // For geometrically impossible sizes, keep the configured proportion and
      // some inset instead of placing the portrait off-canvas or clipping text.
      const rowMin=(height:number,style:typeof titleStyle)=>height
        ?Math.min(height,style.font==='pixel'?7:Math.ceil(6*style.leading/100)):0;
      const minTitle=rowMin(titleHeight,titleStyle),minSubtitle=rowMin(subtitleHeight,subtitleStyle);
      const room=Math.max(0,height-portraitHeight),minText=minTitle+minSubtitle;
      const readable=(height:number,style:typeof titleStyle)=>height
        ?Math.min(height,style.font==='pixel'?14:Math.ceil(16*style.leading/100)):0;
      const desiredText=Math.min(room,Math.max(minText,readable(titleHeight,titleStyle)+readable(subtitleHeight,subtitleStyle)));
      const margin=Math.min(padding,4,Math.max(0,Math.floor((room-desiredText)/2)));
      const gapRoom=Math.max(0,room-desiredText-2*margin);
      if(badgeGap+lineGap>gapRoom){
        const gapRatio=gapRoom/(badgeGap+lineGap);
        badgeGap=Math.floor(badgeGap*gapRatio);lineGap=Math.floor(lineGap*gapRatio);
      }
      const afterGaps=room-badgeGap-lineGap;
      // Keep enough breathing room for legible rows; don't spend every free
      // pixel on padding when it would reduce both lines to the 6px floor.
      const preferredRows=Math.min(afterGaps,desiredText);
      const keepInset=Math.min(padding,Math.max(0,Math.floor((afterGaps-preferredRows)/2)));
      const budget=afterGaps-2*keepInset;
      const demand=titleHeight+subtitleHeight-minText,residual=budget-minText;
      const titleBudget=minTitle+(demand?Math.round(residual*(titleHeight-minTitle)/demand):0);
      const subtitleBudget=budget-titleBudget;
      if(titleHeight){
        if(titleStyle.font==='pixel'){
          title=fitText(cardText(input.title),available,Math.max(1,Math.min(title.scale,Math.floor(titleBudget/7))),1);
          titleHeight=title.scale*7;
        }else{
          titleStyle={...titleStyle,fontSize:Math.max(6,Math.min(titleStyle.fontSize,Math.floor(titleBudget*100/titleStyle.leading)))};
          titlePlan=await measureBannerText(input.title,available,Math.max(0,titleBudget-.5),titleStyle);
          titleHeight=Math.ceil(titlePlan.height);
        }
      }
      if(subtitleHeight){
        if(subtitleStyle.font==='pixel'){
          subtitle=fitText(cardText(input.subtitle??''),available,Math.max(1,Math.min(subtitle.scale,Math.floor(subtitleBudget/7))),1);
          subtitleHeight=subtitle.scale*7;
        }else{
          subtitleStyle={...subtitleStyle,fontSize:Math.max(6,Math.min(subtitleStyle.fontSize,Math.floor(subtitleBudget*100/subtitleStyle.leading)))};
          subtitlePlan=await measureBannerText(input.subtitle??'',available,Math.max(0,subtitleBudget-.5),subtitleStyle);
          subtitleHeight=Math.ceil(subtitlePlan.height);
        }
      }
    }
    const textHeight=titleHeight+subtitleHeight+lineGap;
    const badgeOffset=portraitHeight+badgeGap;
    const free = height - textHeight - badgeOffset;
    const insetY = Math.max(0,Math.min(padding,Math.floor(free/2)));
    const top = card.verticalAlign === 'top' ? insetY : card.verticalAlign === 'bottom' ? free-insetY : Math.floor(free/2);
    const startY = top + badgeOffset;
    const titleY = startY + (card.textOrder==='subtitle-first' ? Math.floor(subtitleHeight+lineGap) : 0);
    const subtitleY = startY + (card.textOrder==='subtitle-first' ? 0 : Math.floor(titleHeight+lineGap));
    const left = side && layout === 'left' ? padding + radius * 2 + gap : padding;
    const alignment = announcementTextAlignment(card);
    const textX = (size: number) => left + (alignment === 'right' ? available - size :
      alignment === 'center' ? Math.floor((available - size) / 2) : 0);
    const titleColor=rgb(announcementPresetTextColor(card,'title')),subtitleColor=rgb(announcementPresetTextColor(card,'subtitle'));
    if(titlePlan)await paintBannerText(paint,input.title,{x:left,y:titleY,w:available,h:titleHeight},titleColor,titleStyle,alignment,1,titlePlan);
    else if(input.title)draw(title,textX(title.width),titleY,titleColor,(titleStyle.textOpacity??100)/100);
    if(subtitlePlan)await paintBannerText(paint,input.subtitle??'',{x:left,y:subtitleY,w:available,h:subtitleHeight},subtitleColor,subtitleStyle,alignment,1,subtitlePlan);
    else if(input.subtitle)draw(subtitle,textX(subtitle.width),subtitleY,subtitleColor,(subtitleStyle.textOpacity??100)/100);
    if (hasBadge) {
      const x = layout === 'centered' ? Math.floor(width / 2) : layout === 'left' ? padding + radius : width - padding - radius;
      const y = layout === 'centered' ? startY - badgeGap - radius : Math.floor(height / 2);
      if(card.avatar) {
        paintPhoto(paint,input.avatar??{width:1,height:1,rgba:Uint8Array.of(...accent,255)},x-radius,y-radius,radius*2,radius*2,card.avatar,width,height);
        if(!input.avatar){
          const initials=fitText(cardText(input.initials??'').slice(0,2),Math.floor(radius*1.35),Math.floor(radius/5),2);
          draw(initials,x-Math.floor(initials.width/2),y-Math.floor(initials.scale*7/2),foreground,card.avatar.opacity/100);
        }
      } else {
      for (let dy = -radius; dy <= radius; dy += 1) {
        const halfWidth = card.badge === 'square' ? radius : Math.floor(Math.sqrt(radius * radius - dy * dy));
        rectangle(x - halfWidth, y + dy, halfWidth * 2 + 1, 1, accent);
      }
      const initials = fitText(cardText(input.initials ?? '').slice(0, 2), Math.floor(radius * 1.35), Math.floor(radius / 5), 2);
      draw(initials, x - Math.floor(initials.width / 2), y - Math.floor(initials.scale * 7 / 2));
      }
    }

  }
  const edge = card.edge ?? 'bottom', edgeAlpha = (card.accentOpacity??100)/100;
  if(card.frame?.width&&card.frame.opacity) {
    paintCanvasFrame(paint,width,height,card.canvasRadius??0,card.frame.width,rgb(card.frame.color),card.frame.opacity/100);
  } else if(edgeAlpha>0) {
    if(edge==='frame')paintCanvasFrame(paint,width,height,card.canvasRadius??0,3,accent,edgeAlpha);
    else if(edge==='bottom')rectangle(0,height-3,width,3,accent,edgeAlpha);
    else if(edge==='top')rectangle(0,0,width,3,accent,edgeAlpha);
  }

  let rgbaRows: Uint8Array | undefined;
  if(card.canvasRadius) {
    const rgbaStride=width*4+1;
    rgbaRows=new Uint8Array(rgbaStride*height);
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      const src=y*stride+1+x*3,dst=y*rgbaStride+1+x*4;
      rgbaRows[dst]=rows[src];rgbaRows[dst+1]=rows[src+1];rgbaRows[dst+2]=rows[src+2];
      rgbaRows[dst+3]=Math.round(canvasCornerCoverage(x,y,width,height,card.canvasRadius)*255);
    }
  }
  if (card.format === 'webp') {
    try {
      const packedLayers=Boolean(Object.keys(input.imageLayers??{}).length);
      const photographic=Boolean(input.background||input.avatar||packedLayers);
      const extraPhotos=Boolean(card.layers?.some(layer=>layer.kind==='image'&&layer.assetId&&input.imageLayers?.[layer.assetId]));
      const preferLossless=width*height<=250_000&&!extraPhotos&&
        Boolean(input.background?(card.backgroundImage?.blur??0)>=6:input.avatar);
      const bytes=await encodeWebp(rgbaRows??rows,width,height,Boolean(rgbaRows),photographic,preferLossless);
      return { filename: filename+'.webp', contentType: 'image/webp', bytes } as const;
    } catch {
      // Fall back in memory before making any Discord write.
    }
  }

  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header.set([8, rgbaRows?6:2], 8);
  const stream = new Response(rgbaRows??rows).body!.pipeThrough(new CompressionStream('deflate'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk('IHDR', header), pngChunk('IDAT', compressed),
    pngChunk('IEND', new Uint8Array())];
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let position = 0;
  for (const part of parts) {
    bytes.set(part, position);
    position += part.length;
  }
  return { filename: filename+'.png', contentType: 'image/png', bytes } as const;
}

