'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { RefreshCw } from 'lucide-react';
import { useUploads } from './UploadProvider';
import { refreshAll } from '@/lib/api';
import { plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { JobView } from '@/lib/jobs/reparse';

const POLL_MS = 2000;

/**
 * "Reparse all replays": starts the background re-parse job
 * (src/lib/jobs/reparse.ts) and follows it. The job runs on the server, so the
 * tab can be closed; reopening the page picks the progress up again.
 */
export function ReparseJob({ className, onFinished }: { className?: string; onFinished?: () => void }): React.ReactElement {
    const { uploadKey, setUploadKey } = useUploads();
    const router = useRouter();
    const [job, setJob] = useState<JobView | null>(null);
    const [stale, setStale] = useState(0);
    const [starting, setStarting] = useState(false);
    const wasRunning = useRef(false);

    const poll = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/jobs/current', { cache: 'no-store' });
            if (!res.ok) return;
            const body = (await res.json()) as { job: JobView | null; stale: number };
            setJob(body.job);
            setStale(body.stale);
        } catch {
            // Offline for a moment: the next poll catches up.
        }
    }, []);

    const running = job?.status === 'running';
    useEffect(() => {
        void poll();
    }, [poll]);
    useEffect(() => {
        if (!running) return;
        const t = setInterval(poll, POLL_MS);
        return () => clearInterval(t);
    }, [running, poll]);

    // Finished while we watched: refresh every page's data.
    useEffect(() => {
        if (wasRunning.current && job && !running) {
            const failed = job.failed.length;
            if (failed) toast.error(`Re-parse finished with ${plural(failed, 'problem')}`);
            else toast.success(`Re-parsed ${plural(job.done, 'replay')}`);
            router.refresh();
            void refreshAll();
            onFinished?.();
        }
        wasRunning.current = running;
    }, [running, job, router, onFinished]);

    const start = async () => {
        setStarting(true);
        try {
            const res = await fetch('/api/admin/jobs', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-upload-key': uploadKey ?? '' },
                body: JSON.stringify({ kind: 'reparse', all: true })
            });
            if (res.status === 401) {
                setUploadKey(null);
                toast.error('Wrong password');
                return;
            }
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
            setJob(body as JobView);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not start the re-parse');
        } finally {
            setStarting(false);
        }
    };

    const pct = job ? (job.done / Math.max(1, job.total)) * 100 : 0;
    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <div className="flex flex-wrap items-center gap-3">
                <button
                    onClick={start}
                    disabled={!uploadKey || running || starting}
                    className="bg-ink-3 text-fg hover:bg-ink-4 inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <RefreshCw className={cn('h-3.5 w-3.5', (running || starting) && 'animate-spin')} />
                    {running ? 'Re-parsing…' : 'Reparse all replays'}
                </button>
                {job && (running || job.finishedAt) && (
                    <span className="num text-fg-3 text-[13px]">
                        {job.done} of {job.total}
                        {!running && job.finishedAt && ` · finished ${new Date(job.finishedAt).toLocaleString()}`}
                    </span>
                )}
                {!running && stale > 0 && (
                    <span className="text-fg-3 text-[13px]">{plural(stale, 'replay')} from an older parser, queued automatically</span>
                )}
            </div>
            {running && (
                <>
                    <div className="bg-ink-3 h-1.5 overflow-hidden rounded-full">
                        <div className="bg-signal h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%` }} />
                    </div>
                    {job.current && <p className="text-fg-3 truncate text-[12px]">Now: {job.current}</p>}
                </>
            )}
            <p className="text-fg-3 text-[13px]">
                Runs every stored replay through the current parser and rating model on the server. Game links keep working, and you can close this tab.
            </p>
            {job && job.failed.length > 0 && (
                <ul className="border-line flex flex-col gap-1 border-t pt-3 text-[13px]">
                    {job.failed.map((f) => (
                        <li key={f.id} className="flex flex-wrap gap-x-2">
                            <span className="text-loss">Failed</span>
                            <span className="text-fg-2 truncate">{f.name}</span>
                            <span className="text-fg-3">{f.message}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
