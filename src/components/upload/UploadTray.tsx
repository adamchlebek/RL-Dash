'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
    AlertTriangle,
    Check,
    ChevronDown,
    Copy,
    ExternalLink,
    Loader2,
    RotateCcw,
    SkipForward,
    UploadCloud,
    X
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtBytes } from '@/lib/format';
import { useUploads, type UploadItem } from './UploadProvider';

export function UploadStatusIcon({ status }: { status: UploadItem['status'] }): React.ReactElement {
    const base = 'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg [&>svg]:h-3.5 [&>svg]:w-3.5';
    switch (status) {
        case 'queued':
            return (
                <span className={cn(base, 'bg-surface-2 text-subtle')}>
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                </span>
            );
        case 'uploading':
            return (
                <span className={cn(base, 'bg-accent-soft text-accent')}>
                    <Loader2 className="animate-spin" />
                </span>
            );
        case 'success':
            return (
                <span className={cn(base, 'bg-win-soft text-win')}>
                    <Check />
                </span>
            );
        case 'duplicate':
            return (
                <span className={cn(base, 'bg-blue-team-soft text-blue-team')}>
                    <Copy />
                </span>
            );
        case 'skipped':
            return (
                <span className={cn(base, 'bg-gold-soft text-gold')}>
                    <SkipForward />
                </span>
            );
        case 'error':
            return (
                <span className={cn(base, 'bg-loss-soft text-loss')}>
                    <AlertTriangle />
                </span>
            );
    }
}

function statusText(item: UploadItem): React.ReactNode {
    switch (item.status) {
        case 'queued':
            return item.retryAt ? <RetryCountdown item={item} /> : 'Waiting…';
        case 'uploading':
            return item.progress >= 100 ? 'Sending to Ballchasing…' : `Uploading ${Math.round(item.progress)}%`;
        case 'success':
            return <span className="text-win">Uploaded, processing</span>;
        case 'duplicate':
            return <span className="text-blue-team">Already uploaded</span>;
        case 'skipped':
            return <span className="text-gold">{item.error ?? 'Skipped'}</span>;
        case 'error':
            return <span className="text-loss">{item.error ?? 'Failed'}</span>;
    }
}

function RetryCountdown({ item }: { item: UploadItem }): React.ReactElement {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, []);
    const secs = Math.max(0, Math.ceil(((item.retryAt ?? 0) - now) / 1000));
    return (
        <span className="text-gold">
            {item.error ?? 'Retrying'} · {secs > 0 ? `retrying in ${secs}s` : 'retrying…'}
        </span>
    );
}

