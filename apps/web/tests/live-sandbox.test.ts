import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const web=path.join(import.meta.dirname,'..');
test('live scene code runs only in the sandboxed frame, never in the page',()=>{
 const renderer=readFileSync(path.join(web,'app/p/LiveSceneRenderer.tsx'),'utf8');
 assert.doesNotMatch(renderer,/new Function/,'the page itself must not execute scene code');
 assert.match(renderer,/sandbox="allow-scripts"/);
 assert.doesNotMatch(renderer,/allow-same-origin/,'same origin would hand the frame the session cookie');
 const runtime=readFileSync(path.join(web,'live-runtime/entry.tsx'),'utf8');
 assert.match(runtime,/event\.source !== window\.parent/,'the frame only listens to the page that embeds it');
});
