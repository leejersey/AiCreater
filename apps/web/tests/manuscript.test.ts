import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {canGenerate, needsOverwriteConfirm, createButtonLabel} from '../lib/manuscript';

test('generate requires title; overwrite when source non-empty', () => {
  assert.equal(canGenerate({title: '', source: ''}), false);
  assert.equal(canGenerate({title: '蒸发', source: ''}), true);
  assert.equal(needsOverwriteConfirm(''), false);
  assert.equal(needsOverwriteConfirm('已有'), true);
  assert.equal(createButtonLabel(false), '确认讲稿并创建草稿');
});

test('new course and list copy no longer imply paste-only', () => {
  const neu = readFileSync(new URL('../app/courses/new/page.tsx', import.meta.url), 'utf8');
  const list = readFileSync(new URL('../app/courses/page.tsx', import.meta.url), 'utf8');
  assert.match(neu, /生成(?:讲|文)稿/);
  assert.match(neu, /createButtonLabel\(busy\)/);
  assert.doesNotMatch(neu, /先保存讲稿，再选择AI生成分镜/);
  assert.doesNotMatch(list, /粘贴讲稿/);
  assert.match(list, /生成或填写讲稿/);
});

test('pending local draft keeps restore/discard clickable while form stays locked', () => {
  const neu = readFileSync(new URL('../app/courses/new/page.tsx', import.meta.url), 'utf8');
  assert.match(neu, /DraftNotice \{\.\.\.draft\.notice\} disabled=\{busy\|\|generating\}/);
  assert.doesNotMatch(neu, /DraftNotice \{\.\.\.draft\.notice\} disabled=\{blocked\}/);
  assert.match(neu, /请先上方「恢复到表单」或「丢弃本机草稿」/);
  assert.match(neu, /fieldset disabled=\{blocked\}/);
});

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
