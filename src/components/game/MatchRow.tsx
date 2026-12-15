'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { parseScore } from '@/lib/format';
import type { GameHistoryResult } from '@/models/stats';
import { LocalTime } from '@/components/ui/local-time';

export function PlayerChip({
    name,
    tone = 'neutral',
    highlight
}: {
    name: string;
    tone?: 'win' | 'loss' | 'blue' | 'orange' | 'neutral';
    highlight?: boolean;
}): React.ReactElement {
    const tones = {
        win: 'text-win bg-win-soft',
        loss: 'text-loss bg-loss-soft',
        blue: 'text-blue-team bg-blue-team-soft',
        orange: 'text-orange-team bg-orange-team-soft',
        neutral: 'text-foreground bg-surface-2'
    };
    return (
        <span
            className={cn(
                'inline-flex max-w-[11rem] items-center truncate rounded-md px-2 py-0.5 text-xs font-medium',
                tones[tone],
                highlight && 'ring-1 ring-current'
            )}
            title={name}
        >
            {name}
        </span>
    );
}

/**
 * One game in a list: winners · score · losers. Pass `perspective` (a player
 * name) to show the row from that player's side with a W/L marker.
 */
export function MatchRow({
    game,
    perspective,
    className
}: {
    game: GameHistoryResult;
    perspective?: string;
    className?: string;
}): React.ReactElement {
    const [a, b] = parseScore(game.score);
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    const won = perspective ? game.winningTeam.includes(perspective) : undefined;

    const marker =
        won !== undefined ? (
            <span
                className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold',
                    won ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'
                )}
            >
                {won ? 'W' : 'L'}
            </span>
        ) : null;

    const score = (
        <div className="tabular flex items-center gap-1.5 font-mono text-base font-semibold">
            <span className="text-win">{hi}</span>
            <span className="text-subtle">–</span>
            <span className="text-loss">{lo}</span>
        </div>
    );

    const chips = (names: string[], tone: 'win' | 'loss', align: 'start' | 'end') => (
        <div className={cn('flex min-w-0 flex-wrap gap-1', align === 'end' && 'justify-end')}>
            {names.map((p) => (
                <PlayerChip key={p} name={p} tone={tone} highlight={p === perspective} />
            ))}
        </div>
    );

    return (
        <Link
            href={`/games/${game.id}`}
            className={cn('group hover:bg-surface-2/60 block px-4 py-3 transition-colors sm:px-5 sm:py-3.5', className)}
        >
            {/* Phones: stacked so names have room */}
            <div className="flex flex-col gap-2 sm:hidden">
                <div className="flex items-center gap-2.5">
                    {marker}
                    <span className="text-muted tabular flex-1 text-xs"><LocalTime date={game.date} format="smart" /></span>
                    {score}
                    <ChevronRight className="text-subtle h-4 w-4" />
                </div>
                {chips(game.winningTeam, 'win', 'start')}
                {chips(game.losingTeam, 'loss', 'start')}
            </div>

            {/* Tablet and up: winners · score · losers */}
            <div className="hidden grid-cols-[auto_1fr_auto] items-center gap-4 sm:grid">
                <div className="flex w-40 items-center gap-3">
                    {marker}
                    <span className="text-muted tabular text-xs"><LocalTime date={game.date} format="smart" /></span>
                </div>
                <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-3">
                    {chips(game.winningTeam, 'win', 'end')}
                    {score}
                    {chips(game.losingTeam, 'loss', 'start')}
                </div>
                <ChevronRight className="text-subtle group-hover:text-foreground h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </div>
        </Link>
    );
}
