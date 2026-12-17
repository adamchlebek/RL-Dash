'use client';

import { useEffect, useState } from 'react';
import { viewerTimeZone } from '@/lib/format';

/**
 * The lower part of a long page, fetched right after hydration from a server
 * action (`load`, bound to the page's arguments) that renders it on the server.
 * It arrives as RSC only, with no HTML copy, so the first response stays small.
 * A #link into one of its sections (`ids`) scrolls there once it has arrived.
 */
export function LazyRest({
    load,
    ids,
    cacheKey,
    label = 'the rest of the page',
    holdForTimeZone = false
}: {
    load: () => Promise<React.ReactNode>;
    /** Section ids inside the lazy part (placeholders keep the first few so #links have a target). */
    ids: string[];
    /** Changes when the content should be fetched again (e.g. mode or player). */
    cacheKey: string;
    label?: string;
    /**
     * The URL has no ?tz= yet: TimeZoneSync is about to add it and the page re-renders,
     * so don't fetch content for the wrong timezone first (unless the viewer is on UTC).
     */
    holdForTimeZone?: boolean;
}): React.ReactElement {
    const [content, setContent] = useState<{ key: string; node: React.ReactNode } | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (holdForTimeZone) {
            const tz = viewerTimeZone();
            if (tz && tz !== 'UTC') return;
        }
        let live = true;
        setFailed(false);
        load()
            .then((node) => live && setContent({ key: cacheKey, node }))
            .catch(() => live && setFailed(true));
        return () => {
            live = false;
        };
        // `load` is a new bound action on every render; cacheKey says when it really changed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cacheKey, attempt, holdForTimeZone]);

    const ready = content?.key === cacheKey;
    useEffect(() => {
        if (!ready) return;
        const id = decodeURIComponent(location.hash.slice(1));
        if (id && ids.some((x) => id === x || id.startsWith(`${x}-`))) document.getElementById(id)?.scrollIntoView();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready]);

    if (ready) return <>{content.node}</>;
    if (failed)
        return (
            <div className="panel text-fg-3 flex items-center justify-center gap-3 px-6 py-10 text-[13px]">
                Couldn’t load {label}.
                <button type="button" onClick={() => setAttempt((a) => a + 1)} className="text-signal hover:text-fg">
                    Try again
                </button>
            </div>
        );
    return (
        <div aria-busy="true" aria-label={`Loading ${label}`} className="flex flex-col gap-12">
            {ids.slice(0, 3).map((id) => (
                <section key={id} id={id} className="scroll-mt-28">
                    <div className="bg-ink-2 mb-4 h-6 w-48 animate-pulse rounded" />
                    <div className="panel h-72 animate-pulse" />
                </section>
            ))}
        </div>
    );
}
