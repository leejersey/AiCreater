import assert from 'node:assert/strict';
import {test} from 'node:test';

test('citations toggle on the materials\' 「依据」 line, in number order',async()=>{
 const {toggleCitation,citedIds}=await import('../lib/manuscript-tools');
 assert.equal(toggleCitation('时间线','E2'),'时间线\n依据：[E2]');
 assert.equal(toggleCitation('时间线\n依据：[E2]','E1'),'时间线\n依据：[E1][E2]');
 assert.equal(toggleCitation('时间线\n依据：[E1][E2]','E1'),'时间线\n依据：[E2]');
 assert.equal(toggleCitation('时间线\n依据：[E2]','E2'),'时间线');
 assert.equal(toggleCitation('','E3'),'依据：[E3]');
 assert.deepEqual(citedIds('图\n依据：[E1][E10]'),['E1','E10']);
});

test('one review unit changes, by section id or paragraph number',async()=>{
 const {changeUnit}=await import('../lib/manuscript-tools');
 const up=(t:string)=>t+'！';
 assert.equal(changeUnit('第一段。\n\n第二段。','plain','p2',up),'第一段。\n\n第二段。！');
 assert.equal(changeUnit('第一段。','plain','p3',up),null);
 const md='## [s1] 开场\n\n### 口播\n你好。\n\n### 画面素材\n无\n\n### 画面意图\n画面';
 assert.match(changeUnit(md,'markdown','s1',up)!,/你好。！/);
 assert.equal(changeUnit(md,'markdown','s9',up),null);
});
