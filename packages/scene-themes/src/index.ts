// Scene themes: one per course. A theme is colors, fonts and a few character knobs; scenes read them from the `theme` prop
// and never hard-code their own, so a course can be re-rendered in another theme without generating its scenes again.
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export type ThemeColors={
 background:string;surface:string;surface2:string;
 foreground:string;muted:string;faint:string;rule:string;
 accent:string;accentSoft:string;secondary:string;
 positive:string;negative:string;
};
export type Decoration='none'|'grid'|'grain'|'scanlines';
// Theme v2 (scene-theme:2): the stage behind the scene, the look of cards, type and motion. Only these enumerated values
// and bounded numbers: a theme never carries CSS or code. v1 files read with the defaults below (their v1 look).
export const BACKGROUNDS=['solid','gradient','grid','dots','grain','scanlines','glow','paper'] as const;
export const SURFACES=['flat','outline','shadow','glass','paper','none'] as const;
export const PACES=['calm','normal','snappy'] as const;
export const EASINGS=['smooth','spring','sharp'] as const;
export const ENTRANCES=['fade','rise','scale','mask','blur','type'] as const;
export const EMPHASES=['glow','underline','pop','marker','shake'] as const;
export const TRANSITIONS=['crossfade','slide','wipe','zoom','cut'] as const;
export type ThemeBackground={kind:typeof BACKGROUNDS[number];colors:string[];intensity:number;drift:boolean};
export type ThemeSurface={kind:typeof SURFACES[number]};
export type ThemeType={displayWeight:400|500|700|900;titleScale:number;tracking:number};
export type ThemeMotion={pace:typeof PACES[number];easing:typeof EASINGS[number];entrance:typeof ENTRANCES[number];emphasis:typeof EMPHASES[number];transition:typeof TRANSITIONS[number]};
export type SceneTheme={
 schemaVersion:'scene-theme:1'|'scene-theme:2';id:string;version:number;name:string;nameZh:string;descriptionZh:string;
 mood:string[];bestFor:string[];dark:boolean;
 colors:ThemeColors;
 fonts:{display:FontFamily;body:FontFamily;mono:FontFamily};
 shape:{radius:number;ruleWidth:number;ruleDash:string};
 decoration:Decoration;
 background:ThemeBackground;surface:ThemeSurface;type:ThemeType;motion:ThemeMotion;
 caption:{background:string;foreground:string};
};
/** The v1 look, used for v1 files and for anything a v2 file leaves out. */
export const V1_DEFAULTS={surface:{kind:'flat'} as ThemeSurface,type:{displayWeight:700,titleScale:1,tracking:0} as ThemeType,
 motion:{pace:'normal',easing:'smooth',entrance:'rise',emphasis:'glow',transition:'crossfade'} as ThemeMotion};
const DECORATION_BACKGROUND:Record<Decoration,ThemeBackground['kind']>={none:'solid',grid:'grid',grain:'grain',scanlines:'scanlines'};
/** What a Scene receives as `theme`: the five original keys first, so scenes written before themes still render. The v2
 * keys (surface, type, motion) are flat strings and numbers so the kit can read them; scenes may ignore them. */
export type SceneThemeProps=ThemeColors&{fontDisplay:string;fontBody:string;fontMono:string;radius:number;ruleWidth:number;ruleDash:string;dark:boolean;
 surfaceKind:ThemeSurface['kind'];displayWeight:number;titleScale:number;tracking:number;
 motionPace:ThemeMotion['pace'];motionEasing:ThemeMotion['easing'];motionEntrance:ThemeMotion['entrance'];motionEmphasis:ThemeMotion['emphasis']};
