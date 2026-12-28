'use client';
import {useEffect,useState} from 'react';
import {manageScreenWakeLock} from '@/lib/wake-lock';

const KEY='reader.keepAwake';

/** Screen stays awake by default only while a reading surface is visible; the reader can opt out. */
export function KeepAwakeButton() {
  const [supported,setSupported]=useState(false);
  const [enabled,setEnabled]=useState(false);
  const [active,setActive]=useState(false);
  useEffect(()=>{
    setSupported('wakeLock' in navigator);
    try{setEnabled(localStorage.getItem(KEY)!=='false');}catch{}
  },[]);
  useEffect(()=>{
    if(!enabled||!supported){setActive(false);return;}
    const controller=manageScreenWakeLock(()=>navigator.wakeLock.request('screen'),()=>document.visibilityState==='visible',setActive);
    const update=()=>{void controller.update();};
    update();document.addEventListener('visibilitychange',update);
    return ()=>{document.removeEventListener('visibilitychange',update);controller.close();};
  },[enabled,supported]);
  if(!supported)return null;
  return <button type="button" aria-label="Keep screen on" aria-pressed={enabled}
    title={enabled?(active?'Screen stays on while reading':'Screen wake lock unavailable; toggle to retry'):'Keep screen on while reading'}
    onClick={()=>{const next=!enabled;setEnabled(next);try{localStorage.setItem(KEY,String(next));}catch{}}}>
    {enabled?(active?'Awake ✓':'Awake…'):'Keep awake'}
  </button>;
}
