'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { sendPendingProgress } from '@/lib/api';
import { clearPrivateOfflineData } from '@/lib/offline-storage';
import { clearDriveToken } from '@/lib/google';

/** Registers the service worker (production only), sends reading progress saved while offline, clears private data on sign-out. */
export default function OfflineSupport({ children }: { children: ReactNode }) {
  const [cleared, setCleared] = useState(false);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {}); // fails harmlessly on signed-out public pages
    }
    const send = () => {
      void sendPendingProgress().catch(() => {});
    };
    const purge = (event: MessageEvent) => {
      if (event.data?.type !== 'private-cleared') return;
      clearDriveToken();
      void clearPrivateOfflineData(false);
      // An already-open tab must not keep displaying another session's article or book after sign-out.
      if (!['/about', '/privacy', '/terms', '/drive/callback'].includes(location.pathname)) setCleared(true);
    };
    navigator.serviceWorker?.addEventListener('message', purge);
    send();
    window.addEventListener('online', send);
    return () => { window.removeEventListener('online', send); navigator.serviceWorker?.removeEventListener('message', purge); };
  }, []);
  // Unmount private readers first. Their final progress-cleanup handlers may write local state, so clear again after
  // the unmount has committed instead of leaving hidden, still-running reader pages in the background.
  useEffect(() => { if (cleared) void clearPrivateOfflineData(false); }, [cleared]);
  return cleared ? <div className="readerSessionCleared" role="alert">
    <strong>Private reading session ended.</strong> <button onClick={() => location.reload()}>Reload to sign in</button>
  </div> : children;
}
