'use client';
// 复刻爆款: upload a reference video (or pick a breakdown whose video is still kept). It is cut into shots locally (free),
// then the project opens with Codex asked to recreate its style; the person saves the result to the shared library.
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {request} from '../../lib/editor';
import {openRecreation,uploadRecreation} from '../../lib/recreate';
import type {Breakdown} from '../../lib/studio';
import {Modal} from '../Modal';
import {queueFirstAsk} from '../QuickStart';

type Available={codex?:{installed:boolean;signed_in:boolean;login_hint?:string}};

export function RecreateModal({open,onClose}:{open:boolean;onClose:()=>void}){
  const router=useRouter();
  const [file,setFile]=useState<File|null>(null),[progress,setProgress]=useState<number|null>(null),[error,setError]=useState('');
  const [kept,setKept]=useState<Breakdown[]>([]),[codex,setCodex]=useState<Available['codex']|null>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!open)return;
    request<{breakdowns:Breakdown[]}>('/api/studio/breakdowns').then(r=>setKept((r.breakdowns??[]).filter(b=>b.video_kept_until&&b.source.kind==='upload'))).catch(()=>{});
    request<Available>('/api/agent/available').then(r=>setCodex(r.codex??null)).catch(()=>setCodex(null));
  },[open]);
  const ready=codex?.installed&&codex.signed_in;
  async function go(start:()=>Promise<{id:string}>){
    setBusy(true);setError('');
    try{const project=await start();router.push(openRecreation(project.id,queueFirstAsk));}
    catch(e){setError(e instanceof Error?e.message:'复刻没能开始');setBusy(false);setProgress(null);}
  }
  return <Modal open={open} onClose={()=>{if(!busy)onClose();}} title="复刻爆款" maxWidth="620px"
    footer={<><button type="button" className="btn-modal-cancel" disabled={busy} onClick={onClose}>取消</button>
      <button type="button" className="btn-modal-confirm primary" disabled={busy||!file||!ready}
        onClick={()=>file&&void go(()=>uploadRecreation(file,setProgress))}>{busy?(progress!==null&&progress<1?`上传中 ${Math.round(progress*100)}%`:'正在切镜头…'):'开始复刻'}</button></>}>
    <div className="recreate-modal">
      <p className="hint">上传一支参考视频（5 分钟以内、200MB 以内）。本机会先把它切成镜头并抽帧（免费），然后打开项目，由 <b>Codex</b> 看帧，
        写出风格说明、主题和两三个代表镜头，并和原片对照。用的是你本机 Codex 的额度，本项目不计费。满意后你在页面上点「存进风格库」，所有人都能用。</p>
      <p className="hint">只复刻风格和结构（配色、字体气质、版面、动效、节奏、镜头顺序），不搬运原片的文字、人物和素材。</p>
      {codex&&!ready&&<p role="alert" className="dk-alert-bar">{codex.installed?'本机 Codex 还没登录':'本机没有安装 Codex'}：{codex.login_hint||'在终端里运行 codex login 后再来'}</p>}
      <label className="recreate-file">
        <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv" disabled={busy}
          onChange={e=>setFile(e.target.files?.[0]??null)}/>
        <span>{file?`${file.name}（${(file.size/1024/1024).toFixed(1)} MB）`:'选择参考视频'}</span>
      </label>
      {kept.length>0&&<div className="recreate-kept">
        <p className="hint">或者用拆解库里还保留着原视频的：</p>
        <ul>{kept.map(b=><li key={b.id}><span>{b.source.title||'未命名'}{b.source.duration?` · ${Math.round(b.source.duration)} 秒`:''}</span>
          <button type="button" className="dk-btn-ghost" disabled={busy||!ready} onClick={()=>void go(()=>request<{id:string}>('/api/recreations',{breakdown_id:b.id}))}>复刻这支</button></li>)}</ul>
      </div>}
      {error&&<p role="alert" className="dk-alert-bar">{error}</p>}
    </div>
  </Modal>;
}
