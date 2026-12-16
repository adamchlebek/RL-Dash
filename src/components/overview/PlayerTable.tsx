'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Flame, Snowflake } from 'lucide-react';
import type { PlayerAgg } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';
import { RATING_INFO } from '@/lib/rating';
import { InfoTip } from './InfoTip';
import { cn } from '@/lib/utils';

type Row = PlayerAgg;
interface Col {
    key: string;
    label: string;
    hint?: string;
    value: (p: Row, perGame: boolean) => number;
    fmt?: (v: number, perGame: boolean) => string;
    /** stays a total/rate regardless of the per-game toggle */
    fixed?: boolean;
    /** Longer explanation behind an ⓘ in the header. */
    info?: string;
}

const per = (v: number, p: Row, on: boolean) => (on && p.games ? v / p.games : v);
const count = (v: number, perGame: boolean) => (perGame ? v.toFixed(2) : v.toLocaleString());
const pctOf = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);

const COLS: Col[] = [
    { key: 'games', label: 'GP', hint: 'Games played', value: (p) => p.games, fixed: true },
    { key: 'record', label: 'W–L', value: (p) => p.wins, fixed: true },
    {
        key: 'winRate',
        label: 'Win %',
        value: (p) => pctOf(p.wins, p.games),
        fmt: (v) => `${v.toFixed(0)}%`,
        fixed: true
    },
    {
        key: 'rating',
        label: 'Rating',
        hint: 'Average performance rating (1.00 = an average game)',
        info: RATING_INFO,
        value: (p) => (p.ratingGames ? p.ratingSum / p.ratingGames : 0),
        fmt: (v) => (v ? v.toFixed(2) : '–'),
        fixed: true
    },
    { key: 'mvps', label: 'MVP', value: (p, g) => per(p.mvps, p, g), fmt: count },
    {
        key: 'score',
        label: 'Score',
        hint: 'Points',
        value: (p, g) => per(p.score, p, g),
        fmt: (v, g) => (g ? v.toFixed(0) : v.toLocaleString())
    },
    { key: 'goals', label: 'Goals', value: (p, g) => per(p.goals, p, g), fmt: count },
    { key: 'assists', label: 'Assists', value: (p, g) => per(p.assists, p, g), fmt: count },
    { key: 'saves', label: 'Saves', value: (p, g) => per(p.saves, p, g), fmt: count },
    { key: 'shots', label: 'Shots', value: (p, g) => per(p.shots, p, g), fmt: count },
    {
        key: 'shooting',
        label: 'Sh %',
        hint: 'Shooting percentage',
        value: (p) => pctOf(p.goals, p.shots),
        fmt: (v) => `${v.toFixed(0)}%`,
        fixed: true
    },
    {
        key: 'xgDiff',
        label: 'G − xG',
        hint: 'Goals scored above expected (finishing)',
        value: (p) => (p.xgGames ? p.goals - p.xg : 0),
        fmt: (v) => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1)),
        fixed: true
    },
    { key: 'demos', label: 'Demos', value: (p, g) => per(p.demos, p, g), fmt: count },
    { key: 'passes', label: 'Passes', value: (p, g) => per(p.passes, p, g), fmt: count },
    { key: 'touches', label: 'Touches', value: (p, g) => per(p.touches, p, g), fmt: count },
    {
        key: 'fifty',
        label: '50/50 %',
        hint: 'Share of 50/50s won',
        value: (p) => pctOf(p.fiftyWins, p.fiftyWins + p.fiftyLosses),
        fmt: (v) => `${v.toFixed(0)}%`,
        fixed: true
    },
    {
        key: 'speed',
        label: 'Speed',
        hint: 'Average mph',
        value: (p) => (p.tracked ? (p.speedTime / p.tracked) * 0.0223694 : 0),
        fmt: (v) => v.toFixed(0),
        fixed: true
    },
    {
        key: 'boost',
        label: 'Boost',
        hint: 'Average boost held',
        value: (p) => (p.tracked ? p.boostTime / p.tracked : 0),
        fmt: (v) => v.toFixed(0),
        fixed: true
    },
    { key: 'streak', label: 'Streak', value: (p) => p.streak, fixed: true }
];