export function UploadRow({ item, compact }: { item: UploadItem; compact?: boolean }): React.ReactElement {
    const { retry, cancel } = useUploads();
    return (
        <div className={cn('group relative flex items-center gap-3', compact ? 'px-4 py-2.5' : 'px-5 py-3')}>
            <UploadStatusIcon status={item.status} />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                    <p className="text-foreground truncate text-sm font-medium" title={item.file.name}>
                        {item.file.name}
                    </p>
                    <span className="text-subtle tabular shrink-0 text-xs">{fmtBytes(item.file.size)}</span>
                </div>
                <p className="text-muted truncate text-xs">{statusText(item)}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
                {item.status === 'error' && (
                    <button
                        onClick={() => retry(item.id)}
                        className="text-muted hover:text-foreground hover:bg-surface-2 cursor-pointer rounded-md p-1.5"
                        title="Retry"
                    >
                        <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                )}
                {(item.status === 'success' || item.status === 'duplicate') && item.storageUrl && (
                    <a
                        href={item.storageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted hover:text-foreground hover:bg-surface-2 rounded-md p-1.5"
                        title="Open stored file"
                    >
                        <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                )}
                {(item.status === 'queued' || item.status === 'uploading') && (
                    <button
                        onClick={() => cancel(item.id)}
                        className="text-muted hover:text-loss hover:bg-surface-2 cursor-pointer rounded-md p-1.5"
                        title="Cancel"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </div>
            {item.status === 'uploading' && (
                <div className="bg-surface-3 absolute right-0 bottom-0 left-0 h-0.5 overflow-hidden">
                    <div
                        className="bg-accent h-full transition-[width] duration-300"
                        style={{ width: `${item.progress}%` }}
                    />
                </div>
            )}
        </div>
    );
}

/** Floating bottom-right panel that follows you across pages. */
export function UploadTray(): React.ReactElement | null {
    const { items, counts, isBusy, trayOpen, setTrayOpen, clearFinished, retryFailed } = useUploads();

    if (items.length === 0) return null;

    const overall =
        counts.total === 0
            ? 0
            : (items.reduce(
                  (sum, i) => sum + (i.status === 'uploading' ? i.progress : i.status === 'queued' ? 0 : 100),
                  0
              ) /
                  (counts.total * 100)) *
              100;

    const title = isBusy
        ? `Uploading ${counts.done + counts.uploading} of ${counts.total}`
        : counts.error
          ? `${counts.error} upload${counts.error === 1 ? '' : 's'} failed`
          : 'Uploads complete';

    return (
        <div className="animate-slide-up fixed right-4 bottom-4 z-50 w-[min(26rem,calc(100vw-2rem))]">
            <div className="border-border bg-surface/95 overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-xl">
                <button
                    onClick={() => setTrayOpen(!trayOpen)}
                    className="hover:bg-surface-2/60 flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
                >
                    <div
                        className={cn(
                            'flex h-8 w-8 items-center justify-center rounded-lg',
                            isBusy
                                ? 'bg-accent-soft text-accent'
                                : counts.error
                                  ? 'bg-loss-soft text-loss'
                                  : 'bg-win-soft text-win'
                        )}
                    >
                        {isBusy ? (
                            <UploadCloud className="h-4 w-4" />
                        ) : counts.error ? (
                            <AlertTriangle className="h-4 w-4" />
                        ) : (
                            <Check className="h-4 w-4" />
                        )}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-foreground text-sm font-semibold">{title}</p>
                        <p className="text-muted tabular text-xs">
                            {[
                                counts.success && `${counts.success} new`,
                                counts.duplicate && `${counts.duplicate} known`,
                                counts.skipped && `${counts.skipped} skipped`,
                                counts.error && `${counts.error} failed`,
                                counts.queued && `${counts.queued} queued`
                            ]
                                .filter(Boolean)
                                .join(' · ') || 'Starting…'}
                        </p>
                    </div>
                    <ChevronDown
                        className={cn('text-muted h-4 w-4 transition-transform', !trayOpen && 'rotate-180')}
                    />
                </button>

                {isBusy && (
                    <div className="bg-surface-3 h-0.5">
                        <div className="bg-accent h-full transition-[width] duration-500" style={{ width: `${overall}%` }} />
                    </div>
                )}

                {trayOpen && (
                    <>
                        <div className="divide-border border-border scrollbar-thin max-h-80 divide-y overflow-y-auto border-t">
                            {items.map((item) => (
                                <UploadRow key={item.id} item={item} compact />
                            ))}
                        </div>
                        <div className="border-border flex items-center justify-between gap-2 border-t px-4 py-2.5">
                            <Link href="/replays" className="text-muted hover:text-foreground text-xs font-medium">
                                View all replays →
                            </Link>
                            <div className="flex items-center gap-1">
                                {counts.error > 0 && (
                                    <button
                                        onClick={retryFailed}
                                        className="text-foreground hover:bg-surface-2 cursor-pointer rounded-md px-2 py-1 text-xs font-medium"
                                    >
                                        Retry failed
                                    </button>
                                )}
                                {counts.done > 0 && (
                                    <button
                                        onClick={clearFinished}
                                        className="text-muted hover:text-foreground hover:bg-surface-2 cursor-pointer rounded-md px-2 py-1 text-xs font-medium"
                                    >
                                        Clear finished
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
