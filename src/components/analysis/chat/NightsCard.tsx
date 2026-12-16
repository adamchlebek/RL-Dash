import Link from 'next/link';
import { Play, Star } from 'lucide-react';
import { RatingPill } from '@/components/overview/RatingPill';
import { cn } from '@/lib/utils';
import type { UiNight, UiSeries } from '@/lib/analysis/ai/tools';
import { Card, Face, shortDate } from './Card';
import type { ToolUi } from './types';

function SeriesLine({ s }: { s: UiSeries }): React.ReactElement {
    const aWon = s.winsA > s.winsB;
    const bWon = s.winsB > s.winsA;
    return (
        <li className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-[12px]">
            <span className={cn('truncate text-right', aWon ? 'text-fg font-medium' : 'text-fg-3')}>{s.a.join(' + ')}</span>
            <span className="num bg-ink-2 rounded px-1.5 py-px text-[11.5px] font-semibold">
                <span className={aWon ? 'text-fg' : 'text-fg-3'}>{s.winsA}</span>
                <span className="text-fg-4">–</span>
                <span className={bWon ? 'text-fg' : 'text-fg-3'}>{s.winsB}</span>
            </span>
            <span className={cn('truncate', bWon ? 'text-fg font-medium' : 'text-fg-3')}>
                {s.b.join(' + ')}
                {s.sweep && <span className="text-gold ml-1 text-[10px]">sweep</span>}
            </span>
        </li>
    );
}

function Night({ n }: { n: UiNight }): React.ReactElement {
    return (
        <div className="flex flex-col gap-2 py-2.5 first:pt-0.5 last:pb-0">
            <div className="flex items-center gap-2">
                <Link href={`/sessions/${n.id}`} className="hover:text-signal text-[13px] font-medium">
                    {shortDate(n.date)}
                </Link>
                <span className="text-fg-4 num text-[11.5px]">{n.games} games</span>
                {n.star && (
                    <Link href={`/players/${n.star.id}`} className="group ml-auto flex min-w-0 items-center gap-1.5" title="Best game of the night">
                        <Star className="text-gold h-3 w-3 shrink-0 fill-current" />
                        <Face who={n.star} size={16} />
                        <span className="text-fg-2 group-hover:text-signal truncate text-[11.5px]">{n.star.name}</span>
                        <RatingPill value={n.star.rating} size="sm" />
                    </Link>
                )}
            </div>
            {n.series.length > 0 && (
                <ul className="flex flex-col gap-1">
                    {n.series.map((s, i) => (
                        <SeriesLine key={i} s={s} />
                    ))}
                </ul>
            )}
        </div>
    );
}

export function NightsCard({ d }: { d: ToolUi<'nights'> }): React.ReactElement {
    const one = d.nights.length === 1 ? d.nights[0] : null;
    return (
        <Card kind={one ? 'Night' : 'Nights'} meta={one ? undefined : `last ${d.nights.length}`} href={one ? `/sessions/${one.id}` : '/sessions'} hrefLabel={one ? 'Open night' : 'All nights'}>
            <div className="divide-line flex flex-col divide-y">
                {d.nights.map((n) => (
                    <Night key={n.id} n={n} />
                ))}
            </div>
            {one && one.players.length > 0 && (
                <ul className="border-line mt-2.5 flex flex-col gap-1 border-t pt-2.5">
                    {one.players.map((p) => (
                        <li key={p.id} className="flex items-center gap-2 text-[12px]">
                            <Face who={p} size={16} />
                            <Link href={`/players/${p.id}`} className="text-fg-2 hover:text-signal min-w-0 flex-1 truncate">
                                {p.name}
                            </Link>
                            <span className="num text-fg-3 text-[11.5px]">
                                {p.wins}–{p.games - p.wins}
                            </span>
                            <RatingPill value={p.rating} size="sm" />
                        </li>
                    ))}
                </ul>
            )}
            {d.games && d.games.length > 0 && (
                <ol className="border-line mt-2.5 flex flex-col border-t pt-1.5">
                    {d.games.map((g) => {
                        const blueWon = g.blueScore > g.orangeScore;
                        return (
                            <li key={g.id} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto_minmax(0,1fr)_1.5rem] items-center gap-1.5 py-1 text-[11.5px]">
                                <span className="text-fg-4 num font-mono text-[10.5px]">{g.n}</span>
                                <span className={cn('truncate text-right', blueWon ? 'text-blue' : 'text-fg-3')}>{g.blue.join(' + ')}</span>
                                <Link href={`/games/${g.id}`} className="num hover:text-signal font-semibold">
                                    {g.blueScore}–{g.orangeScore}
                                    {g.overtime && <span className="text-gold ml-0.5 text-[9.5px]">OT</span>}
                                </Link>
                                <span className={cn('truncate', !blueWon ? 'text-orange' : 'text-fg-3')}>{g.orange.join(' + ')}</span>
                                <Link href={`/games/${g.id}/watch`} className="text-fg-4 hover:text-signal flex justify-end" aria-label={`Watch game ${g.n} in 3D`}>
                                    <Play className="h-3 w-3 fill-current" />
                                </Link>
                            </li>
                        );
                    })}
                </ol>
            )}
        </Card>
    );
}
