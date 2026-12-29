import { visibleMedia } from '@/lib/article-media';
import styles from './EpisodeLinks.module.css';

export function EpisodeLinks({ links }: {links: unknown}) {
  const media = visibleMedia(links);
  if (!media.length) return null;
  return <section className={styles.section} aria-label="Podcast and episode links">
    <div className={styles.heading}>
      <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 14v-2a9 9 0 0 1 18 0v2M3 14a2 2 0 0 1 2-2h2v7H5a2 2 0 0 1-2-2zm18 0a2 2 0 0 0-2-2h-2v7h2a2 2 0 0 0 2-2z"/></svg>
      <div><h2>Listen to the episode</h2><p>Publisher links. Nothing loads until you open one.</p></div>
    </div>
    <ul className={styles.list}>{media.map(item=><li key={item.url}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={styles.link}>
        <span className={styles.description}><strong>{item.label}</strong><span>{item.host} · {item.kind==='audio'?'Audio':item.kind==='video'?'Video':'Podcast'}</span></span>
        <span className={styles.open}>{item.kind==='audio'?'Open audio':'Open episode'} <span aria-hidden="true">↗</span></span>
      </a>
    </li>)}</ul>
  </section>;
}
