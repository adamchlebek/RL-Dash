'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Play } from 'lucide-react';
import { RatingPill } from '@/components/overview/RatingPill';
import type { UiGames } from '@/lib/analysis/ai/search';
import { cn } from '@/lib/utils';
import { Card, MoreToggle, shortDate } from './Card';

const TOP = 8;

/** A list of games: lineups, score (from the searched side when there is one), best player, links. */
export function GamesCard({ d }: { d: UiGames }): React.ReactElement {
    const [all, setAll] = useState(false);
    const shown = all ? d.games : d.games.slice(0, TOP);
    return (
        <Card kind="Games" title={d.title} meta={d.record ? `${d.record.wins}–${d.record.losses}` : `${d.total} found`} href="/games" hrefLabel="All games">
            {d.summary.length > 0 && (
                <div className="mb-2.5 grid grid-cols-2 gap-1.5">
                    {d.summary.map((s) => (
                        <div key={s.label} className="border-line bg-ink-1 rounded-md border px-2 py-1.5">
                            <div className="text-fg-4 truncate text-[10.5px]">{s.label}</div>
                            <div className="num text-[14px] font-semibold">{s.value}</div>
                        </div>
                    ))}
                </div>
            )}
            {d.games.length === 0 ? (
                <p className="text-fg-3 text-[12.5px]">No games match.</p>
            ) : (
                <ol className="flex flex-col">
                    {shown.map((g) => {
                        const blueWon = g.blueScore > g.orangeScore;
                        const won = g.side == null ? null : g.side === 0 ? blueWon : !blueWon;
                        return (
                            <li key={g.id} className="border-line grid grid-cols-[2.6rem_minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1.5 border-t py-1.5 text-[11.5px] first:border-t-0">
                                <span className="text-fg-4 num leading-tight">
                                    <span className="block text-[10.5px]">{shortDate(g.date).replace(/^\w+, /, '')}</span>
                                    {g.n != null && <span className="block text-[9.5px]">game {g.n}</span>}
                                </span>
                                <span className={cn('truncate text-right', blueWon ? 'text-blue' : 'text-fg-3')}>{g.blue.map((p) => p.name).join(' + ')}</span>
                                <Link href={`/games/${g.id}`} className={cn('num hover:text-signal rounded px-1 text-center font-semibold', won === true && 'bg-[#34d399]/12', won === false && 'bg-loss/12')}>
                                    {g.blueScore}–{g.orangeScore}
                                    {g.overtime && <span className="text-gold ml-0.5 text-[9.5px]">OT</span>}
                                    {g.comeback && <span className="text-gold ml-0.5 text-[9.5px]">CB</span>}
                                </Link>
                                <span className={cn('truncate', !blueWon ? 'text-orange' : 'text-fg-3')}>{g.orange.map((p) => p.name).join(' + ')}</span>
                                <span className="flex items-center gap-1">
                                    {g.star && <RatingPill value={g.star.rating} size="sm" title={`Best: ${g.star.name} ${g.star.rating.toFixed(1)}`} />}
                                    <Link href={`/games/${g.id}/watch`} className="text-fg-4 hover:text-signal p-0.5" aria-label="Watch in 3D">
                                        <Play className="h-3 w-3 fill-current" />
                                    </Link>
                                </span>
                            </li>
                        );
                    })}
                </ol>
            )}
            {d.games.length > TOP && <MoreToggle open={all} count={d.games.length} onClick={() => setAll(!all)} />}
        </Card>
    );
}
