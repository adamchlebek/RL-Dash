'use client';

import { useMemo, useState } from 'react';
import { Map as MapIcon } from 'lucide-react';
import type { PlayerInsights } from '@/lib/insights';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Meter, Segmented } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { WeekdayBars } from './WeekdayBars';

type Split = PlayerInsights['splits']['maps'][number];

const MIN_MAP_GAMES = 3;

function SplitLine({ split }: { split: Split }): React.ReactElement {
    const losses = split.games - split.wins;
    return (
        <div>
            <div className="flex items-baseline justify-between gap-2">
                <span className="text-foreground text-sm font-medium">{split.label}</span>
                <span className="tabular text-xs">
                    <span className="text-foreground font-semibold">
                        {split.winRate.toFixed(0)}%
                    </span>
                    <span className="text-subtle">
                        {' '}
                        · {split.wins}–{losses}
                    </span>
                </span>
            </div>
            <Meter
                value={split.winRate}
                tone={split.winRate >= 50 ? 'win' : 'loss'}
                className="mt-1.5"
            />
        </div>
    );
}

function SplitCard({ title, splits }: { title: string; splits: Split[] }): React.ReactElement {
    // Called out only when both sides have games and they differ meaningfully.
    const [a, b] = splits;
    const delta = a && b ? Math.abs(a.winRate - b.winRate) : 0;
    const better = a && b ? (a.winRate >= b.winRate ? a : b) : null;
    return (
        <Card className="p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-muted text-xs font-semibold tracking-wider uppercase">
                    {title}
                </h3>
                {better && delta >= 8 && (
                    <Badge tone="accent">
                        +{delta.toFixed(0)} pts in {better.label.toLowerCase()}
                    </Badge>
                )}
            </div>
            {splits.length === 0 ? (
                <p className="text-subtle text-sm">No games</p>
            ) : (
                <div className="space-y-3">
                    {splits.map((s) => (
                        <SplitLine key={s.label} split={s} />
                    ))}
                </div>
            )}
        </Card>
    );
}

function MapsTable({ maps }: { maps: Split[] }): React.ReactElement {
    const [sort, setSort] = useState<'games' | 'winRate'>('games');
    const eligible = maps.filter((m) => m.games >= MIN_MAP_GAMES);
    const best =
        eligible.length > 1 ? eligible.reduce((x, y) => (y.winRate > x.winRate ? y : x)) : null;
    const worst =
        eligible.length > 1 ? eligible.reduce((x, y) => (y.winRate < x.winRate ? y : x)) : null;

    const rows = useMemo(
        () =>
            [...maps].sort((a, b) =>
                sort === 'games'
                    ? b.games - a.games || b.winRate - a.winRate
                    : b.winRate - a.winRate || b.games - a.games
            ),
        [maps, sort]
    );

    return (
        <Card className="lg:col-span-2">
            <CardHeader
                title="Maps"
                icon={<MapIcon />}
                description={`Best/worst need ${MIN_MAP_GAMES}+ games`}
                action={
                    <Segmented
                        size="sm"
                        value={sort}
                        onChange={setSort}
                        options={[
                            { value: 'games', label: 'Most played' },
                            { value: 'winRate', label: 'Win rate' }
                        ]}
                    />
                }
            />
            <div className="overflow-x-auto px-5 pt-3 pb-4">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="text-subtle text-[11px] tracking-wider uppercase">
                            <th className="py-2 text-left font-medium">Map</th>
                            <th className="px-2 py-2 text-right font-medium">Games</th>
                            <th className="px-2 py-2 text-right font-medium">W–L</th>
                            <th className="w-1/3 py-2 pl-3 text-left font-medium">Win rate</th>
                        </tr>
                    </thead>
                    <tbody className="divide-border divide-y">
                        {rows.map((m) => {
                            const isBest = best?.label === m.label;
                            const isWorst = worst?.label === m.label;
                            return (
                                <tr key={m.label} className="tabular">
                                    <td className="py-2.5 pr-2">
                                        <span className="text-foreground flex items-center gap-2 font-medium">
                                            {m.label}
                                            {isBest && <Badge tone="win">Best</Badge>}
                                            {isWorst && <Badge tone="loss">Worst</Badge>}
                                        </span>
                                    </td>
                                    <td className="text-muted px-2 py-2.5 text-right">{m.games}</td>
                                    <td className="px-2 py-2.5 text-right">
                                        <span className="text-win">{m.wins}</span>
                                        <span className="text-subtle">–</span>
                                        <span className="text-loss">{m.games - m.wins}</span>
                                    </td>
                                    <td className="py-2.5 pl-3">
                                        <div className="flex items-center gap-2">
                                            <Meter
                                                value={m.winRate}
                                                tone={m.winRate >= 50 ? 'win' : 'loss'}
                                                className={cn(
                                                    m.games < MIN_MAP_GAMES && 'opacity-50'
                                                )}
                                            />
                                            <span className="text-foreground w-10 shrink-0 text-right text-xs font-semibold">
                                                {m.winRate.toFixed(0)}%
                                            </span>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </Card>
    );
}

export function Splits({ splits }: { splits: PlayerInsights['splits'] }): React.ReactElement {
    return (
        <div className="grid gap-4 lg:grid-cols-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
                <SplitCard title="Team size" splits={splits.teamSize} />
                <SplitCard title="Team colour" splits={splits.color} />
                <SplitCard title="Overtime" splits={splits.overtime} />
                <SplitCard title="Margin" splits={splits.closeGames} />
            </div>
            <MapsTable maps={splits.maps} />
            <WeekdayBars days={splits.weekdays} />
        </div>
    );
}
