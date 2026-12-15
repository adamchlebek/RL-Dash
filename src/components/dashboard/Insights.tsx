'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { format } from 'date-fns';
import { HeartHandshake, Map as MapIcon, Medal, Timer, Goal, Hourglass, ShieldHalf, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApi } from '@/lib/api';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar, EmptyState, Meter, Segmented, SectionTitle, Skeleton } from '@/components/ui/misc';
import type { Chemistry, Duo, LeaderBoard } from '@/lib/insights';
import { plural } from '@/lib/format';

/* ------------------------------------------------------------------ */
/* Shared: ?minGames= selector                                        */
/* ------------------------------------------------------------------ */

const MIN_GAME_OPTIONS = [3, 10, 25] as const;

export function useMinGames(): [number, (n: number) => void] {
    const params = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();
    const raw = Number(params.get('minGames'));
    const value = (MIN_GAME_OPTIONS as readonly number[]).includes(raw) ? raw : 3;
    const set = useCallback(
        (n: number) => {
            const next = new URLSearchParams(params.toString());
            if (n === 3) next.delete('minGames');
            else next.set('minGames', String(n));
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        },
        [params, pathname, router]
    );
    return [value, set];
}

function MinGamesPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
    return (
        <div className="flex items-center gap-2">
            <span className="text-muted text-xs">Min games</span>
            <Segmented
                size="sm"
                value={value}
                onChange={onChange}
                options={MIN_GAME_OPTIONS.map((n) => ({ value: n, label: `${n}+` }))}
            />
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Leaders                                                             */
/* ------------------------------------------------------------------ */

const CATEGORIES = ['All', 'Offense', 'Defense', 'Boost', 'Movement', 'Positioning', 'Aggression'] as const;
type Category = (typeof CATEGORIES)[number];

function fmtLeaderValue(v: number, unit: LeaderBoard['unit']): string {
    if (unit === '%') return `${v.toFixed(1)}%`;
    if (unit === 'uu/s') return `${Math.round(v).toLocaleString()} uu/s`;
    if (unit === 'uu') return `${Math.round(v).toLocaleString()} uu`;
    if (unit === 'km') return `${v.toFixed(1)} km`;
    if (Math.abs(v) >= 100) return Math.round(v).toLocaleString();
    if (Math.abs(v) >= 10) return v.toFixed(1);
    return v.toFixed(2);
}

function LeaderCard({ board }: { board: LeaderBoard }) {
    const [top, ...rest] = board.entries;
    if (!top) return null;
    const values = board.entries.map((e) => e.value);
    const max = Math.max(...values);
    const min = Math.min(...values);
    // Bars show relative standing; for lower-is-better boards the best (lowest) gets the longest bar.
    const rel = (v: number) => {
        if (board.lowerIsBetter) return max > 0 ? ((max - v) / (max - min || max)) * 70 + 30 : 100;
        return max > 0 ? (v / max) * 100 : 0;
    };

    return (
        <Card className="flex flex-col p-4">
            <div className="flex items-start justify-between gap-2">
                <div>
                    <p className="text-foreground text-sm font-semibold tracking-tight">{board.label}</p>
                    <p className="text-subtle text-[11px]">
                        {board.category}
                        {board.lowerIsBetter && ' · lower is better'}
                    </p>
                </div>
                <Medal className="text-gold h-4 w-4 shrink-0" />
            </div>

            <Link href={`/players/${top.id}`} className="group mt-4 flex items-center gap-3">
                <Avatar name={top.name} src={top.imageUrl} size={40} />
                <div className="min-w-0">
                    <p className="text-foreground group-hover:text-accent truncate text-sm font-semibold transition-colors">
                        {top.name}
                    </p>
                    <p className="text-subtle text-xs">{plural(top.games, 'game')}</p>
                </div>
                <p className="text-foreground tabular ml-auto text-xl font-semibold tracking-tight">
                    {fmtLeaderValue(top.value, board.unit)}
                </p>
            </Link>

            {rest.length > 0 && (
                <ol className="border-border mt-4 space-y-2 border-t pt-3">
                    {rest.map((e, i) => (
                        <li key={e.id} className="grid grid-cols-[1rem_1fr_auto] items-center gap-x-2 text-xs">
                            <span className="text-subtle tabular">{i + 2}</span>
                            <div className="min-w-0">
                                <Link href={`/players/${e.id}`} className="text-foreground hover:text-accent block truncate">
                                    {e.name}
                                </Link>
                                <Meter value={rel(e.value)} className="mt-1 h-1" />
                            </div>
                            <span className="text-muted tabular">{fmtLeaderValue(e.value, board.unit)}</span>
                        </li>
                    ))}
                </ol>
            )}
        </Card>
    );
}

export function Leaders(): React.ReactElement {
    const [minGames, setMinGames] = useMinGames();
    const [category, setCategory] = useState<Category>('All');
    const { data, isLoading, error } = useApi<LeaderBoard[]>(`/api/stats/leaders?minGames=${minGames}`);

    const boards = useMemo(
        () => (data ?? []).filter((b) => b.entries.length > 0 && (category === 'All' || b.category === category)),
        [data, category]
    );

    return (
        <div className="space-y-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <Segmented
                    size="sm"
                    value={category}
                    onChange={setCategory}
                    options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                    className="max-w-full overflow-x-auto"
                />
                <MinGamesPicker value={minGames} onChange={setMinGames} />
            </div>

            {isLoading && !data ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <Skeleton key={i} className="h-56 rounded-2xl" />
                    ))}
                </div>
            ) : error ? (
                <Card>
                    <EmptyState title="Couldn't load stat leaders" description={error.message} />
                </Card>
            ) : boards.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<Medal />}
                        title="No leaders yet"
                        description={`Nobody has played ${minGames}+ games yet. Lower the minimum or upload more replays.`}
                    />
                </Card>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {boards.map((b) => (
                        <LeaderCard key={b.key} board={b} />
                    ))}
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Chemistry                                                           */
/* ------------------------------------------------------------------ */

