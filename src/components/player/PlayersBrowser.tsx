'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Flame, LayoutGrid, List, Search, Snowflake } from 'lucide-react';
import type { PlayerCard } from '@/lib/playerQueries';
import type { PlayerCardData } from '@/lib/playerCard';
import { PlayerCard as FifaCard } from '@/components/player/PlayerCard';
import { Avatar } from '@/components/ui/primitives';
import { LocalTime } from '@/components/ui/local-time';
import { RatingRange } from '@/components/overview/RatingRange';
import { cn } from '@/lib/utils';

type SortKey =
    | 'power'
    | 'games'
    | 'rating'
    | 'winRate'
    | 'lastPlayed'
    | 'score'
    | 'goals'
    | 'assists'
    | 'saves'
    | 'mvps'
    | 'name';

type Sort = {
    key: SortKey;
    label: string;
    value: (p: PlayerCard, card?: PlayerCardData) => number | string;
};
const SORTS: Sort[] = [
    { key: 'power', label: 'Power', value: (p, c) => c?.power ?? -1 },
    { key: 'games', label: 'Games', value: (p) => p.games },
    { key: 'winRate', label: 'Win %', value: (p) => p.wins / p.games },
    { key: 'rating', label: 'Rating', value: (p) => p.rating.avg ?? -1 },
    { key: 'lastPlayed', label: 'Last played', value: (p) => p.lastPlayed },
    { key: 'score', label: 'Score / game', value: (p) => p.score / p.games },
    { key: 'goals', label: 'Goals / game', value: (p) => p.goals / p.games },
    { key: 'assists', label: 'Assists / game', value: (p) => p.assists / p.games },
    { key: 'saves', label: 'Saves / game', value: (p) => p.saves / p.games },
    { key: 'mvps', label: 'MVPs', value: (p) => p.mvps },
    { key: 'name', label: 'Name', value: (p) => p.name.toLowerCase() }
];

export function StreakChip({ streak }: { streak: number }): React.ReactElement | null {
    if (!streak) return null;
    const up = streak > 0;
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold',
                up ? 'bg-[#34d399]/12 text-[#34d399]' : 'bg-loss/12 text-loss'
            )}
        >
            {up ? <Flame className="h-3 w-3" /> : <Snowflake className="h-3 w-3" />}
            {up ? 'W' : 'L'}
            {Math.abs(streak)}
        </span>
    );
}

function Form({ form }: { form: boolean[] }): React.ReactElement {
    return (
        <span className="flex gap-[3px]">
            {form
                .slice(0, 10)
                .reverse()
                .map((w, i) => (
                    <span
                        key={i}
                        className={cn('h-2 w-2 rounded-[2px]', w ? 'bg-[#34d399]' : 'bg-loss/70')}
                    />
                ))}
        </span>
    );
}

const pg = (v: number, games: number, d = 2) => (games ? (v / games).toFixed(d) : '–');

