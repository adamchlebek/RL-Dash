import Link from 'next/link';
import { ArrowLeft, Box, Calendar, Clock, Map, TrendingUp } from 'lucide-react';
import type { GameDetail } from '@/lib/queries';
import { fmtClock } from '@/lib/format';
import { LocalTime } from '@/components/ui/local-time';
import { Face, Pill, TipPill, watchHref } from './ui';
import { cn } from '@/lib/utils';

function Roster({ game, team }: { game: GameDetail; team: 0 | 1 }): React.ReactElement {
    const lines = game.players.filter((p) => p.team === team);
    const won = game.winner === team;
    return (
        <div className={cn('flex min-w-0 flex-col gap-2.5', team === 1 && 'md:items-end')}>
            <div className={cn('flex items-center gap-2 text-[13px] font-medium', team === 0 ? 'text-blue' : 'text-orange', team === 1 && 'md:flex-row-reverse')}>
                {team === 0 ? 'Blue' : 'Orange'}
                {won ? <Pill tone="green">Win</Pill> : <Pill tone="neutral">Loss</Pill>}
            </div>
            {lines.map((p) => (
                <Link key={p.id} href={`/players/${p.playerId}`} className={cn('group flex min-w-0 items-center gap-2.5', team === 1 && 'md:flex-row-reverse')}>
                    <Face name={p.name} src={p.player.imageUrl} size={32} />
                    <span className="truncate text-[15px] font-medium text-fg group-hover:text-[#a99dff]">{p.name}</span>
                    {p.mvp && <Pill tone="gold">MVP</Pill>}
                    <span className="num text-[13px] text-fg-3">{p.score}</span>
                </Link>
            ))}
        </div>
    );
}

export function ScoreBug({ game }: { game: GameDetail }): React.ReactElement {
    const blueWon = game.winner === 0;
    return (
        <header className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Link href="/games" className="flex items-center gap-1.5 text-[13px] text-fg-3 hover:text-fg">
                    <ArrowLeft className="h-3.5 w-3.5" /> All games
                </Link>
                <Link
                    href={watchHref(game.id)}
                    className="flex items-center gap-2 rounded-xl bg-[#8b7cff] px-4 py-2.5 text-[14px] font-semibold text-white shadow-[0_8px_30px_-8px_rgb(139_124_255/0.7)] transition-[transform,background] hover:-translate-y-px hover:bg-[#9a8dff] md:hidden"
                >
                    <Box className="h-4 w-4" /> Watch in 3D
                </Link>
            </div>
            <div className="panel relative overflow-hidden">
                <div
                    className="pointer-events-none absolute inset-0"
                    style={{ background: 'linear-gradient(90deg, rgb(59 140 255 / 0.10), transparent 40%, transparent 60%, rgb(255 122 46 / 0.10))' }}
                />
                <div className="relative grid grid-cols-1 items-center gap-6 p-5 md:grid-cols-[1fr_auto_1fr] md:p-7">
                    <Roster game={game} team={0} />

                    <div className="order-first flex flex-col items-center gap-3 md:order-none">
                        <div className="flex items-center gap-4 sm:gap-6">
                            <span className={cn('num text-[64px] leading-none font-bold tracking-tight text-blue sm:text-[76px]', !blueWon && 'opacity-50')}>{game.blueScore}</span>
                            <span className="text-[28px] text-fg-4">–</span>
                            <span className={cn('num text-[64px] leading-none font-bold tracking-tight text-orange sm:text-[76px]', blueWon && 'opacity-50')}>{game.orangeScore}</span>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <Pill>{game.teamSize}v{game.teamSize}</Pill>
                            {game.overtime && <Pill tone="violet">Overtime +{fmtClock(game.overtimeSeconds ?? 0)}</Pill>}
                            {game.forfeit && <Pill tone="red">Forfeit</Pill>}
                            {game.comeback && (
                                <TipPill
                                    tone="green"
                                    align="center"
                                    name="Comeback"
                                    tip={`${game.winner === 0 ? 'Blue' : 'Orange'} were ${game.maxDeficit} goals down at one point and still won.`}
                                >
                                    <TrendingUp className="h-3 w-3" />
                                    Comeback from {game.maxDeficit} down
                                </TipPill>
                            )}
                        </div>
                        <Link
                            href={watchHref(game.id)}
                            className="hidden items-center gap-2 rounded-xl bg-[#8b7cff] px-5 py-2.5 text-[14px] font-semibold text-white shadow-[0_8px_30px_-8px_rgb(139_124_255/0.7)] transition-[transform,background] hover:-translate-y-px hover:bg-[#9a8dff] md:flex"
                        >
                            <Box className="h-4 w-4" /> Watch in 3D
                        </Link>
                    </div>

                    <Roster game={game} team={1} />
                </div>
                <div className="relative flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 border-t border-line px-5 py-3 text-[13px] text-fg-3">
                    {game.mapName && (
                        <span className="flex items-center gap-1.5">
                            <Map className="h-3.5 w-3.5 text-fg-4" />
                            {game.mapName}
                        </span>
                    )}
                    <span className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-fg-4" />
                        <LocalTime date={game.playedAt} format="datetime" />
                    </span>
                    <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-fg-4" />
                        <span className="num">{fmtClock(game.duration)}</span>
                    </span>
                </div>
            </div>
        </header>
    );
}
