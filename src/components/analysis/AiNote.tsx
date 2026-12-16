'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { NoteState } from '@/lib/analysis/ai/notes';
import { Prose } from './Prose';
import { cn } from '@/lib/utils';

/**
 * A Claude-written note. Cached text renders straight away; if it's missing or
 * the data has changed since, it's (re)generated in the background and swapped
 * in. The page never waits on the model.
 */
export function AiNote({ initial, enabled, className }: { initial: NoteState; enabled: boolean; className?: string }): React.ReactElement {
    const [note, setNote] = useState(initial);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const started = useRef<string | null>(null);
    const id = `${initial.kind}:${initial.key}`;

    useEffect(() => {
        setNote(initial);
        setError(null);
    }, [initial]);

    useEffect(() => {
        if (!enabled || !note.stale || started.current === id) return;
        started.current = id;
        const ctrl = new AbortController();
        setLoading(true);
        fetch('/api/analysis/note', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind: initial.kind, key: initial.key }),
            signal: ctrl.signal
        })
            .then(async (r) => {
                const body = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(body.error ?? 'Claude could not write this right now.');
                setNote(body as NoteState);
            })
            .catch((e: Error) => {
                if (e.name !== 'AbortError') setError(e.message);
            })
            .finally(() => {
                setLoading(false);
            });
        return () => {
            ctrl.abort();
            started.current = null;
        };
    }, [enabled, note.stale, id, initial.kind, initial.key]);

    return (
        <div className={cn('flex min-w-0 flex-col gap-3', className)}>
            {note.content ? (
                <Prose text={note.content} className={cn('text-fg-2 text-[14px] leading-relaxed transition-opacity', loading && 'opacity-60')} />
            ) : loading ? (
                <Skeleton />
            ) : null}
            <div className="text-fg-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                {loading && (
                    <span className="inline-flex items-center gap-1.5">
                        <RefreshCw className="h-3 w-3 animate-spin" />
                        {note.content ? 'Updating with the latest games…' : 'Claude is writing…'}
                    </span>
                )}
                {!loading && error && <span className="text-fg-3">{note.content ? `Showing an older version. ${error}` : error}</span>}
                {!loading && !error && !enabled && !note.content && <span>Claude isn&apos;t connected on this deployment, so there&apos;s no write-up yet.</span>}
                {!loading && !error && !enabled && note.content && note.stale && <span>Written before the latest games.</span>}
            </div>
        </div>
    );
}

function Skeleton(): React.ReactElement {
    return (
        <div className="flex flex-col gap-2" aria-hidden>
            {[100, 94, 97, 60].map((w, i) => (
                <div key={i} className="bg-ink-3 h-3.5 animate-pulse rounded" style={{ width: `${w}%` }} />
            ))}
        </div>
    );
}
