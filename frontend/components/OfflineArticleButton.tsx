'use client';
import { useEffect, useState } from 'react';
import { DOWNLOAD_CHANGE,DOWNLOAD_SHELF } from '@/lib/offline-article-catalog';
import { articleDownloaded, dropOffline, keepOffline } from '@/lib/saved-articles';

/** An article's download is distinct from the cross-device star. */
export default function OfflineArticleButton({ id }: { id: number }) {
  const [held, setHeld] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    const refresh=()=>articleDownloaded(id).then((saved) => { if (live) setHeld(saved); }).catch(() => { if (live) setHeld(false); });
    refresh();window.addEventListener(DOWNLOAD_CHANGE,refresh);window.addEventListener('focus',refresh);
    return () => { live = false;window.removeEventListener(DOWNLOAD_CHANGE,refresh);window.removeEventListener('focus',refresh); };
  }, [id]);
  const toggle = async () => {
    setWorking(true);
    setNotice('');
    try {
      const ready=held?(await dropOffline(id),true):await keepOffline(id);
      setHeld(!held);
      setNotice(held ? 'Removed this device’s offline copy; your reading list is unchanged.' : ready?'Article text downloaded. Find it in Downloads; remote images may require internet.':'Article downloaded. Open Downloads once while online to prepare the shelf.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not change the offline copy.'); }
    finally { setWorking(false); }
  };
  return <>
    <button onClick={toggle} disabled={held === null || working}>{working ? 'Working…' : held ? 'Remove download' : 'Download offline'}</button>
    {held&&<a href={DOWNLOAD_SHELF}>Open downloads</a>}
    {notice && <small role="status">{notice}</small>}
  </>;
}
