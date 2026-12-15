'use client';

import { cn } from '@/lib/utils';
import type { GameDetailsResult } from '@/lib/gameDetails';

type Team = GameDetailsResult['teams']['blue'];

interface Row {
    label: string;
    blue: number;
    orange: number;
    format: (v: number) => string;
    /** Lower is better (e.g. nothing here yet, kept for future rows). */
    invert?: boolean;
}

const int = (v: number) => Math.round(v).toLocaleString();
const pctFmt = (v: number) => `${Math.round(v * 100)}%`;
const secs = (v: number) => `${Math.round(v)}s`;
const miles = (v: number) => `${v.toFixed(1)} mi`;

function rows(b: Team, o: Team): Row[] {
    return [
        { label: 'Possession', blue: b.possession, orange: o.possession, format: pctFmt },
        { label: 'Shots', blue: b.shots, orange: o.shots, format: int },
        {
            label: 'Shooting %',
            blue: b.shootingPercentage,
            orange: o.shootingPercentage,
            format: pctFmt
        },
        { label: 'Saves', blue: b.saves, orange: o.saves, format: int },
        { label: 'Assists', blue: b.assists, orange: o.assists, format: int },
        { label: 'Demos', blue: b.stats.demos.inflicted, orange: o.stats.demos.inflicted, format: int },
        { label: 'Boost BPM', blue: b.stats.boost.bpm, orange: o.stats.boost.bpm, format: int },
        {
            label: 'Boost collected',
            blue: b.stats.boost.amountCollected,
            orange: o.stats.boost.amountCollected,
            format: int
        },
        {
            label: 'Boost stolen',
            blue: b.stats.boost.amountStolen,
            orange: o.stats.boost.amountStolen,
            format: int
        },
        {
            label: 'Supersonic time',
            blue: b.stats.movement.timeSupersonic,
            orange: o.stats.movement.timeSupersonic,
            format: secs
        },
        {
            label: 'Distance',
            blue: b.stats.movement.totalDistance,
            orange: o.stats.movement.totalDistance,
            format: miles
        },
        {
            label: 'Time in defensive half',
            blue: b.stats.positioning.timeDefensiveHalf,
            orange: o.stats.positioning.timeDefensiveHalf,
            format: secs
        },
        {
            label: 'Time in offensive half',
            blue: b.stats.positioning.timeOffensiveHalf,
            orange: o.stats.positioning.timeOffensiveHalf,
            format: secs
        }
    ];
}

/** Mirrored bars: blue grows left from center, orange grows right. */
export function TeamComparison({ game }: { game: GameDetailsResult }): React.ReactElement {
    return (
        <div className="space-y-3.5">
            {rows(game.teams.blue, game.teams.orange).map((r) => {
                const total = r.blue + r.orange;
                const bShare = total > 0 ? r.blue / total : 0.5;
                const oShare = total > 0 ? r.orange / total : 0.5;
                const bLead = r.invert ? r.blue < r.orange : r.blue > r.orange;
                const oLead = r.invert ? r.orange < r.blue : r.orange > r.blue;
                return (
                    <div key={r.label}>
                        <div className="mb-1.5 flex items-baseline justify-between text-sm">
                            <span
                                className={cn(
                                    'tabular font-mono font-semibold',
                                    bLead ? 'text-blue-team' : 'text-muted'
                                )}
                            >
                                {r.format(r.blue)}
                            </span>
                            <span className="text-muted text-xs">{r.label}</span>
                            <span
                                className={cn(
                                    'tabular font-mono font-semibold',
                                    oLead ? 'text-orange-team' : 'text-muted'
                                )}
                            >
                                {r.format(r.orange)}
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                            <div className="bg-surface-3 flex h-1.5 justify-end overflow-hidden rounded-l-full">
                                <div
                                    className={cn(
                                        'bg-blue-team h-full rounded-l-full transition-[width] duration-700',
                                        !bLead && 'opacity-50'
                                    )}
                                    style={{ width: `${bShare * 100}%` }}
                                />
                            </div>
                            <div className="bg-surface-3 h-1.5 overflow-hidden rounded-r-full">
                                <div
                                    className={cn(
                                        'bg-orange-team h-full rounded-r-full transition-[width] duration-700',
                                        !oLead && 'opacity-50'
                                    )}
                                    style={{ width: `${oShare * 100}%` }}
                                />
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
