'use client';

import { useEffect } from 'react';
import { fetchStarredArticles, sendPendingProgress } from '@/lib/api';
import { syncSaved } from '@/lib/saved-articles';

/** Registers the service worker (production only), sends reading progress saved while offline, keeps saved articles. */
export default function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {}); // fails harmlessly on signed-out public pages
    }
    const send = () => {
      void sendPendingProgress().catch(() => {});
      // Articles saved on any device are kept on this one for reading offline.
      if (navigator.onLine) void fetchStarredArticles().then((a) => syncSaved(a.map((x) => x.id))).catch(() => {});
    };
    send();
    window.addEventListener('online', send);
    return () => window.removeEventListener('online', send);
  }, []);
  return null;
}
