'use client';
import {useEffect,useState} from 'react';
import type {ResumeArticle} from './article-progress';
import {resumeArticles} from './resume-articles';
import {PRIVATE_CLEARED_EVENT} from './reader-audio-focus';

export function useResumeArticles(){
  const [items,setItems]=useState<ResumeArticle[]>([]);
  useEffect(()=>{
    let live=true,controller:AbortController|null=null;
    const refresh=()=>{
      if(!live)return;
      if(controller)controller.abort();controller=new AbortController();const token=controller;
      void resumeArticles(token.signal).then(rows=>{if(live&&!token.signal.aborted)setItems(rows);}).catch(()=>{});
    };
    const clear=()=>{live=false;controller?.abort();setItems([]);};
    refresh();window.addEventListener('focus',refresh);window.addEventListener('online',refresh);window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    return()=>{live=false;controller?.abort();window.removeEventListener('focus',refresh);window.removeEventListener('online',refresh);window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);};
  },[]);
  return items;
}
