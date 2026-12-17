'use client';

import { useState } from 'react';
import Link from 'next/link';
import * as Dialog from '@radix-ui/react-dialog';
import { ChevronRight, X } from 'lucide-react';
import type { Who } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { IconChip, TONE_CLASS, TONE_BAR, type Tone } from './tone';
import { InfoTip } from './InfoTip';
import { RatingRange, type AvgRating } from './RatingRange';
import { RatingPopover } from '@/components/game/RatingPopover';

export interface LeaderRow {
    who: Who;
    value: number;
    display: string;
    sub?: string;
    /** Games behind the number, shown in the full leaderboard. */
    games?: number;
    /** An average rating: shown as the pill + range bar, with its breakdown. */
    rating?: AvgRating;
    /** A single-game rating: shown as its pill, with that game's breakdown. */
    line?: { gameId: string };
}

/** The row's number: a rating pill (with its breakdown) for ratings, else the text. */
function Value({ r, size }: { r: LeaderRow; size: 'sm' | 'md' }): React.ReactElement | null {
    if (r.rating) return <RatingRange rating={r.rating} playerId={r.who.id} name={r.who.name} size={size} />;
    if (r.line && Number.isFinite(r.value)) return <RatingPopover value={r.value} size={size} name={r.who.name} gameId={r.line.gameId} playerId={r.who.id} />;
    return null;
}

const gamesLabel = (n: number) => `${n} game${n === 1 ? '' : 's'}`;

/**
 * Shared ("1, 1, 3") ranks for a ranked list. Players tie when their numbers
 * look the same on screen, so two people showing 4.88 are both first.
 */
export function rankRows(rows: LeaderRow[]): { rank: number; tied: boolean }[] {
    const ranks: number[] = [];
    rows.forEach((r, i) => ranks.push(i > 0 && r.display === rows[i - 1].display ? ranks[i - 1] : i + 1));
    return ranks.map((rank) => ({ rank, tied: ranks.filter((x) => x === rank).length > 1 }));
}

const names = (rs: LeaderRow[]) =>
    rs.length <= 2 ? rs.map((r) => r.who.name).join(' & ') : `${rs[0].who.name}, ${rs[1].who.name} +${rs.length - 2}`;

/**
 * Career leader: #1 big, #2–#3 underneath. The whole card opens the full
 * leaderboard (every player, ranked) in a modal / bottom sheet.
 */
