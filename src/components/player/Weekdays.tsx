'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const subscribe = () => () => {};

/** Win rate by weekday, in the viewer's timezone (so it renders on the client). */
export function Weekdays({ games }: { games: { at: string; won: boolean; goals: number; score: number }[] }): React.ReactElement {
    const ready = useSyncExternalStore(
        subscribe,
        () => true,
        () => false
    );
    const rows = DAYS.map((label) => ({ label, games: 0, wins: 0, goals: 0 }));
    if (ready)
        for (const g of games) {
            const d = (new Date(g.at).getDay() + 6) % 7;
            rows[d].games++;
            if (g.won) rows[d].wins++;
            rows[d].goals += g.goals;
        }
    const played = rows.filter((r) => r.games > 0);
    const rate = (r: (typeof rows)[number]) => r.wins / r.games;
    const best = played.length > 1 ? played.reduce((a, b) => (rate(b) > rate(a) || (rate(b) === rate(a) && b.games > a.games) ? b : a)) : null;
    const worst = played.length > 1 ? played.reduce((a, b) => (rate(b) < rate(a) || (rate(b) === rate(a) && b.games > a.games) ? b : a)) : null;

    return (
        <div className="flex flex-col gap-3">
            <div className="grid grid-cols-7 gap-1.5">
                {rows.map((r) => {
                    const pct = r.games ? (r.wins / r.games) * 100 : 0;
                    return (
                        <div key={r.label} className="flex flex-col items-center gap-1" title={r.games ? `${r.wins}–${r.games - r.wins}` : 'No games'}>
                            <div className="relative flex h-20 w-full items-end overflow-hidden rounded-md bg-ink-2">
                                {r.games > 0 && (
                                    <div className={cn('w-full rounded-md', pct >= 50 ? 'bg-[#34d399]/70' : 'bg-loss/60')} style={{ height: `${Math.max(6, pct)}%` }} />
                                )}
                            </div>
                            <span className={cn('text-[11.5px]', r === best ? 'font-semibold text-[#34d399]' : r === worst ? 'font-semibold text-loss' : 'text-fg-3')}>{r.label}</span>
                            <span className="num text-[11px] text-fg-4">{r.games ? `${pct.toFixed(0)}%` : '–'}</span>
                        </div>
                    );
                })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-fg-3">
                {best && worst && best !== worst ? (
                    <>
                        <span>
                            Best: <span className="text-[#34d399]">{best.label}</span> ({best.wins}–{best.games - best.wins})
                        </span>
                        <span>
                            Worst: <span className="text-loss">{worst.label}</span> ({worst.wins}–{worst.games - worst.wins})
                        </span>
                    </>
                ) : (
                    <span>{ready ? 'Play on more days to see a best and worst' : ' '}</span>
                )}
            </div>
        </div>
    );
}
