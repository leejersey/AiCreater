// Render working directories (.scene-agent-render-*, at the repository root so the bundler resolves the repository's
// packages). A render removes its own when it ends; a process killed mid-render leaves one behind (each holds a
// bundle of a few tens of MB), so every new render first removes those older than STALE_HOURS, far longer than a render.
import {mkdtemp,readdir,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {repositoryRoot} from '../../../custom-scenes/src/files';

export const RENDER_PREFIX='.scene-agent-render-';
export const STALE_HOURS=6;

/** Removes render directories left by killed processes (older than STALE_HOURS); returns how many. */
export async function sweepStaleRenders(root=repositoryRoot,now=Date.now()):Promise<number>{
 let removed=0;
 for(const name of await readdir(root).catch(()=>[] as string[])){
  if(!name.startsWith(RENDER_PREFIX))continue;
  const dir=path.join(root,name);
  const info=await stat(dir).catch(()=>null);
  if(!info?.isDirectory()||now-info.mtimeMs<STALE_HOURS*3600_000)continue;
  await rm(dir,{recursive:true,force:true});removed++;
 }
 return removed;
}

/** A fresh render directory, after sweeping stale ones. */
export async function renderTemp():Promise<string>{
 await sweepStaleRenders().catch(()=>0);
 return mkdtemp(path.join(repositoryRoot,RENDER_PREFIX));
}
