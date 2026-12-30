'use client';
import type {VisitStatus} from '@/lib/useVaultVisit';
import styles from './VaultVisitBanner.module.css';
const labels:Record<VisitStatus,string>={
  loading:'Finding your saved passage…',
  found:'Revisiting a saved passage',
  missing:'This saved passage is no longer available.',
  changed:'The source has changed; the exact passage could not be confirmed.',
  error:'Could not load the saved passage.'
};
export default function VaultVisitBanner({status,retry}:{status:VisitStatus;retry:()=>void}){
  return <aside className={styles.banner} aria-label="Saved passage visit">
    <div><strong role="status">{labels[status]}</strong><span>Your reading position stays unchanged.</span></div>
    <div className={styles.actions}>
      {status==='error'&&<button type="button" onClick={retry}>Retry</button>}
      <a href="/vault">Back to Vault</a>
      <button type="button" onClick={()=>{history.replaceState(history.state,'',location.pathname+location.search);location.reload();}}>Resume reading</button>
    </div>
  </aside>;
}
