// The commands that connect a local agent client (Codex, Antigravity, Claude Code) to this checkout's MCP server.
export type ConnectInfo={python:string;root:string;api:string};
const quote=(s:string)=>/^[\w@%+=:,./-]+$/.test(s)?s:`'${s.replace(/'/g,`'\\''`)}'`;
export function connectCommands(info:ConnectInfo,token:string):{client:string;command:string}[]{
  const env=[`AICREATER_TOKEN=${token}`,`AICREATER_API=${info.api}`,`PYTHONPATH=${info.root}`].map(quote);
  const server=[quote(info.python),'-m','services.mcp'].join(' ');
  return [
    {client:'Codex',command:`codex mcp add aicreater ${env.map(e=>'--env '+e).join(' ')} -- ${server}`},
    {client:'Antigravity（agy）',command:`agy mcp add ${env.map(e=>'-e '+e).join(' ')} aicreater -- ${server}`},
    {client:'Claude Code',command:`claude mcp add aicreater ${env.map(e=>'-e '+e).join(' ')} -- ${server}`},
  ];
}
