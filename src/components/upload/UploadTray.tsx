'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';
import { fmtBytes } from '@/lib/format';
import { useUploads, type UploadItem } from './UploadProvider';

const TONE: Record<UploadItem['status'], string> = {
    queued: 'text-fg-3',
    uploading: 'text-signal',
    success: 'text-[#34d399]',
    duplicate: 'text-blue',
    skipped: 'text-fg-3',
    error: 'text-loss'
};

const DOT: Record<UploadItem['status'], string> = {
    queued: 'bg-fg-4',
    uploading: 'bg-signal animate-pulse',
    success: 'bg-[#34d399]',
    duplicate: 'bg-blue',
    skipped: 'bg-fg-4',
    error: 'bg-loss'
};

function statusText(item: UploadItem): React.ReactNode {
    switch (item.status) {
        case 'queued':
            return item.retryAt ? <RetryCountdown item={item} /> : (item.error ?? 'Waiting');
        case 'uploading':
            return item.progress >= 100
                ? 'Analyzing frames…'
                : `Sending ${Math.round(item.progress)}%`;
        case 'success':
            return 'Analyzed';
        case 'duplicate':
            return 'Already on file';
        case 'skipped':
            return item.error ?? 'Skipped';
        case 'error':
            return item.error ?? 'Failed';
    }
}

function RetryCountdown({ item }: { item: UploadItem }): React.ReactElement {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(t);
    }, []);
    const s = Math.max(0, Math.ceil(((item.retryAt ?? now) - now) / 1000));
    return (
        <span>
            {item.error ?? 'Retrying'} · again in {s}s
        </span>
    );
}

export function UploadRow({ item }: { item: UploadItem }): React.ReactElement {
    const { retry, cancel } = useUploads();
    const name = item.file.name.replace(/\.replay$/i, '');
    return (
        <div className="group border-line relative grid grid-cols-[2rem_1fr_auto] items-center gap-2 border-t px-3 py-2 first:border-t-0">
            <span className={cn('mx-auto h-2 w-2 rounded-full', DOT[item.status])} />
            <div className="min-w-0">
                <div className="text-fg-2 truncate text-[13px]" title={item.file.name}>
                    {item.gameId ? (
                        <Link href={`/games/${item.gameId}`} className="hover:text-signal">
                            {name}
                        </Link>
                    ) : (
                        name
                    )}
                </div>
                <div className={cn('truncate text-[11.5px]', TONE[item.status])}>
                    {statusText(item)}{' '}
                    <span className="text-fg-4">· {fmtBytes(item.file.size)}</span>
                </div>
            </div>
            {item.status === 'error' ? (
                <button onClick={() => retry(item.id)} className="label hover:!text-fg">
                    Retry
                </button>
            ) : item.status === 'queued' || item.status === 'uploading' ? (
                <button
                    onClick={() => cancel(item.id)}
                    className="label hover:!text-loss opacity-0 group-hover:opacity-100"
                >
                    Cancel
                </button>
            ) : null}
            {item.status === 'uploading' && (
                <span
                    className="bg-signal absolute bottom-0 left-0 h-px transition-[width]"
                    style={{ width: `${Math.min(item.progress, 100)}%` }}
                />
            )}
        </div>
    );
}

/** Non-private / pre-MIN_YEAR replays collapse into one line instead of filling the list. */
export function SkippedSummary({ items }: { items: UploadItem[] }): React.ReactElement | null {
    const skipped = items.filter((i) => i.status === 'skipped');
    if (skipped.length === 0) return null;
    const reasons = new Map<string, number>();
    for (const i of skipped) {
        const r = i.error ?? 'Skipped';
        reasons.set(r, (reasons.get(r) ?? 0) + 1);
    }
    return (
        <div className="border-line text-fg-3 border-t px-3 py-2.5 text-[12.5px] first:border-t-0">
            <span className="text-fg-2 font-medium">{skipped.length} skipped</span> ·{' '}
            {[...reasons.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([r, n]) => `${n} ${r.charAt(0).toLowerCase()}${r.slice(1)}`)
                .join(' · ')}
        </div>
    );
}

export function KeyForm({ className }: { className?: string }): React.ReactElement {
    const { setUploadKey } = useUploads();
    const [value, setValue] = useState('');
    return (
        <form
            className={cn('flex gap-2', className)}
            onSubmit={(e) => {
                e.preventDefault();
                if (value.trim()) setUploadKey(value.trim());
            }}
        >
            <input
                type="password"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="Upload password"
                autoComplete="current-password"
                className="border-line-2 bg-ink-0 text-fg placeholder:text-fg-4 focus:border-signal h-9 min-w-0 flex-1 rounded-lg border px-3 text-[13px] outline-none"
            />
            <button
                type="submit"
                className="bg-signal h-9 rounded-lg px-4 text-[13px] font-semibold text-white hover:brightness-110"
            >
                Unlock
            </button>
        </form>
    );
}

export function UploadTray(): React.ReactElement | null {
    const { items, counts, trayOpen, setTrayOpen, clearFinished, retryFailed, uploadKey } =
        useUploads();
    if (items.length === 0) return null;
    const needsKey = !uploadKey && counts.queued > 0;

    return (
        <div className="fixed right-4 bottom-4 z-50 w-[min(380px,calc(100vw-2rem))]">
            <div className="panel overflow-hidden !rounded-2xl shadow-[0_24px_60px_rgb(0_0_0/0.6)]">
                <button
                    onClick={() => setTrayOpen(!trayOpen)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
                >
                    <span
                        className={cn(
                            'h-2 w-2 rounded-full',
                            counts.active ? 'bg-signal animate-pulse' : 'bg-fg-4'
                        )}
                    />
                    <span className="text-fg-2 flex-1 text-[13px] font-medium">
                        {needsKey
                            ? 'Waiting for password'
                            : counts.active
                              ? `Analyzing · ${counts.done}/${counts.total}`
                              : `Done · ${counts.success} new · ${counts.duplicate} known · ${counts.skipped} skipped`}
                    </span>
                    <span className="label">{trayOpen ? 'Hide' : 'Show'}</span>
                </button>
                <div className="bg-line h-px">
                    <div
                        className="bg-signal h-px transition-[width] duration-500"
                        style={{ width: `${(counts.done / Math.max(1, counts.total)) * 100}%` }}
                    />
                </div>
                <AnimatePresence initial={false}>
                    {trayOpen && (
                        <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: 'auto' }}
                            exit={{ height: 0 }}
                            className="overflow-hidden"
                        >
                            {needsKey && (
                                <div className="border-line border-b p-3">
                                    <p className="text-fg-2 mb-2 text-[12.5px]">
                                        Uploads are locked. Enter the password to start.
                                    </p>
                                    <KeyForm />
                                </div>
                            )}
                            <div className="max-h-[50vh] overflow-y-auto">
                                {items
                                    .filter((it) => it.status !== 'skipped')
                                    .map((it) => (
                                        <UploadRow key={it.id} item={it} />
                                    ))}
                                <SkippedSummary items={items} />
                            </div>
                            {counts.done > 0 && (
                                <div className="border-line flex gap-4 border-t px-3 py-2">
                                    <button
                                        onClick={clearFinished}
                                        className="label hover:!text-fg"
                                    >
                                        Clear finished
                                    </button>
                                    {counts.error > 0 && (
                                        <button
                                            onClick={retryFailed}
                                            className="label hover:!text-fg"
                                        >
                                            Retry failed
                                        </button>
                                    )}
                                </div>
                            )}
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}