function DuoRow({ duo, rank }: { duo: Duo; rank: number }) {
    const losses = duo.games - duo.wins;
    const good = duo.winRate >= 50;
    return (
        <div className="grid grid-cols-[1.25rem_auto_1fr_auto] items-center gap-3 px-5 py-3">
            <span className="text-subtle tabular text-xs">{rank}</span>
            <div className="flex -space-x-2">
                {duo.players.map((p) => (
                    <Avatar key={p.id} name={p.name} src={p.imageUrl} size={30} className="ring-surface ring-2" />
                ))}
            </div>
            <div className="min-w-0">
                <p className="text-foreground truncate text-sm font-medium">
                    {duo.players.map((p, i) => (
                        <span key={p.id}>
                            {i > 0 && <span className="text-subtle"> + </span>}
                            <Link href={`/players/${p.id}`} className="hover:text-accent">
                                {p.name}
                            </Link>
                        </span>
                    ))}
                </p>
                <div className="mt-1 flex items-center gap-2">
                    <Meter value={duo.winRate} tone={good ? 'win' : 'loss'} className="max-w-40" />
                    <span className="text-subtle tabular text-[11px] whitespace-nowrap">
                        {duo.wins}–{losses}
                    </span>
                </div>
            </div>
            <div className="text-right">
                <p className={cn('tabular text-sm font-semibold', good ? 'text-win' : 'text-loss')}>
                    {duo.winRate.toFixed(0)}%
                </p>
                <p className="text-subtle tabular text-[11px]">
                    {duo.goalDiff > 0 ? '+' : ''}
                    {duo.goalDiff} GD
                </p>
            </div>
        </div>
    );
}

function DuoList({
    title,
    description,
    duos,
    loading,
    icon
}: {
    title: string;
    description: string;
    duos: Duo[];
    loading: boolean;
    icon: React.ReactNode;
}) {
    return (
        <Card className="overflow-hidden">
            <CardHeader icon={icon} title={title} description={description} />
            <div className="divide-border mt-3 divide-y">
                {loading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                        <div key={i} className="px-5 py-3">
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ))
                ) : duos.length === 0 ? (
                    <EmptyState className="py-10" title="No duos qualify" description="Lower the minimum games." />
                ) : (
                    duos.map((d, i) => <DuoRow key={d.players.map((p) => p.id).join(':')} duo={d} rank={i + 1} />)
                )}
            </div>
        </Card>
    );
}

