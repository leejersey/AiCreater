// Renders the preview stills of the built-in templates: each step's example content in its layout and the template's
// theme, at the moment the picture is complete. Local only, no model calls. Output: packages/video-templates/<id>/preview/NN.jpg
//   tsx scripts/templates-preview.ts [ids…]
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {RemotionStillRenderer} from '../packages/scene-agent/src/render/stills';
import {layoutSource} from '../packages/scene-layouts/src/index';
import {builtinThemes} from '../packages/scene-themes/src/index';
import {parseBrief} from '../packages/custom-scenes/src/contract';
import {sampleTiming} from './layouts-check';

const ROOT=path.join(repositoryRoot,'packages/video-templates');

async function main(){
 const wanted=process.argv.slice(2);
 const ids=(await readdir(ROOT)).filter(id=>!wanted.length||wanted.includes(id)).sort();
 const themes=builtinThemes();
 for(const id of ids){
  let template;
  try{template=JSON.parse(await readFile(path.join(ROOT,id,'template.json'),'utf8'));}catch{continue;}
  const theme=themes.get(template.theme);if(!theme)throw Error(`${id}: unknown theme ${template.theme}`);
  const out=path.join(ROOT,id,'preview');
  await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
  const started=Date.now();
  for(const [i,chapter] of template.example.chapters.entries()){
   const {brief,cues}=sampleTiming(`${id}-${i}`,4,3);
   const renderer=new RemotionStillRenderer(parseBrief(brief),theme,cues);
   try{
    const frame=cues[cues.length-1].endFrame-2; // everything has entered by the end of the last sentence
    const temp=path.join(repositoryRoot,'output/template-preview',id,String(i));
    const result=await renderer.render(layoutSource(chapter.layout,chapter.content),[frame],temp);
    if(result.failures.length)throw Error(`${id} chapter ${i+1}: ${result.failures[0].error}`);
    const issues=result.frames[0].audit.issues.filter(x=>['label-out-of-bounds','label-overlap'].includes(x.kind));
    if(issues.length)console.warn(`${id} chapter ${i+1}: ${issues.map(x=>`${x.kind} ${x.target}`).join(', ')}`);
    execFileSync('ffmpeg',['-loglevel','error','-y','-i',result.frames[0].file,'-vf','scale=640:360','-q:v','4',path.join(out,`${String(i+1).padStart(2,'0')}.jpg`)]);
   }finally{await renderer.close();}
  }
  console.log(`${id}: ${template.example.chapters.length} stills in ${Math.round((Date.now()-started)/1000)} s`);
 }
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
