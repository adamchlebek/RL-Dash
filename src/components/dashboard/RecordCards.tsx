'use client';

import { useState } from 'react';
import { Crown, Maximize2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { splitTeam } from '@/lib/format';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { PlayerChip } from '@/components/game/MatchRow';
import { GameDetailsModal } from '@/components/GameDetailsModal';
import type { StatValue } from './types';

export type RecordTone = 'gold' | 'loss' | 'accent' | 'win' | 'blue' | 'orange';

const toneIcon: Record<RecordTone, string> = {
    gold: 'bg-gold-soft text-gold',
    loss: 'bg-loss-soft text-loss',
    accent: 'bg-accent-soft text-accent',
    win: 'bg-win-soft text-win',
    blue: 'bg-blue-team-soft text-blue-team',
    orange: 'bg-orange-team-soft text-orange-team'
};

const isEmpty = (players: string[]) =>
    players.length === 0 || players.every((p) => !p || p === 'Unknown' || p === 'N/A');

function useGameModal(gameId?: string) {
    const [open, setOpen] = useState(false);
    const modal = gameId ? (
        <GameDetailsModal gameId={gameId} isOpen={open} onClose={() => setOpen(false)} />
    ) : null;
    return {
        clickable: !!gameId,
        onClick: gameId ? () => setOpen(true) : undefined,
        modal
    };
}

function CardTop({
    label,
    icon: Icon,
    tone,
    clickable
}: {
    label: string;
    icon: LucideIcon;
    tone: RecordTone;
    clickable: boolean;
}) {
    return (
        <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
                <span
                    className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        toneIcon[tone]
                    )}
                >
                    <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-muted truncate text-xs font-medium">{label}</span>
            </div>
            {clickable && (
                <Maximize2 className="text-subtle group-hover:text-foreground h-3.5 w-3.5 shrink-0 transition-colors" />
            )}
        </div>
    );
}

export function RecordSkeleton({ tall }: { tall?: boolean }): React.ReactElement {
    return (
        <Card className={cn('p-5', tall && 'min-h-[180px]')}>
            <div className="flex items-center gap-2.5">
                <Skeleton className="h-7 w-7 rounded-lg" />
                <Skeleton className="h-3 w-28" />
            </div>
            <Skeleton className="mt-5 h-8 w-20" />
            <div className="mt-4 flex gap-1.5">
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-5 w-14" />
            </div>
        </Card>
    );
}

/** One player (or several tied) holding a number. */
export function IndividualRecordCard({
    label,
    icon,
    stat,
    tone = 'gold',
    unit
}: {
    label: string;
    icon: LucideIcon;
    stat?: StatValue;
    tone?: RecordTone;
    unit?: string;
}): React.ReactElement {
    const { clickable, onClick, modal } = useGameModal(stat?.gameId);
    if (!stat) return <RecordSkeleton />;
    const empty = isEmpty(stat.players);
    return (
        <>
            <Card interactive={clickable} onClick={onClick} className="group p-5">
                <CardTop label={label} icon={icon} tone={tone} clickable={clickable} />
                <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-foreground tabular text-3xl font-semibold tracking-tight">
                        {empty ? '–' : Number(stat.value).toLocaleString()}
                    </span>
                    {unit && !empty && <span className="text-muted text-sm">{unit}</span>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                    {empty ? (
                        <span className="text-subtle text-xs">No record yet</span>
                    ) : (
                        stat.players.map((p) => <PlayerChip key={p} name={p} />)
                    )}
                </div>
            </Card>
            {modal}
        </>
    );
}

/** Team-vs-team record: two rosters around a headline value. */
export function MatchupRecordCard({
    label,
    icon,
    stat,
    tone = 'accent',
    subtitle
}: {
    label: string;
    icon: LucideIcon;
    stat?: StatValue;
    tone?: RecordTone;
    subtitle?: string;
}): React.ReactElement {
    const { clickable, onClick, modal } = useGameModal(stat?.gameId);
    if (!stat) return <RecordSkeleton tall />;
    const [a, b] = [splitTeam(stat.players[0]), splitTeam(stat.players[1])];
    const empty = isEmpty([...a, ...b]);

    const Roster = ({ names, won, side }: { names: string[]; won: boolean; side: 'blue' | 'orange' }) => (
        <div className="flex min-w-0 items-center gap-2">
            <span
                className={cn(
                    'h-6 w-1 shrink-0 rounded-full',
                    side === 'blue' ? 'bg-blue-team' : 'bg-orange-team'
                )}
            />
            <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                {names.map((n) => (
                    <PlayerChip key={n} name={n} tone={won ? 'win' : 'neutral'} />
                ))}
            </div>
            {won && <Crown className="text-gold h-3.5 w-3.5 shrink-0" />}
        </div>
    );

    return (
        <>
            <Card interactive={clickable} onClick={onClick} className="group flex flex-col p-5">
                <CardTop label={label} icon={icon} tone={tone} clickable={clickable} />
                <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-foreground tabular font-mono text-3xl font-semibold tracking-tight">
                        {empty ? '–' : stat.value}
                    </span>
                    {subtitle && !empty && <span className="text-muted text-xs">{subtitle}</span>}
                </div>
                {empty ? (
                    <span className="text-subtle mt-3 text-xs">No record yet</span>
                ) : (
                    <div className="mt-4 space-y-2">
                        <Roster names={a} won={stat.winningTeam === 0} side="blue" />
                        <Roster names={b} won={stat.winningTeam === 1} side="orange" />
                    </div>
                )}
            </Card>
            {modal}
        </>
    );
}

/** Best/worst team by win rate. value is "W/L". */
export function TeamRecordCard({
    label,
    icon,
    stat,
    worst
}: {
    label: string;
    icon: LucideIcon;
    stat?: StatValue;
    worst?: boolean;
}): React.ReactElement {
    if (!stat) return <RecordSkeleton />;
    const [w, l] = stat.value.split('/').map((n) => Number(n) || 0);
    const games = w + l;
    const rate = games > 0 ? (w / games) * 100 : 0;
    const empty = games === 0 || isEmpty(stat.players);
    return (
        <Card className="p-5">
            <CardTop label={label} icon={icon} tone={worst ? 'loss' : 'gold'} clickable={false} />
            {empty ? (
                <p className="text-subtle mt-5 text-xs">Not enough games together yet</p>
            ) : (
                <>
                    <div className="mt-4 flex items-baseline justify-between gap-2">
                        <span
                            className={cn(
                                'tabular text-3xl font-semibold tracking-tight',
                                worst ? 'text-loss' : 'text-win'
                            )}
                        >
                            {rate.toFixed(0)}%
                        </span>
                        <span className="tabular text-xs font-medium">
                            <span className="text-win">{w}W</span>
                            <span className="text-subtle"> · </span>
                            <span className="text-loss">{l}L</span>
                        </span>
                    </div>
                    <div className="bg-loss-soft mt-2 flex h-1.5 overflow-hidden rounded-full">
                        <div className="bg-win h-full" style={{ width: `${rate}%` }} />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-1.5">
                        {stat.players.map((p) => (
                            <PlayerChip key={p} name={p} />
                        ))}
                    </div>
                </>
            )}
        </Card>
    );
}
