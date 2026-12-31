'use client';
import Link from 'next/link';
import {filterStudyGroups,STUDY_ORIGIN} from '@/lib/ihatereading-study';
import {useMe} from '@/lib/useMe';
import styles from '@/app/page.module.css';

export default function StudyCollection({query=''}:{query?:string}){
  const me=useMe();
  const groups=filterStudyGroups(query);
  return <section aria-label="iHateReading study collection">
    <p role="status">{groups.reduce((count,group)=>count+group.items.length,0)} resource links · {groups.length} groups</p><p>Study resources from <a href={STUDY_ORIGIN} target="_blank" rel="noopener noreferrer">iHateReading</a>. The article archive links cover all five publisher pages. Search the indexed links below; older posts and chapter content remain at the publisher. Read here imports a public article through the existing private reader.</p>
    {groups.map(group=><details className={styles.curatedCollection} key={group.title} open={query.trim()?true:undefined}>
      <summary><span>{group.title}</span><span>{group.items.length} links</span></summary>
      <ol>{group.items.map(item=><li key={item.url}><div><small>iHateReading</small><a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a></div>{item.readHere&&me?.isAdmin&&<Link href={'/save?'+new URLSearchParams({url:item.url,title:item.title})}>Read here</Link>}</li>)}</ol>
    </details>)}
    {!groups.length&&<p>No matching study resources.</p>}
  </section>;
}
