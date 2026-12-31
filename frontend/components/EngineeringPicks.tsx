'use client';
import Link from 'next/link';
import {engineeringPicks,ENGINEERING_COLLECTION_URL} from '@/lib/engineering-picks';
import {useMe} from '@/lib/useMe';
import styles from '@/app/page.module.css';

export default function EngineeringPicks({query=''}:{query?:string}){
  const me=useMe();
  const search=query.trim().toLocaleLowerCase();
  const picks=engineeringPicks.filter(p=>!search||[p.title,p.publisher].some(v=>v.toLocaleLowerCase().includes(search)));
  return <details className={styles.curatedCollection} open={search?true:undefined}>
    <summary><span>2026 reading list</span><span>{picks.length} originals</span></summary>
    <p>All the articles from <a href={ENGINEERING_COLLECTION_URL} target="_blank" rel="noopener noreferrer">Hungry Minds’ year-end collection</a>. Feed-supported publishers update below (up to 30 recent posts per refresh); the original links are available even when a publisher has no working feed.</p>
    <ol>{picks.map(pick=><li key={pick.url}><div><small>{pick.publisher}</small><a href={pick.url} target="_blank" rel="noopener noreferrer">{pick.title}</a></div>{me?.isAdmin&&<Link href={'/save?'+new URLSearchParams({url:pick.url,title:pick.title})}>Read here</Link>}</li>)}</ol>{!picks.length&&<p>No matching originals in this collection.</p>}
  </details>
}
