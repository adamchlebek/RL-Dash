'use client';

import { useMemo, useState } from 'react';
import type { GlobalPlayer } from '@prisma/client';
import { ArrowLeft, Loader2, Plus, RotateCcw, Search, Shuffle, Swords, X } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, EmptyState, FormGuide, Input, Segmented } from '@/components/ui/misc';
import { GameDetailsModal } from '@/components/GameDetailsModal';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface Slot {
    id: string; // GlobalPlayer.id, or 'wildcard'
    platformId: string;
    name: string;
    avatar?: string | null;
}

interface SideStats {
    wins: number;
    losses: number;
    winRate: number;
    totalGoals: number;
    recentPerformance: ('W' | 'L')[];
}

interface MatchupResult {
    team1Stats: SideStats;
    team2Stats: SideStats;
    matchHistory: {
        id: string;
        winner: 1 | 2;
        score: string;
        date: string;
        team1: string[];
        team2: string[];
    }[];
}

type Side = 1 | 2;

const WILDCARD: Slot = { id: 'wildcard', platformId: 'wildcard', name: 'Wildcard' };

const sideStyle = {
    1: {
        label: 'Team 1',
        text: 'text-blue-team',
        soft: 'bg-blue-team-soft',
        ring: 'ring-blue-team',
        dot: 'bg-blue-team'
    },
    2: {
        label: 'Team 2',
        text: 'text-orange-team',
        soft: 'bg-orange-team-soft',
        ring: 'ring-orange-team',
        dot: 'bg-orange-team'
    }
} as const;

function SlotCard({
    slot,
    side,
    onClear
}: {
    slot: Slot | null;
    side: Side;
    onClear: () => void;
}): React.ReactElement {
    const s = sideStyle[side];
    if (!slot) {
        return (
            <div className="border-border text-subtle flex h-14 items-center justify-center gap-2 rounded-xl border border-dashed text-xs">
                <Plus className="h-3.5 w-3.5" />
                Open slot
            </div>
        );
    }
    const wild = slot.id === 'wildcard';
    return (
        <div className={cn('animate-fade-in flex h-14 items-center gap-3 rounded-xl px-3', s.soft)}>
            {wild ? (
                <div className="bg-accent-soft text-accent flex h-8 w-8 items-center justify-center rounded-full">
                    <Shuffle className="h-4 w-4" />
                </div>
            ) : (
                <Avatar name={slot.name} src={slot.avatar} size={32} />
            )}
            <div className="min-w-0 flex-1">
                <p className={cn('truncate text-sm font-semibold', wild ? 'text-accent' : 'text-foreground')}>
                    {slot.name}
                </p>
                {wild && <p className="text-muted text-[11px]">Any player</p>}
            </div>
            <button
                onClick={onClear}
                className="text-muted hover:text-foreground hover:bg-surface/60 cursor-pointer rounded-md p-1"
                aria-label={`Remove ${slot.name}`}
            >
                <X className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}

function TeamPanel({
    side,
    slots,
    active,
    onActivate,
    onClear,
    onReset
}: {
    side: Side;
    slots: (Slot | null)[];
    active: boolean;
    onActivate: () => void;
    onClear: (i: number) => void;
    onReset: () => void;
}): React.ReactElement {
    const s = sideStyle[side];
    return (
        <Card
            onClick={onActivate}
            className={cn(
                'cursor-pointer p-4 transition-shadow',
                active && cn('ring-2', s.ring)
            )}
        >
            <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className={cn('h-2 w-2 rounded-full', s.dot)} />
                    <h3 className={cn('text-sm font-semibold tracking-wide uppercase', s.text)}>
                        {s.label}
                    </h3>
                    {active && <span className="text-muted text-xs">· adding here</span>}
                </div>
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        onReset();
                    }}
                    className="text-muted hover:text-foreground cursor-pointer text-xs"
                >
                    Clear
                </button>
            </div>
            <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                {slots.map((slot, i) => (
                    <SlotCard key={i} slot={slot} side={side} onClear={() => onClear(i)} />
                ))}
            </div>
        </Card>
    );
}

