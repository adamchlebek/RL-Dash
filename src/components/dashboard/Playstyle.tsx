'use client';

import { useMemo, useState } from 'react';
import { Bomb, Gauge, MapPin, Rocket, Shield, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApi } from '@/lib/api';
import { Card, CardHeader, CardBody } from '@/components/ui/card';
import { Avatar, EmptyState, Segmented, Skeleton, SectionTitle } from '@/components/ui/misc';
import type { DemoRow, LastDefenderRow, MovementRow, PositioningRow } from './types';

/* ------------------------------------------------------------------ */
/* Field positioning                                                   */
/* ------------------------------------------------------------------ */

const zoneFill = (color: string, pct: number) =>
    `color-mix(in oklab, var(${color}) ${Math.round(12 + pct * 0.7)}%, transparent)`;

function MiniPitch({ p }: { p: PositioningRow }) {
    const zones = [
        { label: 'Def', pct: p.defensiveThirdPercent, color: '--blue', text: 'text-blue-team' },
        { label: 'Mid', pct: p.neutralThirdPercent, color: '--accent', text: 'text-accent' },
        { label: 'Off', pct: p.offensiveThirdPercent, color: '--orange', text: 'text-orange-team' }
    ];
    // Weighted centre of time spent, 0..100 across the pitch.
    const centre = (p.defensiveThirdPercent * 16.7 + p.neutralThirdPercent * 50 + p.offensiveThirdPercent * 83.3) / 100;
    return (
        <div className="border-border relative h-28 overflow-hidden rounded-xl border">
            <div className="absolute inset-0 grid grid-cols-3">
                {zones.map((z) => (
                    <div
                        key={z.label}
                        className="relative flex flex-col items-center justify-center"
                        style={{ background: zoneFill(z.color, z.pct) }}
                    >
                        <span className={cn('tabular text-lg font-semibold', z.text)}>{z.pct}%</span>
                        <span className="text-muted text-[10px] font-medium tracking-wider uppercase">{z.label}</span>
                    </div>
                ))}
            </div>
            {/* pitch markings */}
            <div className="border-border-strong/60 pointer-events-none absolute top-1/2 left-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border" />
            <div className="bg-border-strong/60 pointer-events-none absolute top-0 bottom-0 left-1/2 w-px" />
            <div className="bg-blue-team pointer-events-none absolute top-1/2 left-0 h-10 w-1 -translate-y-1/2 rounded-r" />
            <div className="bg-orange-team pointer-events-none absolute top-1/2 right-0 h-10 w-1 -translate-y-1/2 rounded-l" />
            <div
                className="bg-foreground pointer-events-none absolute bottom-2 h-2 w-2 -translate-x-1/2 rounded-full shadow-[0_0_10px_var(--fg)] transition-[left] duration-700"
                style={{ left: `${centre}%` }}
                title="Average position"
            />
        </div>
    );
}

type PosSort = 'offensiveThirdPercent' | 'defensiveThirdPercent' | 'avgSpeed' | 'timeSupersonic';

