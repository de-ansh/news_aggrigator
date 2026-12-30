'use client';
import {useEffect,useRef,useState} from 'react';
import {useMe} from './useMe';
import {PRIVATE_CLEARED_EVENT} from './reader-audio-focus';
import {SHELF_PIN_KEY,parseShelfPins,toggleShelfPin,type SmartShelf} from './smart-shelves';

const changed='reader:smart-shelf-pins-changed';
export function useSmartShelfPins(){
  const me=useMe(), owner=me?.isAdmin?me.email:'';
  const [state,setState]=useState<{owner:string;pins:SmartShelf[]}|null>(null);
  const blocked=useRef(false);
  const current=state?.owner===owner?state:null;
  useEffect(()=>{
    if(!owner||blocked.current){setState(null);return;}
    const read=()=>{
      if(blocked.current)return;
      let raw:string|null=null;
      try{raw=localStorage.getItem(SHELF_PIN_KEY);}catch{}
      setState({owner,pins:parseShelfPins(raw,owner)});
    };
    const clear=()=>{blocked.current=true;setState(null);};
    const storage=(e:StorageEvent)=>{
      if(e.key==='reader.offlineGeneration'||e.key===null)clear();
      else if(e.key===SHELF_PIN_KEY)read();
    };
    read();
    window.addEventListener('storage',storage);
    window.addEventListener(changed,read);
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    return()=>{window.removeEventListener('storage',storage);window.removeEventListener(changed,read);window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);};
  },[owner]);
  return {
    owner:owner&&!blocked.current?owner:'',
    pins:current?.pins??[],
    ready:!!current,
    toggle:(id:SmartShelf)=>{
      if(!owner||!current||blocked.current)return;
      // Reread to respect another tab's last change before toggling this one.
      let pins=current.pins;
      try{
        pins=parseShelfPins(localStorage.getItem(SHELF_PIN_KEY),owner);
        pins=toggleShelfPin(pins,id);
        localStorage.setItem(SHELF_PIN_KEY,JSON.stringify({owner,pins}));
        window.dispatchEvent(new Event(changed));
      }catch{pins=toggleShelfPin(current.pins,id);}
      setState({owner,pins});
    },
  };
}
