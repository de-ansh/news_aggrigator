'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import SaveLink from '@/components/SaveLink';
import { sharedLink } from '@/lib/shared-link';
import SaveBookmarklet from '@/components/SaveBookmarklet';

// Where the phone's Share menu and the browser bookmark send links (share_target in app/manifest.ts).
function Shared() {
  const q = useSearchParams();
  const url = sharedLink({ url: q.get('url'), text: q.get('text'), title: q.get('title') });
  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: '2rem 1.25rem' }}>
      <h1 style={{ margin: '0 0 1rem' }}>Save a link</h1>
      {url ? <SaveLink shared={{ url, title: q.get('title') ?? '' }} /> : q.has('url') || q.has('text')
        ? <p>That share didn&rsquo;t include a web address.</p>
        : <><SaveLink /><SaveBookmarklet /></>}
    </main>
  );
}

export default function SavePage() {
  return (
    <Suspense>
      <Shared />
    </Suspense>
  );
}
