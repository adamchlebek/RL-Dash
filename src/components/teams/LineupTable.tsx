'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Play } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/InfoTip';
import { watchHref } from '@/components/viewer/links';
import { CHEM_COMPONENT, CHEM_UNITS, type ChemClip, type Lineup } from '@/lib/chemistry';
import { cn } from '@/lib/utils';
import { ChemChip, ChemScore, PartBar } from './ChemBar';

const signed = (v: number, d = 1) => {
    const r = Number(v.toFixed(d));
    return `${r > 0 ? '+' : r < 0 ? '−' : '±'}${Math.abs(r).toFixed(d)}`;
};

function Names({ l }: { l: Lineup }): React.ReactElement {
    return (
        <span className="flex min-w-0 items-center gap-2">
            <span className="flex shrink-0 -space-x-1.5">
                {l.players.map((p) => (
                    <Avatar key={p.playerId} name={p.name} src={p.img} size={22} className="ring-ink-1 !rounded-full ring-2" />
                ))}
            </span>
            <span className="min-w-0 truncate text-[13px] font-medium">
                {l.players.map((p, i) => (
                    <Fragment key={p.playerId}>
                        {i > 0 && <span className="text-fg-4"> + </span>}
                        <Link href={`/players/${p.playerId}`} onClick={(e) => e.stopPropagation()} className="text-fg-2 hover:text-fg">
                            {p.name}
                        </Link>
                    </Fragment>
                ))}
            </span>
        </span>
    );
}

function clipRange(c: ChemClip): [number, number] {
    return c.kind === 'chain' ? [c.t - 2, c.t + 8] : [c.t - 4, c.t + 3];
}

function Detail({ l }: { l: Lineup }): React.ReactElement {
    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-3">
                <p className="text-fg-2 text-[13px] leading-relaxed">{l.summary}</p>
                {l.clips.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <span className="text-fg-4 text-[11.5px]">Watch them</span>
                        <div className="flex flex-wrap gap-1.5">
                            {l.clips.map((c) => (
                                <Link
                                    key={`${c.gameId}${c.t}${c.kind}`}
                                    href={watchHref(c.gameId, { t: c.t, clip: clipRange(c) })}
                                    scroll={false}
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors',
                                        c.kind === 'clash' ? 'bg-loss/10 text-loss hover:bg-loss/20' : 'bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg'
                                    )}
                                >
                                    <Play className="h-3 w-3 fill-current" />
                                    {c.label}
                                </Link>
                            ))}
                        </div>
                    </div>
                )}
            </div>
            <ul className="flex min-w-0 flex-col gap-2">
                {l.parts.map((p) => {
                    const def = CHEM_COMPONENT.get(p.key)!;
                    const u = CHEM_UNITS[p.key];
                    return (
                        <li key={p.key} className="grid grid-cols-[9.5rem_minmax(0,1fr)_auto] items-center gap-3 text-[12px] sm:grid-cols-[10rem_minmax(0,1fr)_7.5rem]">
                            <span className="text-fg-3 flex items-center gap-1 truncate">
                                {def.label}
                                <span className="text-fg-4 num">{Math.round(def.weight * 100)}%</span>
                                <InfoTip text={`${def.info} (${u.unit}; the group’s pairings average ${p.group != null ? u.fmt(p.group) : '–'})`} />
                            </span>
                            <PartBar z={p.n ? p.z * 2 : 0} />
                            <span className="num text-fg-2 truncate text-right" title={u.unit}>
                                {p.value != null ? u.fmt(p.value) : '–'}
                                <span className="text-fg-4"> / {p.group != null ? u.fmt(p.group) : '–'}</span>
                            </span>
                        </li>
                    );
                })}
                <li className="text-fg-4 text-[11px]">Them / the group’s average pairing. Bars: better or worse than an ordinary pairing, pulled toward the middle when they’ve played little together.</li>
            </ul>
        </div>
    );
}

