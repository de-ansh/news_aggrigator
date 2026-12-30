'use client';
import styles from './Reader.module.css';

export function ArticleNarrationControls({follow,hasPosition,onFollow,onRead}:{follow:boolean;hasPosition:boolean;onFollow:(value:boolean)=>void;onRead:()=>void}){
  return <div className={styles.narrationControls} role="group" aria-label="Reading and listening">
    <button type="button" aria-pressed={follow} onClick={()=>onFollow(!follow)}>{follow?'Following audio':'Follow audio'}</button>
    <button type="button" disabled={!hasPosition} onClick={onRead}>Read from here</button>
  </div>;
}