export const SCENE_THEME_PROPS_TYPE='{background:string;foreground:string;muted:string;accent:string;secondary:string;surface:string;surface2:string;faint:string;rule:string;accentSoft:string;positive:string;negative:string;fontDisplay:string;fontBody:string;fontMono:string;radius:number;ruleWidth:number;ruleDash:string;dark:boolean;surfaceKind?:string;displayWeight?:number;titleScale?:number;tracking?:number;motionPace?:string;motionEasing?:string;motionEntrance?:string;motionEmphasis?:string}';

// Only bundled fonts (all OFL-1.1): rendering is offline. One table for TypeScript and Python (fonts.json): each entry is
// the @fontsource stylesheet(s), the face to wait for and the fallback stack; `extra` stylesheets load only for a v2 theme
// whose title weight needs them. 得意黑 ships one slanted face declared italic; a normal-style request still matches it.
export type FontEntry={css:string[];weight:number;style?:string;stack:string;zh:string;extra?:Record<string,string>};
export const FONTS:Record<string,FontEntry>=JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'..','fonts.json'),'utf8')).fonts;
export type FontFamily=string;
export const DEFAULT_THEME_ID='blueprint';
const DECORATIONS:Decoration[]=['none','grid','grain','scanlines'];
const COLOR_KEYS:(keyof ThemeColors)[]=['background','surface','surface2','foreground','muted','faint','rule','accent','accentSoft','secondary','positive','negative'];
const HEX=/^#[0-9a-f]{6}([0-9a-f]{2})?$/;

function rgb(hex:string):[number,number,number,number]{
 return [1,3,5,7].map(i=>i<hex.length?parseInt(hex.slice(i,i+2),16):255) as [number,number,number,number];
}
/** `top` (may be translucent) composited over the opaque `bottom`. */
function over(top:string,bottom:[number,number,number]):[number,number,number]{
 const [r,g,b,a]=rgb(top),k=a/255;
 return [r*k+bottom[0]*(1-k),g*k+bottom[1]*(1-k),b*k+bottom[2]*(1-k)];
}
function luminance([r,g,b]:[number,number,number]){
 const f=(c:number)=>{c/=255;return c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4;};
 return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);
}
/** WCAG contrast ratio of `fg` over `bg`; translucent colors are composited over `background` (the opaque stage) first. */
export function contrast(fg:string,bg:string,background=bg):number{
 const stage=rgb(background).slice(0,3) as [number,number,number];
 const under=over(bg,stage),top=over(fg,under);
 const [a,b]=[luminance(top),luminance(under)];
 return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}

function fail(id:string,message:string):never{throw Error(`theme ${id}: ${message}`);}
function text(id:string,value:unknown,label:string,max=200):string{
 if(typeof value!=='string'||!value.trim()||value.length>max)fail(id,`invalid ${label}`);
 return value;
}
function texts(id:string,value:unknown,label:string):string[]{
 if(!Array.isArray(value)||!value.length||value.length>8)fail(id,`invalid ${label}`);
 return value.map(v=>text(id,v,label,40));
}

