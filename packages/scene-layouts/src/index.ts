// Layouts: hand-written, parameterised scenes. Each is layouts/<id>.tsx, a Scene.tsx in the scene contract whose words
// all sit in one top-level `const content: Content = {…}` (a JSON literal), and layouts/<id>.json, the fields a model
// fills and a person edits. A chapter's scene is the layout source with its own content literal: it passes the same
// gates and renders like an Agent scene, without a model. The same literal is how text in an Agent scene is edited.
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

export const LAYOUT_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','layouts');

export type TextField={type:'text';label:string;max:number;optional?:boolean};
export type NumberField={type:'number';label:string;min:number;max:number;optional?:boolean};
export type ChoiceField={type:'choice';label:string;options:string[];optional?:boolean};
export type ListField={type:'list';label:string;max:number;items:[number,number]};
export type RowsField={type:'rows';label:string;items:[number,number];fields:Record<string,TextField|NumberField|ChoiceField>};
export type Field=TextField|NumberField|ChoiceField|ListField|RowsField;
export type Layout={id:string;name:string;use:string;fields:Record<string,Field>};
export type Content=Record<string,unknown>;

const ID=/^[a-z][a-z0-9-]{1,40}$/;
export function layoutIds():string[]{
 return readdirSync(LAYOUT_DIR).filter(n=>n.endsWith('.json')).map(n=>n.slice(0,-5)).filter(id=>ID.test(id)).sort();
}
export function layout(id:string):Layout{
 if(!ID.test(id)||!layoutIds().includes(id))throw Error(`unknown layout ${id}`);
 return JSON.parse(readFileSync(path.join(LAYOUT_DIR,id+'.json'),'utf8'));
}
export function layoutFile(id:string):string{
 layout(id);
 return readFileSync(path.join(LAYOUT_DIR,id+'.tsx'),'utf8');
}

// The scene contract refuses strings that look like links or embedded resources; words in content never need them.
const RESOURCE=/(https?|data|javascript)\s*:|url\s*\(/gi;
export const safeText=(s:string)=>s.replace(RESOURCE,m=>m.replace(':','：').replace('(','（'));

function checkScalar(value:unknown,field:TextField|NumberField|ChoiceField,where:string):unknown{
 if(field.type==='text'){
  if(typeof value!=='string'||!value.trim())throw Error(`${where}: 需要文字`);
  const text=safeText(value.trim().replace(/\s+/g,' '));
  if([...text].length>field.max)throw Error(`${where}: 最多 ${field.max} 个字`);
  return text;
 }
 if(field.type==='number'){
  if(typeof value!=='number'||!Number.isFinite(value)||value<field.min||value>field.max)throw Error(`${where}: 需要 ${field.min}–${field.max} 的数字`);
  return Math.round(value*10)/10;
 }
 if(typeof value!=='string'||!field.options.includes(value))throw Error(`${where}: 只能是 ${field.options.join(' / ')}`);
 return value;
}
const empty=(v:unknown)=>v===undefined||v===null||(typeof v==='string'&&!v.trim());

/** The content normalised (trimmed, links defused, numbers to one decimal); throws on the first field that is wrong. */
export function checkContent(spec:Layout,value:unknown):Content{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('content: 需要对象');
 const row=value as Record<string,unknown>,out:Content={};
 const unknown=Object.keys(row).filter(k=>!(k in spec.fields));
 if(unknown.length)throw Error(`content: 没有字段 ${unknown.join('、')}`);
 for(const [key,field] of Object.entries(spec.fields)){
  const v=row[key];
  if(field.type==='list'||field.type==='rows'){
   const [low,high]=field.items;
   if(!Array.isArray(v)||v.length<low||v.length>high)throw Error(`${key}: 需要 ${low}–${high} 项`);
   out[key]=field.type==='list'
    ?v.map((item,i)=>checkScalar(item,{type:'text',label:field.label,max:field.max},`${key}[${i+1}]`))
    :v.map((item,i)=>{
     if(!item||typeof item!=='object'||Array.isArray(item))throw Error(`${key}[${i+1}]: 需要对象`);
     const cells=item as Record<string,unknown>,rowOut:Content={};
     const extra=Object.keys(cells).filter(k=>!(k in field.fields));
     if(extra.length)throw Error(`${key}[${i+1}]: 没有字段 ${extra.join('、')}`);
     for(const [name,cell] of Object.entries(field.fields)){
      if(empty(cells[name])){if(cell.optional)continue;throw Error(`${key}[${i+1}].${name}: 必填`);}
      rowOut[name]=checkScalar(cells[name],cell,`${key}[${i+1}].${name}`);
     }
     return rowOut;
    });
   continue;
  }
  if(empty(v)){if(field.optional)continue;throw Error(`${key}: 必填`);}
  out[key]=checkScalar(v,field,key);
 }
 return out;
}

// ---- the content literal in a scene source ----------------------------------------------------------------------

function contentDeclaration(file:ts.SourceFile):ts.VariableDeclaration|undefined{
 for(const statement of file.statements){
  if(!ts.isVariableStatement(statement)||!(statement.declarationList.flags&ts.NodeFlags.Const))continue;
  for(const d of statement.declarationList.declarations)if(ts.isIdentifier(d.name)&&d.name.text==='content'&&d.initializer)return d;
 }
 return undefined;
}

function literal(node:ts.Expression):unknown{
 if(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isSatisfiesExpression(node))return literal(node.expression);
 if(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))return node.text;
 if(ts.isNumericLiteral(node))return Number(node.text);
 if(ts.isPrefixUnaryExpression(node)&&node.operator===ts.SyntaxKind.MinusToken&&ts.isNumericLiteral(node.operand))return -Number(node.operand.text);
 if(node.kind===ts.SyntaxKind.TrueKeyword)return true;
 if(node.kind===ts.SyntaxKind.FalseKeyword)return false;
 if(node.kind===ts.SyntaxKind.NullKeyword)return null;
 if(ts.isArrayLiteralExpression(node))return node.elements.map(e=>literal(e));
 if(ts.isObjectLiteralExpression(node)){
  const out:Record<string,unknown>={};
  for(const p of node.properties){
   if(!ts.isPropertyAssignment(p)||!(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name)))throw Error('content is not plain data');
   out[p.name.text]=literal(p.initializer);
  }
  return out;
 }
 throw Error('content is not plain data');
}

const parse=(source:string)=>ts.createSourceFile('Scene.tsx',source,ts.ScriptTarget.ES2022,true,ts.ScriptKind.TSX);

/** The scene's editable words: its top-level `const content = {…}` when that is plain data, else undefined. */
export function readContent(source:string):Content|undefined{
 const d=contentDeclaration(parse(source));
 if(!d)return undefined;
 try{
  const value=literal(d.initializer!);
  return value&&typeof value==='object'&&!Array.isArray(value)?value as Content:undefined;
 }catch{return undefined;}
}

/** The source with its content literal replaced (type annotation and everything else kept). */
export function replaceContent(source:string,content:Content):string{
 const file=parse(source),d=contentDeclaration(file);
 if(!d||readContent(source)===undefined)throw Error('the scene has no editable content');
 const start=d.initializer!.getStart(file),end=d.initializer!.getEnd();
 return source.slice(0,start)+JSON.stringify(content,null,2)+source.slice(end);
}

/** A chapter scene: the layout with this content (checked against the layout's fields first). */
export function layoutSource(id:string,content:unknown):string{
 return replaceContent(layoutFile(id),checkContent(layout(id),content));
}
