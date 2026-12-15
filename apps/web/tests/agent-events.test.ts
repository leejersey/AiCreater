import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildItems,toolLabel,usageText} from '../lib/agent-events';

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