/** Parses and checks a theme: shape, bundled fonts, and the readability rules (contrast against its own background). */
export function parseTheme(value:unknown):SceneTheme{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('theme: expected an object');
 // A parsed theme reads back as itself: the fields parsing derives (v1's look, v2's decoration) are dropped first.
 const row={...value as Record<string,unknown>};
 if(row.schemaVersion==='scene-theme:1')for(const k of ['background','surface','type','motion'])delete row[k];
 if(row.schemaVersion==='scene-theme:2'&&row.decoration==='none')delete row.decoration;
 const id=typeof row.id==='string'&&/^[a-z][a-z0-9-]{1,39}$/.test(row.id)?row.id:fail(String(row.id),'invalid id');
 const v2=row.schemaVersion==='scene-theme:2';
 if(!v2&&row.schemaVersion!=='scene-theme:1')fail(id,'unsupported schemaVersion');
 const base=['schemaVersion','id','version','name','nameZh','descriptionZh','mood','bestFor','dark','colors','fonts','shape','caption'];
 const keys=v2?[...base,'background','surface','type','motion']:[...base,'decoration'];
 if(Object.keys(row).some(k=>!keys.includes(k))||keys.some(k=>!(k in row)))fail(id,'unexpected or missing fields');
 if(!Number.isInteger(row.version)||Number(row.version)<1)fail(id,'invalid version');
 if(typeof row.dark!=='boolean')fail(id,'invalid dark');
 const colors=row.colors as Record<string,unknown>;
 if(!colors||typeof colors!=='object'||Object.keys(colors).length!==COLOR_KEYS.length)fail(id,'colors must have exactly '+COLOR_KEYS.join(', '));
 for(const key of COLOR_KEYS)if(typeof colors[key]!=='string'||!HEX.test(colors[key] as string))fail(id,`color ${key} must be #rrggbb or #rrggbbaa`);
 const c=colors as ThemeColors;
 for(const key of ['background','surface','surface2','foreground','muted','accent','secondary','positive','negative'] as const)
  if(c[key].length!==7)fail(id,`color ${key} must be opaque`);
 const fonts=row.fonts as Record<string,unknown>;
 if(!fonts||typeof fonts!=='object'||Object.keys(fonts).sort().join()!=='body,display,mono')fail(id,'fonts must be display, body, mono');
 for(const [role,family] of Object.entries(fonts))if(typeof family!=='string'||!(family in FONTS))fail(id,`font ${role} is not a bundled font (${Object.keys(FONTS).join(', ')})`);
 const shape=row.shape as Record<string,unknown>;
 if(!shape||typeof shape!=='object'||Object.keys(shape).sort().join()!=='radius,ruleDash,ruleWidth'||
  !Number.isInteger(shape.radius)||Number(shape.radius)<0||Number(shape.radius)>48||
  !Number.isInteger(shape.ruleWidth)||Number(shape.ruleWidth)<1||Number(shape.ruleWidth)>4||
  typeof shape.ruleDash!=='string'||!/^(none|\d{1,2} \d{1,2})$/.test(shape.ruleDash))fail(id,'invalid shape');
 if(!v2&&!DECORATIONS.includes(row.decoration as Decoration))fail(id,`decoration must be one of ${DECORATIONS.join(', ')}`);
 const caption=row.caption as Record<string,unknown>;
 if(!caption||typeof caption!=='object'||Object.keys(caption).sort().join()!=='background,foreground'||
  typeof caption.background!=='string'||!HEX.test(caption.background)||typeof caption.foreground!=='string'||!HEX.test(caption.foreground)||caption.foreground.length!==7)fail(id,'invalid caption colors');
 // Readability: body text 4.5:1, labels and highlight colors 3:1 against the stage, captions 4.5:1 on their bar.
 const bg=c.background;
 if(contrast(c.foreground,bg)<4.5)fail(id,'foreground contrast below 4.5:1');
 for(const key of ['muted','accent','secondary','positive','negative'] as const)
  if(contrast(c[key],bg)<3)fail(id,`${key} contrast below 3:1`);
 for(const key of ['surface','surface2'] as const)
  if(contrast(c.foreground,c[key])<4.5)fail(id,`foreground on ${key} contrast below 4.5:1`);
 if(contrast(caption.foreground as string,caption.background as string,bg)<4.5)fail(id,'caption contrast below 4.5:1');
 if(c.accentSoft.length!==9||c.accentSoft.slice(0,7)!==c.accent)fail(id,'accentSoft must be the accent with transparency');
 const decoration=v2?'none':row.decoration as Decoration;
 const look=v2?parseLook(id,row,c):{background:{kind:DECORATION_BACKGROUND[decoration],colors:[],intensity:1,drift:false},...structuredClone(V1_DEFAULTS)};
 return{schemaVersion:v2?'scene-theme:2':'scene-theme:1',id,version:Number(row.version),name:text(id,row.name,'name',40),nameZh:text(id,row.nameZh,'nameZh',20),
  descriptionZh:text(id,row.descriptionZh,'descriptionZh'),mood:texts(id,row.mood,'mood'),bestFor:texts(id,row.bestFor,'bestFor'),dark:row.dark,
  colors:{...c},fonts:fonts as SceneTheme['fonts'],shape:shape as SceneTheme['shape'],decoration,...look,caption:caption as SceneTheme['caption']};
}

