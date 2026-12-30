'use client';
import Link from 'next/link';
import {SMART_SHELVES,shelfPath} from '@/lib/smart-shelves';
import {useSmartShelfPins} from '@/lib/useSmartShelfPins';
import styles from './PinnedSmartShelves.module.css';

export default function PinnedSmartShelves(){
  const {pins,ready}=useSmartShelfPins();
  return <section className={styles.section} aria-labelledby="pinned-shelves-title">
    <header><h2 id="pinned-shelves-title">Smart shelves</h2><Link href="/reading/shelves">All views →</Link></header>
    {ready&&pins.length>0?<ul>{pins.map(id=>{
      const shelf=SMART_SHELVES.find(s=>s.id===id)!;
      return <li key={id}><Link href={shelfPath(id)}><span><strong>{shelf.label}</strong><span className={styles.rule}>{shelf.rule}</span></span><span aria-hidden="true">→</span></Link></li>;
    })}</ul>:<p>{ready?'Pin your favorite views to keep them close.':'Choose a smart view to browse your reading.'}</p>}
  </section>;
}
