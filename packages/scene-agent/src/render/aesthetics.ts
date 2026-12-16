// 审美指标: plain numbers about the judged stills of a scene, and hints when they leave the usual range or the reference's.
// They never fail a check (taste is not a gate): an agent reads them with the frames and decides.
//   ink      share of the area that is not background (how full the picture is; light cards on a light stage count)
//   text     share covered by text boxes (from the geometry audit; scenes only)
//   elements cards and shapes the audit measured, per frame
//   colors   colors covering at least 1% of the picture (quantized), per frame
//   still    share of sentences (or reference shots) whose picture barely changes from start to end (nothing happens)
import {readFile} from 'node:fs/promises';
import {decodePng,inkCoverage,type DecodedPng} from './ink';
import type {RenderedFrame} from './stills';

export type Look={ink:number;text:number|null;elements:number|null;colors:number;still:number};
export type Aesthetics={metrics:Look;reference?:Partial<Look>;hints:string[]};
const SAFE_HEIGHT=980; // above the caption band
const INK_TOLERANCE=20; // a light card on a light stage differs by about 25 (sum of channels); the stills have no texture
const STILL=0.002;      // mean difference below which two pictures look the same

/** Colors covering at least `share` of the picture above the caption band, quantized to 4 levels a channel step. */
export function colorCount(png:DecodedPng,share=0.01):number{
 const counts=new Map<number,number>(),step=Math.max(1,Math.floor(png.width/320));
 const rows=Math.min(png.height,Math.round(png.height*SAFE_HEIGHT/1080));
 let total=0;
 for(let y=0;y<rows;y+=step)for(let x=0;x<png.width;x+=step){
  const i=(y*png.width+x)*png.channels;
  const key=((png.pixels[i]>>5)<<6)|((png.pixels[i+1]>>5)<<3)|(png.pixels[i+2]>>5);
  counts.set(key,(counts.get(key)??0)+1);total++;
 }
 return [...counts.values()].filter(n=>n/total>=share).length;
}

/** Mean absolute difference of two same-size pictures, 0–1 (sampled). */
export function difference(a:DecodedPng,b:DecodedPng):number{
 if(a.width!==b.width||a.height!==b.height)return 1;
 const step=Math.max(1,Math.floor(a.width/240));let sum=0,n=0;
 for(let y=0;y<a.height;y+=step)for(let x=0;x<a.width;x+=step){
  const i=(y*a.width+x)*a.channels,j=(y*b.width+x)*b.channels;
  sum+=Math.abs(a.pixels[i]-b.pixels[j])+Math.abs(a.pixels[i+1]-b.pixels[j+1])+Math.abs(a.pixels[i+2]-b.pixels[j+2]);n+=3;
 }
 return sum/(n*255);
}

const mean=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:0;
const round=(x:number,d=2)=>Math.round(x*10**d)/10**d;

/** The look of decoded pictures (no audit): ink, colors, and the share of groups (a sentence's frames, a shot's start /
 * middle / end, in order) whose first and last pictures look the same. */
export function lookOf(pictures:DecodedPng[],background:string,groups:DecodedPng[][]=[pictures]):Look{
 const judged=groups.filter(g=>g.length>=2);
 const still=judged.map(g=>difference(g[0],g[g.length-1])<STILL?1:0);
 return{ink:round(mean(pictures.map(p=>inkCoverage(p,background,INK_TOLERANCE)))),text:null,elements:null,
  colors:Math.round(mean(pictures.map(p=>colorCount(p)))),still:round(mean(still))};
}

/** Metrics of a scene's judged stills (with the audit's text boxes and shapes), and hints. `cues` group the stills by
 * sentence, so a sentence during which nothing changes counts as still. */
export async function measure(frames:RenderedFrame[],background:string,reference?:Partial<Look>,cues:{startFrame:number;endFrame:number}[]=[]):Promise<Aesthetics>{
 const usable=frames.filter(f=>f.file).sort((a,b)=>a.frame-b.frame);
 const pictures=await Promise.all(usable.map(async f=>decodePng(await readFile(f.file))));
 const groups=cues.length?cues.map(c=>usable.flatMap((f,i)=>f.frame>=c.startFrame&&f.frame<c.endFrame?[pictures[i]]:[])):[pictures];
 const look=lookOf(pictures,background,groups);
 const canvas=1920*SAFE_HEIGHT;
 const text=usable.map(f=>Object.values(f.audit.labelBoxes??{}).reduce((s,b)=>s+Math.max(0,b.width)*Math.max(0,b.height),0)/canvas);
 const elements=usable.map(f=>f.audit.obstacles??0);
 const metrics:Look={...look,text:round(mean(text)),elements:Math.round(mean(elements))};
 return{metrics,...(reference?{reference}:{}),hints:hints(metrics,reference)};
}

/** Plain-language hints: outside the usual range, or far from the reference. */
export function hints(m:Look,ref?:Partial<Look>):string[]{
 const out:string[]=[];
 const pct=(x:number)=>`${Math.round(x*100)}%`;
 if(m.ink<0.06)out.push(`画面偏空：平均只有 ${pct(m.ink)} 的面积有内容，主体可以放大或补一个元素`);
 if(m.ink>0.5)out.push(`画面偏满：平均 ${pct(m.ink)} 的面积有内容，留白不足，信息可能太密`);
 if(m.text!==null&&m.text>0.22)out.push(`文字偏多：文字框占画面约 ${pct(m.text)}，常见在 20% 以内，改短或把文字变成图形`);
 if(m.elements!==null&&m.elements>14)out.push(`元素偏多：每帧平均 ${m.elements} 个卡片 / 图形，观众不知道看哪里`);
 if(m.colors>9)out.push(`颜色偏杂：每帧平均 ${m.colors} 种主要颜色，尽量只用主题里的颜色`);
 if(m.still>=0.34)out.push(`画面经常不动：${pct(m.still)} 的句子从头到尾画面没有变化，每句话最好都有一个可见的动作`);
 if(ref){
  if(ref.ink!==undefined&&Math.abs(m.ink-ref.ink)>Math.max(0.1,ref.ink*0.6))
   out.push(`和参考相比画面${m.ink>ref.ink?'更满':'更空'}（${pct(m.ink)} 对 ${pct(ref.ink)}）`);
  if(ref.colors!==undefined&&m.colors-ref.colors>=3)out.push(`颜色比参考多（${m.colors} 种对 ${ref.colors} 种）`);
  if(ref.still!==undefined&&m.still-ref.still>=0.3)out.push(`比参考更常停住不动（${pct(m.still)} 对 ${pct(ref.still)}）`);
 }
 return out;
}
