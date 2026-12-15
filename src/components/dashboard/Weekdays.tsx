'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays } from 'lucide-react';
import { useApi } from '@/lib/api';
import { viewerTimeZone } from '@/lib/format';
import type { WeekdayBreakdown } from '@/lib/insights';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar, EmptyState, Skeleton } from '@/components/ui/misc';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useMinGames } from './Insights';

/** Tint scales with distance from a coin flip: deeper green above 50%, deeper red below. */
function cellStyle(winRate: number, games: number, min: number): React.CSSProperties | undefined {
    if (games === 0) return undefined;
    const strength = Math.min(1, Math.abs(winRate - 50) / 35);
    const pct = Math.round((games < min ? 6 : 10) + strength * (games < min ? 14 : 45));
    return {
        background: `color-mix(in oklab, var(${winRate >= 50 ? '--win' : '--loss'}) ${pct}%, transparent)`
    };
}

/** Everyone's win rate by day of the week, with each person's best and worst day. */
export function WeekdayGrid(): React.ReactElement {
    const [minGames] = useMinGames();
    // Resolve the timezone after mount so the server render and first client render agree.
    const [tz, setTz] = useState<string | null>(null);
    useEffect(() => setTz(viewerTimeZone()), []);

    const { data, isLoading, error } = useApi<WeekdayBreakdown>(
        tz ? `/api/stats/weekdays?tz=${encodeURIComponent(tz)}&minGames=${minGames}` : null
    );

    const header = (
        <CardHeader
            title="Best & worst days"
            icon={<CalendarDays />}
            description={
                data
                    ? `Win rate by day of the week (${data.timeZone.replace(/_/g, ' ')}) · best/worst need ${minGames}+ games that day`
                    : 'Win rate by day of the week'
            }
        />
    );

    if (!data && (isLoading || !tz)) {
        return (
            <Card>
                {header}
                <div className="space-y-2 p-5">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-10 w-full" />
                    ))}
                </div>
            </Card>
        );
    }

    if (error || !data || data.players.length === 0) {
        return (
            <Card>
                {header}
                <EmptyState
                    icon={<CalendarDays />}
                    title={error ? "Couldn't load weekday stats" : 'No games yet'}
                    description={
                        error?.message ?? 'Upload some replays to see who shows up on which day.'
                    }
                />
            </Card>
        );
    }

    const days = data.overall.map((d) => d.label);
    const busiest = Math.max(1, ...data.overall.map((d) => d.games));

    return (
        <Card>
            {header}
            <div className="scrollbar-thin overflow-x-auto px-5 pt-3 pb-5">
                <table className="w-full min-w-[720px] border-separate border-spacing-1 text-sm">
                    <thead>
                        <tr className="text-subtle text-[11px] tracking-wider uppercase">
                            <th className="py-1.5 pr-3 text-left font-medium">Player</th>
                            {days.map((d) => (
                                <th key={d} className="w-[9%] py-1.5 text-center font-medium">
                                    {d}
                                </th>
                            ))}
                            <th className="py-1.5 pl-3 text-left font-medium">Best</th>
                            <th className="py-1.5 pl-1 text-left font-medium">Worst</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.players.map((p) => (
                            <tr key={p.id} className="tabular">
                                <td className="py-1 pr-3">
                                    <Link
                                        href={`/players/${p.id}`}
                                        className="text-foreground hover:text-accent flex items-center gap-2 font-medium whitespace-nowrap"
                                    >
                                        <Avatar name={p.name} src={p.imageUrl} size={24} />
                                        {p.name}
                                    </Link>
                                </td>
                                {p.days.map((d) => {
                                    const isBest = p.best?.label === d.label;
                                    const isWorst = p.worst?.label === d.label;
                                    const thin = d.games < minGames;
                                    return (
                                        <td
                                            key={d.label}
                                            style={cellStyle(d.winRate, d.games, minGames)}
                                            title={`${p.name} on ${d.label}: ${d.wins}–${d.games - d.wins} over ${d.games} game${d.games === 1 ? '' : 's'}`}
                                            className={cn(
                                                'rounded-md px-1 py-1.5 text-center',
                                                d.games === 0 && 'bg-surface-2',
                                                isBest && 'ring-win ring-2',
                                                isWorst && 'ring-loss ring-2'
                                            )}
                                        >
                                            <div
                                                className={cn(
                                                    'text-xs font-semibold',
                                                    d.games === 0
                                                        ? 'text-subtle'
                                                        : thin
                                                          ? 'text-muted'
                                                          : 'text-foreground'
                                                )}
                                            >
                                                {d.games === 0 ? '–' : `${d.winRate.toFixed(0)}%`}
                                            </div>
                                            <div className="text-subtle text-[10px]">
                                                {d.games > 0 ? `${d.games} gp` : ' '}
                                            </div>
                                        </td>
                                    );
                                })}
                                <td className="py-1 pl-3">
                                    {p.best ? (
                                        <Badge tone="win">
                                            {p.best.label} {p.best.winRate.toFixed(0)}%
                                        </Badge>
                                    ) : (
                                        <span className="text-subtle text-xs">–</span>
                                    )}
                                </td>
                                <td className="py-1 pl-1">
                                    {p.worst ? (
                                        <Badge tone="loss">
                                            {p.worst.label} {p.worst.winRate.toFixed(0)}%
                                        </Badge>
                                    ) : (
                                        <span className="text-subtle text-xs">–</span>
                                    )}
                                </td>
                            </tr>
                        ))}
                        {/* How busy each day is, group-wide */}
                        <tr>
                            <td className="text-subtle pt-3 pr-3 text-[11px] tracking-wider uppercase">
                                Games played
                            </td>
                            {data.overall.map((d) => (
                                <td key={d.label} className="pt-3 align-bottom">
                                    <div className="bg-surface-3 mx-auto flex h-8 w-full max-w-12 items-end overflow-hidden rounded-md">
                                        <div
                                            className="bg-accent/70 w-full"
                                            style={{ height: `${(d.games / busiest) * 100}%` }}
                                        />
                                    </div>
                                    <div className="text-muted tabular mt-1 text-center text-[10px]">
                                        {d.games}
                                    </div>
                                </td>
                            ))}
                            <td colSpan={2} />
                        </tr>
                    </tbody>
                </table>
            </div>
        </Card>
    );
}
