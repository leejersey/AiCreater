// Publishing a scene that passed the final gates: its source, the kit copy it was checked with, the stills the gates
// judged and the voiced chapter video. Shared by Agent runs and layout / edit renders.
import {copyFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import type {Cue} from '../../custom-scenes/src/cues';
import type {SceneBrief} from '../../custom-scenes/src/contract';
import {usesKit} from '../../custom-scenes/src/kit';
import type {WorkbenchScene} from '../../custom-scenes/src/workbench';
import type {SceneTheme} from '../../scene-themes/src/index';
import {readContent} from '../../scene-layouts/src/index';
import type {GateResult} from './gates';
import {renderAgentVideo} from './render/video';
import {defaultFrames} from './tools/checks';
import type {Workspace} from './workspace';

export async function publishScene({out,workspace,source,gates,scene,audioFile,theme}:{
 out:string;workspace:Workspace;source:string;gates:GateResult;scene:WorkbenchScene;audioFile:string;theme:SceneTheme;
}):Promise<Record<string,unknown>>{
 const {brief,cues}=workspace as {brief:SceneBrief;cues:Cue[]};
 const result:Record<string,unknown>={};
 await writeFile(path.join(out,'source.txt'),source);
 // The kit copy the scene was checked with, so re-renders (export, restyle, re-voice) use exactly it.
 const kit=usesKit(source)?workspace.kit:undefined;
 if(kit!==undefined){await writeFile(path.join(out,'kit.txt'),kit);result.kit='kit.txt';}
 // Exactly the sample the gates judged, in frame order; extra frames rendered while working are not review evidence.
 const frames:string[]=[];
 await mkdir(path.join(out,'stills'));
 const stills=path.join(workspace.stillsDir,gates.sourceSha256!.slice(0,12));
 const available=new Set((await readdir(stills)).filter(n=>/^frame-\d+\.png$/.test(n)));
 for(const frame of defaultFrames(brief.durationInFrames,cues)){
  const name=`frame-${String(frame).padStart(4,'0')}.png`;
  if(!available.has(name))throw Error(`gated frame ${frame} is missing`);
  await copyFile(path.join(stills,name),path.join(out,'stills',`frame-${frame}.png`));
  frames.push(`stills/frame-${frame}.png`);
 }
 // retimable: reads timing.cues and passed on another voice-over timing, so a new recording re-renders it without a model.
 const retimable=gates.checks.some(c=>c.gate==='retime'&&c.passed);
 // The words a person can edit without a model, when the scene keeps them in a plain `const content = {…}`.
 const content=readContent(source);
 Object.assign(result,{sha256:gates.sourceSha256,frames,retimable,...(content?{content}:{})},
  await renderAgentVideo({source,brief,cues,scene,audioFile,kit},out,theme));
 return result;
}
