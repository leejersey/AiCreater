// The look of reference pictures (ink, colors, how often consecutive ones barely differ), to compare scenes with.
//   tsx scripts/look-measure.ts <background #rrggbb> <image>…   → one JSON line {ink, colors, still}
// Images come three to a shot (start, middle, end): `still` is the share of shots whose start and end look the same.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {decodePng} from '../packages/scene-agent/src/render/ink';
import {lookOf} from '../packages/scene-agent/src/render/aesthetics';

const [background,...images]=process.argv.slice(2);
if(!/^#[0-9a-fA-F]{6}$/.test(background??'')||!images.length)throw Error('Usage: look-measure <background> <image>…');
const dir=mkdtempSync(path.join(tmpdir(),'look-'));
try{
 const pictures=images.map((image,i)=>{
  const png=path.join(dir,`${i}.png`);
  // Same size as the judged stills (960 wide), so ink and colors compare.
  execFileSync('ffmpeg',['-v','error','-y','-i',image,'-vf','scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2','-frames:v','1',png]);
  return decodePng(readFileSync(png));
 });
 const shots=Array.from({length:Math.ceil(pictures.length/3)},(_,i)=>pictures.slice(i*3,i*3+3));
 const {ink,colors,still}=lookOf(pictures,background,shots);
 console.log(JSON.stringify({ink,colors,still}));
}finally{rmSync(dir,{recursive:true,force:true});}