export function LeaderCard({
    label,
    icon,
    tone,
    rows,
    others = [],
    minGames,
    info,
    more,
    asc = false
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    /** Every qualifying player, already ranked. The card shows the top three. */
    rows: LeaderRow[];
    /** Players who don't qualify yet (too few games or no data): listed under the ranking. */
    others?: LeaderRow[];
    /** Minimum games to be ranked, noted in the modal. */
    minGames?: number;
    /** Explanation shown behind an ⓘ for stats that need one. */
    info?: string;
    /** Longer detail behind "More" in that ⓘ. */
    more?: React.ReactNode;
    /** Lowest value leads (the bars then measure from the other end). */
    asc?: boolean;
}): React.ReactElement {
    const [open, setOpen] = useState(false);
    // The card's podium only shows people who actually recorded something.
    const shown = asc ? rows : rows.filter((r) => r.value > 0);
    const ranks = rankRows(shown);
    const leaders = shown.filter((_, i) => ranks[i].rank === 1);
    const first = leaders[0];
    const rest = shown.slice(leaders.length, leaders.length + 2).map((r, i) => ({ r, ...ranks[leaders.length + i] }));
    const total = rows.length + others.length;

    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <div className="panel hover:border-line-2 group/card relative flex flex-col gap-3 p-4 transition-colors">
                {/* Stretched trigger: the whole card is the button; the ⓘ sits above it. */}
                <Dialog.Trigger
                    className="focus-visible:outline-signal absolute inset-0 z-0 cursor-pointer rounded-[inherit] focus-visible:outline-2"
                    aria-label={`${label}: show all ${total} players`}
                />
                <div className="pointer-events-none relative flex items-center gap-2.5">
                    <IconChip icon={icon} tone={tone} />
                    <span className="text-fg-2 text-[13px] font-medium">{label}</span>
                    {info && (
                        <span className="pointer-events-auto relative z-10 ml-auto">
                            <InfoTip text={info} more={more} />
                        </span>
                    )}
                </div>
                {first ? (
                    <div className="pointer-events-none relative flex flex-col gap-3">
                        <div className="flex items-center gap-3">
                            {leaders.length === 1 ? (
                                <Avatar name={first.who.name} src={first.who.img} size={36} className="!rounded-full" />
                            ) : (
                                <span className="flex shrink-0 -space-x-2.5">
                                    {leaders.slice(0, 3).map((l) => (
                                        <Avatar key={l.who.id} name={l.who.name} src={l.who.img} size={36} className="ring-ink-1 !rounded-full ring-2" />
                                    ))}
                                </span>
                            )}
                            <div className="min-w-0">
                                <div className="truncate font-medium" title={leaders.map((l) => l.who.name).join(', ')}>
                                    {names(leaders)}
                                </div>
                                {leaders.length > 1 ? (
                                    <div className={cn('text-[12px] font-medium', TONE_CLASS[tone])}>Tied for first</div>
                                ) : (
                                    first.sub && <div className="text-fg-3 text-[12px]">{first.sub}</div>
                                )}
                            </div>
                            {first.rating || first.line ? (
                                <span className="pointer-events-auto relative z-10 ml-auto">
                                    <Value r={first} size="md" />
                                </span>
                            ) : (
                                <span className="num ml-auto text-[24px] font-semibold tracking-tight">{first.display}</span>
                            )}
                        </div>
                        {rest.length > 0 && (
                            <div className="border-line flex flex-col gap-1.5 border-t pt-2.5">
                                {rest.map(({ r, rank, tied }) => (
                                    <div key={r.who.id} className="flex items-center gap-2 text-[13px]">
                                        <span className="text-fg-3 num w-5" title={tied ? 'Tied' : undefined}>
                                            {tied ? `T${rank}` : rank}
                                        </span>
                                        <Avatar name={r.who.name} src={r.who.img} size={18} className="!rounded-full" />
                                        <span className="text-fg-2 truncate">{r.who.name}</span>
                                        {r.rating || r.line ? (
                                            <span className="pointer-events-auto relative z-10 ml-auto">
                                                <Value r={r} size="sm" />
                                            </span>
                                        ) : (
                                            <span className="num text-fg-3 ml-auto">{r.display}</span>
                                        )}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                ) : (
                    <p className="text-fg-4 pointer-events-none relative text-[13px]">No data yet</p>
                )}
                <div className="text-fg-4 group-hover/card:text-fg-2 pointer-events-none relative mt-auto flex items-center gap-1 text-[12px] transition-colors">
                    All {total} players
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover/card:translate-x-0.5" />
                </div>
            </div>
            <LeaderSheet
                label={label}
                icon={icon}
                tone={tone}
                rows={rows}
                others={others}
                minGames={minGames}
                info={info}
                asc={asc}
            />
        </Dialog.Root>
    );
}

export function LeaderSheet({
    label,
    icon,
    tone,
    rows,
    others,
    minGames,
    info,
    asc,
    highlight
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    rows: LeaderRow[];
    others: LeaderRow[];
    minGames?: number;
    info?: string;
    asc: boolean;
    /** Player id to mark (e.g. whose page this was opened from). */
    highlight?: string;
}): React.ReactElement {
    const ranks = rankRows(rows);
    const vals = rows.map((r) => r.value);
    const hi = Math.max(0, ...vals);
    const lo = Math.min(0, ...vals);
    // Bars grow from zero; for "lowest leads" they grow towards the leader instead.
    const width = (v: number) => {
        if (asc) {
            const top = Math.max(...vals);
            const bottom = Math.min(...vals);
            return top === bottom ? 100 : 15 + (85 * (top - v)) / (top - bottom);
        }
        const span = Math.max(hi, -lo) || 1;
        return (Math.abs(v) / span) * 100;
    };

    return (
        <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm" />
            <Dialog.Content
                className={cn(
                    'border-line-2 bg-ink-1 fixed z-[71] flex flex-col overflow-hidden border shadow-2xl shadow-black/60 outline-none',
                    // Bottom sheet on phones, centred dialog from sm up.
                    'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-2xl border-b-0',
                    'sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[min(80dvh,720px)] sm:w-[min(32rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border-b',
                    'animate-rise'
                )}
            >
                <div className="bg-line-2 mx-auto mt-2 h-1 w-10 shrink-0 rounded-full sm:hidden" aria-hidden />
                <div className="border-line flex items-start gap-3 border-b px-5 pt-3 pb-4 sm:pt-5">
                    <IconChip icon={icon} tone={tone} />
                    <div className="min-w-0 flex-1">
                        <Dialog.Title className="text-[16px] font-semibold tracking-tight">{label}</Dialog.Title>
                        <Dialog.Description className="text-fg-3 mt-0.5 text-[12.5px] leading-snug">
                            {minGames && minGames > 1
                                ? `Everyone with at least ${minGames} games is ranked`
                                : 'Everyone who has played is ranked'}
                            {asc ? ' · lowest first' : ''}
                        </Dialog.Description>
                        {info && <p className="text-fg-2 mt-2 text-[12.5px] leading-snug">{info}</p>}
                    </div>
                    <Dialog.Close
                        className="text-fg-3 hover:bg-ink-3 hover:text-fg -mt-1 -mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors"
                        aria-label="Close"
                    >
                        <X className="h-4 w-4" />
                    </Dialog.Close>
                </div>
                <div className="overflow-y-auto overscroll-contain px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                    {rows.length === 0 && <p className="text-fg-4 px-3 py-6 text-center text-[13px]">Nobody qualifies yet</p>}
                    <ol className="flex flex-col">
                        {rows.map((r, i) => (
                            <li key={r.who.id}>
                                <Row
                                    r={r}
                                    rank={ranks[i].rank}
                                    tied={ranks[i].tied}
                                    bar={width(r.value)}
                                    tone={tone}
                                    lead={ranks[i].rank === 1}
                                    me={r.who.id === highlight}
                                />
                            </li>
                        ))}
                    </ol>
                    {others.length > 0 && (
                        <>
                            <div className="text-fg-4 mt-2 px-3 pt-2 pb-1 text-[12px]">
                                Not ranked{minGames && minGames > 1 ? ` · under ${minGames} games or no data` : ' · no data'}
                            </div>
                            <ul className="flex flex-col opacity-60">
                                {others.map((r) => (
                                    <li key={r.who.id}>
                                        <Row r={r} tone={tone} />
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
                </div>
            </Dialog.Content>
        </Dialog.Portal>
    );
}

function Row({
    r,
    rank,
    tied = false,
    bar,
    tone,
    lead = false,
    me = false
}: {
    r: LeaderRow;
    rank?: number;
    tied?: boolean;
    bar?: number;
    tone: Tone;
    lead?: boolean;
    me?: boolean;
}): React.ReactElement {
    return (
        <Link
            href={`/players/${r.who.id}`}
            aria-current={me ? 'true' : undefined}
            className={cn(
                'group hover:bg-ink-2 focus-visible:bg-ink-2 flex items-center gap-3 rounded-lg px-3 py-2 transition-colors',
                me && 'bg-ink-2 ring-signal/50 ring-1 ring-inset'
            )}
        >
            <span
                className={cn('num w-6 shrink-0 text-right text-[12px]', lead ? TONE_CLASS[tone] : 'text-fg-3')}
                title={tied ? 'Tied' : undefined}
            >
                {rank == null ? '–' : tied ? `T${rank}` : rank}
            </span>
            <Avatar name={r.who.name} src={r.who.img} size={28} className="!rounded-full" />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                    <span className="group-hover:text-signal truncate text-[14px] font-medium">{r.who.name}</span>
                    <span className="num text-fg-4 shrink-0 text-[11.5px]">
                        {r.games != null ? gamesLabel(r.games) : ''}
                    </span>
                </div>
                {bar != null ? (
                    <div className="bg-ink-3 mt-1.5 h-1 overflow-hidden rounded-full">
                        <div
                            className={cn('h-full rounded-full', TONE_BAR[tone], !lead && 'opacity-55')}
                            style={{ width: `${Math.max(2, bar)}%` }}
                        />
                    </div>
                ) : (
                    r.sub && <div className="text-fg-4 text-[11.5px]">{r.sub}</div>
                )}
            </div>
            <div className="shrink-0 text-right">
                {r.rating || r.line ? (
                    <Value r={r} size="sm" />
                ) : (
                    <div className={cn('num text-[15px] font-semibold tracking-tight', !lead && 'text-fg-2')}>{r.display}</div>
                )}
                {bar != null && r.sub && r.sub !== gamesLabel(r.games ?? -1) && (
                    <div className="text-fg-4 max-w-[9rem] truncate text-[11px]">{r.sub}</div>
                )}
            </div>
        </Link>
    );
}
