'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Activity, Database, ImageIcon, KeyRound, Lock, RefreshCw, Trash2 } from 'lucide-react';
import { useUploads } from '@/components/upload/UploadProvider';
import { KeyForm } from '@/components/upload/UploadTray';
import { SectionTitle } from '@/components/overview/Cards';
import type { AdminStatus } from '@/lib/admin';
import type { AvatarRefreshResult } from '@/lib/avatars';
import { plural } from '@/lib/format';
import { RATING_EVENT } from '@/lib/rating';
import { cn } from '@/lib/utils';

type Status = Omit<AdminStatus, 'games'> & {
    games: (Omit<AdminStatus['games'][number], 'playedAt'> & { playedAt: string })[];
};

interface ReanalyzeResponse {
    total: number;
    done: number;
    cursor: string | null;
    results: { id: string; name: string; status: 'replaced' | 'skipped' | 'failed'; message?: string }[];
}

const button =
    'inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const primary = cn(button, 'bg-ink-3 text-fg hover:bg-ink-4');
const ghost = cn(button, 'border border-line text-fg-2 hover:border-line-2 hover:text-fg');

class Unauthorized extends Error {}

export function SettingsPanel(): React.ReactElement {
    const { uploadKey, setUploadKey } = useUploads();
    const [status, setStatus] = useState<Status | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    const call = useCallback(
        async <T,>(url: string, init: RequestInit = {}): Promise<T> => {
            const res = await fetch(url, {
                ...init,
                headers: { 'content-type': 'application/json', 'x-upload-key': uploadKey ?? '', ...init.headers }
            });
            if (res.status === 401) {
                setUploadKey(null);
                toast.error('Wrong password');
                throw new Unauthorized();
            }
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
            return body as T;
        },
        [uploadKey, setUploadKey]
    );

    const load = useCallback(async () => {
        try {
            setStatus(await call<Status>('/api/admin/status'));
            setLoadError(null);
        } catch (error) {
            if (!(error instanceof Unauthorized)) setLoadError(error instanceof Error ? error.message : 'Failed to load');
        }
    }, [call]);

    useEffect(() => {
        setStatus(null);
        if (uploadKey) void load();
    }, [uploadKey, load]);

    return (
        <div className="mx-auto flex max-w-4xl flex-col gap-10 pt-2">
            <header className="flex flex-wrap items-end gap-4">
                <div>
                    <h1 className="text-[28px] font-semibold tracking-tight">Settings</h1>
                    <p className="text-[14px] text-fg-3">Housekeeping for the database and stored replays.</p>
                </div>
                {uploadKey && (
                    <button onClick={() => setUploadKey(null)} className={cn(ghost, 'ml-auto')}>
                        <Lock className="h-3.5 w-3.5" />
                        Lock
                    </button>
                )}
            </header>

            {!uploadKey ? (
                <section className="panel flex flex-col gap-4 p-5">
                    <div className="flex items-center gap-3">
                        <KeyRound className="h-4 w-4 text-fg-3" />
                        <p className="text-[14px] text-fg-2">Enter the upload password to manage the site.</p>
                    </div>
                    <KeyForm className="max-w-md" />
                </section>
            ) : loadError ? (
                <section className="panel flex items-center gap-4 p-5">
                    <p className="text-[14px] text-loss">{loadError}</p>
                    <button onClick={load} className={cn(ghost, 'ml-auto')}>
                        Try again
                    </button>
                </section>
            ) : !status ? (
                <section className="panel h-40 animate-pulse" />
            ) : (
                <>
                    <Overview status={status} />
                    <Avatars status={status} call={call} onDone={load} />
                    <Reanalyze total={status.counts.games} call={call} onDone={load} />
                    <Recalibrate rating={status.rating} call={call} onDone={load} />
                    <Retrain weights={status.weights} call={call} onDone={load} />
                    <DeleteGames games={status.games} call={call} onDone={load} />
                </>
            )}
        </div>
    );
}

type Call = <T>(url: string, init?: RequestInit) => Promise<T>;

