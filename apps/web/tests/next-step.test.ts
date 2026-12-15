import test from 'node:test';
import assert from 'node:assert/strict';
import {nextStep,parseVisualJobs} from '../lib/visual-workbench';

const scene=(state:string,ready=false)=>({id:'s1',project_id:'p',revision:3,state,scene:{id:'c1',narration:{text:'一句话。',...(ready?{audio_asset_id:'a',audio_start_frame:6}:{})},
 ...(ready?{duration_frames:90,captions:[{text:'一句话。',start_frame:6,end_frame:80}]}:{})}}) as any;
const agent=(extra:Record<string,unknown>)=>parseVisualJobs({jobs:[{id:'a1',project_id:'p',scene_id:'s1',kind:'agent',current:true,input_summary:{model:'m',max_turns:25},...extra}]},'p');
const passed={state:'succeeded',result:{status:'passed',turns:5,requests_dispatched:5,finish_by:'model',usage:{outputTokens:1},sha256:'a'.repeat(64),video:'video.mp4',srt:'video.srt',frames:['stills/frame-1.png']}};
const opts={isLast:false,allConfirmed:false,projectBusy:false};

test('a required content review that has not passed comes before voicing',()=>{
 const blocked=nextStep(scene('needs_voice'),[],[],{...opts,reviewBlock:'先审核'});
 assert.deepEqual([blocked.key,blocked.hint],['review','先审核']);
 assert.equal(nextStep(scene('needs_voice'),[],[],{...opts,reviewBlock:null}).key,'voice');
 assert.equal(nextStep(scene('needs_timing'),[],[],{...opts,reviewBlock:'先审核'}).key,'retime');  // aligning is not gated
});

test('each chapter state has exactly one next step',()=>{
 assert.equal(nextStep(scene('needs_voice'),[],[],opts).key,'voice');
 assert.equal(nextStep(scene('needs_timing'),[],[],opts).key,'retime');
 assert.equal(nextStep(scene('ready',true),[],[],opts).key,'generate');
 assert.equal(nextStep(scene('ready',true),agent({state:'failed',result:null}),[],opts).label,'重新生成视频（付费）');
 assert.equal(nextStep(scene('ready',true),agent({state:'running',result:null}),[],opts).key,'wait');
 assert.equal(nextStep(scene('ready',true),agent(passed),[],opts).key,'confirm');
 const accepted=agent({...passed,result:{...passed.result,accepted:true}});
 assert.equal(nextStep(scene('ready',true),accepted,[],opts).key,'next');
 assert.equal(nextStep(scene('ready',true),accepted,[],{...opts,isLast:true,allConfirmed:true}).key,'export');
 assert.equal(nextStep(scene('ready',true),accepted,[],{...opts,isLast:true}).key,'done');
 assert.equal(nextStep(scene('needs_voice'),[],[],{...opts,projectBusy:true}).key,'wait');
 assert.equal(nextStep(scene('needs_voice'),[],[{job_id:'v',scene_id:'s1',kind:'voice',state:'running',base_revision:3} as any],opts).key,'wait');
});

test('a failure offers the action that fixes it',async()=>{
 const {failureAction}=await import('../lib/visual-workbench');
 const {createElement}=await import('react');
 const {renderToStaticMarkup}=await import('react-dom/server');
 const {VisualTaskProgress}=await import('../app/workbench/status');
 const failed=(error_code:string,llm='account')=>parseVisualJobs({jobs:[{id:'a1',project_id:'p',scene_id:'s1',kind:'agent',state:'failed',error:'失败',error_code,result:null,
  input_summary:{model:'m',max_turns:25,llm:{source:llm,model:'qwen-plus'}}}]},'p')[0];
 assert.equal(failureAction(failed('agent_provider_auth'))?.href,'/account');
 assert.match(failureAction(failed('agent_provider_auth','env'))!.label,/DEEPSEEK_API_KEY/);
 assert.equal(failureAction(failed('agent_llm_changed'))?.action,'restart');
 assert.equal(failureAction(failed('stale'))?.action,'refresh');
 assert.equal(failureAction(failed('agent_budget_turns')),undefined);
 const html=renderToStaticMarkup(createElement(VisualTaskProgress,{job:failed('agent_provider_destination'),now:0,updatedAt:0,disabled:false,onCancel(){},onRefresh(){}}));
 assert.match(html,/<a class="primary-link" href="\/account">去个人中心检查 Base URL<\/a>/);
 assert.throws(()=>parseVisualJobs({jobs:[{id:'x',project_id:'p',scene_id:'s1',kind:'agent',state:'failed',error_code:'Bad Code',result:null,input_summary:{model:'m',max_turns:25}}]},'p'));
});

