import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildItems,groupAgentModels,resolveActiveModel,toolLabel,usageText} from '../lib/agent-events';

test('the stream merges message chunks, tool states and permission answers',()=>{
 const items=buildItems([
  {seq:1,kind:'user',payload:{text:'做视频'}},
  {seq:2,kind:'message_delta',payload:{id:'m',text:'好'}},{seq:3,kind:'message_delta',payload:{id:'m',text:'的。'}},
  {seq:4,kind:'message_delta',payload:{id:'m2',text:'另一条'}},
  {seq:5,kind:'tool',payload:{id:'t',server:'aicreater',name:'check_scene',args:{chapter:1},status:'running',result:'',error:null}},
  {seq:6,kind:'tool',payload:{id:'t',server:'aicreater',name:'check_scene',status:'completed',result:'passed',error:null}},
  {seq:7,kind:'permission',payload:{id:'q',title:'运行命令',options:[]}},{seq:8,kind:'permission_answer',payload:{id:'q',option:null}},
  {seq:9,kind:'notice',payload:{message:'已停止'}},{seq:10,kind:'done',payload:{usage:{inputTokens:10,outputTokens:2}}},
 ]);
 assert.deepEqual(items.map(i=>i.type),['user','assistant','assistant','tool','permission','notice','done']);
 assert.equal(items[1].type==='assistant'&&items[1].text,'好的。');
 const tool=items[3].type==='tool'?items[3].tool:null;
 assert.equal(tool?.status,'completed');assert.deepEqual(tool?.args,{chapter:1});assert.equal(tool&&toolLabel(tool),'检查画面');
 assert.equal(items[4].type==='permission'&&items[4].answered,true);
 assert.equal(items[6].type==='done'&&usageText(items[6].usage),'输入 10 · 输出 2 token');
 assert.equal(toolLabel({id:'x',server:'shell',name:'command',args:null,status:'',result:'',error:null}),'运行命令');
});

test('groupAgentModels collapses flat Antigravity tiers and maps Codex reasoning efforts',()=>{
 const agy=groupAgentModels('agy',[
  {id:'gemini-4-neon-high',name:'Gemini 4 Neon (High)'},
  {id:'gemini-4-neon-low',name:'Gemini 4 Neon (Low)'},
  {id:'gemini-4-neon-medium',name:'Gemini 4 Neon (Medium)'},
  {id:'claude-opus-5-5-low',name:'Claude Opus 5.5 (Low)'},
  {id:'claude-opus-5-5-medium',name:'Claude Opus 5.5 (Medium)'},
  {id:'claude-opus-5-5-high',name:'Claude Opus 5.5 (High)'},
 ]);
 assert.deepEqual(agy.map(g=>g.name),['Gemini 4 Neon','Claude Opus 5.5']);
 assert.deepEqual(agy[0].variants.map(v=>v.label),['Low','Medium','High']);
 assert.equal(agy[0].brand,'gemini');
 assert.equal(agy[1].brand,'claude');
 assert.equal(agy[1].defaultId,'claude-opus-5-5-medium');

 const codex=groupAgentModels('codex',[
  {id:'gpt-6.3-astra',name:'GPT-6.3-Astra',efforts:['low','medium','high'],default_effort:'low'},
  {id:'gpt-6.2-sol',name:'GPT-6.2-Sol',efforts:['low','medium','high'],default_effort:'medium'},
 ],'medium');
 assert.equal(codex.length,2);
 assert.deepEqual(codex[0].variants,[{id:'gpt-6.3-astra@low',label:'Low'},{id:'gpt-6.3-astra@medium',label:'Medium'},{id:'gpt-6.3-astra@high',label:'High'}]);
 const resolved=resolveActiveModel(codex,null,'gpt-6.2-sol');
 assert.equal(resolved.group?.name,'GPT-6.2-Sol');
 assert.equal(resolved.variant?.id,'gpt-6.2-sol@medium');
});

test('interrupted notice settles pending permissions and running tools',()=>{
 const items=buildItems([
  {seq:1,kind:'tool',payload:{id:'t1',server:'agy',name:'run_command',args:{},status:'running',result:'',error:null}},
  {seq:2,kind:'permission',payload:{id:'q1',title:'ls -la',options:[{id:'allow',name:'Allow',kind:'allow_once'},{id:'deny',name:'Deny',kind:'reject_once'}]}},
  {seq:3,kind:'notice',payload:{message:'服务重启，上一轮已中断；发一条消息即可接着对话。'}},
 ]);
 assert.equal(items[0].type==='tool'&&items[0].tool.status,'interrupted');
 assert.equal(items[1].type==='permission'&&items[1].answered,true);
 assert.equal(items[1].type==='permission'&&items[1].expired,true);
});
