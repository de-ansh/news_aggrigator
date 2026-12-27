'use client';

import { useEffect } from 'react';
import { sendPendingProgress } from '@/lib/api';

/** Registers the service worker (production only) and sends reading progress saved while offline. */
export default function OfflineSupport() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {}); // fails harmlessly on signed-out public pages
    }
    const send = () => void sendPendingProgress().catch(() => {});
    send();
    window.addEventListener('online', send);
    return () => window.removeEventListener('online', send);
  }, []);
  return null;
}
