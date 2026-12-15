'use client';
// The manuscript page's draft, bound to a chosen topic (选题): /courses/new?topic=<id> with that topic's own local draft.
// Without a topic, the old single draft (from before topics had drafts) is moved to its topic — recorded from its title
// if it has none; with nothing to move the page goes back to choosing. An empty topic draft starts from the topic.
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {request} from '../../../lib/editor';
import {moveDraft,userDraftStorage,type DraftData} from '../../../lib/drafts';
import {emptyIdeation} from '../../../lib/ideation';
import type {ChosenTopic} from '../../../lib/hot';
import {useLocalDraft} from '../../LocalDraft';
import {useToast} from '../../ToastContext';
import {useAccount} from '../../AccountSession';
import {readPendingTemplate,writePendingTemplate,type Template} from '../../../lib/layouts';

const hasContent=(v:DraftData['course'])=>!!(v.source.trim()||v.title.trim()||v.topic?.trim()||v.notes?.trim()||v.ideation?.batches.length);

export function useTopicDraft(initial:DraftData['course'],onError:(message:string)=>void){
  const router=useRouter(),toast=useToast(),userId=useAccount().user?.id;
  // Each chosen topic keeps its own draft (its id in the draft's place); '' is the old single draft, read once to move it.
  const [topicId,setTopicId]=useState<string|null>(null);
  const draft=useLocalDraft({kind:'course',projectId:'',sceneId:topicId??'',label:'视频文稿'},0,initial,undefined,{autoRestore:true});
  const [chosen,setChosen]=useState<ChosenTopic|null>(null),[articleText,setArticleText]=useState('');
  useEffect(()=>{const id=new URLSearchParams(window.location.search).get('topic');setTopicId(id&&/^[0-9a-f-]{36}$/.test(id)?id:'');},[]);
  useEffect(()=>{
    if(topicId!==''||draft.blocked)return;
    const v=draft.value;
    void (async()=>{
      if(!hasContent(v)&&!v.topic_id){toast('先定一个选题，再写文稿',{variant:'info'});router.replace('/studio');return;}
      const id=v.topic_id??(await request<ChosenTopic>('/api/studio/chosen',{origin:'manual',title:(v.topic||v.title||'未命名选题').trim().slice(0,80),notes:(v.notes??'').slice(0,300)})).id;
      if(userId)moveDraft(userDraftStorage(window.localStorage,userId),{kind:'course',projectId:'',sceneId:''},{kind:'course',projectId:'',sceneId:id,label:'视频文稿'},{topic_id:id});
      if(!v.topic_id)toast('这份草稿还没有选题，已按它的标题记成一个选题',{variant:'info'});
      router.replace('/courses/new?topic='+id);setTopicId(id);
    })().catch(e=>onError(e instanceof Error?e.message:'读取草稿失败'));
  },[topicId,draft.blocked]);
  useEffect(()=>{
    if(!topicId||draft.blocked)return;
    void request<ChosenTopic>('/api/studio/chosen/'+encodeURIComponent(topicId)+'?article=true').then(t=>{
      setChosen(t);setArticleText(t.article?.text??'');
      if(!hasContent(draft.value))takeTopic(t);
    }).catch(e=>onError(e instanceof Error?e.message:'读取选题失败'));
  },[topicId,draft.blocked]);
  // A template picked in the library before this topic: applied once to this topic's draft (its structure as the formula).
  useEffect(()=>{
    if(!chosen||draft.blocked)return;
    const pending=readPendingTemplate();if(!pending)return;
    writePendingTemplate(null);
    void request<Template>('/api/templates/'+encodeURIComponent(pending.id)).then(t=>{
      draft.change({template:{id:t.id,name:t.name},formula:t.formula});
      toast(`已套用模版「${t.name}」：大纲和文稿按它的 ${t.formula.steps.length} 步结构写`,{variant:'success'});
    }).catch(e=>onError(e instanceof Error?e.message:'读取模版失败'));
  },[chosen?.id,draft.blocked]);
  /** Start this topic's draft: the topic-specific fields come from it; audience, length, style, format and theme stay.
   *  A topic from a card brings its 讲法 already chosen: next is the outline, not another round of 讲法. */
  function takeTopic(t:ChosenTopic){
    const ideation=t.plan?{...emptyIdeation(),extras:[t.plan],chosen:t.plan}:emptyIdeation();
    draft.change({topic_id:t.id,topic:t.title,title:t.title,notes:t.notes.slice(0,300),source:'',outline:'',ideation,research:t.research??null,formula:t.formula??null});
    if(t.origin==='article')toast('选题来自一篇文章：点「按文章生成文稿」把它改写成视频脚本',{variant:'info',duration:6000});
  }
  return {draft,chosen,articleText};
}