export function ChemistryView(): React.ReactElement {
    const [minGames, setMinGames] = useMinGames();
    const { data, isLoading, error } = useApi<Chemistry>(`/api/stats/chemistry?minGames=${minGames}`);
    const duos = data?.duos ?? [];
    const best = duos.slice(0, 8);
    const worst = [...duos].reverse().slice(0, 8);
    const loading = isLoading && !data;

    return (
        <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-muted text-sm">
                    Win rate for every pair of players who were on the same team
                    {data ? ` · ${duos.length} duos qualify` : ''}.
                </p>
                <MinGamesPicker value={minGames} onChange={setMinGames} />
            </div>
            {error ? (
                <Card>
                    <EmptyState title="Couldn't load chemistry" description={error.message} />
                </Card>
            ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <DuoList
                        icon={<HeartHandshake />}
                        title="Best duos"
                        description="Highest win rate together"
                        duos={best}
                        loading={loading}
                    />
                    <DuoList
                        icon={<ShieldHalf />}
                        title="Worst duos"
                        description="Maybe split these two up"
                        duos={worst}
                        loading={loading}
                    />
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Overview: activity chart + group facts                              */
/* ------------------------------------------------------------------ */

const CHART_H = 160;
const PAD = { top: 12, right: 8, bottom: 22, left: 28 };

/** Path for a bar with 4px rounded top corners, square at the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
    const r = Math.min(4, w / 2, h);
    return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

function niceMax(v: number): number {
    if (v <= 4) return 4;
    const step = v <= 10 ? 2 : v <= 25 ? 5 : 10;
    return Math.ceil(v / step) * step;
}

export function ActivityChart({ data }: { data: Chemistry['activity'] }): React.ReactElement {
    const [hover, setHover] = useState<number | null>(null);
    const W = 720;
    const innerW = W - PAD.left - PAD.right;
    const innerH = CHART_H - PAD.top - PAD.bottom;
    const max = niceMax(Math.max(0, ...data.map((d) => d.games)));
    const slot = innerW / Math.max(1, data.length);
    const gap = 2;
    const barW = Math.max(2, slot - gap);
    const ticks = [0, max / 2, max];

    return (
        <div className="relative">
            <svg
                viewBox={`0 0 ${W} ${CHART_H}`}
                className="h-auto w-full"
                role="img"
                aria-label="Games played per week"
                onMouseLeave={() => setHover(null)}
            >
                {ticks.map((t) => {
                    const y = PAD.top + innerH - (t / max) * innerH;
                    return (
                        <g key={t}>
                            <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} />
                            <text x={PAD.left - 6} y={y + 3} textAnchor="end" fontSize={10} fill="var(--fg-subtle)">
                                {t}
                            </text>
                        </g>
                    );
                })}
                {data.map((d, i) => {
                    const h = (d.games / max) * innerH;
                    const x = PAD.left + i * slot + gap / 2;
                    const y = PAD.top + innerH - h;
                    const date = new Date(d.week + 'T00:00:00Z');
                    const prev = i > 0 ? new Date(data[i - 1].week + 'T00:00:00Z') : null;
                    const newMonth = !prev || prev.getUTCMonth() !== date.getUTCMonth();
                    return (
                        <g key={d.week}>
                            {d.games > 0 && (
                                <path
                                    d={barPath(x, y, barW, h)}
                                    fill="var(--accent)"
                                    opacity={hover == null || hover === i ? 1 : 0.45}
                                    style={{ transition: 'opacity 120ms' }}
                                />
                            )}
                            {newMonth && (
                                <text x={x} y={CHART_H - 6} fontSize={10} fill="var(--fg-subtle)">
                                    {format(date, 'MMM')}
                                </text>
                            )}
                            {/* Hit target: full column height, wider than the bar */}
                            <rect
                                x={PAD.left + i * slot}
                                y={PAD.top}
                                width={slot}
                                height={innerH}
                                fill="transparent"
                                onMouseEnter={() => setHover(i)}
                            />
                        </g>
                    );
                })}
            </svg>
            {hover != null && data[hover] && (
                <div
                    className="border-border bg-surface pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border px-2.5 py-1.5 text-xs shadow-lg"
                    style={{ left: `${((PAD.left + (hover + 0.5) * slot) / W) * 100}%` }}
                >
                    <p className="text-muted whitespace-nowrap">Week of {format(new Date(data[hover].week + 'T00:00:00Z'), 'MMM d')}</p>
                    <p className="text-foreground tabular font-semibold">
                        {data[hover].games} game{data[hover].games === 1 ? '' : 's'}
                    </p>
                </div>
            )}
        </div>
    );
}