test('a feedback note names the moment and the sentence narrated then',async()=>{
 const {momentNote}=await import('../lib/visual-workbench');
 const captions=[{text:'先读代码。',start_frame:6,end_frame:60},{text:' 再修改文件。',start_frame:60,end_frame:150}];
 assert.equal(momentNote(2.5,captions),'【00:02，口播「再修改文件。」处】');
 assert.equal(momentNote(0.5,captions),'【00:00，口播「先读代码。」处】');
 assert.equal(momentNote(75,captions),'【01:15，口播「再修改文件。」处】'); // after the last caption: the last one
 assert.equal(momentNote(1,undefined),'【00:01 处】');
});

test('costs read in yuan where prices are known and in tokens otherwise',async()=>{
 const {costSummary}=await import('../app/workbench/status');
 const base={voice:{characters:1000,cny:0.3},agent:{server:{input:80000,cached_input:60000,output:20000,cny:null},own_model:{input:0,output:0}},
  prices:{deepseek_configured:false},next_agent:{max_output_tokens:300000,max_output_cny:null}};
 assert.equal(costSummary(base as any),'已用：配音 ¥0.30 · Agent 输入 8.0 万（缓存 6.0 万）/ 输出 2.0 万 token');
 assert.match(costSummary({...base,agent:{...base.agent,server:{...base.agent.server,cny:0.23}}} as any),/（约 ¥0.23）$/);
});

test('a picture that follows the voice-over records retimable and timingCurrent flags',async()=>{
 const [job]=parseVisualJobs({jobs:[{id:'a1',project_id:'p',scene_id:'s1',kind:'agent',current:true,input_summary:{model:'m',max_turns:25,theme_id:'blueprint',retimable:true,timing_current:false},...passed}]},'p');
 assert.equal(job.agent?.retimable,true);assert.equal(job.agent?.timingCurrent,false);
});

test('the course steps: the first unfinished one is current, a failing review blocks',async()=>{
 const {courseSteps}=await import('../lib/visual-workbench');
 const states=(x:Parameters<typeof courseSteps>[0])=>courseSteps(x).map(s=>`${s.key}:${s.state}`).join(' ');
 assert.equal(states({chapters:0,voiced:0,confirmed:0,exported:false}),'script:current voice:todo picture:todo export:todo');
 assert.equal(states({chapters:3,voiced:1,confirmed:0,exported:false,review:'pass'}),'script:done review:done voice:current picture:todo export:todo');
 assert.equal(states({chapters:3,voiced:0,confirmed:0,exported:false,review:'block'}),'script:done review:blocked voice:todo picture:todo export:todo');
 assert.equal(states({chapters:3,voiced:3,confirmed:3,exported:true,review:'off'}),'script:done review:done voice:done picture:done export:done');
});

test('the course pipeline estimates what is left from the chapters it finished',async()=>{
 const {pilotEta}=await import('../lib/visual-workbench');
 const start=new Date(0).toISOString();
 assert.equal(pilotEta(start,6,6,600_000),'');                 // nothing finished yet
 assert.equal(pilotEta(start,6,4,600_000),'约 20 分钟');        // 2 chapters in 10 minutes: 5 each, 4 left
 assert.equal(pilotEta(start,6,1,300_000),'约 1 分钟');
 assert.equal(pilotEta(start,6,0,600_000),'');
});

test('the course steps start with its topic when known',async()=>{
 const {courseSteps}=await import('../lib/visual-workbench');
 const steps=courseSteps({chapters:2,voiced:0,confirmed:0,exported:false,review:'off',topic:'为什么 RAG 答非所问'});
 assert.deepEqual([steps[0].key,steps[0].state,steps[0].detail],['topic','done','为什么 RAG 答非所问']);
 assert.equal(courseSteps({chapters:2,voiced:0,confirmed:0,exported:false,topic:null})[0].detail,'未记录');
 assert.equal(courseSteps({chapters:2,voiced:0,confirmed:0,exported:false})[0].key,'script');
});
