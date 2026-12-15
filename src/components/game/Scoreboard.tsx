'use client';

import { Crown, Clock, MapPin, Timer } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtSmartDate } from '@/lib/format';
import type { GameDetailsResult } from '@/lib/gameDetails';

type TeamKey = 'blue' | 'orange';

export function ScoreHeader({
    game,
    size = 'lg'
}: {
    game: GameDetailsResult;
    size?: 'md' | 'lg';
}): React.ReactElement {
    const blue = game.teams.blue.goals;
    const orange = game.teams.orange.goals;
    const winner: TeamKey | null = blue === orange ? null : blue > orange ? 'blue' : 'orange';

    const Side = ({ team }: { team: TeamKey }) => {
        const isBlue = team === 'blue';
        const t = game.teams[team];
        const won = winner === team;
        return (
            <div className={cn('flex flex-col gap-2', isBlue ? 'items-start' : 'items-end text-right')}>
                <div className="flex items-center gap-2">
                    <span className={cn('h-2 w-2 rounded-full', isBlue ? 'bg-blue-team' : 'bg-orange-team')} />
                    <span
                        className={cn(
                            'text-xs font-semibold tracking-wider uppercase',
                            isBlue ? 'text-blue-team' : 'text-orange-team'
                        )}
                    >
                        {t.name || (isBlue ? 'Blue' : 'Orange')}
                    </span>
                    {won && <Crown className="text-gold h-3.5 w-3.5" />}
                </div>
                <div className={cn('flex flex-wrap gap-x-3 gap-y-1', !isBlue && 'justify-end')}>
                    {t.players.map((p) => (
                        <span key={p.name} className="text-foreground text-sm font-medium">
                            {p.name}
                        </span>
                    ))}
                </div>
            </div>
        );
    };

    return (
        <div className="relative overflow-hidden rounded-2xl">
            <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--blue-soft),transparent_45%,transparent_55%,var(--orange-soft))]" />
            <div
                className={cn(
                    'relative grid grid-cols-[1fr_auto_1fr] items-center gap-4',
                    size === 'lg' ? 'px-6 py-8 sm:px-10' : 'px-5 py-6'
                )}
            >
                <Side team="blue" />
                <div className="flex flex-col items-center">
                    <div
                        className={cn(
                            'tabular flex items-center font-mono font-bold tracking-tight',
                            size === 'lg' ? 'gap-4 text-5xl sm:text-6xl' : 'gap-3 text-4xl'
                        )}
                    >
                        <span className={winner === 'orange' ? 'text-subtle' : 'text-blue-team'}>{blue}</span>
                        <span className="text-subtle text-2xl">:</span>
                        <span className={winner === 'blue' ? 'text-subtle' : 'text-orange-team'}>{orange}</span>
                    </div>
                    {game.overtime && (
                        <span className="bg-gold-soft text-gold mt-2 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                            OT +{Math.floor(game.overtimeSeconds)}s
                        </span>
                    )}
                </div>
                <Side team="orange" />
            </div>
            <div className="border-border text-muted relative flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border-t px-4 py-2.5 text-xs">
                <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {fmtSmartDate(game.date)}
                </span>
                <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    {game.map}
                </span>
                <span className="flex items-center gap-1.5">
                    <Timer className="h-3.5 w-3.5" />
                    {game.duration}
                </span>
                {game.teamSize > 0 && (
                    <span className="font-medium">
                        {game.teamSize}v{game.teamSize}
                    </span>
                )}
            </div>
        </div>
    );
}

export function PlayerScoreTable({
    game,
    team
}: {
    game: GameDetailsResult;
    team: TeamKey;
}): React.ReactElement {
    const players = [...game.teams[team].players].sort((a, b) => b.score - a.score);
    const isBlue = team === 'blue';
    const cols = ['Score', 'Goals', 'Assists', 'Saves', 'Shots', 'Demos', 'BPM'];
    return (
        <div className="overflow-x-auto">
            <table className="w-full text-sm">
                <thead>
                    <tr className="text-subtle text-[11px] tracking-wider uppercase">
                        <th className="py-2 pr-3 text-left font-medium">
                            <span className={cn('flex items-center gap-2', isBlue ? 'text-blue-team' : 'text-orange-team')}>
                                <span className={cn('h-2 w-2 rounded-full', isBlue ? 'bg-blue-team' : 'bg-orange-team')} />
                                {isBlue ? 'Blue' : 'Orange'}
                            </span>
                        </th>
                        {cols.map((c) => (
                            <th key={c} className="px-2 py-2 text-right font-medium">
                                {c}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody className="divide-border divide-y">
                    {players.map((p) => (
                        <tr key={p.name} className="tabular">
                            <td className="py-2.5 pr-3">
                                <span className="text-foreground flex items-center gap-1.5 font-medium">
                                    {p.name}
                                    {p.mvp && (
                                        <span className="bg-gold-soft text-gold rounded px-1 py-px text-[10px] font-bold">
                                            MVP
                                        </span>
                                    )}
                                </span>
                            </td>
                            <td className="text-foreground px-2 py-2.5 text-right font-semibold">{p.score}</td>
                            <td className="px-2 py-2.5 text-right">{p.goals}</td>
                            <td className="px-2 py-2.5 text-right">{p.assists}</td>
                            <td className="px-2 py-2.5 text-right">{p.saves}</td>
                            <td className="px-2 py-2.5 text-right">{p.shots}</td>
                            <td className="px-2 py-2.5 text-right">{p.stats.demos.inflicted}</td>
                            <td className="text-muted px-2 py-2.5 text-right">{Math.round(p.stats.boost.bpm)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
