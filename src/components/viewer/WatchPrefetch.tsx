'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { prefetchReplay } from './prefetch';

const WATCH = /^\/games\/([^/?#]+)\/watch(?:[?#]|$)/;

/** The viewer's code: the same chunks WatchClient loads, fetched once. */
let codeStarted = false;
function prefetchCode(): void {
    if (codeStarted) return;
    codeStarted = true;
    void import('./ReplayViewer').catch(() => (codeStarted = false));
    void import('@rlrml/player').catch(() => {});
}

/** Also decode and build the replay (CPU work, so only on a click/tap or a long hover). */
function warm(gameId: string): void {
    void import('./loadReplay').then((m) => m.warmReplay(gameId)).catch(() => {});
}

/**
 * Starts loading a replay the moment someone shows intent to watch it: hovering,
 * focusing or touching any link to /games/[id]/watch (they're everywhere, so this
 * listens once at the document). Fetches the viewer data, the common models and
 * the viewer's code, and the watch page itself (Link only prefetches the shell
 * of a dynamic page); by the click most of it is already here.
 */
export function WatchPrefetch(): null {
    const router = useRouter();
    useEffect(() => {
        let timer = 0;
        let warmTimer = 0;
        let pending: string | null = null;
        const intent = (e: Event, delay: number, warmAfter: number | null) => {
            const a = (e.target as Element | null)?.closest?.(
                'a[href]'
            ) as HTMLAnchorElement | null;
            if (!a || a.origin !== location.origin) return;
            const href = a.pathname + a.search;
            const id = WATCH.exec(href)?.[1];
            if (!id) return;
            window.clearTimeout(timer);
            window.clearTimeout(warmTimer);
            pending = id;
            // A short dwell on hover, so sweeping the pointer across a list doesn't fetch every row.
            timer = window.setTimeout(() => {
                if (pending !== id) return;
                prefetchReplay(id);
                prefetchCode();
                // PrefetchKind.FULL: the page's data too, not just its loading shell.
                router.prefetch(href, { kind: 'full' as never });
                if (warmAfter != null)
                    warmTimer = window.setTimeout(() => pending === id && warm(id), warmAfter);
            }, delay);
        };
        const over = (e: PointerEvent) => e.pointerType === 'mouse' && intent(e, 80, 250);
        // A touch that turns into a scroll is cancelled by touchmove before this fires.
        const down = (e: PointerEvent) => intent(e, e.pointerType === 'mouse' ? 0 : 90, 0);
        const focus = (e: Event) => intent(e, 0, null);
        const cancel = () => {
            pending = null;
            window.clearTimeout(timer);
            window.clearTimeout(warmTimer);
        };
        document.addEventListener('pointerover', over, { passive: true });
        // Moving between elements inside the same link isn't leaving it.
        const out = (e: PointerEvent) => {
            const a = (e.target as Element | null)?.closest?.('a[href]');
            if (a && e.relatedTarget instanceof Node && a.contains(e.relatedTarget)) return;
            cancel();
        };
        document.addEventListener('pointerout', out, { passive: true });
        document.addEventListener('pointerdown', down, { passive: true });
        document.addEventListener('touchmove', cancel, { passive: true });
        document.addEventListener('focusin', focus);
        return () => {
            cancel();
            document.removeEventListener('pointerover', over);
            document.removeEventListener('pointerout', out);
            document.removeEventListener('pointerdown', down);
            document.removeEventListener('touchmove', cancel);
            document.removeEventListener('focusin', focus);
        };
    }, [router]);

    // The viewer's code (three.js and the player, ~1 MB) is the slowest part of a first
    // open on a phone. Once the page has settled, fetch it if there's anything to watch.
    useEffect(() => {
        const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
        if (conn?.saveData) return;
        const timer = window.setTimeout(() => {
            if (document.querySelector('a[href*="/watch"]')) prefetchCode();
        }, 3000);
        return () => window.clearTimeout(timer);
    }, []);

    return null;
}

/** On a game's page: prefetch its replay once the page is idle. */
export function PrefetchGame({ gameId }: { gameId: string }): null {
    useEffect(() => {
        // Only where it's cheap: a mouse (not a phone on data) and no data saver.
        const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
        if (conn?.saveData || !window.matchMedia('(pointer: fine)').matches) return;
        const idle =
            window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
        const cancel = window.cancelIdleCallback ?? window.clearTimeout;
        const handle = idle(() => prefetchReplay(gameId));
        return () => cancel(handle);
    }, [gameId]);

    return null;
}
