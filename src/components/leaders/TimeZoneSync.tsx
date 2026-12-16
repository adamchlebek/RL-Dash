'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { viewerTimeZone } from '@/lib/format';

/**
 * The server can't know the viewer's timezone, so once on load we add `?tz=`
 * to the URL (replacing history, no scroll) and the server re-renders days
 * in local time.
 */
export function TimeZoneSync({ current, search }: { current: string | null; search: string }): null {
    const router = useRouter();
    const path = usePathname();
    useEffect(() => {
        const tz = viewerTimeZone();
        if (current || !tz || tz === 'UTC') return;
        const q = new URLSearchParams(search);
        q.set('tz', tz);
        // Keep the #section so redirected / deep links still land in the right place.
        router.replace(`${path}?${q.toString()}${window.location.hash}`, { scroll: false });
    }, [current, search, path, router]);
    return null;
}
