// Worker entry for a visual job of kind "agent" that runs no model (model "layout", "edit" or "custom"):
//   tsx scripts/scene-layout-job.ts <input.json> <new output dir>
// Input: {brief, cues, scene, audio_file, theme?, model, layout?:{id, content}, edit?:{source_file, sha256, content}}.
// "layout": the chapter scene is the layout source with this content. "edit": an earlier published scene with only its
// `const content = {…}` replaced. "custom": scene source an agent (Codex, Gemini…) wrote. Either way the scene goes through the Scene Agent's final gates (contract, type check,
// geometry, blank frames, another voice-over timing) and, if it passes, is published like an Agent scene. No paid calls.
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {parseBrief} from '../packages/custom-scenes/src/contract';
import {parseCues} from '../packages/custom-scenes/src/cues';
import {repositoryRoot} from '../packages/custom-scenes/src/files';
import {runGates} from '../packages/scene-agent/src/gates';
import {publishScene} from '../packages/scene-agent/src/publish';
import {RemotionStillRenderer,sourceSha256} from '../packages/scene-agent/src/render/stills';
import {agentChapter} from '../packages/scene-agent/src/render/video';
import {createWorkspace} from '../packages/scene-agent/src/workspace';
import {layoutSource,replaceContent} from '../packages/scene-layouts/src/index';
import {jobTheme} from '../packages/scene-themes/src/index';

const NO_USAGE={inputTokens:0,outputTokens:0,cachedInputTokens:0};

async function main(){
 const [inputFile,outArg]=process.argv.slice(2);
 if(!inputFile||!outArg)throw Error('Usage: scene-layout-job <input.json> <new output dir>');
 const input=JSON.parse(await readFile(inputFile,'utf8'));
 const out=path.resolve(outArg);
 await mkdir(out);
 const brief=parseBrief(input.brief),cues=parseCues(input.cues,brief),theme=jobTheme(input.theme);
 agentChapter({source:'',brief,cues,scene:input.scene,audioFile:input.audio_file});
 let source:string;
 if(input.model==='layout')source=layoutSource(input.layout.id,input.layout.content);
 else if(input.model==='edit'){
  const base=await readFile(input.edit.source_file,'utf8');
  if(sourceSha256(base)!==input.edit.sha256)throw Error('the version to edit changed since it was published');
  source=replaceContent(base,input.edit.content);
 }else if(input.model==='custom'){
  source=input.custom.source;
  if(sourceSha256(source)!==input.custom.sha256)throw Error('the custom source changed since it was submitted');
 }else throw Error(`unknown model ${input.model}`);
 const workspace=await createWorkspace(path.join(out,'workspace'),{brief,cues,skillDir:path.join(repositoryRoot,'packages/scene-agent/skill'),initialSource:source,theme});
 const renderer=new RemotionStillRenderer(workspace.brief,workspace.theme,workspace.cues,workspace.kit);
 let gates;
 try{gates=await runGates({workspace,renderer,capabilities:{vision:false,parallelToolCalls:false,contextTokens:0,maxOutputTokens:0,promptCache:false,appendOnlyHistory:false}});}
 finally{await renderer.close();}
 const result:Record<string,unknown>={status:gates.passed?'passed':'stopped',model:input.model,turns:0,usage:NO_USAGE,requests_dispatched:0};
 if(gates.passed)Object.assign(result,{finish_by:'harness'},await publishScene({out,workspace,source,gates,scene:input.scene,audioFile:input.audio_file,theme}));
 else{
  // Which check failed, for the person: usually text that no longer fits after an edit.
  result.reason='layout_gates';
  result.failed=gates.checks.filter(c=>!c.passed).map(c=>({gate:c.gate,detail:c.detail.slice(0,400)}));
 }
 await writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({status:result.status,model:input.model}));
}
main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
