// Validates a theme JSON with the renderer's own rules (shape, bundled fonts, readability) and prints the result as one
// JSON line: {ok:true, theme, contrast} or {ok:false, error}. Local, no model calls.
//   tsx scripts/theme-check.ts <theme.json>
import {readFile} from 'node:fs/promises';
import {contrast,parseTheme} from '../packages/scene-themes/src/index';

async function main(){
 const file=process.argv[2];
 if(!file)throw Error('Usage: theme-check <theme.json>');
 try{
  const theme=parseTheme(JSON.parse(await readFile(file,'utf8')));
  const c=theme.colors;
  console.log(JSON.stringify({ok:true,theme,contrast:{foreground:+contrast(c.foreground,c.background).toFixed(2),accent:+contrast(c.accent,c.background).toFixed(2),
   muted:+contrast(c.muted,c.background).toFixed(2),onSurface:+contrast(c.foreground,c.surface).toFixed(2)}}));
 }catch(error){console.log(JSON.stringify({ok:false,error:error instanceof Error?error.message:String(error)}));}
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
