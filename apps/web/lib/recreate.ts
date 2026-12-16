// 复刻爆款: starting a recreation (a reference video → a project whose Codex recreates its style) and what the page
// shows of it.
export type RecreationShot={shot:number;start:number;end:number;seconds:number;frames:{start:string;middle:string;end:string};entrance:{t:number;file:string}[]};
export type RecreationState={recreation:{status:'ready'|'proposed'|'saved';title?:string;shots?:number;duration?:number;theme_id?:string;template_id?:string;
  proposal?:{theme_name:string;sample_chapters:number[];template:{name:string;summary:string;formula:{steps:{role:string;seconds:number;does:string}[]};layouts:string[][]}}};
  reference:{duration:number;shots:RecreationShot[]}|null;draft_theme:{id:string;nameZh?:string;colors:Record<string,string>}|null;compares:string[];style:string|null};

/** What Codex is asked first in a new recreation. */
export const RECREATE_ASK='请按 skills/agent/recreate.md 复刻这支参考视频：先用 get_reference 看 reference/ 里的镜头，写 recreation/style.md 和 recreation/theme.json 并 check_theme，再挑 2–3 个代表镜头画出来、check_scene、compare_reference 对照修改，最后用 propose_recreation 提出要存进风格库的方案。只复刻风格和结构，不搬运原片的文字和素材。';
const CHOICE='aicreater.agentChoice';

/** Opens a recreation project with Codex picked and the first message queued. */
export function openRecreation(projectId:string,queue:(id:string,text:string)=>void):string{
  queue(projectId,RECREATE_ASK);
  try{
    const v=JSON.parse(localStorage.getItem(CHOICE)??'null');
    const models=v&&typeof v.models==='object'&&v.models?v.models:{codex:null,agy:null};
    localStorage.setItem(CHOICE,JSON.stringify({agent:'codex',models}));
  }catch{}
  return '/p/'+projectId;
}

/** Uploads a reference video (raw body) with progress; resolves to the new project. */
export function uploadRecreation(file:File,onProgress:(fraction:number)=>void):Promise<{id:string}>{
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api/recreations/upload');
    xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
    xhr.setRequestHeader('X-Filename',encodeURIComponent(file.name));
    xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded/e.total);};
    xhr.onload=()=>{
      let body:unknown=null;try{body=JSON.parse(xhr.responseText);}catch{}
      if(xhr.status===201&&body&&typeof (body as {id?:unknown}).id==='string')resolve(body as {id:string});
      else reject(new Error((body as {message?:string}|null)?.message?.replace(/^\w+: /,'')||`上传失败（${xhr.status}）`));
    };
    xhr.onerror=()=>reject(new Error('上传失败，请检查网络'));
    xhr.send(file);
  });
}
