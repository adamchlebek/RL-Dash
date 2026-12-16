'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronDown, Loader2, X } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import type { GameFilters } from '@/lib/leaderQueries';

interface PlayerOpt {
    id: string;
    name: string;
    img: string | null;
    games: number;
}

function href(f: GameFilters): string {
    const q = new URLSearchParams();
    if (f.mode) q.set('mode', f.mode);
    for (const p of f.players) q.append('player', p);
    if (f.map) q.set('map', f.map);
    if (f.result && f.players.length) q.set('result', f.result);
    if (f.ot) q.set('ot', '1');
    const s = q.toString();
    return s ? `/games?${s}` : '/games';
}

function Seg<T extends string>({ value, options, onChange, disabled }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }): React.ReactElement {
    return (
        <div className={cn('flex rounded-xl border border-line bg-ink-1 p-1', disabled && 'pointer-events-none opacity-40')}>
            {options.map((o) => (
                <button
                    key={o.id}
                    type="button"
                    onClick={() => onChange(o.id)}
                    className={cn('rounded-lg px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors', value === o.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2')}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

export function GameFiltersBar({ filters, players, maps }: { filters: GameFilters; players: PlayerOpt[]; maps: { name: string; games: number }[] }): React.ReactElement {
    const router = useRouter();
    const [pending, start] = useTransition();
    const go = (patch: Partial<GameFilters>) => start(() => router.push(href({ ...filters, ...patch, page: 1 }), { scroll: false }));
    const togglePlayer = (id: string) => {
        const next = filters.players.includes(id) ? filters.players.filter((p) => p !== id) : [...filters.players, id];
        go({ players: next, result: next.length ? filters.result : null });
    };
    const active = filters.mode || filters.players.length || filters.map || filters.ot;
    const selectedNames = filters.players.map((id) => players.find((p) => p.id === id)?.name).filter(Boolean);

    return (
        <div className="panel flex flex-col gap-3 p-3">
            <div className="flex flex-wrap items-center gap-2.5">
                <Seg
                    value={filters.mode ?? 'all'}
                    options={[
                        { id: 'all', label: 'All modes' },
                        { id: '2', label: '2v2' },
                        { id: '3', label: '3v3' }
                    ]}
                    onChange={(v) => go({ mode: v === 'all' ? null : (v as GameFilters['mode']) })}
                />

                <label className="relative flex items-center">
                    <select
                        value={filters.map ?? ''}
                        onChange={(e) => go({ map: e.target.value || null })}
                        className={cn(
                            'h-[38px] appearance-none rounded-xl border border-line bg-ink-1 py-1.5 pr-8 pl-3 text-[13px] font-medium outline-none hover:border-line-2 focus:border-signal',
                            filters.map ? 'text-fg' : 'text-fg-3'
                        )}
                    >
                        <option value="">All maps</option>
                        {maps.map((m) => (
                            <option key={m.name} value={m.name}>
                                {m.name} ({m.games})
                            </option>
                        ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-fg-3" />
                </label>

                <button
                    type="button"
                    onClick={() => go({ ot: !filters.ot })}
                    className={cn(
                        'flex h-[38px] items-center gap-1.5 rounded-xl border px-3 text-[13px] font-medium transition-colors',
                        filters.ot ? 'border-signal/50 bg-signal/10 text-fg' : 'border-line bg-ink-1 text-fg-3 hover:text-fg-2'
                    )}
                >
                    {filters.ot && <Check className="h-3.5 w-3.5 text-signal" />}
                    Overtime only
                </button>

                <div className="flex items-center gap-2" title={filters.players.length ? undefined : 'Pick a player first'}>
                    <Seg
                        value={filters.result ?? 'any'}
                        disabled={!filters.players.length}
                        options={[
                            { id: 'any', label: 'Any result' },
                            { id: 'win', label: 'Won' },
                            { id: 'loss', label: 'Lost' }
                        ]}
                        onChange={(v) => go({ result: v === 'any' ? null : (v as 'win' | 'loss') })}
                    />
                    {filters.players.length > 0 && filters.result && (
                        <span className="max-w-[14rem] truncate text-[12px] text-fg-3">
                            {filters.result === 'win' ? 'won' : 'lost'} by {selectedNames.join(' & ')}
                        </span>
                    )}
                </div>

                <div className="ml-auto flex items-center gap-3">
                    {pending && <Loader2 className="h-4 w-4 animate-spin text-fg-3" />}
                    {active ? (
                        <button type="button" onClick={() => go({ mode: null, players: [], map: null, result: null, ot: false })} className="flex items-center gap-1 text-[13px] text-fg-3 hover:text-fg">
                            <X className="h-3.5 w-3.5" />
                            Clear filters
                        </button>
                    ) : null}
                </div>
            </div>

            {players.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                    <span className="mr-1 text-[12px] text-fg-3">Players</span>
                    {players.map((p) => {
                        const on = filters.players.includes(p.id);
                        return (
                            <button
                                key={p.id}
                                type="button"
                                onClick={() => togglePlayer(p.id)}
                                aria-pressed={on}
                                className={cn(
                                    'flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-[13px] transition-colors',
                                    on ? 'border-signal/60 bg-signal/12 text-fg' : 'border-line bg-ink-1 text-fg-2 hover:border-line-2 hover:text-fg'
                                )}
                            >
                                <Avatar name={p.name} src={p.img} size={22} className="!rounded-full" />
                                <span className="max-w-[10rem] truncate">{p.name}</span>
                                <span className="num text-[11px] text-fg-4">{p.games}</span>
                            </button>
                        );
                    })}
                    {filters.players.length > 1 && <span className="ml-1 text-[12px] text-fg-4">Games with all selected players</span>}
                </div>
            )}
        </div>
    );
}
