import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {RENDER_PREFIX,STALE_HOURS,sweepStaleRenders} from '../src/render/temp';

const here=path.dirname(fileURLToPath(import.meta.url));

test('render directories left by killed processes are swept; recent ones and other directories stay',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'render-sweep-'));
 const old=new Date(Date.now()-(STALE_HOURS+1)*3600_000);
 for(const name of [RENDER_PREFIX+'old',RENDER_PREFIX+'fresh','output'])await mkdir(path.join(root,name,'bundle'),{recursive:true});
 await utimes(path.join(root,RENDER_PREFIX+'old'),old,old);
 await utimes(path.join(root,'output'),old,old);
 assert.equal(await sweepStaleRenders(root),1);
 assert.deepEqual((await readdir(root)).sort(),[RENDER_PREFIX+'fresh','output']);
});

test('bundles never write webpack\'s persistent cache (it kept ~200 MB per bundle)',async()=>{
 for(const file of ['stills.ts','video.ts']){
  const source=await readFile(path.join(here,'../src/render',file),'utf8');
  const calls=[...source.matchAll(/bundle\(\{[^}]*\}/g)].map(m=>m[0]);
  assert.ok(calls.length>0,file);
  for(const call of calls)assert.match(call,/enableCaching:false/,file);
  assert.doesNotMatch(source,/mkdtemp\(/,`${file} creates its render directory through renderTemp`);
 }
});