function Fact({
    icon: Icon,
    label,
    value,
    sub
}: {
    icon: React.ComponentType<{ className?: string }>;
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
}) {
    return (
        <Card className="p-4">
            <div className="text-muted flex items-center gap-2 text-xs font-medium">
                <Icon className="h-3.5 w-3.5" />
                {label}
            </div>
            <div className="text-foreground tabular mt-2 text-2xl font-semibold tracking-tight">{value}</div>
            {sub && <div className="text-subtle mt-0.5 text-xs">{sub}</div>}
        </Card>
    );
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${Math.round(sec % 60).toString().padStart(2, '0')}`;

export function GroupPulse(): React.ReactElement | null {
    const [minGames] = useMinGames();
    const { data, isLoading } = useApi<Chemistry>(`/api/stats/chemistry?minGames=${minGames}`);

    if (isLoading && !data) {
        return (
            <section className="space-y-4">
                <Skeleton className="h-60 w-full rounded-2xl" />
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    {Array.from({ length: 4 }).map((_, i) => (
                        <Skeleton key={i} className="h-24 rounded-2xl" />
                    ))}
                </div>
            </section>
        );
    }
    if (!data || data.totals.games === 0) return null;

    const t = data.totals;
    const topMap = t.maps[0];
    const mapMax = topMap?.games ?? 1;
    const weeksActive = data.activity.filter((a) => a.games > 0).length;

    return (
        <section>
            <SectionTitle icon={<Users />} title="Group pulse" description="How, when and where we play" />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_22rem]">
                <Card className="overflow-hidden">
                    <CardHeader
                        title="Games per week"
                        description={`Last ${data.activity.length} weeks · active in ${weeksActive}`}
                    />
                    <div className="px-3 pt-2 pb-3">
                        <ActivityChart data={data.activity} />
                    </div>
                </Card>
                <Card className="overflow-hidden">
                    <CardHeader icon={<MapIcon />} title="Maps" description={topMap ? `Most played: ${topMap.map}` : undefined} />
                    <div className="space-y-2.5 px-5 pt-3 pb-5">
                        {t.maps.slice(0, 6).map((m) => (
                            <div key={m.map} className="text-xs">
                                <div className="mb-1 flex justify-between gap-2">
                                    <span className="text-foreground truncate">{m.map}</span>
                                    <span className="text-muted tabular">{m.games}</span>
                                </div>
                                <Meter value={(m.games / mapMax) * 100} />
                            </div>
                        ))}
                        {t.maps.length > 6 && (
                            <p className="text-subtle text-[11px]">+{t.maps.length - 6} more maps</p>
                        )}
                    </div>
                </Card>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Fact icon={Goal} label="Goals per game" value={t.avgGoalsPerGame.toFixed(1)} sub={`${t.goals.toLocaleString()} total`} />
                <Fact
                    icon={Hourglass}
                    label="Overtime rate"
                    value={`${t.games ? ((t.overtimeGames / t.games) * 100).toFixed(0) : 0}%`}
                    sub={plural(t.overtimeGames, 'OT game')}
                />
                <Fact icon={Timer} label="Avg game length" value={mmss(t.avgDurationSec)} sub="including overtime" />
                <Fact
                    icon={ShieldHalf}
                    label="Blue side win rate"
                    value={
                        <span className="flex items-center gap-2">
                            <span className="bg-blue-team h-2.5 w-2.5 rounded-full" />
                            {t.blueWinRate.toFixed(0)}%
                        </span>
                    }
                    sub={
                        <span className="flex items-center gap-1.5">
                            <span className="bg-orange-team h-1.5 w-1.5 rounded-full" />
                            Orange {(100 - t.blueWinRate).toFixed(0)}%
                        </span>
                    }
                />
            </div>
        </section>
    );
}
