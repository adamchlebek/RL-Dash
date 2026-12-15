'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Flame, Search, Snowflake, Users } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Avatar, EmptyState, Input, Ring, Segmented } from '@/components/ui/misc';
import { cn } from '@/lib/utils';
import { pct, plural } from '@/lib/format';
import { LocalTime } from '@/components/ui/local-time';

export interface PlayerCardData {
    id: string;
    name: string;
    wins: number;
    losses: number;
    gamesPlayed: number;
    currentStreak: number;
    isWinningStreak: boolean;
    latestGame: string;
    avgPointsPerGame: number;
}

type SortKey = 'winRate' | 'games' | 'recent' | 'name';

export function StreakBadge({
    streak,
    winning,
    className
}: {
    streak: number;
    winning: boolean;
    className?: string;
}): React.ReactElement | null {
    const n = Math.abs(streak);
    if (n === 0) return null;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                winning ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss',
                className
            )}
        >
            {winning ? <Flame className="h-3 w-3" /> : <Snowflake className="h-3 w-3" />}
            {winning ? 'W' : 'L'}
            {n}
        </span>
    );
}

export function PlayerGrid({ players }: { players: PlayerCardData[] }): React.ReactElement {
    const [query, setQuery] = useState('');
    const [sort, setSort] = useState<SortKey>('winRate');

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        const list = players.filter((p) => !q || p.name.toLowerCase().includes(q));
        const wr = (p: PlayerCardData) => pct(p.wins, p.gamesPlayed);
        return [...list].sort((a, b) => {
            switch (sort) {
                case 'winRate':
                    return wr(b) - wr(a) || b.gamesPlayed - a.gamesPlayed;
                case 'games':
                    return b.gamesPlayed - a.gamesPlayed;
                case 'recent':
                    return new Date(b.latestGame).getTime() - new Date(a.latestGame).getTime();
                case 'name':
                    return a.name.localeCompare(b.name);
            }
        });
    }, [players, query, sort]);

    return (
        <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <Input
                    icon={<Search />}
                    placeholder="Search players"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="sm:w-72"
                />
                <Segmented<SortKey>
                    size="sm"
                    value={sort}
                    onChange={setSort}
                    options={[
                        { value: 'winRate', label: 'Win rate' },
                        { value: 'games', label: 'Games' },
                        { value: 'recent', label: 'Recent' },
                        { value: 'name', label: 'Name' }
                    ]}
                />
            </div>

            {shown.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<Users />}
                        title={players.length === 0 ? 'No players yet' : 'No matches'}
                        description={
                            players.length === 0
                                ? 'Upload some replays and players will show up here.'
                                : `Nobody named “${query}”.`
                        }
                    />
                </Card>
            ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {shown.map((p, i) => {
                        const wr = pct(p.wins, p.gamesPlayed);
                        return (
                            <Link
                                key={p.id}
                                href={`/players/${p.id}`}
                                className="animate-slide-up"
                                style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
                            >
                                <Card interactive className="flex h-full flex-col gap-4 p-5">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex min-w-0 items-center gap-3">
                                            <Avatar name={p.name} playerId={p.id} size={40} />
                                            <div className="min-w-0">
                                                <p className="text-foreground truncate font-semibold">
                                                    {p.name}
                                                </p>
                                                <p className="text-muted tabular text-xs">
                                                    {plural(p.gamesPlayed, 'game')}
                                                </p>
                                            </div>
                                        </div>
                                        <Ring
                                            value={wr}
                                            size={48}
                                            stroke={4}
                                            tone={wr >= 50 ? 'win' : 'loss'}
                                        >
                                            <span className="tabular text-foreground text-[11px] font-semibold">
                                                {Math.round(wr)}%
                                            </span>
                                        </Ring>
                                    </div>
                                    <div className="mt-auto flex items-center justify-between gap-2">
                                        <div className="tabular flex items-center gap-1 text-sm font-semibold">
                                            <span className="text-win">{p.wins}W</span>
                                            <span className="text-subtle">·</span>
                                            <span className="text-loss">{p.losses}L</span>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <StreakBadge
                                                streak={p.currentStreak}
                                                winning={p.isWinningStreak}
                                            />
                                            <span className="text-subtle text-xs">
                                                <LocalTime date={p.latestGame} format="relative" />
                                            </span>
                                        </div>
                                    </div>
                                </Card>
                            </Link>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