function Overview({ status }: { status: Status }): React.ReactElement {
    const stats = [
        { label: 'Games', value: status.counts.games.toLocaleString() },
        { label: 'Players', value: status.counts.players.toLocaleString() },
        { label: 'Events', value: status.counts.events.toLocaleString() },
        { label: 'Replay storage', value: status.storage === 'r2' ? 'Cloudflare R2' : 'Local folder' }
    ];
    return (
        <section>
            <SectionTitle icon={<Database />} tone="blue" title="Overview" sub="What's stored right now" />
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-4">
                {stats.map((s) => (
                    <div key={s.label} className="bg-ink-1 px-4 py-3">
                        <div className="text-[12px] text-fg-3">{s.label}</div>
                        <div className="num text-[20px] font-semibold tracking-tight">{s.value}</div>
                    </div>
                ))}
            </div>
            <div className="panel mt-3 divide-y divide-line">
                {status.versions.length === 0 ? (
                    <p className="px-4 py-3 text-[13px] text-fg-3">No games analyzed yet.</p>
                ) : (
                    status.versions.map((v) => (
                        <div key={`${v.parser}-${v.analysisVersion}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[13px]">
                            <span className="text-fg-3">Analysis v{v.analysisVersion}</span>
                            <span className="font-mono text-[12px] text-fg-2">{v.parser}</span>
                            <span className="ml-auto text-fg-3">{plural(v.games, 'game')}</span>
                        </div>
                    ))
                )}
            </div>
            {status.storage === 'local' && (
                <p className="mt-2 text-[12px] text-fg-4">R2 isn&apos;t configured, so replays live in .storage/ on this machine.</p>
            )}
        </section>
    );
}

function Avatars({ status, call, onDone }: { status: Status; call: Call; onDone: () => void }): React.ReactElement {
    const [busy, setBusy] = useState<'missing' | 'all' | null>(null);
    const [result, setResult] = useState<AvatarRefreshResult | null>(null);

    const run = async (all: boolean) => {
        setBusy(all ? 'all' : 'missing');
        try {
            const r = await call<AvatarRefreshResult>('/api/admin/avatars', { method: 'POST', body: JSON.stringify({ all }) });
            setResult(r);
            toast.success(r.updated ? `Updated ${plural(r.updated, 'picture')}` : 'No new pictures');
            onDone();
        } catch (error) {
            if (!(error instanceof Unauthorized)) toast.error(error instanceof Error ? error.message : 'Failed');
        } finally {
            setBusy(null);
        }
    };

    const missing = status.counts.withoutPicture;
    return (
        <section>
            <SectionTitle
                icon={<ImageIcon />}
                tone="cyan"
                title="Steam pictures"
                sub={`${missing ? `${plural(missing, 'Steam player')} without a picture` : 'Every Steam player has a picture'} · ${status.steamApiKey ? 'Steam Web API' : 'public profiles (no API key)'}`}
            />
            <div className="panel flex flex-col gap-4 p-5">
                <div className="flex flex-wrap gap-2">
                    <button onClick={() => run(false)} disabled={!!busy} className={primary}>
                        <RefreshCw className={cn('h-3.5 w-3.5', busy === 'missing' && 'animate-spin')} />
                        Refresh Steam pictures
                    </button>
                    <button onClick={() => run(true)} disabled={!!busy} className={ghost}>
                        <RefreshCw className={cn('h-3.5 w-3.5', busy === 'all' && 'animate-spin')} />
                        Re-check everyone
                    </button>
                </div>
                <p className="text-[13px] text-fg-3">
                    New players get their picture after upload. Epic, PlayStation and Xbox accounts keep their initials.
                </p>
                {result && (
                    <div className="border-t border-line pt-4 text-[13px]">
                        <p className="text-fg-2">
                            Checked {plural(result.checked, 'player')}, updated {result.updated}.
                        </p>
                        {result.missing.length > 0 && (
                            <ul className="mt-2 flex flex-col gap-1">
                                {result.missing.map((name) => (
                                    <li key={name} className="flex gap-2 text-fg-3">
                                        <span className="font-medium text-fg-2">{name}</span>
                                        <span>{result.reasons[name]}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}

function Reanalyze({ total, call, onDone }: { total: number; call: Call; onDone: () => void }): React.ReactElement {
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [running, setRunning] = useState(false);
    const [problems, setProblems] = useState<ReanalyzeResponse['results']>([]);
    const [summary, setSummary] = useState<string | null>(null);

    const run = async () => {
        setRunning(true);
        setProblems([]);
        setSummary(null);
        setProgress({ done: 0, total });
        let cursor: string | null = null;
        let replaced = 0;
        try {
            do {
                const r: ReanalyzeResponse = await call<ReanalyzeResponse>('/api/admin/reanalyze', {
                    method: 'POST',
                    body: JSON.stringify({ cursor })
                });
                replaced += r.results.filter((x) => x.status === 'replaced').length;
                setProblems((p) => [...p, ...r.results.filter((x) => x.status !== 'replaced')]);
                setProgress({ done: r.done, total: r.total });
                cursor = r.cursor;
            } while (cursor);
            setSummary(`Re-analyzed ${plural(replaced, 'game')}.`);
            toast.success('Re-analysis finished');
            onDone();
        } catch (error) {
            if (!(error instanceof Unauthorized)) {
                setSummary(`Stopped: ${error instanceof Error ? error.message : 'request failed'}. Run it again to start over.`);
                toast.error('Re-analysis stopped');
            }
        } finally {
            setRunning(false);
        }
    };

    const pct = progress ? (progress.done / Math.max(1, progress.total)) * 100 : 0;
    return (
        <section>
            <SectionTitle icon={<RefreshCw />} tone="violet" title="Re-analyze games" sub="Run every stored replay through the current parser" />
            <div className="panel flex flex-col gap-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                    <button onClick={run} disabled={running || total === 0} className={primary}>
                        <RefreshCw className={cn('h-3.5 w-3.5', running && 'animate-spin')} />
                        {running ? 'Re-analyzing…' : `Re-analyze ${plural(total, 'game')}`}
                    </button>
                    {progress && (
                        <span className="num text-[13px] text-fg-3">
                            {progress.done} / {progress.total}
                        </span>
                    )}
                </div>
                <p className="text-[13px] text-fg-3">
                    Use this after updating the parser. Game ids stay the same, so links keep working. Keep this tab open until it finishes.
                </p>
                {progress && (
                    <div className="h-1.5 overflow-hidden rounded-full bg-ink-3">
                        <div className="h-full rounded-full bg-signal transition-[width] duration-500" style={{ width: `${pct}%` }} />
                    </div>
                )}
                {summary && <p className="text-[13px] text-fg-2">{summary}</p>}
                {problems.length > 0 && (
                    <ul className="flex flex-col gap-1 border-t border-line pt-4 text-[13px]">
                        {problems.map((p) => (
                            <li key={p.id} className="flex flex-wrap gap-x-2">
                                <span className={p.status === 'failed' ? 'text-loss' : 'text-fg-3'}>{p.status === 'failed' ? 'Failed' : 'Skipped'}</span>
                                <span className="truncate text-fg-2">{p.name}</span>
                                {p.message && <span className="text-fg-3">{p.message}</span>}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );
}

function Recalibrate({ rating, call, onDone }: { rating: Status['rating']; call: Call; onDone: () => void }): React.ReactElement {
    const [running, setRunning] = useState(false);
    const [summary, setSummary] = useState<string | null>(null);
    const stale = rating.model !== rating.currentModel;

    const run = async () => {
        setRunning(true);
        setSummary(null);
        try {
            const r = await call<{ start: number; scale: number; n: number; updated: number }>('/api/admin/recalibrate', { method: 'POST' });
            setSummary(`Refitted on ${plural(r.n, 'player-game')}: start ${r.start.toFixed(2)}, scale ${r.scale.toFixed(3)} · ${plural(r.updated, 'rating')} changed.`);
            toast.success('Rating calibration refitted');
            onDone();
        } catch (error) {
            if (!(error instanceof Unauthorized)) {
                setSummary(`Failed: ${error instanceof Error ? error.message : 'request failed'}`);
                toast.error('Refit failed');
            }
        } finally {
            setRunning(false);
        }
    };

    return (
        <section>
            <SectionTitle icon={<Activity />} tone="violet" title="Rating calibration" sub="Where every game starts and how much each point is worth" />
            <div className="panel flex flex-col gap-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                    <button onClick={run} disabled={running} className={primary}>
                        <RefreshCw className={cn('h-3.5 w-3.5', running && 'animate-spin')} />
                        {running ? 'Refitting…' : 'Refit rating calibration'}
                    </button>
                    <span className="num text-[13px] text-fg-3">
                        start {rating.start.toFixed(2)} · scale {rating.scale.toFixed(3)} · {plural(rating.n, 'player-game')} · model v{rating.model ?? '?'}
                        {rating.fittedAt ? ` · fitted ${format(new Date(rating.fittedAt), 'MMM d, yyyy')}` : ''}
                    </span>
                </div>
                <p className="text-[13px] text-fg-3">
                    The calibration stays fixed so ratings don&apos;t shift every time someone uploads. It refits by itself when the rating model changes or the
                    number of rated games doubles, and after a full re-analysis. Refitting rewrites every stored rating.
                    {stale && ` The current model is v${rating.currentModel}: re-analyze games so they're rated with it, which refits at the end.`}
                </p>
                {summary && <p className="text-[13px] text-fg-2">{summary}</p>}
            </div>
        </section>
    );
}

const fmtMse = (v: number | null | undefined) => (v == null ? '–' : v.toFixed(3));

function Retrain({ weights, call, onDone }: { weights: Status['weights']; call: Call; onDone: () => void }): React.ReactElement {
    const [running, setRunning] = useState(false);
    const [summary, setSummary] = useState<string | null>(null);
    const last = weights.last;
    const inUse = Object.entries(weights.inUse).filter(([, v]) => Math.abs(v - 1) >= 0.005);
    const candidate = last ? Object.entries(last.candidate).filter(([, v]) => v != null && Math.abs(v - 1) >= 0.005) : [];

    const run = async () => {
        setRunning(true);
        setSummary(null);
        try {
            const r = await call<{ diagnostics: NonNullable<Status['weights']['last']>; updated: number }>('/api/admin/retrain', { method: 'POST' });
            setSummary(`${r.diagnostics.decision === 'adopted' ? 'Adopted new weights' : 'Kept the current weights'}: ${r.diagnostics.reason} · ${plural(r.updated, 'rating')} changed.`);
            toast.success('Rating weights retrained');
            onDone();
        } catch (error) {
            if (!(error instanceof Unauthorized)) {
                setSummary(`Failed: ${error instanceof Error ? error.message : 'request failed'}`);
                toast.error('Retrain failed');
            }
        } finally {
            setRunning(false);
        }
    };

    return (
        <section>
            <SectionTitle icon={<Activity />} tone="violet" title="Rating weights" sub="How much each rating line counts, tuned to this group's games" />
            <div className="panel flex flex-col gap-4 p-5">
                <div className="flex flex-wrap items-center gap-3">
                    <button onClick={run} disabled={running} className={primary}>
                        <RefreshCw className={cn('h-3.5 w-3.5', running && 'animate-spin')} />
                        {running ? 'Retraining…' : 'Retrain now'}
                    </button>
                    <span className="num text-[13px] text-fg-3">
                        {inUse.length ? `learned weights in use (${inUse.length} lines changed)` : 'hand-set weights in use'}
                        {last ? ` · last run ${format(new Date(last.ranAt), 'MMM d, yyyy HH:mm')} on ${plural(last.games, 'game')} · model v${last.model}` : ' · never run'}
                    </span>
                </div>
                {last && (
                    <div className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                            <span className={last.decision === 'adopted' ? 'text-[#6ee7b7]' : 'text-fg-2'}>
                                {last.decision === 'adopted' ? 'Adopted' : last.decision === 'kept' ? 'Kept current weights' : 'Not enough games yet'}
                            </span>
                            <span className="text-fg-3">{last.reason}</span>
                        </div>
                        <div className="num text-fg-3 flex flex-col gap-0.5">
                            <span>
                                Held-out error (goal diff², leave-one-game-out): in use {fmtMse(last.cv.current)} · hand-set {fmtMse(last.cv.defaults)} · refit{' '}
                                {fmtMse(last.cv.candidate)}
                            </span>
                            <span>
                                Later games from earlier ones ({last.forward.games}): in use {fmtMse(last.forward.current)} · refit {fmtMse(last.forward.candidate)}
                            </span>
                        </div>
                    </div>
                )}
                {(inUse.length > 0 || candidate.length > 0) && (
                    <div className="flex flex-col gap-1.5 text-[12px]">
                        {inUse.length > 0 && (
                            <div className="text-fg-2">
                                In use:{' '}
                                {inUse.map(([k, v]) => (
                                    <span key={k} className="num bg-ink-3 mr-1.5 inline-block rounded px-1.5 py-0.5">
                                        {RATING_EVENT.get(k)?.label ?? k} ×{v.toFixed(2)}
                                    </span>
                                ))}
                            </div>
                        )}
                        {last && last.decision !== 'adopted' && candidate.length > 0 && (
                            <div className="text-fg-3">
                                Last refit (not adopted):{' '}
                                {candidate.map(([k, v]) => (
                                    <span key={k} className="num mr-1.5 inline-block">
                                        {RATING_EVENT.get(k)?.label ?? k} ×{(v as number).toFixed(2)}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                <p className="text-[13px] text-fg-3">
                    Each line (created danger, giving the ball away, …) gets a multiplier between {0.5} and {1.5}, fitted so each team&apos;s total
                    predicts the goal difference, pulled strongly toward the hand-set 1.0. It only switches when there are {weights.minGames}+ games and
                    the new weights predict games they weren&apos;t fitted on at least 3% better. It runs by itself every few uploads; switching
                    refits the calibration and rewrites stored ratings.
                </p>
                {summary && <p className="text-[13px] text-fg-2">{summary}</p>}
            </div>
        </section>
    );
}

function DeleteGames({ games, call, onDone }: { games: Status['games']; call: Call; onDone: () => void }): React.ReactElement {
    const [query, setQuery] = useState('');
    const [confirming, setConfirming] = useState<string | null>(null);
    const [deleting, setDeleting] = useState<string | null>(null);

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        const rows = q
            ? games.filter((g) =>
                  [g.id, g.mapName ?? '', ...g.players.map((p) => p.name)].some((s) => s.toLowerCase().includes(q))
              )
            : games;
        return rows.slice(0, 50);
    }, [games, query]);

    const remove = async (id: string) => {
        setDeleting(id);
        try {
            await call(`/api/games/${id}`, { method: 'DELETE' });
            toast.success('Game deleted');
            setConfirming(null);
            onDone();
        } catch (error) {
            if (!(error instanceof Unauthorized)) toast.error(error instanceof Error ? error.message : 'Failed');
        } finally {
            setDeleting(null);
        }
    };

    return (
        <section>
            <SectionTitle icon={<Trash2 />} tone="red" title="Delete a game" sub="Removes its stats, events and stored replay. Players stay." />
            <div className="panel overflow-hidden">
                <div className="border-b border-line p-3">
                    <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Filter by player, map or game id"
                        className="h-9 w-full rounded-lg border border-line bg-ink-0 px-3 text-[13px] text-fg outline-none placeholder:text-fg-4 focus:border-line-2"
                    />
                </div>
                {shown.length === 0 ? (
                    <p className="px-4 py-6 text-center text-[13px] text-fg-3">No games match.</p>
                ) : (
                    <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">
                        {shown.map((g) => {
                            const blue = g.players.filter((p) => p.team === 0).map((p) => p.name).join(', ');
                            const orange = g.players.filter((p) => p.team === 1).map((p) => p.name).join(', ');
                            const armed = confirming === g.id;
                            return (
                                <li key={g.id} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                                    <span className="w-28 shrink-0 whitespace-nowrap text-fg-3">{format(new Date(g.playedAt), 'MMM d, h:mm a')}</span>
                                    <span className="hidden w-8 shrink-0 text-fg-4 sm:inline">
                                        {g.teamSize}v{g.teamSize}
                                    </span>
                                    <Link href={`/games/${g.id}`} className="min-w-0 flex-1 truncate text-fg-2 hover:text-fg">
                                        {blue}
                                        <span className="num mx-2 font-semibold">
                                            <span className="text-blue">{g.blueScore}</span>
                                            <span className="text-fg-4"> – </span>
                                            <span className="text-orange">{g.orangeScore}</span>
                                        </span>
                                        {orange}
                                    </Link>
                                    {armed ? (
                                        <span className="flex shrink-0 gap-1.5">
                                            <button onClick={() => setConfirming(null)} className="h-7 rounded-md px-2 text-[12px] text-fg-3 hover:text-fg">
                                                Cancel
                                            </button>
                                            <button
                                                onClick={() => remove(g.id)}
                                                disabled={deleting === g.id}
                                                className="h-7 rounded-md bg-loss/15 px-2.5 text-[12px] font-medium text-loss hover:bg-loss/25 disabled:opacity-50"
                                            >
                                                {deleting === g.id ? 'Deleting…' : 'Delete'}
                                            </button>
                                        </span>
                                    ) : (
                                        <button
                                            onClick={() => setConfirming(g.id)}
                                            aria-label="Delete game"
                                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-4 hover:bg-loss/10 hover:text-loss"
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {games.length > shown.length && !query && (
                    <p className="border-t border-line px-4 py-2 text-[12px] text-fg-4">Showing the latest 50. Filter to find older games.</p>
                )}
            </div>
        </section>
    );
}
