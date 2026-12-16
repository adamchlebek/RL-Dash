'use client';

import { useMemo } from 'react';
import { area, curveBasis } from 'd3-shape';

/** [match seconds, chance of scoring 0–1] */
export type MomentumPoint = [number, number];

export interface MomentumGoal {
    t: number;
    team: number;
    scorer: string;
}

const W = 1000;

/**
 * Scoring-threat river: blue pressure rises above the axis, orange falls below.
 * Pure shapes in a stretched SVG; all text is HTML so it never distorts.
 */
export function Momentum({
    blue,
    orange,
    goals,
    total,
    height = 170
}: {
    blue: MomentumPoint[];
    orange: MomentumPoint[];
    goals: MomentumGoal[];
    total: number;
    height?: number;
}): React.ReactElement {
    const mid = height / 2;
    const { bluePath, orangePath } = useMemo(() => {
        const peak = Math.max(0.12, ...blue.map((p) => p[1]), ...orange.map((p) => p[1]));
        const x = (t: number) => (t / Math.max(1, total)) * W;
        const y = (v: number) => (v / peak) * (mid - 8);
        return {
            bluePath: area<MomentumPoint>()
                .x((d) => x(d[0]))
                .y0(mid)
                .y1((d) => mid - y(d[1]))
                .curve(curveBasis)(blue),
            orangePath: area<MomentumPoint>()
                .x((d) => x(d[0]))
                .y0(mid)
                .y1((d) => mid + y(d[1]))
                .curve(curveBasis)(orange)
        };
    }, [blue, orange, total, mid]);

    // Stagger a goal label when it would collide with the previous one on the same side.
    const bumps: number[] = [];
    goals.forEach((g, i) => {
        const j = goals.slice(0, i).findLastIndex((o) => o.team === g.team);
        const close = j >= 0 && Math.abs(goals[j].t - g.t) / Math.max(1, total) < 0.1;
        bumps.push(close && bumps[j] === 0 ? 15 : 0);
    });

    return (
        <div className="relative" style={{ height }}>
            <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                <defs>
                    <linearGradient id="mo-blue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="var(--blue)" stopOpacity="0.85" />
                        <stop offset="1" stopColor="var(--blue)" stopOpacity="0.1" />
                    </linearGradient>
                    <linearGradient id="mo-orange" x1="0" y1="1" x2="0" y2="0">
                        <stop offset="0" stopColor="var(--orange)" stopOpacity="0.85" />
                        <stop offset="1" stopColor="var(--orange)" stopOpacity="0.1" />
                    </linearGradient>
                </defs>
                {bluePath && <path d={bluePath} fill="url(#mo-blue)" />}
                {orangePath && <path d={orangePath} fill="url(#mo-orange)" />}
                <line x1={0} x2={W} y1={mid} y2={mid} stroke="rgb(255 255 255 / 0.18)" vectorEffect="non-scaling-stroke" />
                {goals.map((g, i) => {
                    const gx = (g.t / Math.max(1, total)) * W;
                    return (
                        <line
                            key={i}
                            x1={gx}
                            x2={gx}
                            y1={g.team === 0 ? 4 : mid}
                            y2={g.team === 0 ? mid : height - 4}
                            stroke={g.team === 0 ? 'var(--blue)' : 'var(--orange)'}
                            strokeDasharray="3 3"
                            vectorEffect="non-scaling-stroke"
                        />
                    );
                })}
            </svg>
            {goals.map((g, i) => {
                const pct = (g.t / Math.max(1, total)) * 100;
                const right = pct > 85;
                const bump = bumps[i];
                return (
                    <span
                        key={i}
                        className={`pointer-events-none absolute text-[11px] font-medium whitespace-nowrap ${g.team === 0 ? 'top-0 text-blue' : 'bottom-0 text-orange'}`}
                        style={{
                            ...(right ? { right: `calc(${100 - pct}% + 5px)` } : { left: `calc(${pct}% + 5px)` }),
                            ...(g.team === 0 ? { top: bump } : { bottom: bump })
                        }}
                    >
                        {g.scorer}
                    </span>
                );
            })}
        </div>
    );
}
