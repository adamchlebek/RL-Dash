'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Award, Flame, LayoutGrid, List, Search, Snowflake } from 'lucide-react';
import type { PlayerCard } from '@/lib/playerQueries';
import { Avatar } from '@/components/ui/primitives';
import { LocalTime } from '@/components/ui/local-time';
import { RatingRange } from '@/components/overview/RatingRange';
import { cn } from '@/lib/utils';

type SortKey = 'games' | 'rating' | 'winRate' | 'lastPlayed' | 'score' | 'goals' | 'assists' | 'saves' | 'mvps' | 'name';

const SORTS: { key: SortKey; label: string; value: (p: PlayerCard) => number | string }[] = [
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
        <span className={cn('inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold', up ? 'bg-[#34d399]/12 text-[#34d399]' : 'bg-loss/12 text-loss')}>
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
                    <span key={i} className={cn('h-2 w-2 rounded-[2px]', w ? 'bg-[#34d399]' : 'bg-loss/70')} />
                ))}
        </span>
    );
}

const pg = (v: number, games: number, d = 2) => (games ? (v / games).toFixed(d) : '–');

export function PlayersBrowser({ players }: { players: PlayerCard[] }): React.ReactElement {
    const [q, setQ] = useState('');
    const [sort, setSort] = useState<SortKey>('games');
    const [dir, setDir] = useState<1 | -1>(-1);
    const [view, setView] = useState<'grid' | 'list'>('grid');

    const rows = useMemo(() => {
        const s = SORTS.find((x) => x.key === sort)!;
        const needle = q.trim().toLowerCase();
        return players
            .filter((p) => !needle || p.name.toLowerCase().includes(needle))
            .sort((a, b) => {
                const va = s.value(a);
                const vb = s.value(b);
                const c = typeof va === 'string' ? va.localeCompare(vb as string) : va - (vb as number);
                return dir * c || b.games - a.games;
            });
    }, [players, q, sort, dir]);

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
                <label className="flex h-9 min-w-[14rem] flex-1 items-center gap-2 rounded-xl border border-line bg-ink-1 px-3 focus-within:border-line-2 sm:max-w-xs">
                    <Search className="h-4 w-4 text-fg-4" />
                    <input
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="Search players"
                        className="w-full bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-4"
                    />
                </label>
                <div className="scrollbar-none flex max-w-full overflow-x-auto rounded-xl border border-line bg-ink-1 p-1">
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
                            {sort === s.key && (dir === -1 ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex rounded-xl border border-line bg-ink-1 p-1">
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
                            className={cn('rounded-lg px-2 py-1 transition-colors', view === v ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2')}
                        >
                            {icon}
                        </button>
                    ))}
                </div>
            </div>

            {rows.length === 0 && <div className="panel px-6 py-12 text-center text-fg-3">No players match “{q}”.</div>}

            {view === 'grid' ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {rows.map((p) => {
                        const rate = (p.wins / p.games) * 100;
                        return (
                            <Link key={p.id} href={`/players/${p.id}`} className="panel group flex flex-col gap-4 p-4 transition-colors hover:border-line-2">
                                <div className="flex items-center gap-3">
                                    <Avatar name={p.name} src={p.img} size={44} className="!rounded-full" />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-[15px] font-semibold group-hover:text-signal">{p.name}</div>
                                        <div className="text-[12px] text-fg-3">
                                            Last played <LocalTime date={p.lastPlayed} format="relative" />
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-col items-end gap-1">
                                        <RatingRange rating={p.rating} playerId={p.id} name={p.name} />
                                        <StreakChip streak={p.streak} />
                                    </div>
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <div className="flex items-baseline gap-2">
                                        <span className={cn('num text-[24px] leading-none font-semibold tracking-tight', rate >= 50 ? 'text-[#34d399]' : 'text-loss')}>{rate.toFixed(0)}%</span>
                                        <span className="num text-[13px] text-fg-3">
                                            {p.wins}–{p.losses} · {p.games} {p.games === 1 ? 'game' : 'games'}
                                        </span>
                                        {p.mvps > 0 && (
                                            <span className="num ml-auto inline-flex items-center gap-1 text-[12px] text-gold">
                                                <Award className="h-3.5 w-3.5" />
                                                {p.mvps}
                                            </span>
                                        )}
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded-full bg-loss/30">
                                        <div className="h-full rounded-full bg-[#34d399]" style={{ width: `${rate}%` }} />
                                    </div>
                                    <div className="mt-1">
                                        <Form form={p.form} />
                                    </div>
                                </div>
                                <div className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-line bg-line">
                                    {[
                                        ['Score', pg(p.score, p.games, 0)],
                                        ['Goals', pg(p.goals, p.games)],
                                        ['Assists', pg(p.assists, p.games)],
                                        ['Saves', pg(p.saves, p.games)]
                                    ].map(([l, v]) => (
                                        <div key={l} className="bg-ink-2 px-2 py-1.5">
                                            <div className="text-[11px] text-fg-3">{l}</div>
                                            <div className="num text-[14px] font-semibold">{v}</div>
                                        </div>
                                    ))}
                                </div>
                                <div className="-mt-2 text-[11.5px] text-fg-4">Per game · {p.modes.map((m) => `${m}v${m}`).join(', ')}</div>
                            </Link>
                        );
                    })}
                </div>
            ) : (
                rows.length > 0 && (
                    <div className="panel overflow-x-auto">
                        <table className="w-full min-w-[860px] border-collapse text-[13px]">
                            <thead>
                                <tr className="text-[12px] text-fg-3">
                                    <th className="py-2.5 pr-2 pl-4 text-left font-medium">Player</th>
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
                                    <th className="py-2.5 pr-4 pl-2 text-right font-medium">Last played</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((p) => {
                                    const rate = (p.wins / p.games) * 100;
                                    return (
                                        <tr key={p.id} className="group border-t border-line hover:bg-white/[0.02]">
                                            <td className="py-2 pr-2 pl-4">
                                                <Link href={`/players/${p.id}`} className="flex items-center gap-2.5">
                                                    <Avatar name={p.name} src={p.img} size={26} className="!rounded-full" />
                                                    <span className="max-w-[12rem] truncate font-medium group-hover:text-signal">{p.name}</span>
                                                </Link>
                                            </td>
                                            <td className="num px-2 text-right text-fg-2">{p.games}</td>
                                            <td className="num px-2 text-right text-fg-2">
                                                {p.wins}–{p.losses}
                                            </td>
                                            <td className={cn('num px-2 text-right font-medium', rate >= 50 ? 'text-[#34d399]' : 'text-loss')}>{rate.toFixed(0)}%</td>
                                            <td className="px-2 text-right">
                                                <RatingRange rating={p.rating} playerId={p.id} name={p.name} />
                                            </td>
                                            <td className="px-2">
                                                <Form form={p.form} />
                                            </td>
                                            <td className="px-2 text-right">{p.streak ? <StreakChip streak={p.streak} /> : <span className="text-fg-4">–</span>}</td>
                                            <td className="num px-2 text-right text-fg-2">{p.mvps}</td>
                                            <td className="num px-2 text-right text-fg-2">{pg(p.score, p.games, 0)}</td>
                                            <td className="num px-2 text-right text-fg-2">{pg(p.goals, p.games)}</td>
                                            <td className="num px-2 text-right text-fg-2">{pg(p.assists, p.games)}</td>
                                            <td className="num px-2 text-right text-fg-2">{pg(p.saves, p.games)}</td>
                                            <td className="py-2 pr-4 pl-2 text-right text-fg-3">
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