/** Duos or trios: record, goals, chemistry, results vs expected and the main strength / friction; a row opens the breakdown. */
export function LineupTable({ rows, min, empty }: { rows: Lineup[]; min: number; empty: string }): React.ReactElement {
    const [open, setOpen] = useState<string | null>(null);
    if (!rows.length) return <div className="panel text-fg-4 px-6 py-10 text-center text-[13px]">{empty}</div>;
    const keyOf = (l: Lineup) => `${l.mode}:${l.players.map((p) => p.playerId).join('|')}`;
    const cols = 'grid-cols-[minmax(0,1fr)_auto_1rem] md:grid-cols-[minmax(0,1.5fr)_3.5rem_5.5rem_minmax(0,1.4fr)_5rem_minmax(0,1.6fr)_1rem]';
    return (
        <div className="panel overflow-hidden">
            <div className={cn('text-fg-4 hidden gap-3 px-4 pt-3 pb-2 text-[12px] md:grid', cols)}>
                <span>Lineup</span>
                <span className="text-right">W–L</span>
                <span className="text-right" title="Goals for–against per game">
                    Goals / game
                </span>
                <span>Chemistry</span>
                <span className="text-right" title="Goals a game better (+) or worse than their individual levels predict">
                    vs expected
                </span>
                <span>Strength · friction</span>
                <span />
            </div>
            <ol>
                {rows.map((l) => {
                    const k = keyOf(l);
                    const isOpen = open === k;
                    return (
                        <li key={k} className="border-line border-t first:border-t-0 md:first:border-t">
                            {/* A div, not a button: the player names inside are links. */}
                            <div
                                role="button"
                                tabIndex={0}
                                onClick={() => setOpen(isOpen ? null : k)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setOpen(isOpen ? null : k);
                                    }
                                }}
                                aria-expanded={isOpen}
                                className={cn('grid w-full cursor-pointer items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02]', cols)}
                            >
                                <span className="flex min-w-0 flex-col gap-1">
                                    <Names l={l} />
                                    <span className="text-fg-4 num text-[11.5px] md:hidden">
                                        {l.wins}–{l.games - l.wins} · {(l.gf / l.games).toFixed(1)}–{(l.ga / l.games).toFixed(1)} goals
                                        {l.vsExpected != null && ` · ${signed(l.vsExpected)} vs exp.`}
                                    </span>
                                </span>
                                <span className="num text-fg-2 hidden text-right text-[13px] md:block">
                                    {l.wins}–{l.games - l.wins}
                                </span>
                                <span className="num text-fg-3 hidden text-right text-[12.5px] md:block">
                                    {(l.gf / l.games).toFixed(1)}–{(l.ga / l.games).toFixed(1)}
                                </span>
                                <ChemScore score={l.score} early={l.early} games={l.games} min={min} className="hidden md:flex" />
                                <ChemScore score={l.score} early={l.early} games={l.games} min={min} compact className="md:hidden" />
                                <span
                                    className={cn(
                                        'num hidden text-right text-[12.5px] font-medium md:block',
                                        l.vsExpected == null || Math.abs(l.vsExpected) < 0.05 ? 'text-fg-3' : l.vsExpected > 0 ? 'text-[#34d399]' : 'text-loss'
                                    )}
                                >
                                    {l.vsExpected != null ? signed(l.vsExpected) : '–'}
                                </span>
                                <span className="hidden min-w-0 flex-wrap gap-1 md:flex">
                                    {l.score != null && l.strength && <ChemChip text={l.strength.text} good />}
                                    {l.score != null && l.friction && <ChemChip text={l.friction.text} good={false} />}
                                    {(l.score == null || (!l.strength && !l.friction)) && <span className="text-fg-4 text-[12px]">–</span>}
                                </span>
                                <ChevronDown className={cn('text-fg-4 h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
                                {l.score != null && (l.strength || l.friction) && (
                                    <span className="col-span-3 flex min-w-0 flex-wrap gap-1 md:hidden">
                                        {l.score != null && l.strength && <ChemChip text={l.strength.text} good />}
                                        {l.score != null && l.friction && <ChemChip text={l.friction.text} good={false} />}
                                    </span>
                                )}
                            </div>
                            {isOpen && (
                                <div className="border-line bg-ink-0/40 border-t px-4 py-4">
                                    <Detail l={l} />
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