function exact(id:string,value:unknown,label:string,fields:string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join()!==[...fields].sort().join())fail(id,`${label} must have exactly ${fields.join(', ')}`);
 return value as Record<string,unknown>;
}
function oneOf<T extends string>(id:string,value:unknown,label:string,options:readonly T[]):T{
 if(typeof value!=='string'||!options.includes(value as T))fail(id,`${label} must be one of ${options.join(', ')}`);
 return value as T;
}
function between(id:string,value:unknown,label:string,low:number,high:number):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<low||value>high)fail(id,`${label} must be ${low}–${high}`);
 return value;
}
/** The v2 look: background, surface, type and motion, with the stage still readable under body text. */
function parseLook(id:string,row:Record<string,unknown>,c:ThemeColors){
 const b=exact(id,row.background,'background',['kind','colors','intensity','drift']);
 const kind=oneOf(id,b.kind,'background.kind',BACKGROUNDS);
 const [low,high]=kind==='gradient'?[2,3]:kind==='glow'?[1,3]:[0,2];
 if(!Array.isArray(b.colors)||b.colors.length<low||b.colors.length>high||b.colors.some(x=>typeof x!=='string'||!HEX.test(x)))
  fail(id,`background.colors for ${kind}: ${low}–${high} colors, #rrggbb or #rrggbbaa`);
 const intensity=between(id,b.intensity,'background.intensity',0,1);
 if(typeof b.drift!=='boolean')fail(id,'background.drift must be true or false');
 // Body text stays readable wherever the stage is painted: each background color at its strength over the base.
 for(const color of b.colors as string[]){
  const [r,g,bl,a]=rgb(color),alpha=Math.round((a/255)*(kind==='gradient'?1:intensity)*255);
  const painted='#'+[r,g,bl,alpha].map(v=>v.toString(16).padStart(2,'0')).join('');
  if(contrast(c.foreground,painted,c.background)<4.5)fail(id,`foreground over background color ${color} contrast below 4.5:1`);
 }
 const surface=exact(id,row.surface,'surface',['kind']);
 const type=exact(id,row.type,'type',['displayWeight','titleScale','tracking']);
 if(![400,500,700,900].includes(type.displayWeight as number))fail(id,'type.displayWeight must be 400, 500, 700 or 900');
 const motion=exact(id,row.motion,'motion',['pace','easing','entrance','emphasis','transition']);
 return{background:{kind,colors:[...b.colors as string[]],intensity,drift:b.drift as boolean},
  surface:{kind:oneOf(id,surface.kind,'surface.kind',SURFACES)},
  type:{displayWeight:type.displayWeight as ThemeType['displayWeight'],titleScale:between(id,type.titleScale,'type.titleScale',0.8,1.6),tracking:between(id,type.tracking,'type.tracking',-0.05,0.2)},
  motion:{pace:oneOf(id,motion.pace,'motion.pace',PACES),easing:oneOf(id,motion.easing,'motion.easing',EASINGS),entrance:oneOf(id,motion.entrance,'motion.entrance',ENTRANCES),
   emphasis:oneOf(id,motion.emphasis,'motion.emphasis',EMPHASES),transition:oneOf(id,motion.transition,'motion.transition',TRANSITIONS)}};
}

