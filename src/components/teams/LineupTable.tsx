'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Play } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/InfoTip';
import { watchHref } from '@/components/viewer/links';
import { CHEM_COMPONENT, CHEM_PILLAR, CHEM_RESILIENCE_MAX, CHEMISTRY_INFO, CHEMISTRY_MORE, type ChemClip, type Lineup } from '@/lib/chemistry';
import { cn } from '@/lib/utils';
import { ChemChip, ChemDial, ChemScore, PartBar, Sparkline } from './ChemBar';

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
    return [c.t - 4, c.t + 4];
}

const KO_LABEL = { go: 'went', cheat: 'cheated up', boost: 'took boost', back: 'stayed back' } as const;

function Roles({ l }: { l: Lineup }): React.ReactElement | null {
    if (!l.roles.length || l.tracked === 0) return null;
    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-fg-4 text-[11.5px]">Roles</span>
            <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {l.roles.map((r) => {
                    const ko = Object.entries(r.ko).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
                    const kos = ko.reduce((s2, [, n]) => s2 + n, 0);
                    return (
                        <li key={r.playerId} className="bg-ink-2/60 flex min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2 text-[12px]">
                            <span className="text-fg-2 truncate font-medium">{r.name}</span>
                            <span className="flex items-center gap-2">
                                <span className="text-fg-4 w-16 shrink-0">first man</span>
                                <span className="bg-ink-3 relative h-1.5 flex-1 rounded-full">
                                    <span className="absolute inset-y-0 left-0 rounded-full bg-[#ffcf4a]" style={{ width: `${Math.round(r.first * 100)}%` }} />
                                </span>
                                <span className="num text-fg-2 w-9 text-right">{Math.round(r.first * 100)}%</span>
                            </span>
                            <span className="flex items-center gap-2">
                                <span className="text-fg-4 w-16 shrink-0">last man</span>
                                <span className="bg-ink-3 relative h-1.5 flex-1 rounded-full">
                                    <span className="absolute inset-y-0 left-0 rounded-full bg-[#22d3ee]" style={{ width: `${Math.round(r.last * 100)}%` }} />
                                </span>
                                <span className="num text-fg-2 w-9 text-right">{Math.round(r.last * 100)}%</span>
                            </span>
                            {kos > 0 && (
                                <span className="text-fg-3 truncate text-[11.5px]">
                                    Kickoffs: {ko.map(([k, n]) => `${KO_LABEL[k as keyof typeof KO_LABEL]} ${Math.round((n / kos) * 100)}%`).join(' · ')}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function Pillars({ l }: { l: Lineup }): React.ReactElement {
    const [open, setOpen] = useState<string | null>(null);
    return (
        <ul className="flex min-w-0 flex-col gap-1">
            {l.pillars.map((p) => {
                const def = CHEM_PILLAR.get(p.key)!;
                const isOpen = open === p.key;
                const comps = p.components.filter((c) => c.value != null).slice(0, 4);
                return (
                    <li key={p.key} className="flex min-w-0 flex-col">
                        {/* A div, not a button: the info tip inside is a button. */}
                        <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setOpen(isOpen ? null : p.key)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setOpen(isOpen ? null : p.key);
                                }
                            }}
                            aria-expanded={isOpen}
                            className="hover:bg-ink-2/60 grid cursor-pointer grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_1rem] items-center gap-3 rounded-md px-1.5 py-1 text-left text-[12px] sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_1rem]"
                        >
                            <span className="text-fg-3 flex min-w-0 items-center gap-1">
                                <span className="truncate">{p.label}</span>
                                <span className="text-fg-4 num">{Math.round(p.weight * 100)}%</span>
                                <InfoTip text={def.info} more={def.more} />
                            </span>
                            <PartBar z={p.z * 2} />
                            <ChevronDown className={cn('text-fg-4 h-3.5 w-3.5 transition-transform', isOpen && 'rotate-180')} />
                        </div>
                        {isOpen && (
                            <ul className="border-line mt-1 mb-1.5 ml-1.5 flex flex-col gap-1 border-l pl-3">
                                {comps.length ? (
                                    comps.map((c) => {
                                        const cd = CHEM_COMPONENT.get(c.key)!;
                                        return (
                                            <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 text-[11.5px]">
                                                <span className="text-fg-3 flex min-w-0 items-center gap-1">
                                                    <span className="truncate">{c.label}</span>
                                                    <InfoTip text={cd.info} />
                                                </span>
                                                <span className="num text-right">
                                                    <span className={cn(Math.abs(c.z) < 0.05 ? 'text-fg-2' : c.z > 0 ? 'text-[#34d399]' : 'text-loss')}>{cd.fmt(c.value!)}</span>
                                                    <span className="text-fg-4"> · group {c.group != null ? cd.fmt(c.group) : '–'}</span>
                                                </span>
                                            </li>
                                        );
                                    })
                                ) : (
                                    <li className="text-fg-4 text-[11.5px]">No data yet (needs parser v5 games).</li>
                                )}
                            </ul>
                        )}
                    </li>
                );
            })}
            <li className="text-fg-4 px-1.5 pt-1 text-[11px]">Bars: their team play against the group’s average pairing, pulled toward the middle until they’ve played plenty together. Tap a pillar for its measures.</li>
        </ul>
    );
}

function Detail({ l, min }: { l: Lineup; min: number }): React.ReactElement {
    const byPillar = new Map(l.clips.map((c) => [`${c.pillar}${c.good}`, c]));
    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
                <div className="flex gap-2.5">
                    <ChemDial label="Team play" score={l.teamPlay} pm={l.teamPlayPm} early={l.early} games={l.games} min={min} info={<InfoTip text="How well they play together, full stop: the seven pillars against every pairing’s games in the same situations. 50 is an ordinary pairing." />} />
                    <ChemDial label="Chemistry" score={l.score} pm={l.scorePm} early={l.early} games={l.games} min={min} info={<InfoTip text={CHEMISTRY_INFO} more={CHEMISTRY_MORE} />} />
                </div>
                {(l.strength || l.friction || l.resilience) && l.score != null && (
                    <div className="flex flex-wrap gap-1">
                        {l.strength && <ChemChip text={l.strength.text} good />}
                        {l.friction && <ChemChip text={l.friction.text} good={false} />}
                    </div>
                )}
                <p className="text-fg-2 text-[13px] leading-relaxed">{l.summary}</p>
                <Roles l={l} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {l.trend.length >= 2 && (
                        <div className="bg-ink-2/60 flex min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2">
                            <span className="text-fg-4 text-[11.5px]">Chemistry by games together</span>
                            <Sparkline values={l.trend} />
                            <span className="text-fg-4 num text-[11px]">
                                {l.trend[0]} after 1 game → {l.trend.at(-1)} after {l.trend.length}
                            </span>
                        </div>
                    )}
                    {l.resilience && (
                        <div className="bg-ink-2/60 flex min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2">
                            <span className="text-fg-4 flex items-center gap-1 text-[11.5px]">
                                After conceding
                                <InfoTip text={`How they hold up in the minute after conceding (dives, clashes, open nets) vs the rest of their games. Moves Chemistry by at most ±${CHEM_RESILIENCE_MAX}.`} />
                            </span>
                            <span className={cn('text-[12.5px] font-medium', l.resilience.modifier > 0 ? 'text-[#34d399]' : l.resilience.modifier < 0 ? 'text-loss' : 'text-fg-2')}>
                                They {l.resilience.text}
                            </span>
                            <span className="text-fg-4 num text-[11px]">
                                {l.resilience.after.toFixed(1)} vs {l.resilience.base.toFixed(1)} per 5 min · chemistry {l.resilience.modifier > 0 ? '+' : l.resilience.modifier < 0 ? '−' : '±'}
                                {Math.abs(l.resilience.modifier)}
                            </span>
                        </div>
                    )}
                </div>
            </div>
            <div className="flex min-w-0 flex-col gap-4">
                <Pillars l={l} />
                {l.clips.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <span className="text-fg-4 text-[11.5px]">Watch them: best and worst moment per pillar</span>
                        <ul className="flex flex-col gap-1">
                            {l.pillars
                                .filter((p) => byPillar.has(`${p.key}true`) || byPillar.has(`${p.key}false`))
                                .map((p) => (
                                    <li key={p.key} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-2 text-[12px]">
                                        <span className="text-fg-4 truncate">{p.label}</span>
                                        <span className="flex min-w-0 flex-wrap gap-1">
                                            {[true, false].map((good) => {
                                                const c = byPillar.get(`${p.key}${good}`);
                                                return c ? (
                                                    <Link
                                                        key={String(good)}
                                                        href={watchHref(c.gameId, { t: c.t, clip: clipRange(c) })}
                                                        scroll={false}
                                                        className={cn(
                                                            'inline-flex max-w-full items-center gap-1.5 truncate rounded-md px-2 py-0.5 text-[11.5px] font-medium transition-colors',
                                                            good ? 'bg-[#34d399]/10 text-[#34d399] hover:bg-[#34d399]/20' : 'bg-loss/10 text-loss hover:bg-loss/20'
                                                        )}
                                                    >
                                                        <Play className="h-3 w-3 shrink-0 fill-current" />
                                                        <span className="truncate">{c.label}</span>
                                                    </Link>
                                                ) : null;
                                            })}
                                        </span>
                                    </li>
                                ))}
                        </ul>
                    </div>
                )}
            </div>
        </div>
    );
}

/** Duos or trios: record, goals, chemistry, results vs expected and the main strength / friction; a row opens the breakdown. */
export function LineupTable({ rows, min, empty }: { rows: Lineup[]; min: number; empty: string }): React.ReactElement {
    const [open, setOpen] = useState<string | null>(null);
    if (!rows.length) return <div className="panel text-fg-4 px-6 py-10 text-center text-[13px]">{empty}</div>;
    const keyOf = (l: Lineup) => `${l.mode}:${l.players.map((p) => p.playerId).join('|')}`;
    const cols = 'grid-cols-[minmax(0,1fr)_auto_auto_1rem] md:grid-cols-[minmax(0,1.5fr)_3.5rem_5.5rem_minmax(0,1.2fr)_minmax(0,1.2fr)_5rem_minmax(0,1.4fr)_1rem]';
    return (
        <div className="panel overflow-hidden">
            <div className={cn('text-fg-4 hidden gap-3 px-4 pt-3 pb-2 text-[12px] md:grid', cols)}>
                <span>Lineup</span>
                <span className="text-right">W–L</span>
                <span className="text-right" title="Goals for–against per game">
                    Goals / game
                </span>
                <span title="How well they play together (raw level)">Team play</span>
                <span title="What's about this pairing: better or worse together than apart">Chemistry</span>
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
                                <ChemScore score={l.teamPlay} early={l.early} games={l.games} min={min} className="hidden md:flex" />
                                <ChemScore score={l.score} early={l.early} games={l.games} min={min} className="hidden md:flex" />
                                <span className="flex flex-col items-end gap-0.5 md:hidden" title="Team play">
                                    <span className="text-fg-4 text-[10px]">team</span>
                                    <ChemScore score={l.teamPlay} early={false} games={l.games} min={min} compact />
                                </span>
                                <span className="flex flex-col items-end gap-0.5 md:hidden" title="Chemistry">
                                    <span className="text-fg-4 text-[10px]">chem</span>
                                    <ChemScore score={l.score} early={l.early} games={l.games} min={min} compact />
                                </span>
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
                                    <span className="col-span-4 flex min-w-0 flex-wrap gap-1 md:hidden">
                                        {l.score != null && l.strength && <ChemChip text={l.strength.text} good />}
                                        {l.score != null && l.friction && <ChemChip text={l.friction.text} good={false} />}
                                    </span>
                                )}
                            </div>
                            {isOpen && (
                                <div className="border-line bg-ink-0/40 border-t px-4 py-4">
                                    <Detail l={l} min={min} />
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}
