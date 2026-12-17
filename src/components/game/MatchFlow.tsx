'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Bomb, Box, Car, Crosshair, Goal, Plane, RotateCcw, Shield, Wind } from 'lucide-react';
import { Momentum, MomentumBars, type MomentumGoal, type MomentumPoint } from '@/components/charts/Momentum';
import { Face } from './ui';
import { fmtClock } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface FlowPlayer {
    name: string;
    img?: string | null;
    team: number;
}

export interface FlowEvent {
    id: string;
    /** match seconds */
    t: number;
    type: FlowType;
    team: number;
    who: number | null;
    target: number | null;
    detail?: string;
    /** 3D viewer link at this moment */
    href: string;
}

export type FlowType = 'goal' | 'shot' | 'save' | 'demo' | 'flick' | 'flip_reset' | 'air_dribble' | 'big_hit';

const TYPES: Record<FlowType, { label: string; icon: React.ReactNode; color: string; on: boolean }> = {
    goal: { label: 'Goals', icon: <Goal />, color: '#f4f4f5', on: true },
    shot: { label: 'Shots', icon: <Crosshair />, color: '#fbbf24', on: false },
    save: { label: 'Saves', icon: <Shield />, color: '#22d3ee', on: true },
    demo: { label: 'Demos', icon: <Bomb />, color: '#ff4f5e', on: true },
    big_hit: { label: 'Big hits', icon: <Car />, color: '#ffcf4a', on: true },
    flick: { label: 'Flicks', icon: <Wind />, color: '#f472b6', on: true },
    flip_reset: { label: 'Flip resets', icon: <RotateCcw />, color: '#a99dff', on: true },
    air_dribble: { label: 'Air dribbles', icon: <Plane />, color: '#34d399', on: true }
};

const SINGULAR: Record<FlowType, string> = {
    goal: 'Goal',
    shot: 'Shot',
    save: 'Save',
    demo: 'Demo',
    big_hit: 'Big hit',
    flick: 'Flick',
    flip_reset: 'Flip reset',
    air_dribble: 'Air dribble'
};

const ROW = 26;
/** Markers closer than this share a row (in % of the width, tuned for ~720px+). */
const GAP = 3.6;

function stack(events: FlowEvent[], total: number) {
    const rows: number[] = [];
    return events.map((e) => {
        const p = (e.t / total) * 100;
        let r = rows.findIndex((last) => p - last >= GAP);
        if (r === -1) r = rows.length;
        rows[r] = p;
        return { e, p, r };
    });
}