function StatBlock({ label, a, b }: { label: string; a: React.ReactNode; b: React.ReactNode }) {
    return (
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 py-2.5">
            <div className="text-blue-team tabular text-right text-lg font-semibold">{a}</div>
            <div className="text-muted w-24 text-center text-xs font-medium tracking-wider uppercase">{label}</div>
            <div className="text-orange-team tabular text-lg font-semibold">{b}</div>
        </div>
    );
}

export default function TeamBuilder({ players }: { players: GlobalPlayer[] }): React.ReactElement {
    const [size, setSize] = useState<2 | 3>(2);
    const [team1, setTeam1] = useState<(Slot | null)[]>([null, null]);
    const [team2, setTeam2] = useState<(Slot | null)[]>([null, null]);
    const [activeSide, setActiveSide] = useState<Side>(1);
    const [query, setQuery] = useState('');
    const [result, setResult] = useState<MatchupResult | null>(null);
    const [lineup, setLineup] = useState<{ t1: Slot[]; t2: Slot[] } | null>(null);
    const [loading, setLoading] = useState(false);
    const [openGame, setOpenGame] = useState<string | null>(null);

    const picked = new Set([...team1, ...team2].filter((p) => p && p.id !== 'wildcard').map((p) => p!.id));

    const pool = useMemo(() => {
        const q = query.trim().toLowerCase();
        return [...players]
            .filter((p) => !q || p.name.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [players, query]);

    const changeSize = (n: 2 | 3) => {
        setSize(n);
        const fit = (t: (Slot | null)[]) => Array.from({ length: n }, (_, i) => t[i] ?? null);
        setTeam1(fit);
        setTeam2(fit);
    };

    const setSide = (side: Side) => (side === 1 ? setTeam1 : setTeam2);

    const add = (slot: Slot) => {
        const tryAdd = (side: Side): boolean => {
            const team = side === 1 ? team1 : team2;
            const idx = team.findIndex((s) => s === null);
            if (idx === -1) return false;
            setSide(side)((t) => t.map((s, i) => (i === idx ? slot : s)));
            return true;
        };
        // Fill the selected team first, then spill over to the other one.
        const other: Side = activeSide === 1 ? 2 : 1;
        if (tryAdd(activeSide)) return;
        if (tryAdd(other)) {
            setActiveSide(other);
            return;
        }
        toast('Both teams are full');
    };

    const clearSlot = (side: Side, i: number) =>
        setSide(side)((t) => t.map((s, idx) => (idx === i ? null : s)));

    const resetAll = () => {
        setTeam1(Array(size).fill(null));
        setTeam2(Array(size).fill(null));
        setResult(null);
        setLineup(null);
        setActiveSide(1);
    };

    const calculate = async () => {
        const t1 = team1.map((s) => s ?? WILDCARD);
        const t2 = team2.map((s) => s ?? WILDCARD);
        if ([...t1, ...t2].every((s) => s.id === 'wildcard')) {
            toast('Pick at least one player');
            return;
        }
        setLoading(true);
        try {
            const params = new URLSearchParams({
                team1: JSON.stringify(t1.map((p) => ({ id: p.platformId, name: p.name }))),
                team2: JSON.stringify(t2.map((p) => ({ id: p.platformId, name: p.name })))
            });
            const res = await fetch(`/api/team-stats?${params}`);
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || 'Failed to fetch team stats');
            setLineup({ t1, t2 });
            setResult(body);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Failed to fetch team stats');
        } finally {
            setLoading(false);
        }
    };

    // ---------------------------------------------------------------- results
    if (result && lineup) {
        const { team1Stats: a, team2Stats: b, matchHistory } = result;
        const names = (t: Slot[]) => new Set(t.filter((s) => s.id !== 'wildcard').map((s) => s.name));
        const t1Names = names(lineup.t1);
        const t2Names = names(lineup.t2);
        const Roster = ({ team, side }: { team: Slot[]; side: Side }) => (
            <div className={cn('flex flex-wrap gap-2', side === 2 && 'justify-end')}>
                {team.map((s, i) => (
                    <span
                        key={i}
                        className={cn(
                            'flex items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm font-medium',
                            sideStyle[side].soft,
                            s.id === 'wildcard' ? 'text-accent' : 'text-foreground'
                        )}
                    >
                        {s.id === 'wildcard' ? (
                            <span className="bg-accent-soft flex h-6 w-6 items-center justify-center rounded-full">
                                <Shuffle className="h-3 w-3" />
                            </span>
                        ) : (
                            <Avatar name={s.name} src={s.avatar} size={24} />
                        )}
                        {s.name}
                    </span>
                ))}
            </div>
        );

        return (
            <div className="animate-fade-in space-y-6">
                <div className="flex items-center justify-between gap-3">
                    <Button variant="ghost" size="sm" onClick={() => setResult(null)}>
                        <ArrowLeft />
                        Edit teams
                    </Button>
                    <Button variant="secondary" size="sm" onClick={resetAll}>
                        <RotateCcw />
                        New matchup
                    </Button>
                </div>

                <Card className="overflow-hidden">
                    <div className="absolute inset-0 bg-[linear-gradient(90deg,var(--blue-soft),transparent_40%,transparent_60%,var(--orange-soft))]" />
                    <div className="relative p-6 sm:p-8">
                        <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[1fr_auto_1fr]">
                            <Roster team={lineup.t1} side={1} />
                            <div className="flex flex-col items-center">
                                <div className="tabular flex items-center gap-4 font-mono text-5xl font-bold">
                                    <span className="text-blue-team">{a.wins}</span>
                                    <span className="text-subtle text-2xl">:</span>
                                    <span className="text-orange-team">{b.wins}</span>
                                </div>
                                <p className="text-muted mt-1 text-xs tracking-wider uppercase">
                                    {matchHistory.length} game{matchHistory.length === 1 ? '' : 's'} head to head
                                </p>
                            </div>
                            <Roster team={lineup.t2} side={2} />
                        </div>
                        {matchHistory.length > 0 && (
                            <>
                                <div className="bg-surface-3 mt-6 flex h-2 overflow-hidden rounded-full">
                                    <div className="bg-blue-team" style={{ width: `${a.winRate}%` }} />
                                    <div className="bg-orange-team flex-1" />
                                </div>
                                <div className="divide-border mx-auto mt-4 max-w-md divide-y">
                                    <StatBlock label="Win rate" a={`${a.winRate.toFixed(0)}%`} b={`${b.winRate.toFixed(0)}%`} />
                                    <StatBlock label="Goals" a={a.totalGoals} b={b.totalGoals} />
                                    <StatBlock
                                        label="Form"
                                        a={<FormGuide results={a.recentPerformance} className="justify-end" />}
                                        b={<FormGuide results={b.recentPerformance} />}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </Card>

                <Card className="overflow-hidden">
                    {matchHistory.length === 0 ? (
                        <EmptyState
                            icon={<Swords />}
                            title="No games found"
                            description="These lineups haven't played each other yet. Try swapping someone for a wildcard."
                        />
                    ) : (
                        <div className="divide-border divide-y">
                            {matchHistory.map((m) => (
                                <button
                                    key={m.id}
                                    onClick={() => setOpenGame(m.id)}
                                    className="hover:bg-surface-2/60 grid w-full cursor-pointer grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-3.5 text-left transition-colors"
                                >
                                    <div className="flex flex-wrap justify-end gap-1">
                                        {m.team1.map((n) => (
                                            <span
                                                key={n}
                                                className={cn(
                                                    'rounded-md px-2 py-0.5 text-xs font-medium',
                                                    t1Names.has(n) ? 'bg-blue-team-soft text-blue-team' : 'bg-surface-2 text-muted'
                                                )}
                                            >
                                                {n}
                                            </span>
                                        ))}
                                    </div>
                                    <div className="flex flex-col items-center">
                                        <span
                                            className={cn(
                                                'tabular font-mono text-base font-semibold',
                                                m.winner === 1 ? 'text-blue-team' : 'text-orange-team'
                                            )}
                                        >
                                            {m.score}
                                        </span>
                                        <span className="text-subtle text-[11px]">{m.date}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                        {m.team2.map((n) => (
                                            <span
                                                key={n}
                                                className={cn(
                                                    'rounded-md px-2 py-0.5 text-xs font-medium',
                                                    t2Names.has(n) ? 'bg-orange-team-soft text-orange-team' : 'bg-surface-2 text-muted'
                                                )}
                                            >
                                                {n}
                                            </span>
                                        ))}
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </Card>

                <GameDetailsModal
                    gameId={openGame ?? ''}
                    isOpen={!!openGame}
                    onClose={() => setOpenGame(null)}
                />
            </div>
        );
    }

    // ---------------------------------------------------------------- builder
    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <Segmented<2 | 3>
                    value={size}
                    onChange={changeSize}
                    options={[
                        { value: 2, label: '2v2' },
                        { value: 3, label: '3v3' }
                    ]}
                />
                <Button variant="ghost" size="sm" onClick={resetAll}>
                    <RotateCcw />
                    Reset
                </Button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {([1, 2] as Side[]).map((side) => (
                    <TeamPanel
                        key={side}
                        side={side}
                        slots={side === 1 ? team1 : team2}
                        active={activeSide === side}
                        onActivate={() => setActiveSide(side)}
                        onClear={(i) => clearSlot(side, i)}
                        onReset={() => setSide(side)(Array(size).fill(null))}
                    />
                ))}
            </div>

            <Card className="p-4">
                <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-muted text-sm">
                        Click a player to add them to{' '}
                        <span className={cn('font-semibold', sideStyle[activeSide].text)}>
                            {sideStyle[activeSide].label}
                        </span>
                        . Empty slots count as wildcards.
                    </p>
                    <Input
                        icon={<Search />}
                        placeholder="Find player"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        className="sm:w-60"
                    />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                    <button
                        onClick={() => add(WILDCARD)}
                        className="border-accent/40 hover:bg-accent-soft flex cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-3 py-2.5 text-left transition-colors"
                    >
                        <span className="bg-accent-soft text-accent flex h-8 w-8 items-center justify-center rounded-full">
                            <Shuffle className="h-4 w-4" />
                        </span>
                        <span className="text-accent text-sm font-semibold">Wildcard</span>
                    </button>
                    {pool.map((p) => {
                        const used = picked.has(p.id);
                        return (
                            <button
                                key={p.id}
                                disabled={used}
                                onClick={() =>
                                    add({ id: p.id, platformId: p.platformId, name: p.name, avatar: p.imageUrl })
                                }
                                className="border-border bg-surface hover:border-border-strong hover:bg-surface-2 flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
                            >
                                <Avatar name={p.name} src={p.imageUrl} size={32} />
                                <span className="text-foreground truncate text-sm font-medium">{p.name}</span>
                            </button>
                        );
                    })}
                </div>
                {pool.length === 0 && (
                    <p className="text-muted py-6 text-center text-sm">No players match “{query}”.</p>
                )}
            </Card>

            <Button variant="primary" size="lg" className="w-full" onClick={calculate} disabled={loading}>
                {loading ? <Loader2 className="animate-spin" /> : <Swords />}
                {loading ? 'Crunching head-to-head…' : 'Compare teams'}
            </Button>
        </div>
    );
}
