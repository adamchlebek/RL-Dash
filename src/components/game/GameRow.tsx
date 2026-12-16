import Link from 'next/link';
import type { GameSummary } from '@/lib/queries';
import { Avatar } from '@/components/ui/primitives';
import { LocalTime } from '@/components/ui/local-time';
import { cn } from '@/lib/utils';
import { fmtClock } from '@/lib/format';

function Side({ game, team }: { game: GameSummary; team: 0 | 1 }): React.ReactElement {
    const ps = game.players.filter((p) => p.team === team);
    return (
        <div className={cn('flex min-w-0 items-center gap-2.5', team === 1 && 'flex-row-reverse text-right')}>
            <div className={cn('flex shrink-0', team === 0 ? '-space-x-2' : '-space-x-2 flex-row-reverse space-x-reverse')}>
                {ps.map((p) => (
                    <Avatar key={p.playerId} name={p.name} src={p.player.imageUrl} size={26} className="!rounded-full ring-2 ring-ink-1" />
                ))}
            </div>
            <span className="truncate text-[13.5px] text-fg-2 group-hover:text-fg">{ps.map((p) => p.name).join(', ')}</span>
        </div>
    );
}

export function GameRow({ game }: { game: GameSummary }): React.ReactElement {
    const blueWon = game.winner === 0;
    return (
        <Link
            href={`/games/${game.id}`}
            className="group grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-t border-line px-4 py-3 transition-colors first:border-t-0 hover:bg-white/[0.025] sm:gap-4 md:grid-cols-[8.5rem_1fr_auto_1fr_9rem]"
        >
            <div className="hidden text-[12.5px] text-fg-3 md:block">
                <LocalTime date={game.playedAt} format="smart" />
            </div>
            <Side game={game} team={0} />
            <div className="flex items-center gap-2 text-[20px] leading-none font-semibold">
                <span className={cn('num w-6 text-right text-blue', !blueWon && 'opacity-45')}>{game.blueScore}</span>
                <span className="text-[14px] text-fg-4">–</span>
                <span className={cn('num w-6 text-orange', blueWon && 'opacity-45')}>{game.orangeScore}</span>
            </div>
            <Side game={game} team={1} />
            <div className="hidden flex-col items-end text-right md:flex">
                <span className="max-w-[9rem] truncate text-[12.5px] text-fg-2">{game.mapName}</span>
                <span className="num text-[12px] text-fg-4">
                    {game.teamSize}v{game.teamSize} · {fmtClock(game.duration)}
                    {game.overtime && <span className="text-[#a99dff]"> · OT</span>}
                </span>
            </div>
        </Link>
    );
}
