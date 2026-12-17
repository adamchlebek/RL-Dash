'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Gauge } from 'lucide-react';
import { useUploads } from './UploadProvider';
import { refreshAll } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { TuneupResult } from '@/lib/ratingTuneup';

type Summary = Omit<TuneupResult, 'health'>;

const when = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** One line for what the tune-up did. */
function changed(s: Summary): string {
    const cal = s.calibration.refitted ? `calibration refitted (${s.calibration.refitted})` : 'calibration not due';
    const w = !s.weights.ran ? 'weights not retrained' : s.weights.decision === 'adopted' ? 'new weights adopted' : s.weights.decision === 'kept' ? 'weights kept' : 'too few games to retrain weights';
    return `${cal} · ${w} · Power ${s.power.fitted ? `tuned (β ${s.power.beta}, τ ${s.power.tau})` : 'on its starting settings'}`;
}

/**
 * "Tune up ratings": the manual rating upkeep (src/lib/ratingTuneup.ts),
 * next to "Reparse all replays". Runs in one request (a few seconds).
 */
export function TuneupJob({ className }: { className?: string }): React.ReactElement {
    const { uploadKey, setUploadKey } = useUploads();
    const router = useRouter();
    const [last, setLast] = useState<Summary | null>(null);
    const [running, setRunning] = useState(false);

    useEffect(() => {
        fetch('/api/admin/tuneup', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((b: Summary | null) => setLast(b))
            .catch(() => {});
    }, []);

    const run = async () => {
        setRunning(true);
        try {
            const res = await fetch('/api/admin/tuneup', { method: 'POST', headers: { 'x-upload-key': uploadKey ?? '' } });
            if (res.status === 401) {
                setUploadKey(null);
                toast.error('Wrong password');
                return;
            }
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
            setLast(body as Summary);
            toast.success('Ratings tuned up');
            router.refresh();
            void refreshAll();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Could not run the tune-up');
        } finally {
            setRunning(false);
        }
    };

    return (
        <div className={cn('flex flex-col gap-3', className)}>
            <div className="flex flex-wrap items-center gap-3">
                <button
                    onClick={run}
                    disabled={!uploadKey || running}
                    className="bg-ink-3 text-fg hover:bg-ink-4 inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <Gauge className={cn('h-3.5 w-3.5', running && 'animate-pulse')} />
                    {running ? 'Tuning up…' : 'Tune up ratings'}
                </button>
                {last && (
                    <span className="num text-fg-3 text-[13px]">
                        Last run {when(last.ranAt)} on {last.games} games
                    </span>
                )}
            </div>
            {last && <p className="text-fg-3 text-[12px]">{changed(last)}</p>}
            <p className="text-fg-3 text-[13px]">
                Every few weeks: refits the rating calibration if the group has grown, retrains how much each rating line counts, tunes Power and re-runs the{' '}
                <Link href="/stats/rating#checks" className="text-signal hover:text-fg">
                    ratings health check
                </Link>
                . Uploads stay quick because none of this runs on its own.
            </p>
        </div>
    );
}
