import Link from 'next/link';
import { Award } from 'lucide-react';
import type { GameListItem } from '@/lib/leaderQueries';
import { Avatar } from '@/components/ui/primitives';
import { RatingPopover } from '@/components/game/RatingPopover';
import { LocalTime } from '@/components/ui/local-time';
import { cn } from '@/lib/utils';
import { fmtClock } from '@/lib/format';

const xgOf = (stats: unknown): number | null => {
    const v = (stats as { xg?: unknown } | null)?.xg;
    return typeof v === 'number' ? v : null;
};

function Side({ game, team }: { game: GameListItem; team: 0 | 1 }): React.ReactElement {
    const ps = game.players.filter((p) => p.team === team);
    const right = team === 1;
    return (
        <div className={cn('flex min-w-0 flex-col gap-1', right && 'items-end')}>
            {ps.map((p) => (
                <div key={p.playerId} className={cn('flex max-w-full min-w-0 items-center gap-2', right && 'flex-row-reverse')}>
                    <Avatar name={p.name} src={p.player.imageUrl} team={team} size={20} className="!rounded-full" />
                    {p.rating != null && <RatingPopover value={p.rating} size="sm" name={p.name} gameId={game.id} playerId={p.playerId} />}
                    <span className={cn('min-w-0 truncate text-[13px]', p.mvp ? 'font-medium text-fg' : 'text-fg-2')}>{p.name}</span>
                    {p.mvp && <Award className="h-3.5 w-3.5 shrink-0 text-gold" aria-label="MVP" />}
                    {p.goals > 0 && (
                        <span
                            className="num hidden shrink-0 text-[11.5px] text-fg-3 sm:inline"
                            title={`${p.goals} goal${p.goals === 1 ? '' : 's'}, ${p.assists} assist${p.assists === 1 ? '' : 's'}, ${p.saves} save${p.saves === 1 ? '' : 's'}`}
                        >
                            {p.goals} {p.goals === 1 ? 'goal' : 'goals'}
                        </span>
                    )}
                </div>
            ))}
        </div>
    );
}

/** A game in the full list: both lineups, score, xG, MVP, and match facts. */
export function GameListRow({ game, focus }: { game: GameListItem; focus: string[] }): React.ReactElement {
    const blueWon = game.winner === 0;
    const bx = xgOf(game.blueStats);
    const ox = xgOf(game.orangeStats);
    const mine = focus.length === 1 ? game.players.find((p) => p.playerId === focus[0]) : null;
    const top = [...game.players].sort((a, b) => b.goals - a.goals || b.score - a.score)[0];

    return (
        <Link
            href={`/games/${game.id}`}
            className="group relative grid grid-cols-[1fr_auto_1fr] items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 transition-colors first:border-t-0 hover:bg-white/[0.025] lg:grid-cols-[8.5rem_1fr_auto_1fr_11rem]"
        >
            <div className="col-span-3 flex items-center gap-2 lg:col-span-1 lg:flex-col lg:items-start lg:gap-0.5">
                <span className="text-[13px] text-fg-2">
                    <LocalTime date={game.playedAt} format="smart" />
                </span>
                {mine && (
                    <span className={cn('rounded-md px-1.5 py-px text-[11px] font-medium', mine.won ? 'bg-[#34d399]/12 text-[#34d399]' : 'bg-loss/12 text-loss')}>
                        {mine.won ? 'Win' : 'Loss'}
                    </span>
                )}
            </div>

            <Side game={game} team={0} />

            <div className="flex flex-col items-center gap-1">
                <div className="flex items-center gap-2.5 text-[28px] leading-none font-extrabold">
                    <span className={cn('num w-8 text-right text-blue', !blueWon && 'opacity-45')}>{game.blueScore}</span>
                    <span className="h-5 w-px rotate-12 bg-line-2" />
                    <span className={cn('num w-8 text-orange', blueWon && 'opacity-45')}>{game.orangeScore}</span>
                </div>
                {bx != null && ox != null && (
                    <span className="num text-[11px] text-fg-4" title="Expected goals: how many goals each team's chances were worth on average">
                        xG {bx.toFixed(1)} – {ox.toFixed(1)}
                    </span>
                )}
            </div>

            <Side game={game} team={1} />

            <div className="col-span-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-fg-3 lg:col-span-1 lg:flex-col lg:items-end lg:gap-0.5">
                <span className="max-w-[11rem] truncate text-fg-2">{game.mapName ?? 'Unknown map'}</span>
                <span className="flex items-center gap-1.5">
                    <span className="num">
                        {game.teamSize}v{game.teamSize} · {fmtClock(game.duration)}
                    </span>
                    {game.overtime && <span className="rounded bg-signal/15 px-1 text-[11px] font-medium text-signal">OT</span>}
                    {game.forfeit && <span className="rounded bg-loss/12 px-1 text-[11px] font-medium text-loss">FF</span>}
                </span>
                {top && top.goals > 1 && (
                    <span className="truncate text-fg-4">
                        Top scorer {top.name} · {top.goals}
                    </span>
                )}
            </div>
            <span className={cn('absolute inset-y-2 left-0 w-[2px] opacity-0 transition-opacity group-hover:opacity-100', blueWon ? 'bg-blue' : 'bg-orange')} />
        </Link>
    );
}