function FieldPositioning() {
    const { data, isLoading } = useApi<PositioningRow[]>('/api/positioning');
    const [sort, setSort] = useState<PosSort>('offensiveThirdPercent');
    const rows = useMemo(() => [...(data ?? [])].sort((a, b) => b[sort] - a[sort]), [data, sort]);

    return (
        <section>
            <SectionTitle
                icon={<MapPin />}
                title="Field positioning"
                description="Share of time spent in each third, averaged over every game"
                action={
                    <Segmented
                        size="sm"
                        value={sort}
                        onChange={setSort}
                        options={[
                            { value: 'offensiveThirdPercent', label: 'Most forward' },
                            { value: 'defensiveThirdPercent', label: 'Most back' },
                            { value: 'avgSpeed', label: 'Fastest' },
                            { value: 'timeSupersonic', label: 'Supersonic' }
                        ]}
                    />
                }
            />
            {isLoading && !data ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 3 }).map((_, i) => (
                        <Skeleton key={i} className="h-52 rounded-2xl" />
                    ))}
                </div>
            ) : rows.length === 0 ? (
                <Card>
                    <EmptyState icon={<MapPin />} title="No positioning data yet" />
                </Card>
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {rows.map((p) => (
                        <Card key={p.name} className="p-4">
                            <div className="mb-3 flex items-center gap-2.5">
                                <Avatar name={p.name} size={26} />
                                <span className="text-foreground truncate text-sm font-semibold">{p.name}</span>
                            </div>
                            <MiniPitch p={p} />
                            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                                {[
                                    { label: 'Avg speed', value: p.avgSpeed.toLocaleString(), icon: Gauge },
                                    { label: 'Supersonic', value: `${p.timeSupersonic}%`, icon: Zap },
                                    { label: 'Ball dist.', value: p.avgDistanceToBall.toLocaleString(), icon: MapPin }
                                ].map((s) => (
                                    <div key={s.label} className="bg-surface-2 rounded-lg px-2 py-1.5">
                                        <div className="text-foreground tabular text-sm font-semibold">{s.value}</div>
                                        <div className="text-subtle text-[10px] font-medium tracking-wide uppercase">{s.label}</div>
                                    </div>
                                ))}
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </section>
    );
}

/* ------------------------------------------------------------------ */
/* Stacked distributions                                               */
/* ------------------------------------------------------------------ */

type Segment = { key: keyof MovementRow; label: string; color: string };

function StackedBars({
    title,
    description,
    icon,
    segments,
    rows,
    isLoading,
    sortBy
}: {
    title: string;
    description: string;
    icon: React.ReactNode;
    segments: Segment[];
    rows?: MovementRow[];
    isLoading: boolean;
    sortBy: (r: MovementRow) => number;
}) {
    const sorted = useMemo(() => [...(rows ?? [])].sort((a, b) => sortBy(b) - sortBy(a)), [rows, sortBy]);
    return (
        <Card>
            <CardHeader
                icon={icon}
                title={title}
                description={description}
                action={
                    <div className="hidden flex-wrap justify-end gap-x-3 gap-y-1 sm:flex">
                        {segments.map((s) => (
                            <span key={s.label} className="text-muted flex items-center gap-1.5 text-[11px]">
                                <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                                {s.label}
                            </span>
                        ))}
                    </div>
                }
            />
            <CardBody className="space-y-3.5">
                <div className="flex flex-wrap gap-x-3 gap-y-1 sm:hidden">
                    {segments.map((s) => (
                        <span key={s.label} className="text-muted flex items-center gap-1.5 text-[11px]">
                            <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                            {s.label}
                        </span>
                    ))}
                </div>
                {isLoading && !rows ? (
                    Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)
                ) : sorted.length === 0 ? (
                    <p className="text-subtle py-6 text-center text-sm">No data yet</p>
                ) : (
                    sorted.map((r) => {
                        const total = segments.reduce((s, seg) => s + (r[seg.key] as number), 0) || 1;
                        return (
                            <div key={r.name} className="grid grid-cols-[7rem_1fr] items-center gap-3">
                                <span className="text-foreground truncate text-sm font-medium" title={r.name}>
                                    {r.name}
                                </span>
                                <div className="bg-surface-3 flex h-6 overflow-hidden rounded-md">
                                    {segments.map((seg) => {
                                        const v = r[seg.key] as number;
                                        const w = (v / total) * 100;
                                        return (
                                            <div
                                                key={seg.label}
                                                className="tabular flex items-center justify-center text-[10px] font-semibold text-white/90 transition-[width] duration-700"
                                                style={{ width: `${w}%`, background: seg.color }}
                                                title={`${seg.label}: ${v}%`}
                                            >
                                                {w >= 9 ? `${v}%` : ''}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })
                )}
            </CardBody>
        </Card>
    );
}

const AERIAL: Segment[] = [
    { key: 'movementPercentGround', label: 'Ground', color: 'color-mix(in oklab, var(--blue) 70%, var(--surface-3))' },
    { key: 'movementPercentLowAir', label: 'Low air', color: 'var(--accent)' },
    { key: 'movementPercentHighAir', label: 'High air', color: 'var(--orange)' }
];

const BOOST: Segment[] = [
    { key: 'boostPercent0_25', label: '0–25', color: 'var(--loss)' },
    { key: 'boostPercent25_50', label: '25–50', color: 'var(--orange)' },
    { key: 'boostPercent50_75', label: '50–75', color: 'var(--gold)' },
    { key: 'boostPercent75_100', label: '75–100', color: 'var(--win)' }
];

const byAir = (r: MovementRow) => r.movementPercentLowAir + r.movementPercentHighAir * 2;
const byBoost = (r: MovementRow) => r.boostPercent75_100 + r.boostPercent50_75 * 0.5;

function Distributions() {
    const { data, isLoading } = useApi<MovementRow[]>('/api/movement');
    return (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <StackedBars
                title="Aerial control"
                description="Time on the ground vs. in the air"
                icon={<Rocket />}
                segments={AERIAL}
                rows={data}
                isLoading={isLoading}
                sortBy={byAir}
            />
            <StackedBars
                title="Boost management"
                description="Time spent at each boost level"
                icon={<Zap />}
                segments={BOOST}
                rows={data}
                isLoading={isLoading}
                sortBy={byBoost}
            />
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Demos + last defender                                               */
/* ------------------------------------------------------------------ */

function Demos() {
    const { data, isLoading } = useApi<DemoRow[]>('/api/stats/demos');
    const rows = useMemo(
        () =>
            [...(data ?? [])]
                .map((d) => ({ ...d, total: d.demosGiven + d.demosReceived }))
                .map((d) => ({ ...d, ratio: d.total ? d.demosGiven / d.total : 0 }))
                .sort((a, b) => b.ratio - a.ratio),
        [data]
    );
    return (
        <Card>
            <CardHeader
                icon={<Bomb />}
                title="Demolitions"
                description="Given vs. received. Sorted by who wins the exchange."
                action={
                    <div className="flex gap-3">
                        <span className="text-muted flex items-center gap-1.5 text-[11px]">
                            <span className="bg-win h-2 w-2 rounded-sm" /> Given
                        </span>
                        <span className="text-muted flex items-center gap-1.5 text-[11px]">
                            <span className="bg-loss h-2 w-2 rounded-sm" /> Received
                        </span>
                    </div>
                }
            />
            <CardBody className="space-y-3">
                {isLoading && !data ? (
                    Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)
                ) : rows.length === 0 ? (
                    <p className="text-subtle py-6 text-center text-sm">No demos recorded yet</p>
                ) : (
                    rows.map((d) => (
                        <div key={d.playerName} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3">
                            <span className="text-foreground truncate text-sm font-medium">{d.playerName}</span>
                            <div className="flex flex-col gap-1">
                                <div className="tabular flex justify-between text-[11px]">
                                    <span className="text-win">{d.demosGiven}</span>
                                    <span className="text-loss">{d.demosReceived}</span>
                                </div>
                                <div className="bg-loss flex h-1.5 overflow-hidden rounded-full">
                                    <div className="bg-win h-full" style={{ width: `${d.ratio * 100}%` }} />
                                </div>
                            </div>
                            <span
                                className={cn(
                                    'tabular text-right text-sm font-semibold',
                                    d.ratio >= 0.5 ? 'text-win' : 'text-loss'
                                )}
                            >
                                {(d.ratio * 100).toFixed(0)}%
                            </span>
                        </div>
                    ))
                )}
            </CardBody>
        </Card>
    );
}

function LastDefender() {
    const { data, isLoading } = useApi<LastDefenderRow[]>('/api/stats/last-defender');
    const rows = useMemo(
        () =>
            [...(data ?? [])]
                .map((r) => ({
                    ...r,
                    pct: r.totalGoalsConceded ? (r.goalsAsLastDefender / r.totalGoalsConceded) * 100 : 0
                }))
                .sort((a, b) => b.pct - a.pct),
        [data]
    );
    return (
        <Card>
            <CardHeader
                icon={<Shield />}
                title="Last line of defence"
                description="Share of goals conceded while the player was last back"
            />
            <CardBody className="space-y-3">
                {isLoading && !data ? (
                    Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)
                ) : rows.length === 0 ? (
                    <p className="text-subtle py-6 text-center text-sm">No data yet</p>
                ) : (
                    rows.map((r) => (
                        <div key={r.name} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3">
                            <span className="text-foreground truncate text-sm font-medium">{r.name}</span>
                            <div className="flex flex-col gap-1">
                                <div className="text-subtle tabular flex justify-between text-[11px]">
                                    <span>
                                        {r.goalsAsLastDefender} of {r.totalGoalsConceded} conceded
                                    </span>
                                    <span>{r.totalSaves} saves</span>
                                </div>
                                <div className="bg-surface-3 h-1.5 overflow-hidden rounded-full">
                                    <div className="bg-loss h-full rounded-full" style={{ width: `${r.pct}%` }} />
                                </div>
                            </div>
                            <span className="text-loss tabular text-right text-sm font-semibold">
                                {r.pct.toFixed(0)}%
                            </span>
                        </div>
                    ))
                )}
            </CardBody>
        </Card>
    );
}

export function Playstyle(): React.ReactElement {
    return (
        <div className="space-y-8">
            <FieldPositioning />
            <Distributions />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Demos />
                <LastDefender />
            </div>
        </div>
    );
}
