import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {connectCommands} from '../lib/agent-connect';
import {AgentConfirmations,describeConfirmation} from '../app/workbench/AgentConfirmations';

test('connect commands start this checkout\'s MCP server with the token, quoting paths with spaces',()=>{
 const cmds=connectCommands({python:'/Users/me/My Repo/.venv/bin/python',root:'/Users/me/My Repo',api:'http://127.0.0.1:8000'},'acr_abc');
 assert.deepEqual(cmds.map(c=>c.client),['Codex','Antigravity（agy）','Claude Code']);
 assert.equal(cmds[0].command,"codex mcp add aicreater --env AICREATER_TOKEN=acr_abc --env AICREATER_API=http://127.0.0.1:8000 --env 'PYTHONPATH=/Users/me/My Repo' -- '/Users/me/My Repo/.venv/bin/python' -m services.mcp");
 assert.match(cmds[1].command,/^agy mcp add -e AICREATER_TOKEN=acr_abc .* aicreater -- /);
 assert.match(cmds[2].command,/^claude mcp add aicreater -e AICREATER_TOKEN=acr_abc /);
});

test('an agent\'s paid request says what and how much, with confirm and refuse',()=>{
 const c={id:'c1',action:'voice',params:{scenes:[{chapter:1},{chapter:3}]},estimate:{maximum_cny:0.04,status:'estimated'},created_at:''};
 assert.equal(describeConfirmation(c),'为第 1、3 章配音（火山 TTS，付费，约 ¥0.04）');
 const html=renderToStaticMarkup(createElement(AgentConfirmations,{items:[c],disabled:false,act:async()=>{},confirm:async()=>true}));
 assert.match(html,/Agent 请求/);assert.match(html,/确认/);assert.match(html,/拒绝/);
 assert.equal(renderToStaticMarkup(createElement(AgentConfirmations,{items:[],disabled:false,act:async()=>{},confirm:async()=>true})),'');
});
