// Batch-compiles Scene TSX sources (custom workspace files or built-in layouts with injected content)
// into browser-executable CJS strings for 30fps live preview in @remotion/player.
// Security: every source passes the scene contract the export uses (checkSource: allowed imports and APIs, no globals,
// no external resources), plus the patterns below. The compiled code still only runs in the sandboxed preview iframe
// (apps/web/live-runtime): these checks are guardrails, the sandbox is the boundary.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import esbuild from 'esbuild';
import ts from 'typescript';
import {checkSource} from '../packages/custom-scenes/src/contract.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LAYOUT_DIR = path.join(ROOT, 'packages', 'scene-layouts', 'layouts');
const LAYOUT_ID_RE = /^[a-z][a-z0-9-]{1,40}$/;

const ALLOWED_MODULES = new Set(['react', 'remotion', './kit']);
const FORBIDDEN_PATTERNS = [
  {re: /\b(?:eval|Function)\s*\(/, label: '禁止动态执行代码 (eval / Function)'},
  {re: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\b/, label: '禁止网络请求 API'},
  {re: /\b(?:document\.cookie|localStorage|sessionStorage|indexedDB|window\.location)\b/, label: '禁止访问浏览器敏感对象'},
  {re: /\b(?:process\.env|child_process|require\.resolve)\b/, label: '禁止访问 Node 运行时对象'},
];

function replaceContentLiteral(source, content) {
  const file = ts.createSourceFile('Scene.tsx', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  let decl;
  for (const st of file.statements) {
    if (!ts.isVariableStatement(st) || !(st.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const d of st.declarationList.declarations) {
      if (ts.isIdentifier(d.name) && d.name.text === 'content' && d.initializer) {
        decl = d;
        break;
      }
    }
    if (decl) break;
  }
  if (!decl) throw new Error('版式文件缺少顶层 const content 声明');
  const start = decl.initializer.getStart(file);
  const end = decl.initializer.getEnd();
  return source.slice(0, start) + JSON.stringify(content, null, 2) + source.slice(end);
}

function validateImports(source) {
  const file = ts.createSourceFile('Scene.tsx', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const bad = [];
  const visit = node => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const mod = node.moduleSpecifier.text;
      if (!ALLOWED_MODULES.has(mod)) bad.push(mod);
    } else if (ts.isCallExpression(node)) {
      const expr = node.expression;
      if (ts.isIdentifier(expr) && expr.text === 'require' && node.arguments.length >= 1) {
        const arg = node.arguments[0];
        if (ts.isStringLiteral(arg)) {
          if (!ALLOWED_MODULES.has(arg.text)) bad.push(arg.text);
        } else {
          bad.push('<dynamic require>');
        }
      } else if (expr.kind === ts.SyntaxKind.ImportKeyword) {
        bad.push('<dynamic import>');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (bad.length) throw new Error(`不允许导入模块：${[...new Set(bad)].join('、')}（仅允许 react / remotion / ./kit）`);
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(source)) throw new Error(rule.label);
  }
}

function compileOne(item) {
  try {
    let source = '';
    if (typeof item.source === 'string' && item.source.trim()) {
      source = item.source;
    } else if (typeof item.layout === 'string' && LAYOUT_ID_RE.test(item.layout)) {
      const raw = readFileSync(path.join(LAYOUT_DIR, `${item.layout}.tsx`), 'utf8');
      source = item.content && typeof item.content === 'object' ? replaceContentLiteral(raw, item.content) : raw;
    } else {
      throw new Error('缺少可编译的场景源码或版式');
    }

    validateImports(source);
    checkSource(source);

    const out = esbuild.transformSync(source, {
      loader: 'tsx',
      format: 'cjs',
      charset: 'utf8',
      jsx: 'transform',
      jsxFactory: 'React.createElement',
      jsxFragment: 'React.Fragment',
      target: 'es2020',
      sourcefile: `${item.id || 'Scene'}.tsx`,
    });
    return {id: item.id, code: out.code, error: null};
  } catch (err) {
    const msg = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
    return {id: item.id, code: null, error: msg.slice(0, 600)};
  }
}

const chunks = [];
process.stdin.on('data', c => chunks.push(c));
process.stdin.on('end', () => {
  try {
    const raw = Buffer.concat(chunks).toString('utf8');
    const payload = raw.trim() ? JSON.parse(raw) : {items: []};
    const items = Array.isArray(payload.items) ? payload.items : [];
    const results = items.map(compileOne);
    process.stdout.write(JSON.stringify({results}));
  } catch (err) {
    process.stderr.write(String(err instanceof Error ? err.message : err));
    process.exitCode = 1;
  }
});
