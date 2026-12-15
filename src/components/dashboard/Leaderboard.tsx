'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/card';
import { Avatar, EmptyState, Segmented, Skeleton } from '@/components/ui/misc';
import type { PlayerRow } from './types';

type Col = {
    key: string;
    label: string;
    title: string;
    value: (p: PlayerRow) => number;
    format: (v: number) => string;
    /** For these, lower is not "better"; all leader highlights use max. */
    group?: 'core' | 'rate';
};

const per = (n: number, g: number) => (g > 0 ? n / g : 0);

const COLUMNS: Col[] = [
    { key: 'games', label: 'GP', title: 'Games played', value: (p) => p.gamesPlayed, format: (v) => String(v) },
    {
        key: 'winRate',
        label: 'Win %',
        title: 'Win rate',
        value: (p) => per(p.wins, p.gamesPlayed) * 100,
        format: (v) => `${v.toFixed(1)}%`
    },
    {
        key: 'ppg',
        label: 'PPG',
        title: 'Average points per game',
        value: (p) => p.avgPointsPerGame ?? 0,
        format: (v) => v.toFixed(0),
        group: 'rate'
    },
    { key: 'goals', label: 'Goals', title: 'Total goals', value: (p) => p.totalGoals, format: (v) => v.toLocaleString(), group: 'core' },
    { key: 'gpg', label: 'GPG', title: 'Goals per game', value: (p) => per(p.totalGoals, p.gamesPlayed), format: (v) => v.toFixed(2), group: 'rate' },
    { key: 'assists', label: 'Ast', title: 'Total assists', value: (p) => p.totalAssists, format: (v) => v.toLocaleString(), group: 'core' },
    { key: 'apg', label: 'APG', title: 'Assists per game', value: (p) => per(p.totalAssists, p.gamesPlayed), format: (v) => v.toFixed(2), group: 'rate' },
    { key: 'saves', label: 'Saves', title: 'Total saves', value: (p) => p.totalSaves, format: (v) => v.toLocaleString(), group: 'core' },
    { key: 'spg', label: 'SPG', title: 'Saves per game', value: (p) => per(p.totalSaves, p.gamesPlayed), format: (v) => v.toFixed(2), group: 'rate' },
    { key: 'shots', label: 'Shots', title: 'Total shots', value: (p) => p.totalShots, format: (v) => v.toLocaleString(), group: 'core' },
    {
        key: 'shotPct',
        label: 'Sh %',
        title: 'Shooting percentage (goals / shots)',
        value: (p) => per(p.totalGoals, p.totalShots) * 100,
        format: (v) => `${v.toFixed(1)}%`,
        group: 'rate'
    },
    { key: 'demos', label: 'Demos', title: 'Total demolitions', value: (p) => p.totalDemos, format: (v) => v.toLocaleString(), group: 'core' },
    { key: 'dpg', label: 'DPG', title: 'Demos per game', value: (p) => per(p.totalDemos, p.gamesPlayed), format: (v) => v.toFixed(2), group: 'rate' },
    { key: 'nukes', label: 'Nukes', title: 'Nukes', value: (p) => p.nukes ?? 0, format: (v) => String(v), group: 'core' }
];

type SortKey = 'name' | 'streak' | string;

function StreakBadge({ p }: { p: PlayerRow }) {
    const n = Math.abs(p.currentStreak || 0);
    if (n === 0) return <span className="text-subtle">–</span>;
    const hot = p.isWinningStreak;
    return (
        <span
            className={cn(
                'tabular inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold',
                hot ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'
            )}
            title={`${n} ${hot ? 'win' : 'loss'} streak`}
        >
            {hot ? 'W' : 'L'}
            {n}
            {hot && n >= 3 ? ' 🔥' : ''}
        </span>
    );
}

