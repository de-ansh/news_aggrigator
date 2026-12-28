'use client';
import { useEffect, useState } from 'react';
import { articleDownloaded, dropOffline, keepOffline } from '@/lib/saved-articles';

/** An article's download is distinct from the cross-device star. */
export default function OfflineArticleButton({ id }: { id: number }) {
  const [held, setHeld] = useState<boolean | null>(null);
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    articleDownloaded(id).then((saved) => { if (live) setHeld(saved); }).catch(() => { if (live) setHeld(false); });
    return () => { live = false; };
  }, [id]);
  const toggle = async () => {
    setWorking(true);
    setNotice('');
    try {
      if (held) await dropOffline(id); else await keepOffline(id);
      setHeld(!held);
      setNotice(held ? 'Removed this device’s offline copy; your reading list is unchanged.' : 'Article text downloaded for offline reading; remote images may require internet.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Could not change the offline copy.'); }
    finally { setWorking(false); }
  };
  return <>
    <button onClick={toggle} disabled={held === null || working}>{working ? 'Working…' : held ? 'Remove download' : 'Download offline'}</button>
    {notice && <small role="status">{notice}</small>}
  </>;
}