export function MatchFlow({
    events,
    players,
    total,
    blue,
    orange,
    goals
}: {
    events: FlowEvent[];
    players: FlowPlayer[];
    total: number;
    blue: MomentumPoint[] | null;
    orange: MomentumPoint[] | null;
    goals: MomentumGoal[];
}): React.ReactElement {
    const present = useMemo(() => (Object.keys(TYPES) as FlowType[]).filter((k) => events.some((e) => e.type === k)), [events]);
    const [on, setOn] = useState<Set<FlowType>>(() => new Set(present.filter((k) => TYPES[k].on)));
    const [active, setActive] = useState<string | null>(null);
    const [hover, setHover] = useState<number | null>(null);
    const [view, setView] = useState<'momentum' | 'pressure'>('momentum');
    const ref = useRef<HTMLDivElement>(null);

    const shown = events.filter((e) => on.has(e.type));
    const top = stack(shown.filter((e) => e.team === 0), total);
    const bottom = stack(shown.filter((e) => e.team !== 0), total);
    const topRows = Math.max(1, ...top.map((m) => m.r + 1));
    const bottomRows = Math.max(1, ...bottom.map((m) => m.r + 1));
    const act = shown.find((e) => e.id === active);

    const minutes: number[] = [];
    for (let s = 60; s < total - 15; s += 60) minutes.push(s);

    const nearest = (pts: MomentumPoint[] | null, t: number) => {
        if (!pts?.length) return null;
        let best = pts[0];
        for (const p of pts) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p;
        return best[1];
    };
    const hb = hover != null ? nearest(blue, hover) : null;
    const ho = hover != null ? nearest(orange, hover) : null;

    const marker = ({ e, p, r }: { e: FlowEvent; p: number; r: number }, up: boolean) => {
        const T = TYPES[e.type];
        const isGoal = e.type === 'goal';
        const team = e.team === 0 ? 'var(--blue)' : 'var(--orange)';
        return (
            <Link
                key={e.id}
                href={e.href}
                prefetch={false}
                aria-label={`${SINGULAR[e.type]} at ${fmtClock(e.t)}`}
                onPointerEnter={() => setActive(e.id)}
                onPointerLeave={() => setActive((a) => (a === e.id ? null : a))}
                onFocus={() => setActive(e.id)}
                onBlur={() => setActive(null)}
                className={cn(
                    'absolute flex -translate-x-1/2 items-center justify-center rounded-full transition-transform hover:z-10 hover:scale-125 [&>svg]:h-3 [&>svg]:w-3',
                    isGoal ? 'h-[22px] w-[22px]' : 'h-5 w-5',
                    active === e.id && 'z-10 scale-125'
                )}
                style={{
                    left: `${p}%`,
                    [up ? 'bottom' : 'top']: 6 + r * ROW,
                    background: isGoal ? team : 'var(--ink-3)',
                    color: isGoal ? '#fff' : T.color,
                    boxShadow: `0 0 0 1.5px ${isGoal ? 'var(--ink-1)' : team}`
                }}
            >
                {T.icon}
            </Link>
        );
    };

    return (
        <div>
            <div className="mb-3 flex flex-wrap gap-1.5">
                {present.map((k) => {
                    const T = TYPES[k];
                    const enabled = on.has(k);
                    const count = events.filter((e) => e.type === k).length;
                    return (
                        <button
                            key={k}
                            type="button"
                            onClick={() =>
                                setOn((s) => {
                                    const n = new Set(s);
                                    if (n.has(k)) n.delete(k);
                                    else n.add(k);
                                    return n;
                                })
                            }
                            className={cn(
                                'flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors [&>svg]:h-3 [&>svg]:w-3',
                                enabled ? 'border-line-2 bg-ink-3 text-fg' : 'border-line text-fg-4 hover:text-fg-3'
                            )}
                        >
                            <span style={{ color: enabled ? T.color : undefined }} className="[&>svg]:h-3 [&>svg]:w-3">
                                {T.icon}
                            </span>
                            {T.label}
                            <span className="num text-fg-3">{count}</span>
                        </button>
                    );
                })}
                {blue && orange && (
                    <div className="bg-ink-2 ml-auto flex rounded-lg p-0.5 text-[12px]" role="tablist" aria-label="Chart">
                        {(
                            [
                                ['momentum', 'Momentum', 'Who was on top: each team\'s scoring threat, smoothed over about 20 seconds'],
                                ['pressure', 'Pressure', 'Second-by-second chance of each team scoring next']
                            ] as const
                        ).map(([k, l, t]) => (
                            <button
                                key={k}
                                type="button"
                                role="tab"
                                aria-selected={view === k}
                                title={t}
                                onClick={() => setView(k)}
                                className={cn(
                                    'rounded-md px-2.5 py-1 font-medium transition-colors',
                                    view === k ? 'bg-ink-4 text-fg' : 'text-fg-3 hover:text-fg-2'
                                )}
                            >
                                {l}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <div
                    ref={ref}
                    className="relative min-w-[680px]"
                    onPointerMove={(ev) => {
                        const r = ref.current!.getBoundingClientRect();
                        setHover(Math.max(0, Math.min(total, ((ev.clientX - r.left) / r.width) * total)));
                    }}
                    onPointerLeave={() => {
                        setHover(null);
                        setActive(null);
                    }}
                >
                    {blue && orange && (
                        <div className="mb-2">
                            {view === 'momentum' ? (
                                <MomentumBars blue={blue} orange={orange} goals={goals} total={total} />
                            ) : (
                                <Momentum blue={blue} orange={orange} goals={goals} total={total} />
                            )}
                        </div>
                    )}

                    <div className="relative" style={{ height: topRows * ROW + 8 }}>
                        {top.map((m) => marker(m, true))}
                    </div>
                    <div className="relative h-px bg-line-2" />
                    <div className="relative" style={{ height: bottomRows * ROW + 8 }}>
                        {bottom.map((m) => marker(m, false))}
                    </div>

                    <div className="relative mt-1 h-6 border-t border-line">
                        {minutes.map((s) => (
                            <span key={s} className="num absolute top-1 -translate-x-1/2 text-[11px] text-fg-4" style={{ left: `${(s / total) * 100}%` }}>
                                {fmtClock(s)}
                            </span>
                        ))}
                    </div>

                    {hover != null && (
                        <div className="pointer-events-none absolute inset-y-0 w-px bg-signal/50" style={{ left: `${(hover / total) * 100}%` }} />
                    )}
                    {hover != null && !act && hb != null && ho != null && (
                        <div
                            className="pointer-events-none absolute top-0 z-20 rounded-lg border border-line-2 bg-ink-2/95 px-2.5 py-1.5 text-[12px] shadow-lg"
                            style={{ left: `clamp(0px, calc(${(hover / total) * 100}% + 8px), calc(100% - 170px))` }}
                        >
                            <div className="text-fg-3">{fmtClock(hover)} · chance to score</div>
                            <div className="num font-medium">
                                <span className="text-blue">{(hb * 100).toFixed(0)}%</span>
                                <span className="mx-1.5 text-fg-4">vs</span>
                                <span className="text-orange">{(ho * 100).toFixed(0)}%</span>
                            </div>
                        </div>
                    )}
                    {act && <Tip e={act} players={players} total={total} />}
                </div>
            </div>
        </div>
    );
}

function Tip({ e, players, total }: { e: FlowEvent; players: FlowPlayer[]; total: number }): React.ReactElement {
    const who = e.who != null ? players[e.who] : null;
    const target = e.target != null ? players[e.target] : null;
    const p = (e.t / total) * 100;
    const T = TYPES[e.type];
    return (
        <div
            className="pointer-events-none absolute top-0 z-30 w-[220px] rounded-xl border border-line-2 bg-ink-2/95 p-3 shadow-xl backdrop-blur"
            style={{ left: `clamp(0px, calc(${p}% - 110px), calc(100% - 220px))` }}
        >
            <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
                <span style={{ color: e.type === 'goal' ? (e.team === 0 ? 'var(--blue)' : 'var(--orange)') : T.color }} className="[&>svg]:h-3.5 [&>svg]:w-3.5">
                    {T.icon}
                </span>
                {SINGULAR[e.type]}
                <span className="num ml-auto font-normal text-fg-3">{fmtClock(e.t)}</span>
            </div>
            {who && (
                <div className="flex items-center gap-2 text-[13px]">
                    <Face name={who.name} src={who.img} size={18} />
                    <span className={cn('truncate font-medium', who.team === 0 ? 'text-blue' : 'text-orange')}>{who.name}</span>
                </div>
            )}
            {target && (
                <div className="mt-1 flex items-center gap-2 text-[12px] text-fg-3">
                    <span>{e.type === 'goal' ? 'assist' : e.type === 'demo' || e.type === 'big_hit' ? 'on' : 'with'}</span>
                    <Face name={target.name} src={target.img} size={16} />
                    <span className="truncate text-fg-2">{target.name}</span>
                </div>
            )}
            {e.detail && <div className="mt-1.5 text-[12px] text-fg-3">{e.detail}</div>}
            <div className="mt-2 flex items-center gap-1.5 border-t border-line pt-2 text-[11.5px] text-[#a99dff]">
                <Box className="h-3 w-3" /> Click to watch in 3D
            </div>
        </div>
    );
}