export function sceneThemeProps(theme:SceneTheme):SceneThemeProps{
 return{...theme.colors,fontDisplay:FONTS[theme.fonts.display].stack,fontBody:FONTS[theme.fonts.body].stack,fontMono:FONTS[theme.fonts.mono].stack,
  radius:theme.shape.radius,ruleWidth:theme.shape.ruleWidth,ruleDash:theme.shape.ruleDash,dark:theme.dark,
  surfaceKind:theme.surface.kind,displayWeight:theme.type.displayWeight,titleScale:theme.type.titleScale,tracking:theme.type.tracking,
  motionPace:theme.motion.pace,motionEasing:theme.motion.easing,motionEntrance:theme.motion.entrance,motionEmphasis:theme.motion.emphasis};
}
/** The @fontsource stylesheets a render of this theme imports, and the faces to wait for. */
export function themeFonts(theme:SceneTheme){
 const families=[...new Set([theme.fonts.display,theme.fonts.body,theme.fonts.mono,'Noto Sans SC' as FontFamily])];
 const display=FONTS[theme.fonts.display];
 // v1 themes keep the faces they were confirmed with (titles drawn bold from the regular face).
 const extra=theme.schemaVersion==="scene-theme:2"?display.extra?.[theme.type.displayWeight]:undefined;
 const face=(f:FontFamily)=>{const font=FONTS[f];return `${font.style?font.style+' ':''}${font.weight} 40px "${f}"`;};
 return{css:[...new Set([...families.flatMap(f=>FONTS[f].css),...(extra?[extra]:[])])],faces:[...families.map(face),...(extra?[`${theme.type.displayWeight} 40px "${theme.fonts.display}"`]:[])]};
}

export const THEMES_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','themes');
let registry:Map<string,SceneTheme>|undefined;
/** The built-in themes, keyed by id; each file is named after its theme's id. */
export function builtinThemes():Map<string,SceneTheme>{
 if(registry)return registry;
 const themes=new Map<string,SceneTheme>();
 for(const name of readdirSync(THEMES_DIR).filter(n=>n.endsWith('.json')).sort()){
  const theme=parseTheme(JSON.parse(readFileSync(path.join(THEMES_DIR,name),'utf8')));
  if(name!==theme.id+'.json')throw Error(`theme file ${name} must be named ${theme.id}.json`);
  themes.set(theme.id,theme);
 }
 if(!themes.has(DEFAULT_THEME_ID))throw Error('the default theme is missing');
 return registry=themes;
}
/** A job's frozen theme, or the default for jobs created before themes existed. */
export function jobTheme(value:unknown):SceneTheme{
 return value===undefined||value===null?builtinThemes().get(DEFAULT_THEME_ID)!:parseTheme(value);
}
/** Everything a render host needs from a theme, as plain JSON for a generated bundle entry. */
/** CSS that puts scene text in the theme's body font, for scenes written before themes with a font of their own.
 * Monospace text (font names with "mono" or "Courier") keeps its font. Empty for the default theme, so every video made
 * before themes renders exactly as it was confirmed. */
export function fontOverrideCss(theme:SceneTheme):string{
 if(theme.id===DEFAULT_THEME_ID)return '';
 // Text already in the theme's own title font (a v2 theme whose display font differs from its body font) keeps it.
 const own=theme.fonts.display!==theme.fonts.body?[theme.fonts.display]:[];
 const keep=['mono','courier',...own].flatMap(k=>[`:not([font-family*="${k}" i])`,`:not([style*="${k}" i])`]).join('');
 return `svg text${keep}{font-family:${FONTS[theme.fonts.body].stack} !important}`;
}
export function hostTheme(theme:SceneTheme){
 return{props:sceneThemeProps(theme),decoration:theme.decoration,background:theme.background,transition:theme.motion.transition,
  caption:theme.caption,faces:themeFonts(theme).faces,fontCss:fontOverrideCss(theme)};
}
/** `import '…css';` lines for a generated bundle entry: the theme's bundled fonts. */
export function fontImports(theme:SceneTheme):string{
 return themeFonts(theme).css.map(css=>`import ${JSON.stringify(css)};`).join('');
}
