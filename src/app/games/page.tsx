'use client';

import { useMemo, useState } from 'react';
import { format, isThisWeek, isToday, isYesterday } from 'date-fns';
import { Search, Trophy, X } from 'lucide-react';
import { useApi } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, Input, PageHeader } from '@/components/ui/misc';
import { MatchRow } from '@/components/game/MatchRow';
import { MatchRowSkeleton } from '@/components/GameHistoryTable';
import { cn } from '@/lib/utils';
import type { GameHistoryResult } from '@/models/stats';
import { plural } from '@/lib/format';

const PAGE = 30;

function groupLabel(d: Date): string {
    if (isToday(d)) return 'Today';
    if (isYesterday(d)) return 'Yesterday';
    if (isThisWeek(d, { weekStartsOn: 1 })) return 'This week';
    return format(d, 'MMMM yyyy');
}

export default function GamesPage(): React.ReactElement {
    const { data, isLoading, error } = useApi<GameHistoryResult[]>('/api/stats/games');
    const games = useMemo(() => data ?? [], [data]);
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState<string[]>([]);
    const [limit, setLimit] = useState(PAGE);

    // Most active players first, for the quick filter chips.
    const topPlayers = useMemo(() => {
        const counts = new Map<string, number>();
        for (const g of games)
            for (const p of [...g.winningTeam, ...g.losingTeam])
                counts.set(p, (counts.get(p) ?? 0) + 1);
        return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    }, [games]);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return games.filter((g) => {
            const all = [...g.winningTeam, ...g.losingTeam];
            if (selected.length && !selected.every((s) => all.includes(s))) return false;
            if (q && !all.some((p) => p.toLowerCase().includes(q))) return false;
            return true;
        });
    }, [games, query, selected]);

    const groups = useMemo(() => {
        const out: { label: string; games: GameHistoryResult[] }[] = [];
        for (const g of filtered.slice(0, limit)) {
            const label = groupLabel(new Date(g.date));
            const last = out[out.length - 1];
            if (last?.label === label) last.games.push(g);
            else out.push({ label, games: [g] });
        }
        return out;
    }, [filtered, limit]);

    const toggle = (name: string) => {
        setLimit(PAGE);
        setSelected((s) => (s.includes(name) ? s.filter((x) => x !== name) : [...s, name]));
    };

    const filtering = query.trim() !== '' || selected.length > 0;

    return (
        <div className="space-y-6">
            <PageHeader
                eyebrow="Match history"
                title="Games"
                description={
                    isLoading
                        ? 'Loading games…'
                        : `${plural(games.length, 'game')} recorded${
                              filtering ? ` · ${filtered.length.toLocaleString()} match your filters` : ''
                          }`
                }
            />

            <div className="flex flex-col gap-3">
                <Input
                    icon={<Search />}
                    placeholder="Search by player name…"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setLimit(PAGE);
                    }}
                    className="max-w-md"
                />
                {topPlayers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-subtle mr-1 text-xs">Played in:</span>
                        {topPlayers.map(([name, n]) => {
                            const on = selected.includes(name);
                            return (
                                <button
                                    key={name}
                                    onClick={() => toggle(name)}
                                    className={cn(
                                        'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                                        on
                                            ? 'border-accent bg-accent-soft text-accent'
                                            : 'border-border bg-surface text-muted hover:text-foreground hover:border-border-strong'
                                    )}
                                >
                                    {name}
                                    <span className="tabular opacity-60">{n}</span>
                                </button>
                            );
                        })}
                        {filtering && (
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                    setSelected([]);
                                    setQuery('');
                                }}
                            >
                                <X /> Clear
                            </Button>
                        )}
                    </div>
                )}
            </div>

            {isLoading && !data ? (
                <Card className="divide-border divide-y overflow-hidden">
                    {Array.from({ length: 8 }).map((_, i) => (
                        <MatchRowSkeleton key={i} />
                    ))}
                </Card>
            ) : error ? (
                <Card>
                    <EmptyState icon={<Trophy />} title="Couldn't load games" description={error.message} />
                </Card>
            ) : filtered.length === 0 ? (
                <Card>
                    <EmptyState
                        icon={<Trophy />}
                        title={filtering ? 'No games match' : 'No games yet'}
                        description={
                            filtering
                                ? 'Try another name or clear the filters.'
                                : 'Drop .replay files anywhere on the page to get started.'
                        }
                    />
                </Card>
            ) : (
                <div className="space-y-6">
                    {groups.map((group) => (
                        <section key={group.label} className="animate-fade-in">
                            <div className="mb-2 flex items-baseline justify-between px-1">
                                <h2 className="text-foreground text-sm font-semibold">{group.label}</h2>
                                <span className="text-subtle tabular text-xs">
                                    {group.games.length} game{group.games.length === 1 ? '' : 's'}
                                </span>
                            </div>
                            <Card className="divide-border divide-y overflow-hidden">
                                {group.games.map((g) => (
                                    <MatchRow
                                        key={g.id}
                                        game={g}
                                        perspective={selected.length === 1 ? selected[0] : undefined}
                                    />
                                ))}
                            </Card>
                        </section>
                    ))}
                    {filtered.length > limit && (
                        <div className="flex justify-center">
                            <Button onClick={() => setLimit((l) => l + PAGE)}>
                                Load more · {(filtered.length - limit).toLocaleString()} left
                            </Button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