export function PlayersBrowser({
    players,
    cards
}: {
    players: PlayerCard[];
    cards: Record<string, PlayerCardData>;
}): React.ReactElement {
    const [q, setQ] = useState('');
    const [sort, setSort] = useState<SortKey>('power');
    const [dir, setDir] = useState<1 | -1>(-1);
    const [view, setView] = useState<'grid' | 'list'>('grid');

    const rows = useMemo(() => {
        const s = SORTS.find((x) => x.key === sort)!;
        const needle = q.trim().toLowerCase();
        return players
            .filter((p) => !needle || p.name.toLowerCase().includes(needle))
            .sort((a, b) => {
                const va = s.value(a, cards[a.id]);
                const vb = s.value(b, cards[b.id]);
                const c =
                    typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
                return dir * c || b.games - a.games;
            });
    }, [players, cards, q, sort, dir]);

    const pick = (k: SortKey) => {
        if (k === sort) setDir(dir === -1 ? 1 : -1);
        else {
            setSort(k);
            setDir(k === 'name' ? 1 : -1);
        }
    };

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
                <label className="border-line bg-ink-1 focus-within:border-line-2 flex h-9 min-w-[14rem] flex-1 items-center gap-2 rounded-xl border px-3 sm:max-w-xs">
                    <Search className="text-fg-4 h-4 w-4" />
                    <input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search players"
                        className="text-fg placeholder:text-fg-4 w-full bg-transparent text-[13px] outline-none"
                    />
                </label>
                <div className="scrollbar-none border-line bg-ink-1 flex max-w-full overflow-x-auto rounded-xl border p-1">
                    {SORTS.map((s) => (
                        <button
                            key={s.key}
                            onClick={() => pick(s.key)}
                            className={cn(
                                'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12.5px] font-medium whitespace-nowrap transition-colors',
                                sort === s.key ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                            )}
                        >
                            {s.label}
                            {sort === s.key &&
                                (dir === -1 ? (
                                    <ArrowDown className="h-3 w-3" />
                                ) : (
                                    <ArrowUp className="h-3 w-3" />
                                ))}
                        </button>
                    ))}
                </div>
                <div className="border-line bg-ink-1 ml-auto flex rounded-xl border p-1">
                    {(
                        [
                            ['grid', <LayoutGrid key="g" className="h-4 w-4" />],
                            ['list', <List key="l" className="h-4 w-4" />]
                        ] as const
                    ).map(([v, icon]) => (
                        <button
                            key={v}
                            aria-label={`${v} view`}
                            onClick={() => setView(v)}
                            className={cn(
                                'rounded-lg px-2 py-1 transition-colors',
                                view === v ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                            )}
                        >
                            {icon}
                        </button>
                    ))}
                </div>
            </div>

            {rows.length === 0 && (
                <div className="panel text-fg-3 px-6 py-12 text-center">
                    No players match “{q}”.
                </div>
            )}

            {view === 'grid' ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] justify-items-center gap-x-6 gap-y-8">
                    {rows.map((p) => {
                        const card = cards[p.id];
                        return (
                            <div key={p.id} className="flex flex-col items-center gap-3">
                                {card ? (
                                    <FifaCard card={card} />
                                ) : (
                                    <div className="panel text-fg-3 flex h-[440px] w-[280px] items-center justify-center">
                                        {p.name}
                                    </div>
                                )}
                                <div className="flex w-[280px] items-center gap-2 text-[12.5px]">
                                    <StreakChip streak={p.streak} />
                                    <span className="num text-fg-3">
                                        {p.wins}–{p.losses} · last played{' '}
                                        <LocalTime date={p.lastPlayed} format="relative" />
                                    </span>
                                    <Link
                                        href={`/players/${p.id}`}
                                        className="text-fg-2 hover:text-signal ml-auto font-medium"
                                    >
                                        Profile →
                                    </Link>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                rows.length > 0 && (
                    <div className="panel overflow-x-auto">
                        <table className="w-full min-w-[860px] border-collapse text-[13px]">
                            <thead>
                                <tr className="text-fg-3 text-[12px]">
                                    <th className="py-2.5 pr-2 pl-4 text-left font-medium">
                                        Player
                                    </th>
                                    <th className="px-2 text-right font-medium">GP</th>
                                    <th className="px-2 text-right font-medium">W–L</th>
                                    <th className="px-2 text-right font-medium">Win %</th>
                                    <th className="px-2 text-right font-medium">Rating</th>
                                    <th className="px-2 text-left font-medium">Form</th>
                                    <th className="px-2 text-right font-medium">Streak</th>
                                    <th className="px-2 text-right font-medium">MVP</th>
                                    <th className="px-2 text-right font-medium">Score/g</th>
                                    <th className="px-2 text-right font-medium">Goals/g</th>
                                    <th className="px-2 text-right font-medium">Assists/g</th>
                                    <th className="px-2 text-right font-medium">Saves/g</th>
                                    <th className="py-2.5 pr-4 pl-2 text-right font-medium">
                                        Last played
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((p) => {
                                    const rate = (p.wins / p.games) * 100;
                                    return (
                                        <tr
                                            key={p.id}
                                            className="group border-line border-t hover:bg-white/[0.02]"
                                        >
                                            <td className="py-2 pr-2 pl-4">
                                                <Link
                                                    href={`/players/${p.id}`}
                                                    className="flex items-center gap-2.5"
                                                >
                                                    <Avatar
                                                        name={p.name}
                                                        src={p.img}
                                                        size={26}
                                                        className="!rounded-full"
                                                    />
                                                    <span className="group-hover:text-signal max-w-[12rem] truncate font-medium">
                                                        {p.name}
                                                    </span>
                                                </Link>
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {p.games}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {p.wins}–{p.losses}
                                            </td>
                                            <td
                                                className={cn(
                                                    'num px-2 text-right font-medium',
                                                    rate >= 50 ? 'text-[#34d399]' : 'text-loss'
                                                )}
                                            >
                                                {rate.toFixed(0)}%
                                            </td>
                                            <td className="px-2 text-right">
                                                <RatingRange
                                                    rating={p.rating}
                                                    playerId={p.id}
                                                    name={p.name}
                                                />
                                            </td>
                                            <td className="px-2">
                                                <Form form={p.form} />
                                            </td>
                                            <td className="px-2 text-right">
                                                {p.streak ? (
                                                    <StreakChip streak={p.streak} />
                                                ) : (
                                                    <span className="text-fg-4">–</span>
                                                )}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {p.mvps}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {pg(p.score, p.games, 0)}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {pg(p.goals, p.games)}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {pg(p.assists, p.games)}
                                            </td>
                                            <td className="num text-fg-2 px-2 text-right">
                                                {pg(p.saves, p.games)}
                                            </td>
                                            <td className="text-fg-3 py-2 pr-4 pl-2 text-right">
                                                <LocalTime date={p.lastPlayed} format="date" />
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )
            )}
        </div>
    );
}
