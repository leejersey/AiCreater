// Checks scene source an agent wrote, without publishing anything: the Scene Agent's final gates (contract, type check,
// render, geometry audit, blank frames, another voice-over timing) on the chapter's timing. Local, no model calls.
//   tsx scripts/scene-check.ts <input.json> <new output dir>
// Input: {brief, cues, theme?, source, reference?}. Output <out>/check.json: {passed, checks, audit, frames:[absolute png
// paths], aesthetics:{metrics, reference?, hints}} — the aesthetic numbers never fail the check.
import {copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {runGates} from '../packages/scene-agent/src/gates';
import {RemotionStillRenderer} from '../packages/scene-agent/src/render/stills';
import {formatAudit} from '../packages/scene-agent/src/tools/checks';
import {createWorkspace} from '../packages/scene-agent/src/workspace';
import {jobTheme} from '../packages/scene-themes/src/index';
import {measure} from '../packages/scene-agent/src/render/aesthetics';

async function main(){
 const [inputFile,outArg]=process.argv.slice(2);
 if(!inputFile||!outArg)throw Error('Usage: scene-check <input.json> <new output dir>');
 const input=JSON.parse(await readFile(inputFile,'utf8'));
 const out=path.resolve(outArg);
 await mkdir(out,{recursive:true});
 const workspace=await createWorkspace(path.join(out,'workspace'),{brief:input.brief,cues:input.cues,skillDir:path.join(repositoryRoot,'packages/scene-agent/skill'),initialSource:input.source,theme:jobTheme(input.theme)});
 const renderer=new RemotionStillRenderer(workspace.brief,workspace.theme,workspace.cues,workspace.kit);
 const context={workspace,renderer,capabilities:{vision:false,parallelToolCalls:false,contextTokens:0,maxOutputTokens:0,promptCache:false,appendOnlyHistory:false}};
 let gates;
 try{gates=await runGates(context);}finally{await renderer.close();}
 // The judged stills, next to the report, so the agent can look at them.
 const frames:string[]=[];
 if(gates.sourceSha256){
  const stills=path.join(workspace.stillsDir,gates.sourceSha256.slice(0,12));
  try{for(const name of (await readdir(stills)).filter(n=>/^frame-\d+\.png$/.test(n)).sort()){await copyFile(path.join(stills,name),path.join(out,name));frames.push(path.join(out,name));}}catch{}
 }
 const audit=(context as {lastRender?:Parameters<typeof formatAudit>[0]}).lastRender?formatAudit((context as any).lastRender,workspace.cues,workspace.brief.durationInFrames):'';
 const last=(context as {lastRender?:{frames:Parameters<typeof measure>[0]}}).lastRender;
 const aesthetics=last?.frames?.length?await measure(last.frames,workspace.theme.colors.background,input.reference??undefined,workspace.cues).catch(()=>null):null;
 await writeFile(path.join(out,'check.json'),JSON.stringify({passed:gates.passed,checks:gates.checks,audit,frames,aesthetics},null,2));
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
