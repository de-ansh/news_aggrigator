'use client';

import { useEpisodePlayer } from './EpisodePlayer';
import { EpisodeTranscript } from './EpisodeTranscript';
import {ReaderGlyph} from './ReaderGlyph';
import { playableEpisode, visibleMedia } from '@/lib/article-media';
import styles from './EpisodeLinks.module.css';

export function EpisodeLinks({ links, title, articleId }: {links: unknown; title: string; articleId:number}) {
  const player=useEpisodePlayer();
  const media = visibleMedia(links);
  if (!media.length) return null;
  return <section className={styles.section} aria-label="Podcast and episode links">
    <div className={styles.heading}>
      <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14a2 2 0 0 1 2-2h2v7H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v7h2a2 2 0 0 0 2-2z"/></svg>
      <div><h2>Listen to the episode</h2><p>Play audio while you read. Audio streams from the publisher only when you press Play.</p></div>
    </div>
    <ul className={styles.list}>{media.map(item=>{const canPlay=typeof window!=='undefined'&&playableEpisode(item,location.origin);const playing=player?.track?.url===item.url&&(player.status==='playing'||player.status==='loading');return <li key={item.url} className={styles.item}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={styles.link}>
        <span className={styles.description}><strong>{item.label}</strong><span>{item.host} · {item.kind==='audio'?'Audio':item.kind==='video'?'Video':'Podcast'}</span></span>
        <span className={styles.open}>{item.kind==='audio'?'Open audio':'Open episode'} <span aria-hidden="true">↗</span></span>
      </a>
      {canPlay&&player&&<button type="button" className={styles.play} aria-label={playing?'Pause episode':'Play episode in background'} onClick={()=>playing?player.pause():player.start(item,title)}><ReaderGlyph name={playing?'pause':'play'}/><span>{playing?'Pause':'Play'}</span></button>}
    </li>})}</ul>
    {media.filter(item=>typeof window!=='undefined'&&playableEpisode(item,location.origin)).map(item=><EpisodeTranscript key={articleId+":"+item.url} articleId={articleId} media={item} title={title}/>)}
  </section>;
}
