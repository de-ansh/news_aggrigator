'use client';
import Link from 'next/link';
import {useResumeArticles} from '@/lib/useResumeArticles';
import styles from './ContinueArticle.module.css';

/** A real in-progress article, not a decorative placeholder. */
export default function ContinueArticle(){
  const [item]=useResumeArticles();
  if(!item)return null;
  const percent=Math.round(item.fraction*100);
  return <section className={styles.card} aria-label="Continue reading">
    <div className={styles.details}>
      <p className={styles.kicker}>Continue reading</p>
      <Link className={styles.title} href={`/article/${item.id}`} onClick={e=>{if(!navigator.onLine){e.preventDefault();window.location.assign(e.currentTarget.href);}}}>{item.title}</Link>
      <div className={styles.meta}><span>{item.source}</span><span>{percent}% read{item.local?' · On this device':''}</span></div>
      <div className={styles.progress} role="progressbar" aria-label="Article progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div style={{width:`${percent}%`}}/></div>
    </div>
    <Link className={styles.resume} href={`/article/${item.id}`} onClick={e=>{if(!navigator.onLine){e.preventDefault();window.location.assign(e.currentTarget.href);}}}>Resume <span aria-hidden="true">→</span></Link>
  </section>;
}
