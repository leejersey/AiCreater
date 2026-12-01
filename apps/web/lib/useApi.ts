'use client';
// One way for components to read from the API: concurrent reads of the same path share one request, the last answer
// is kept per path (shown at once when a component comes back), and `poll` decides after each answer whether — and
// when — to read again (so polling stops by itself when the work is done).
import {useCallback,useEffect,useRef,useState} from 'react';
import {request} from './editor';

const inflight=new Map<string,Promise<unknown>>();
const cache=new Map<string,unknown>();

/** One request per path at a time; later callers get the same answer. */
export function fetchShared<T>(path:string,timeoutMs=8000):Promise<T>{
  let pending=inflight.get(path) as Promise<T>|undefined;
  if(!pending){
    pending=request<T>(path,undefined,'GET',AbortSignal.timeout(timeoutMs)).then(v=>{cache.set(path,v);return v;}).finally(()=>inflight.delete(path));
    inflight.set(path,pending);
  }
  return pending;
}

export function useApi<T>(path:string|null,{poll,timeoutMs}:{poll?:(data:T)=>number|null;timeoutMs?:number}={}){
  const [data,setData]=useState<T|undefined>(()=>path?cache.get(path) as T|undefined:undefined),[error,setError]=useState('');
  const pollRef=useRef(poll);pollRef.current=poll;
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),live=useRef(true);
  const reload=useCallback(async()=>{
    if(!path)return undefined;
    clearTimeout(timer.current);
    try{
      const value=await fetchShared<T>(path,timeoutMs);
      if(!live.current)return value;
      setData(value);setError('');
      const ms=pollRef.current?.(value);
      if(ms)timer.current=setTimeout(()=>void reload(),ms);
      return value;
    }catch(e){if(live.current)setError(e instanceof Error?e.message:'读取失败');return undefined;}
  },[path,timeoutMs]);
  useEffect(()=>{live.current=true;if(path){setData(cache.get(path) as T|undefined);void reload();}else setData(undefined);
    return()=>{live.current=false;clearTimeout(timer.current);};},[reload,path]);
  /** Replace the kept answer (after an action that returned the new state). */
  const replace=useCallback((value:T)=>{if(path)cache.set(path,value);setData(value);},[path]);
  return {data,error,reload,replace};
}
