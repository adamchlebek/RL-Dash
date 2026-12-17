import Link from 'next/link';
import { ChevronRight, Star } from 'lucide-react';
import type { Session } from '@/lib/insights';
import { playerMap, SeriesLine, SeriesRecords, SERIES_RECORD_INFO } from '@/components/sessions/parts';
import { LocalTime } from '@/components/ui/local-time';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';
import { RatingPopover } from '@/components/game/RatingPopover';

/** The most recent night: every series scoreline and each player's series record. */
export function LatestNight({ s }: { s: Session }): React.ReactElement {
    const players = playerMap(s);
    const star = s.star ? players.get(s.star.playerId) : undefined;
    const href = `/sessions/${s.id}`;

    return (
        <div className="panel flex flex-col overflow-hidden">
            <div className="border-line flex items-center gap-3 border-b px-4 py-3">
                <div className="min-w-0">
                    <div className="text-fg-3 text-[12px]">Latest night</div>
                    <div className="text-[15px] font-semibold tracking-tight">
                        <LocalTime date={s.start} format="date" placeholder="…" />
                        <span className="text-fg-3 text-[13px] font-normal">
                            {' '}
                            · {s.games.length} game{s.games.length === 1 ? '' : 's'} · {s.series.filter((x) => x.kind === 'series').length} series
                        </span>
                    </div>
                </div>
                <Link href={href} className="text-fg-3 hover:text-fg ml-auto inline-flex shrink-0 items-center gap-0.5 text-[13px] transition-colors">
                    Full night
                    <ChevronRight className="h-3.5 w-3.5" />
                </Link>
            </div>
            <div className="flex flex-col">
                <div className="flex flex-col gap-3 px-4 py-4">
                    {s.series.map((sr) => (
                        <div key={sr.games[0].id} className="flex flex-col gap-2">
                            <SeriesLine series={sr} players={players} />
                            <div className="flex flex-wrap gap-1.5 pl-[1.75rem] sm:pl-8">
                                {sr.games.map((g, i) => {
                                    // Scores from side A's point of view (A = blue in the series' first game).
                                    const aBlue = g.players.some((p) => p.team === 0 && sr.sideA.includes(p.playerId));
                                    const a = aBlue ? g.blueScore : g.orangeScore;
                                    const b = aBlue ? g.orangeScore : g.blueScore;
                                    return (
                                        <Link
                                            key={g.id}
                                            href={`/games/${g.id}`}
                                            className="border-line bg-ink-2/50 hover:border-line-2 text-fg-3 hover:text-fg inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] transition-colors"
                                        >
                                            <span className="text-fg-4">G{i + 1}</span>
                                            <span className="num font-medium">
                                                <span className={a > b ? 'text-fg' : ''}>{a}</span>
                                                <span className="text-fg-4">–</span>
                                                <span className={b > a ? 'text-fg' : ''}>{b}</span>
                                            </span>
                                            {g.overtime && <span className="text-gold text-[10.5px] font-medium">OT</span>}
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
                <div className="border-line flex flex-col gap-2.5 border-t px-4 py-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                            Series records
                            <InfoTip text={SERIES_RECORD_INFO} />
                        </div>
                        {star && s.star && (
                            <Link
                                href={`/games/${s.star.gameId}`}
                                className="hover:bg-ink-2 -mx-2 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px] transition-colors sm:ml-auto"
                            >
                                <Star className="text-gold h-3.5 w-3.5 shrink-0 fill-current" />
                                <span className="text-fg-3 shrink-0">Best game of the night</span>
                                <Avatar name={star.name} src={star.img} size={18} className="!rounded-full" />
                                <span className="min-w-0 truncate font-medium">{star.name}</span>
                                <RatingPopover value={s.star.rating} size="sm" name={star.name} gameId={s.star.gameId} playerId={s.star.playerId} />
                            </Link>
                        )}
                    </div>
                    <SeriesRecords players={s.players} size="lg" />
                </div>
            </div>
        </div>
    );
}
