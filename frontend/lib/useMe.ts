'use client';

import { useEffect, useState } from 'react';
import { Me, fetchMe } from './api';

/** The signed-in user, or null while loading. Hides admin-only UI; the backend enforces it. */
export function useMe(): Me | null {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    fetchMe().then(setMe).catch(() => setMe(null));
  }, []);
  return me;
}