export function PlayerTable({ players }: { players: PlayerAgg[] }): React.ReactElement {
    const [sort, setSort] = useState('winRate');
    const [dir, setDir] = useState<1 | -1>(-1);
    const [perGame, setPerGame] = useState(true);

    const sorted = useMemo(() => {
        const col = COLS.find((c) => c.key === sort)!;
        return [...players].sort(
            (a, b) => dir * (col.value(a, perGame) - col.value(b, perGame)) || b.games - a.games
        );
    }, [players, sort, dir, perGame]);

    const toggle = (key: string) => {
        if (key === sort) setDir(dir === -1 ? 1 : -1);
        else {
            setSort(key);
            setDir(-1);
        }
    };

    return (
        <div className="panel overflow-hidden">
            <div className="border-line flex items-center justify-between gap-3 border-b px-4 py-3">
                <span className="text-fg-3 text-[13px]">
                    {players.length} players · per-game averages by default · click a column to sort
                </span>
                <div className="bg-ink-2 flex rounded-lg p-0.5 text-[12px]">
                    {[
                        [true, 'Per game'],
                        [false, 'Totals']
                    ].map(([v, l]) => (
                        <button
                            key={String(l)}
                            onClick={() => setPerGame(v as boolean)}
                            className={cn(
                                'rounded-md px-2.5 py-1 font-medium whitespace-nowrap transition-colors',
                                perGame === v ? 'bg-ink-4 text-fg' : 'text-fg-3 hover:text-fg-2'
                            )}
                        >
                            {l as string}
                        </button>
                    ))}
                </div>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[1160px] border-collapse text-[13px]">
                    <thead>
                        <tr className="text-fg-3">
                            <th className="bg-ink-1 sticky left-0 z-10 py-2.5 pr-2 pl-4 text-left text-[12px] font-medium">
                                Player
                            </th>
                            {COLS.map((c) => (
                                <th
                                    key={c.key}
                                    className="px-2 py-2.5 text-right text-[12px] font-medium whitespace-nowrap"
                                >
                                    <button
                                        onClick={() => toggle(c.key)}
                                        title={c.hint}
                                        className={cn(
                                            'hover:text-fg inline-flex items-center gap-1',
                                            sort === c.key && 'text-fg'
                                        )}
                                    >
                                        {c.label}
                                        {sort === c.key &&
                                            (dir === -1 ? (
                                                <ArrowDown className="h-3 w-3" />
                                            ) : (
                                                <ArrowUp className="h-3 w-3" />
                                            ))}
                                    </button>
                                    {c.info && <InfoTip text={c.info} className="-my-1 ml-0.5 align-middle" />}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {sorted.map((p, i) => (
                            <tr
                                key={p.id}
                                className="group border-line border-t hover:bg-white/[0.02]"
                            >
                                <td className="bg-ink-1 group-hover:bg-ink-2 sticky left-0 z-10 py-2 pr-2 pl-4">
                                    <Link
                                        href={`/players/${p.id}`}
                                        className="flex items-center gap-2.5"
                                    >
                                        <span className="num text-fg-4 w-4 text-right text-[12px]">
                                            {i + 1}
                                        </span>
                                        <Avatar
                                            name={p.name}
                                            src={p.img}
                                            size={26}
                                            className="!rounded-full"
                                        />
                                        <span className="group-hover:text-signal max-w-[10rem] truncate font-medium">
                                            {p.name}
                                        </span>
                                        <span className="hidden gap-0.5 xl:flex">
                                            {p.form.slice(0, 5).map((w, j) => (
                                                <span
                                                    key={j}
                                                    className={cn(
                                                        'h-1.5 w-1.5 rounded-full',
                                                        w ? 'bg-[#34d399]' : 'bg-loss/70'
                                                    )}
                                                />
                                            ))}
                                        </span>
                                    </Link>
                                </td>
                                {COLS.map((c) => {
                                    const v = c.value(p, perGame);
                                    let content: React.ReactNode = (
                                        c.fmt ?? ((x: number) => x.toLocaleString())
                                    )(v, perGame && !c.fixed);
                                    if (c.key === 'record') content = `${p.wins}–${p.losses}`;
                                    if (c.key === 'xgDiff' && !p.xgGames) content = '–';
                                    if (c.key === 'streak')
                                        content = p.streak ? (
                                            <span
                                                className={cn(
                                                    'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-semibold',
                                                    p.streak > 0
                                                        ? 'bg-[#34d399]/12 text-[#34d399]'
                                                        : 'bg-loss/12 text-loss'
                                                )}
                                            >
                                                {p.streak > 0 ? (
                                                    <Flame className="h-3 w-3" />
                                                ) : (
                                                    <Snowflake className="h-3 w-3" />
                                                )}
                                                {p.streak > 0 ? 'W' : 'L'}
                                                {Math.abs(p.streak)}
                                            </span>
                                        ) : (
                                            '–'
                                        );
                                    return (
                                        <td
                                            key={c.key}
                                            className={cn(
                                                'num px-2 py-2 text-right whitespace-nowrap',
                                                sort === c.key
                                                    ? 'text-fg font-semibold'
                                                    : 'text-fg-2',
                                                c.key === 'winRate' &&
                                                    (v >= 50 ? 'text-[#34d399]' : 'text-loss'),
                                                c.key === 'rating' &&
                                                    v > 0 &&
                                                    (v >= 1.1 ? 'text-[#34d399]' : v < 0.9 ? 'text-loss' : '')
                                            )}
                                        >
                                            {content}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
