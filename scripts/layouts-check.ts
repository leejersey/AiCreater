// Runs every layout (or the ones named) through the Scene Agent's final gates with its example content, in one or more
// themes and on short and long narrations: contract, type check, geometry audit, blank frames and re-timing. Local only.
//   tsx scripts/layouts-check.ts [ids…] [--themes=a,b] [--out=output/layout-check]
import {copyFile,mkdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {runGates} from '../packages/scene-agent/src/gates';
import {RemotionStillRenderer} from '../packages/scene-agent/src/render/stills';
import {defaultFrames} from '../packages/scene-agent/src/tools/checks';
import {createWorkspace} from '../packages/scene-agent/src/workspace';
import {builtinThemes} from '../packages/scene-themes/src/index';
import {layoutFile,layoutIds} from '../packages/scene-layouts/src/index';

/** A narration of `sentences` sentences of about `seconds` seconds each, with cues one after another. */
export function sampleTiming(id:string,sentences:number,seconds:number){
 const texts=Array.from({length:sentences},(_,i)=>`第${i+1}句口播内容。`);
 let at=6;const cues=texts.map((text,i)=>{const c={id:`cue-${i+1}`,text,startFrame:at,endFrame:at+seconds*30};at=c.endFrame+4;return c;});
 const brief={schemaVersion:'custom-scene-brief:1',id,title:'版式检查',narration:texts.join(''),visualGoal:'版式检查',facts:[],materials:[],width:1920,height:1080,fps:30,durationInFrames:at+20};
 return{brief,cues};
}

async function main(){
 const args=process.argv.slice(2),flags=Object.fromEntries(args.filter(a=>a.startsWith('--')).map(a=>a.slice(2).split('=') as [string,string]));
 const ids=args.filter(a=>!a.startsWith('--'));
 const themes=builtinThemes(),themeIds=flags.themes?flags.themes.split(','):['blueprint'];
 const out=path.resolve(flags.out??path.join(repositoryRoot,'output/layout-check'));
 // Two narrations: a short chapter (3 sentences) and a long one (9), so beats are checked both ways.
 const shapes=(flags.shapes??'3x4,9x3').split(',').map(s=>s.split('x').map(Number) as [number,number]);
 let failed=0;
 for(const id of ids.length?ids:layoutIds()){
  const source=layoutFile(id);
  for(const themeId of themeIds){
   const theme=themes.get(themeId);if(!theme)throw Error(`unknown theme ${themeId}`);
   for(const [n,sec] of shapes){
    const dir=path.join(out,`${id}-${themeId}-${n}`);
    await rm(dir,{recursive:true,force:true});
    const {brief,cues}=sampleTiming(id,n,sec);
    const workspace=await createWorkspace(dir,{brief,cues,skillDir:path.join(repositoryRoot,'packages/scene-agent/skill'),initialSource:source,theme});
    const renderer=new RemotionStillRenderer(workspace.brief,workspace.theme,workspace.cues,workspace.kit);
    try{
     const result=await runGates({workspace,renderer,capabilities:{vision:false,parallelToolCalls:false,contextTokens:0,maxOutputTokens:0,promptCache:false,appendOnlyHistory:false}});
     const bad=result.checks.filter(c=>!c.passed);
     console.log(`${result.passed?'ok  ':'FAIL'} ${id} ${themeId} ${n} cues${bad.length?'\n     '+bad.map(c=>`${c.gate}: ${c.detail}`).join('\n     '):''}`);
     if(!result.passed)failed++;
     // One still from the middle of each beat-rich narration, for a look.
     const frames=defaultFrames(brief.durationInFrames,cues);
     const last=frames[frames.length-1];
     await mkdir(path.join(out,'stills'),{recursive:true});
     const shot=path.join(dir,'stills',result.sourceSha256!.slice(0,12),`frame-${String(last).padStart(4,'0')}.png`);
     await copyFile(shot,path.join(out,'stills',`${id}-${themeId}-${n}.png`)).catch(()=>{});
    }finally{await renderer.close();}
   }
  }
 }
 await writeFile(path.join(out,'done.txt'),`failed ${failed}\n`);
 if(failed)process.exitCode=1;
}
if(process.argv[1]?.endsWith('layouts-check.ts'))main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
