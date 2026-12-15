'use client';

import { useEffect, useState } from 'react';
import { getEdgeConfig } from '@/lib/edgeConfig';

const CONFIG_REFRESH_MS = 60_000;

/**
 * While the app is open, periodically asks the server to pull finished
 * replays from Ballchasing. Enabled flag and interval come from Settings
 * and are re-read every minute so changes apply without a reload.
 */
export function BackgroundPolling(): null {
    const [isPolling, setIsPolling] = useState<boolean>(true);
    const [pollingInterval, setPollingInterval] = useState<number>(30);

    useEffect(() => {
        const load = async () => {
            const [enabled, interval] = await Promise.all([
                getEdgeConfig<boolean>('polling_enabled'),
                getEdgeConfig<number>('polling_interval')
            ]);
            setIsPolling(enabled?.value ?? true);
            setPollingInterval(Math.max(5, interval?.value ?? 30));
        };
        void load();
        const timer = setInterval(load, CONFIG_REFRESH_MS);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!isPolling) return;
        const timer = setInterval(() => {
            if (document.visibilityState !== 'visible') return;
            fetch('/api/cron/poll-replays').catch(() => {});
        }, pollingInterval * 1000);
        return () => clearInterval(timer);
    }, [isPolling, pollingInterval]);

    return null;
}
