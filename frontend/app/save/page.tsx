'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import SaveLink from '@/components/SaveLink';
import { sharedLink } from '@/lib/shared-link';

// Where the phone's Share menu sends links (share_target in app/manifest.ts).
function Shared() {
  const q = useSearchParams();
  const url = sharedLink({ url: q.get('url'), text: q.get('text'), title: q.get('title') });
  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: '2rem 1.25rem' }}>
      <p><Link href="/">← Clean Reader</Link></p>
      <h1 style={{ fontSize: '1.4rem', margin: '1rem 0' }}>Save a link</h1>
      {url ? <SaveLink shared={{ url, title: q.get('title') ?? '' }} /> : <p>That share didn&rsquo;t include a web address.</p>}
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
