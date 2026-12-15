// Bundles the live preview sandbox (apps/web/live-runtime/entry.tsx: React, Remotion's pure helpers, the scene kit and
// the theme fonts) into apps/web/public/live-runtime/. Runs before `npm run web`; the output is not committed.
import esbuild from 'esbuild';
import {mkdirSync,rmSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'apps/web/public/live-runtime');
rmSync(out, {recursive: true, force: true});
mkdirSync(out, {recursive: true});
await esbuild.build({
  entryPoints: {runtime: path.join(root, 'apps/web/live-runtime/entry.tsx')},
  outdir: out, bundle: true, format: 'iife', platform: 'browser', target: 'es2020', minify: true,
  jsx: 'automatic', define: {'process.env.NODE_ENV': '"production"'},
  loader: {'.woff2': 'file', '.woff': 'file'}, assetNames: 'fonts/[name]-[hash]', logLevel: 'warning',
});
// The page the iframe loads (as srcdoc it would have no base URL for the fonts, so it is a file next to them).
writeFileSync(path.join(out, 'frame.html'), `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="runtime.css">
<style>:root{color-scheme:normal}html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:transparent}#scene{width:1920px;height:1080px;position:relative}</style>
</head><body><div id="scene"></div><script src="runtime.js"></script></body></html>`);
console.log('live runtime built');
