import test from 'node:test';
import assert from 'node:assert/strict';
import {checkSource,literalStyles,literalTiming,usesTiming} from '../../custom-scenes/src/contract';
import {typecheckSource} from '../../custom-scenes/src/files';
import {checkContent,layout,layoutFile,layoutIds,layoutSource,readContent,replaceContent,safeText} from '../src/index';
import {beats,fitSize,textWidth,wrapLines} from '../../scene-kit/kit';

test('every layout is a scene in the contract whose example content fits its own fields',async()=>{
 const ids=layoutIds();
 assert.ok(ids.length>=16,`only ${ids.length} layouts`);
 for(const id of ids){
  const spec=layout(id),source=layoutFile(id);
  assert.equal(spec.id,id);
  assert.ok(spec.name&&spec.use,`${id}: name and use`);
  checkSource(source);
  assert.ok(usesTiming(source),`${id}: reads timing.cues`);
  assert.deepEqual(literalStyles(source),[],`${id}: colors and fonts from the theme`);
  assert.deepEqual(literalTiming(source),[],`${id}: no frame numbers`);
  const example=readContent(source);
  assert.ok(example,`${id}: content literal`);
  assert.deepEqual(checkContent(spec,example),example,`${id}: example content is already normal`);
  // The rendered layout is the file with its content replaced: same text, so the type check covers it.
  assert.equal(layoutSource(id,example),replaceContent(source,example));
 }
});

test('layouts type-check against the kit, also with only the required fields filled',async()=>{
 for(const id of layoutIds()){
  const spec=layout(id),example=readContent(layoutFile(id))!;
  const minimal=Object.fromEntries(Object.entries(example).filter(([k])=>{const f=spec.fields[k];return !('optional' in f&&f.optional);}));
  await typecheckSource(layoutSource(id,minimal));
 }
});

test('content is checked against the fields: required, lengths, counts, numbers, choices, unknown keys',()=>{
 const spec=layout('dialogue');
 const ok={messages:[{speaker:'你',text:'在吗',side:'right'},{speaker:'AI',text:'在',side:'left'}]};
 assert.deepEqual(checkContent(spec,ok),ok);
 assert.throws(()=>checkContent(spec,{...ok,extra:1}),/没有字段 extra/);
 assert.throws(()=>checkContent(spec,{messages:[ok.messages[0]]}),/2–4 项/);
 assert.throws(()=>checkContent(spec,{messages:[ok.messages[0],{...ok.messages[1],side:'up'}]}),/left \/ right/);
 assert.throws(()=>checkContent(spec,{messages:[ok.messages[0],{...ok.messages[1],text:'字'.repeat(31)}]}),/最多 30 个字/);
 assert.throws(()=>checkContent(layout('bars'),{title:'t',bars:[{label:'a',value:-1},{label:'b',value:2}]}),/数字/);
 assert.equal((checkContent(layout('bars'),{title:'t',bars:[{label:'a',value:1.26},{label:'b',value:2}]}).bars as any)[0].value,1.3);
 // Optional fields may be empty; text is trimmed and whitespace collapsed.
 assert.deepEqual(checkContent(layout('title-card'),{title:'  两个  词 ',subtitle:''}),{title:'两个 词'});
});

test('links and embedded resources in text are defused, so the scene contract still accepts the source',()=>{
 assert.equal(safeText('见 https://x.com 和 data:abc'),'见 https：//x.com 和 data：abc');
 const source=layoutSource('title-card',{title:'看 http://a.b',subtitle:'url(evil) javascript:alert(1)'});
 checkSource(source);
});

test('the content literal is read and replaced as plain data only',()=>{
 const scene='import React from "react";\ntype C={a:string};\nconst content: C = {"a": "旧"};\nexport default function Scene(){return <svg><text id="t">{content.a}</text></svg>;}';
 assert.deepEqual(readContent(scene),{a:'旧'});
 const next=replaceContent(scene,{a:'新'});
 assert.match(next,/const content: C = \{\n  "a": "新"\n\};/);
 assert.equal(next.replace(/const content[\s\S]*?\};/,''),scene.replace(/const content[\s\S]*?\};/,''));
 assert.equal(readContent(scene.replace('{"a": "旧"}','{"a": f()}')),undefined);
 assert.equal(readContent('const other = {a: 1};'),undefined);
 assert.throws(()=>replaceContent('export default function Scene(){return null}',{a:1}),/no editable content/);
});

test('kit beats spread items over the narration, whatever the number of cues',()=>{
 const cues=[{start:0,end:90},{start:95,end:180},{start:185,end:300}];
 assert.deepEqual(beats(cues,320,3).map(b=>b.start),[0,95,185]);
 assert.deepEqual(beats(cues,320,2).map(b=>b.start),[0,95]);
 const many=beats(cues,320,6);
 assert.equal(many.length,6);
 assert.ok(many.every((b,i)=>i===0||b.start>many[i-1].start),'strictly later');
 assert.equal(many[5].end,300);
 assert.deepEqual(beats([],300,3).map(b=>b.start),[0,100,200]);
});

test('kit text helpers keep text inside a width',()=>{
 assert.equal(fitSize('短',500,60),60);
 const size=fitSize('一'.repeat(30),600,60);
 assert.ok(textWidth('一'.repeat(30),size)<=600);
 const lines=wrapLines('一二三四五六七八九十'.repeat(3),200,40,2);
 assert.equal(lines.length,2);
 assert.ok(lines.every(l=>textWidth(l,40)<=200));
 assert.ok(lines[1].endsWith('…'));
});
