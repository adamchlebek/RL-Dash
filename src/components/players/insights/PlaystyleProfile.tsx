'use client';

import { Bomb, Crosshair, Gauge, MapPin, Shield, Zap } from 'lucide-react';
import type { PlayerAverages, PlayerInsights } from '@/lib/insights';
import { Card, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type Key = keyof PlayerAverages;

interface Metric {
    key: Key;
    label: string;
    fmt: (v: number) => string;
    lowerIsBetter?: boolean;
}

const num = (d: number) => (v: number) => v.toFixed(d);
const pctFmt = (v: number) => `${v.toFixed(1)}%`;

const GROUPS: { title: string; icon: React.ReactNode; metrics: Metric[] }[] = [
    {
        title: 'Offense',
        icon: <Crosshair />,
        metrics: [
            { key: 'score', label: 'Score', fmt: num(0) },
            { key: 'goals', label: 'Goals / game', fmt: num(2) },
            { key: 'assists', label: 'Assists / game', fmt: num(2) },
            { key: 'shots', label: 'Shots / game', fmt: num(2) },
            { key: 'shootingPct', label: 'Shooting', fmt: pctFmt },
            { key: 'mvpRate', label: 'MVP rate', fmt: pctFmt }
        ]
    },
    {
        title: 'Defense',
        icon: <Shield />,
        metrics: [
            { key: 'saves', label: 'Saves / game', fmt: num(2) },
            { key: 'mostBackPct', label: 'Time as last man', fmt: pctFmt },
            { key: 'behindBallPct', label: 'Behind the ball', fmt: pctFmt },
            { key: 'lastDefenderGoals', label: 'Conceded as last man', fmt: num(2), lowerIsBetter: true }
        ]
    },
    {
        title: 'Boost',
        icon: <Zap />,
        metrics: [
            { key: 'boostBpm', label: 'Boost / minute', fmt: num(0) },
            { key: 'boostAvgAmount', label: 'Avg boost held', fmt: num(1) },
            { key: 'boostStolen', label: 'Stolen / game', fmt: num(0) },
            { key: 'zeroBoostPct', label: 'Time on 0 boost', fmt: pctFmt, lowerIsBetter: true },
            { key: 'fullBoostPct', label: 'Time on full boost', fmt: pctFmt }
        ]
    },
    {
        title: 'Movement',
        icon: <Gauge />,
        metrics: [
            { key: 'avgSpeed', label: 'Avg speed', fmt: (v) => `${v.toFixed(0)} uu/s` },
            { key: 'supersonicPct', label: 'Supersonic', fmt: pctFmt },
            { key: 'lowAirPct', label: 'Low air', fmt: pctFmt },
            { key: 'highAirPct', label: 'High air', fmt: pctFmt },
            { key: 'powerslides', label: 'Powerslides / game', fmt: num(0) },
            { key: 'distanceKm', label: 'Distance / game', fmt: (v) => `${v.toFixed(1)} km` }
        ]
    },
    {
        title: 'Positioning',
        icon: <MapPin />,
        metrics: [
            { key: 'defThirdPct', label: 'Defensive third', fmt: pctFmt },
            { key: 'neutralThirdPct', label: 'Neutral third', fmt: pctFmt },
            { key: 'offThirdPct', label: 'Offensive third', fmt: pctFmt },
            { key: 'closestToBallPct', label: 'Closest to ball', fmt: pctFmt },
            { key: 'mostForwardPct', label: 'Most forward', fmt: pctFmt },
            { key: 'avgDistToBall', label: 'Distance to ball', fmt: (v) => `${v.toFixed(0)} uu` }
        ]
    },
    {
        title: 'Aggression',
        icon: <Bomb />,
        metrics: [
            { key: 'demos', label: 'Demos / game', fmt: num(2) },
            { key: 'demosTaken', label: 'Demoed / game', fmt: num(2), lowerIsBetter: true }
        ]
    }
];

/**
 * "#2 of 8" label from a percentile where higher = more of the stat. In a
 * friend group a rank reads truer than "Top 1%".
 */
function rankLabel(pctile: number | undefined, of: number, lowerIsBetter?: boolean) {
    if (pctile == null || of < 2) return null;
    const better = lowerIsBetter ? 100 - pctile : pctile;
    const tone = better >= 67 ? 'good' : better <= 33 ? 'bad' : 'mid';
    const rank = Math.round(((100 - better) / 100) * (of - 1)) + 1;
    return { label: `#${rank} of ${of}`, tone, better };
}

function MetricRow({
    metric,
    value,
    group,
    pctile,
    rankedOf
}: {
    metric: Metric;
    value: number;
    group: number;
    pctile?: number;
    rankedOf: number;
}): React.ReactElement {
    const max = Math.max(value, group, 0.0001) * 1.3;
    const fill = (value / max) * 100;
    const tick = (group / max) * 100;
    const rank = rankLabel(pctile, rankedOf, metric.lowerIsBetter);
    const aboveGroup = value >= group;
    const good = metric.lowerIsBetter ? !aboveGroup : aboveGroup;

    return (
        <div className="py-2">
            <div className="flex items-baseline justify-between gap-3">
                <span className="text-muted truncate text-xs">
                    {metric.label}
                    {metric.lowerIsBetter && <span className="text-subtle"> · lower is better</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                    {rank && (
                        <span
                            className={cn(
                                'rounded px-1.5 py-px text-[10px] font-semibold',
                                rank.tone === 'good' && 'bg-win-soft text-win',
                                rank.tone === 'bad' && 'bg-loss-soft text-loss',
                                rank.tone === 'mid' && 'bg-surface-2 text-muted'
                            )}
                            title={`Better than ${rank.better}% of players`}
                        >
                            {rank.label}
                        </span>
                    )}
                    <span className="text-foreground tabular text-sm font-semibold">{metric.fmt(value)}</span>
                </span>
            </div>
            <div
                className="bg-surface-3 relative mt-1.5 h-1.5 rounded-full"
                title={`Group average: ${metric.fmt(group)}`}
            >
                <div
                    className={cn(
                        'h-full rounded-full transition-[width] duration-700',
                        good ? 'bg-accent' : 'bg-border-strong'
                    )}
                    style={{ width: `${fill}%` }}
                />
                <div
                    className="bg-foreground absolute -top-1 h-3.5 w-0.5 rounded-full"
                    style={{ left: `calc(${tick}% - 1px)` }}
                    aria-hidden
                />
            </div>
        </div>
    );
}

export function PlaystyleProfile({ insights }: { insights: PlayerInsights }): React.ReactElement {
    const { averages, groupAverages, percentiles, rankedOf } = insights;
    return (
        <div>
            <div className="text-muted mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <span className="flex items-center gap-1.5">
                    <span className="bg-accent h-1.5 w-4 rounded-full" /> Ahead of the group
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="bg-border-strong h-1.5 w-4 rounded-full" /> Behind the group
                </span>
                <span className="flex items-center gap-1.5">
                    <span className="bg-foreground h-3 w-0.5 rounded-full" /> Group average
                </span>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {GROUPS.map((g) => (
                    <Card key={g.title}>
                        <CardHeader title={g.title} icon={g.icon} />
                        <div className="divide-border divide-y px-5 pt-2 pb-3">
                            {g.metrics.map((m) => (
                                <MetricRow
                                    key={m.key}
                                    metric={m}
                                    value={averages[m.key]}
                                    group={groupAverages[m.key]}
                                    pctile={percentiles[m.key]}
                                    rankedOf={rankedOf}
                                />
                            ))}
                        </div>
                    </Card>
                ))}
            </div>
        </div>
    );
}
