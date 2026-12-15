'use client';

import { useEffect, useRef } from 'react';
import { refreshAll, useApi } from '@/lib/api';

/**
 * Keeps every view fresh without a realtime service. Watches the number
 * of replays still processing (fast while something is in flight, slow
 * otherwise); when it drops, a replay finished, so every SWR-backed view
 * revalidates. Shares its request with the nav's processing pill.
 */
export function RealtimeSync(): null {
    const lastCount = useRef<number | null>(null);
    const { data } = useApi<{ processingCount: number }>('/api/replays/poll', {
        refreshInterval: (latest) => ((latest?.processingCount ?? 0) > 0 ? 5000 : 30000),
        revalidateOnFocus: true
    });

    useEffect(() => {
        const n = data?.processingCount;
        if (n == null) return;
        if (lastCount.current != null && n < lastCount.current) void refreshAll();
        lastCount.current = n;
    }, [data?.processingCount]);

    return null;
}
