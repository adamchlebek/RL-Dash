'use client';

import { useState } from 'react';
import { Bomb, Compass, Gauge, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Segmented } from '@/components/ui/misc';
import type { GameDetailsResult } from '@/lib/gameDetails';

type Tab = 'boost' | 'movement' | 'positioning' | 'demos';
type Player = GameDetailsResult['teams']['blue']['players'][number];

const int = (v: number) => Math.round(v).toLocaleString();
const secs = (v: number) => `${Math.round(v)}s`;

const columns: Record<Tab, { label: string; get: (p: Player) => number; fmt: (v: number) => string }[]> = {
    boost: [
        { label: 'BPM', get: (p) => p.stats.boost.bpm, fmt: int },
        { label: 'Collected', get: (p) => p.stats.boost.amountCollected, fmt: int },
        { label: 'Stolen', get: (p) => p.stats.boost.amountStolen, fmt: int },
        { label: 'Time empty', get: (p) => p.stats.boost.timeEmpty, fmt: secs },
        { label: 'Time full', get: (p) => p.stats.boost.timeFull, fmt: secs }
    ],
    movement: [
        { label: 'Distance', get: (p) => p.stats.movement.totalDistance, fmt: (v) => `${v.toFixed(2)} mi` },
        { label: 'Supersonic', get: (p) => p.stats.movement.timeSupersonic, fmt: secs },
        { label: 'On ground', get: (p) => p.stats.movement.timeOnGround, fmt: secs },
        { label: 'In air', get: (p) => p.stats.movement.timeInAir, fmt: secs }
    ],
    positioning: [
        { label: 'Avg dist. to ball', get: (p) => p.stats.positioning.avgDistanceToBall, fmt: int },
        { label: 'Defensive half', get: (p) => p.stats.positioning.timeDefensiveHalf, fmt: secs },
        { label: 'Offensive half', get: (p) => p.stats.positioning.timeOffensiveHalf, fmt: secs },
        { label: 'Behind ball', get: (p) => p.stats.positioning.timeBehindBall, fmt: secs },
        { label: 'In front of ball', get: (p) => p.stats.positioning.timeInfrontBall, fmt: secs }
    ],
    demos: [
        { label: 'Inflicted', get: (p) => p.stats.demos.inflicted, fmt: int },
        { label: 'Taken', get: (p) => p.stats.demos.taken, fmt: int },
        {
            label: 'Net',
            get: (p) => p.stats.demos.inflicted - p.stats.demos.taken,
            fmt: (v) => (v > 0 ? `+${v}` : String(v))
        }
    ]
};

/** All players from both teams, one stat category at a time; the leader in each column is marked. */
export function PlayerAdvancedStats({ game }: { game: GameDetailsResult }): React.ReactElement {
    const [tab, setTab] = useState<Tab>('boost');
    const players: (Player & { team: 'blue' | 'orange' })[] = [
        ...game.teams.blue.players.map((p) => ({ ...p, team: 'blue' as const })),
        ...game.teams.orange.players.map((p) => ({ ...p, team: 'orange' as const }))
    ];
    const cols = columns[tab];
    const max = cols.map((c) => Math.max(...players.map((p) => c.get(p))));

    return (
        <div className="space-y-4">
            <Segmented
                size="sm"
                value={tab}
                onChange={setTab}
                options={[
                    { value: 'boost', label: (<><Zap /> Boost</>) },
                    { value: 'movement', label: (<><Gauge /> Movement</>) },
                    { value: 'positioning', label: (<><Compass /> Positioning</>) },
                    { value: 'demos', label: (<><Bomb /> Demos</>) }
                ]}
            />
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="text-subtle text-[11px] tracking-wider uppercase">
                            <th className="py-2 pr-3 text-left font-medium">Player</th>
                            {cols.map((c) => (
                                <th key={c.label} className="px-2 py-2 text-right font-medium whitespace-nowrap">
                                    {c.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-border divide-y">
                        {players.map((p) => (
                            <tr key={`${p.team}-${p.name}`} className="tabular">
                                <td className="py-2.5 pr-3">
                                    <span className="text-foreground flex items-center gap-2 font-medium">
                                        <span
                                            className={cn(
                                                'h-2 w-2 shrink-0 rounded-full',
                                                p.team === 'blue' ? 'bg-blue-team' : 'bg-orange-team'
                                            )}
                                        />
                                        {p.name}
                                    </span>
                                </td>
                                {cols.map((c, i) => {
                                    const v = c.get(p);
                                    const lead = players.length > 1 && v === max[i] && v !== 0;
                                    return (
                                        <td
                                            key={c.label}
                                            className={cn(
                                                'px-2 py-2.5 text-right',
                                                lead ? 'text-foreground font-semibold' : 'text-muted'
                                            )}
                                        >
                                            {lead && <span className="text-gold mr-1">●</span>}
                                            {c.fmt(v)}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