export function Leaderboard({
    players,
    isLoading
}: {
    players?: PlayerRow[];
    isLoading: boolean;
}): React.ReactElement {
    const [sortKey, setSortKey] = useState<SortKey>('winRate');
    const [dir, setDir] = useState<'asc' | 'desc'>('desc');
    const [minGames, setMinGames] = useState<number>(0);

    const filtered = useMemo(
        () => (players ?? []).filter((p) => p.gamesPlayed >= minGames),
        [players, minGames]
    );

    const leaders = useMemo(() => {
        const m: Record<string, number> = {};
        for (const c of COLUMNS) {
            const max = Math.max(...filtered.map(c.value), 0);
            if (max > 0) m[c.key] = max;
        }
        return m;
    }, [filtered]);

    const sorted = useMemo(() => {
        const rows = [...filtered];
        const col = COLUMNS.find((c) => c.key === sortKey);
        rows.sort((a, b) => {
            let cmp = 0;
            if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
            else if (sortKey === 'streak') {
                const sa = (a.isWinningStreak ? 1 : -1) * Math.abs(a.currentStreak || 0);
                const sb = (b.isWinningStreak ? 1 : -1) * Math.abs(b.currentStreak || 0);
                cmp = sa - sb;
            } else if (col) cmp = col.value(a) - col.value(b);
            if (cmp === 0) cmp = a.gamesPlayed - b.gamesPlayed;
            return dir === 'asc' ? cmp : -cmp;
        });
        return rows;
    }, [filtered, sortKey, dir]);

    const onSort = (key: SortKey) => {
        if (key === sortKey) setDir(dir === 'asc' ? 'desc' : 'asc');
        else {
            setSortKey(key);
            setDir(key === 'name' ? 'asc' : 'desc');
        }
    };

    const SortHead = ({ k, label, title, align = 'right', className }: { k: SortKey; label: string; title?: string; align?: 'left' | 'right'; className?: string }) => {
        const active = sortKey === k;
        return (
            <th
                title={title}
                className={cn(
                    'px-3 py-3 text-[11px] font-medium tracking-wider whitespace-nowrap uppercase',
                    align === 'right' ? 'text-right' : 'text-left',
                    className
                )}
            >
                <button
                    onClick={() => onSort(k)}
                    className={cn(
                        'inline-flex cursor-pointer items-center gap-1 transition-colors',
                        active ? 'text-foreground' : 'text-subtle hover:text-muted',
                        align === 'right' && 'flex-row-reverse'
                    )}
                >
                    {label}
                    {active ? (
                        dir === 'desc' ? (
                            <ArrowDown className="h-3 w-3" />
                        ) : (
                            <ArrowUp className="h-3 w-3" />
                        )
                    ) : (
                        <span className="w-3" />
                    )}
                </button>
            </th>
        );
    };

    return (
        <Card className="overflow-hidden">
            <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                <div>
                    <h3 className="text-foreground text-sm font-semibold tracking-tight">Player leaderboard</h3>
                    <p className="text-muted text-xs">
                        Click any column to sort. <span className="text-gold">Gold</span> marks the leader.
                    </p>
                </div>
                <Segmented
                    size="sm"
                    value={minGames}
                    onChange={setMinGames}
                    options={[
                        { value: 0, label: 'All players' },
                        { value: 10, label: '10+ games' },
                        { value: 50, label: '50+ games' }
                    ]}
                />
            </div>

            {isLoading && !players ? (
                <div className="space-y-3 p-5">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-9 w-full" />
                    ))}
                </div>
            ) : sorted.length === 0 ? (
                <EmptyState
                    icon={<Users />}
                    title="No players yet"
                    description={
                        minGames > 0
                            ? `Nobody has ${minGames}+ games yet.`
                            : 'Upload some replays and players will show up here.'
                    }
                />
            ) : (
                <div className="scrollbar-thin overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-border border-b">
                                <th className="text-subtle bg-surface sticky left-0 z-10 w-10 px-3 py-3 text-left text-[11px] font-medium">
                                    #
                                </th>
                                <SortHead
                                    k="name"
                                    label="Player"
                                    align="left"
                                    className="bg-surface sticky left-10 z-10 min-w-[11rem]"
                                />
                                <SortHead k="streak" label="Streak" title="Current streak" />
                                {COLUMNS.map((c) => (
                                    <SortHead key={c.key} k={c.key} label={c.label} title={c.title} />
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-border divide-y">
                            {sorted.map((p, i) => {
                                const winRate = per(p.wins, p.gamesPlayed) * 100;
                                return (
                                    <tr key={p.id} className="group hover:bg-surface-2/60 tabular transition-colors">
                                        <td className="text-subtle bg-surface group-hover:bg-surface-2 sticky left-0 z-10 px-3 py-2.5 text-xs">
                                            {i + 1}
                                        </td>
                                        <td className="bg-surface group-hover:bg-surface-2 sticky left-10 z-10 px-3 py-2.5">
                                            <Link
                                                href={`/players/${p.id}`}
                                                className="hover:text-accent flex items-center gap-2.5 font-medium transition-colors"
                                            >
                                                <Avatar name={p.name} playerId={p.id} size={26} />
                                                <span className="flex flex-col">
                                                    <span className="text-foreground group-hover:text-accent truncate">
                                                        {p.name}
                                                    </span>
                                                    <span className="text-subtle text-[11px] font-normal">
                                                        <span className="text-win">{p.wins}W</span> ·{' '}
                                                        <span className="text-loss">{p.losses}L</span>
                                                    </span>
                                                </span>
                                            </Link>
                                        </td>
                                        <td className="px-3 py-2.5 text-right">
                                            <StreakBadge p={p} />
                                        </td>
                                        {COLUMNS.map((c) => {
                                            const v = c.value(p);
                                            const lead = leaders[c.key] !== undefined && v === leaders[c.key] && sorted.length > 1;
                                            if (c.key === 'winRate') {
                                                return (
                                                    <td key={c.key} className="px-3 py-2.5 text-right">
                                                        <div className="ml-auto flex w-24 flex-col items-end gap-1">
                                                            <span className={cn('font-medium', lead ? 'text-gold' : 'text-foreground')}>
                                                                {c.format(v)}
                                                            </span>
                                                            <div className="bg-loss-soft h-1 w-full overflow-hidden rounded-full">
                                                                <div className="bg-win h-full rounded-full" style={{ width: `${winRate}%` }} />
                                                            </div>
                                                        </div>
                                                    </td>
                                                );
                                            }
                                            return (
                                                <td
                                                    key={c.key}
                                                    className={cn(
                                                        'px-3 py-2.5 text-right',
                                                        lead
                                                            ? 'text-gold font-semibold'
                                                            : c.group === 'rate'
                                                              ? 'text-muted'
                                                              : 'text-foreground',
                                                        sortKey === c.key && 'bg-surface-2/40'
                                                    )}
                                                >
                                                    {c.format(v)}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </Card>
    );
}
