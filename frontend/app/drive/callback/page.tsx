'use client';

import { useEffect, useState } from 'react';

/**
 * Where Google sends the Drive sign-in popup back to. It passes the one-time code to the page that opened it (same site
 * only), which hands it to the server, and closes. The code is useless without the server's client secret.
 */
export default function DriveCallback() {
  const [message, setMessage] = useState('Connecting Google Drive…');
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const reply = { type: 'drive-login', code: q.get('code'), error: q.get('error'), state: q.get('state') };
    window.history.replaceState(null, '', window.location.pathname); // the code leaves the address bar and history
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage(reply, window.location.origin);
      // Let the opener consume the message and close this popup; a close/message race could lose a valid code.
      setMessage('Google Drive sign-in finished. You can close this window if it stays open.');
    } else setMessage('Google Drive sign-in finished. You can close this window and tap Connect again.');
  }, []);
  return <p style={{ padding: '2rem', textAlign: 'center' }}>{message}</p>;
}
