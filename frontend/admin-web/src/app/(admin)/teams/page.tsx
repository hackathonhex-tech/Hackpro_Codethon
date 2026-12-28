'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function TeamsRemovedRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/participants');
  }, [router]);

  return null;
}
