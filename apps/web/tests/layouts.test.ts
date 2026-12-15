import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {blankContent,cleanContent,contentProblem,migrateContent,recommended,type Layout,type Template} from '../lib/layouts';
import {parseVisualJobs,videoProgress} from '../lib/visual-workbench';
import {layoutAutopilotConfirmation} from '../lib/visual-workbench-actions';
import {LayoutFields,ContentFields} from '../app/workbench/LayoutFields';
import {summarize} from '../app/workbench/LayoutPlan';
import {VisualAgentPanel} from '../app/workbench/AgentPanel';

const dir=path.join(import.meta.dirname,'../../../packages/scene-layouts/layouts');
const layouts:Layout[]=readdirSync(dir).filter(n=>n.endsWith('.json')).map(n=>JSON.parse(readFileSync(path.join(dir,n),'utf8')));
const get=(id:string)=>layouts.find(l=>l.id===id)!;

test('a blank layout form starts with its required fields and minimum counts, and says what is missing',()=>{
 const steps=get('steps');
 const blank=blankContent(steps);
 assert.deepEqual(blank,{title:'',steps:[{label:''},{label:''},{label:''}]});
 assert.equal(contentProblem(steps,blank),'标题：需要文字');
 const filled={title:'三步',steps:[{label:'一'},{label:'二',note:''},{label:'三'}]};
 assert.equal(contentProblem(steps,filled),'');
 assert.equal(contentProblem(steps,{...filled,title:'字'.repeat(19)}),'标题：最多 18 个字');
 assert.equal(contentProblem(steps,{...filled,steps:filled.steps.slice(0,2)}),'步骤：需要 3–5 项');
 assert.deepEqual(cleanContent(steps,filled),{title:'三步',steps:[{label:'一'},{label:'二'},{label:'三'}]});
 for(const layout of layouts)assert.notEqual(contentProblem(layout,blankContent(layout)),undefined);
});

test('changing layout keeps the fields of the same name and kind and names the rest',()=>{
 const {content,dropped}=migrateContent({title:'标题很长很长很长很长很长很长很长很长',steps:[{label:'一',note:'说明'}],extra:'x'},get('checklist'));
 assert.equal(content.title,'标题很长很长很长很长很长很长很长很长'.slice(0,18));
 assert.deepEqual(dropped.sort(),['extra','steps']);
 assert.deepEqual(content.items,['','','']);
});

test('templates matching the topic angle come first',()=>{
 const t=(id:string,angle:string)=>({id,angle} as Template);
 assert.deepEqual(recommended([t('a','qa'),t('b','myth'),t('c','contrarian')],'myth').map(x=>x.id),['b','c','a']);
 assert.deepEqual(recommended([t('a','qa'),t('b','myth')],null).map(x=>x.id),['a','b']);
});

test('free layout and edit versions parse with no turns, their words and failed checks',()=>{
 const base={id:'l1',project_id:'p',scene_id:'s',kind:'agent',current:true};
 const [job]=parseVisualJobs({jobs:[{...base,state:'succeeded',input_summary:{model:'layout',max_turns:0,source:'layout',layout_id:'steps'},
  result:{status:'passed',turns:0,requests_dispatched:0,finish_by:'harness',usage:{inputTokens:0,outputTokens:0,cachedInputTokens:0},sha256:'a'.repeat(64),
   frames:['stills/frame-30.png'],video:'video.mp4',srt:'video.srt',content:{title:'三步'}}}]},'p');
 assert.equal(job.agent?.source,'layout');assert.equal(job.agent?.layoutId,'steps');
 assert.deepEqual(job.result?.content,{title:'三步'});
 const [failed]=parseVisualJobs({jobs:[{...base,state:'failed',error_code:'agent_layout_gates',input_summary:{model:'edit',max_turns:0,source:'edit',edit_of:'a1'},
  result:{requests_dispatched:0,failed:[{gate:'audit',detail:'label-out-of-bounds title'}]}}]},'p');
 assert.equal(failed.agent?.editOf,'a1');assert.equal(failed.result?.failed?.[0].gate,'audit');
 // A paid Agent job still needs at least one turn; a free one cannot claim any.
 assert.throws(()=>parseVisualJobs({jobs:[{...base,state:'queued',input_summary:{model:'m',max_turns:0}}]},'p'));
 assert.throws(()=>parseVisualJobs({jobs:[{...base,state:'queued',input_summary:{model:'layout',max_turns:5,source:'layout'}}]},'p'));
 assert.throws(()=>parseVisualJobs({jobs:[{...base,state:'queued',input_summary:{model:'layout',max_turns:0,source:'magic'}}]},'p'));
 const [running]=parseVisualJobs({jobs:[{...base,state:'running',input_summary:{model:'layout',max_turns:0,source:'layout'}}]},'p');
 assert.equal(videoProgress(running).label,'检查并渲染版式画面');
 const html=renderToStaticMarkup(createElement(VisualAgentPanel,{projectId:'p',job,now:0,updatedAt:0,disabled:false,onStart:()=>{},onRefresh:()=>{},onCancel:()=>{}}));
 assert.match(html,/版式画面/);assert.match(html,/未调用模型、免费/);assert.doesNotMatch(html,/轮 · 输出/);
});

test('field forms show counters, limits and the shape of an Agent scene',()=>{
 const html=renderToStaticMarkup(createElement(LayoutFields,{layout:get('dialogue'),value:{messages:[{speaker:'你',text:'在吗',side:'right'},{speaker:'AI',text:'在',side:'left'}]},onChange:()=>{}}));
 assert.match(html,/2–4 项/);assert.match(html,/2\/30/);assert.match(html,/右/);
 const shape=renderToStaticMarkup(createElement(ContentFields,{value:{title:'旧',items:[{n:1}]},original:{title:'旧',items:[{n:1}]},onChange:()=>{}}));
 assert.match(shape,/title/);assert.match(shape,/type="number"/);
 assert.equal(summarize({title:'三步',steps:[{label:'一'},{label:'二',note:'说明'}]}),'三步 · 一 · 二 · 说明');
});

test('the layout pipeline confirmation prices only the voice',()=>{
 const c=layoutAutopilotConfirmation({revision:1,chapters:[{scene_id:'a',index:0,steps:['voice','agent'],layout:'steps'},{scene_id:'b',index:1,steps:['agent'],layout:'quote'}],
  voice:{status:'ok',maximum_cny:0.12,quantity:{characters:100}},agent:{chapters:2,max_turns_each:25,max_turns_total:50},llm:{source:'env',model:'deepseek-flash'}});
 const m=String(c.message);assert.match(m,/配音 1 章/);assert.match(m,/免费，不调用模型/);assert.doesNotMatch(m,/轮/);
});
