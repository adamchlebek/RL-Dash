'use client';

import { CalendarDays } from 'lucide-react';
import type { PlayerInsights } from '@/lib/insights';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type Split = PlayerInsights['splits']['weekdays'][number];

const MIN_DAY_GAMES = 3;
const FULL_DAY: Record<string, string> = {
    Mon: 'Monday',
    Tue: 'Tuesday',
    Wed: 'Wednesday',
    Thu: 'Thursday',
    Fri: 'Friday',
    Sat: 'Saturday',
    Sun: 'Sunday'
};

export function pickBestWorst(
    days: Split[],
    min = MIN_DAY_GAMES
): { best: Split | null; worst: Split | null } {
    const eligible = days.filter((d) => d.games >= min);
    if (eligible.length === 0) return { best: null, worst: null };
    const by = (cmp: (a: Split, b: Split) => boolean) =>
        eligible.reduce((a, b) =>
            cmp(b, a) || (b.winRate === a.winRate && b.games > a.games) ? b : a
        );
    const best = by((b, a) => b.winRate > a.winRate);
    const worst = eligible.length > 1 ? by((b, a) => b.winRate < a.winRate) : null;
    return { best, worst: worst && worst.label !== best.label ? worst : null };
}

/** Win rate by day of the week, with best/worst day called out. */
export function WeekdayBars({ days }: { days: Split[] }): React.ReactElement {
    const { best, worst } = pickBestWorst(days);
    const maxGames = Math.max(1, ...days.map((d) => d.games));

    return (
        <Card className="lg:col-span-4">
            <CardHeader
                title="Days of the week"
                icon={<CalendarDays />}
                description={`Win rate by day in your timezone · best/worst need ${MIN_DAY_GAMES}+ games`}
                action={
                    <div className="hidden flex-wrap justify-end gap-1.5 sm:flex">
                        {best && (
                            <Badge tone="win">
                                Best: {FULL_DAY[best.label]} {best.winRate.toFixed(0)}%
                            </Badge>
                        )}
                        {worst && (
                            <Badge tone="loss">
                                Worst: {FULL_DAY[worst.label]} {worst.winRate.toFixed(0)}%
                            </Badge>
                        )}
                    </div>
                }
            />
            <div className="px-5 pt-4 pb-5">
                <div className="relative grid h-44 grid-cols-7 items-end gap-2 sm:gap-4">
                    {/* 50% reference line */}
                    <div className="border-border-strong pointer-events-none absolute inset-x-0 bottom-1/2 border-t border-dashed" />
                    <span className="text-subtle pointer-events-none absolute right-0 bottom-1/2 translate-y-[-2px] text-[10px]">
                        50%
                    </span>
                    {days.map((d) => {
                        const thin = d.games < MIN_DAY_GAMES;
                        const isBest = best?.label === d.label;
                        const isWorst = worst?.label === d.label;
                        return (
                            <div
                                key={d.label}
                                className="group relative flex h-full flex-col justify-end"
                                title={`${FULL_DAY[d.label]}: ${d.wins}–${d.games - d.wins} (${d.winRate.toFixed(0)}%) over ${d.games} game${d.games === 1 ? '' : 's'}`}
                            >
                                <span
                                    className={cn(
                                        'tabular mb-1 text-center text-xs font-semibold',
                                        d.games === 0 ? 'text-subtle' : 'text-foreground'
                                    )}
                                >
                                    {d.games === 0 ? '–' : `${d.winRate.toFixed(0)}%`}
                                </span>
                                <div
                                    className={cn(
                                        'w-full rounded-t-md transition-[height,opacity] duration-700',
                                        d.winRate >= 50 ? 'bg-win' : 'bg-loss',
                                        thin && 'opacity-35',
                                        (isBest || isWorst) &&
                                            'ring-foreground/40 ring-2 ring-offset-2 ring-offset-[var(--surface)]'
                                    )}
                                    style={{
                                        height:
                                            d.games === 0 ? 2 : `${Math.max(4, d.winRate) * 0.82}%`
                                    }}
                                />
                            </div>
                        );
                    })}
                </div>
                <div className="mt-2 grid grid-cols-7 gap-2 sm:gap-4">
                    {days.map((d) => (
                        <div key={d.label} className="text-center">
                            <div
                                className={cn(
                                    'text-xs font-medium',
                                    best?.label === d.label
                                        ? 'text-win'
                                        : worst?.label === d.label
                                          ? 'text-loss'
                                          : 'text-muted'
                                )}
                            >
                                {d.label}
                            </div>
                            {/* Games-played strip shows where the sample is thin */}
                            <div className="bg-surface-3 mx-auto mt-1.5 h-1 w-full max-w-10 overflow-hidden rounded-full">
                                <div
                                    className="bg-subtle h-full"
                                    style={{ width: `${(d.games / maxGames) * 100}%` }}
                                />
                            </div>
                            <div className="text-subtle tabular mt-1 text-[10px]">{d.games} gp</div>
                        </div>
                    ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 sm:hidden">
                    {best && <Badge tone="win">Best: {FULL_DAY[best.label]}</Badge>}
                    {worst && <Badge tone="loss">Worst: {FULL_DAY[worst.label]}</Badge>}
                </div>
            </div>
        </Card>
    );
}
