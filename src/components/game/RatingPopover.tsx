'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Play } from 'lucide-react';
import { momentText, RATING_EVENT, ratingBand, type RatedMoment, type RatingLine, type RatingResult } from '@/lib/rating';
import type { GameRatingInfo } from '@/lib/ratingBreakdown';
import { RatingPill } from '@/components/overview/RatingPill';
import { RatingFloat, SkeletonLines, useLazy } from '@/components/overview/RatingFloat';
import { watchHref } from '@/components/viewer/links';
import { fmtClock } from '@/lib/format';
import { cn } from '@/lib/utils';

const WIDTH = 288;
const WIDE = 340;
/** Moments listed before "show all". */
const TOP = 8;

export const signedPts = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
const sumOf = (xs: RatingLine[]) => xs.reduce((t, x) => t + x.points, 0);

/** Anchor on the game page for one player's rating (lists link to it). */
export const ratingAnchor = (playerId: string) => `rating-${playerId}`;

/**
 * A player's rating pill for one game, anywhere on the site. Hover, focus or
 * tap shows how it was built as a sum: the calibrated base, then every
 * category that added points, then every one that took points away, adding
 * up to the rating. On the game page (`breakdown` with moments) it also lists
 * the moments behind it with watch links; elsewhere the breakdown is fetched
 * on first interest (/api/ratings/game) and the panel links to the game page,
 * opened at this player's rating, for the moments.
 */
export function RatingPopover({
    value,
    breakdown,
    name,
    duration,
    top = false,
    gameId,
    playerId,
    lineId,
    names,
    size = 'md',
    onGamePage = false,
    className
}: {
    value: number | null;
    /** Preloaded (game page). Without it the panel loads its own from gameId + playerId. */
    breakdown?: RatingResult | null;
    name: string;
    duration?: number;
    /** The game's top rating: gets a gold ring. */
    top?: boolean;
    gameId?: string;
    /** Player id: for loading the breakdown and the game-page anchor. */
    playerId?: string;
    /** GamePlayer id, for "watch" links on moments. */
    lineId?: string;
    /** GamePlayer id → name, for moments involving someone else. */
    names?: Record<string, string>;
    size?: 'sm' | 'md' | 'lg';
    /** Already on the game: no "Open game" link, and the pill is the deep-link anchor. */
    onGamePage?: boolean;
    className?: string;
}): React.ReactElement {
    const [all, setAll] = useState(false);
    const url = !breakdown && gameId && playerId ? `/api/ratings/game?game=${gameId}&player=${playerId}` : null;
    const preset: GameRatingInfo | null = breakdown ? { rating: value, breakdown, duration: duration ?? 300, scale: 0 } : null;
    const { data, error, load } = useLazy<GameRatingInfo>(url, preset);

    if (value == null || (!breakdown && !url)) return <RatingPill value={value} size={size} className={className} />;
    const band = ratingBand(value);
    // One width from the start, so the panel never resizes once open.
    const wide = !!breakdown?.moments?.length;

    return (
        <RatingFloat
            label={`${name}: rating ${value.toFixed(1)}, ${band.label}. Show how it was built`}
            width={wide ? WIDE : WIDTH}
            onIntent={load}
            ready={!!data || error}
            anchor={onGamePage && playerId ? ratingAnchor(playerId) : undefined}
            trigger={
                <RatingPill value={value} size={size} title={false} className={cn(top && 'ring-gold ring-offset-ink-1 ring-2 ring-offset-2', className)} />
            }
        >
            {() => (
                <>
                    <div className="mb-2 flex items-center gap-2">
                        <span className="text-fg min-w-0 truncate font-medium">{name}</span>
                        <span className="ml-auto shrink-0 text-[11.5px] font-medium" style={{ color: band.color }}>
                            {band.label}
                        </span>
                        <RatingPill value={value} size="sm" title={false} />
                    </div>
                    {data ? (
                        <RatingSum
                            start={data.breakdown.start}
                            plus={data.breakdown.plus}
                            minus={data.breakdown.minus}
                            shown={value}
                            computed={data.breakdown.rating}
                            duration={data.duration}
                        />
                    ) : (
                        error ? <p className="text-fg-3 py-2 text-[12px]">Couldn’t load the breakdown. Tap again to retry.</p> : <SkeletonLines lines={21} />
                    )}
                    {breakdown?.moments && breakdown.moments.length > 0 && (
                        <Moments moments={breakdown.moments} all={all} onAll={() => setAll((a) => !a)} gameId={gameId} lineId={lineId} names={names} />
                    )}
                    {!onGamePage && gameId && (
                        <div className="border-line mt-2 flex items-center gap-3 border-t pt-2 text-[12px]">
                            <Link href={`/games/${gameId}`} className="text-fg-3 hover:text-fg inline-flex items-center gap-1">
                                Open game <ArrowRight className="h-3 w-3" />
                            </Link>
                            {playerId && data?.breakdown.model === 'v2' && (
                                <Link href={`/games/${gameId}#${ratingAnchor(playerId)}`} className="text-signal hover:text-fg ml-auto inline-flex items-center gap-1">
                                    See every moment <ArrowRight className="h-3 w-3" />
                                </Link>
                            )}
                        </div>
                    )}
                </>
            )}
        </RatingFloat>
    );
}

/**
 * The breakdown as a sum: start, every gain, every cost, = the rating. Used
 * for one game and (per game, on average) for a player's average.
 */
export function RatingSum({
    start,
    plus,
    minus,
    shown,
    computed,
    duration,
    average = false
}: {
    start: number;
    plus: RatingLine[];
    minus: RatingLine[];
    /** The rating on the pill. */
    shown: number;
    /** What today's calibration gives (one game), to explain a stored rating that differs. */
    computed?: number;
    duration?: number;
    /** Per-game averages over many games. */
    average?: boolean;
}): React.ReactElement {
    const up = sumOf(plus);
    const down = sumOf(minus);
    const raw = start + up + down;
    const capped = !average && (raw > 10.05 || raw < 0.95);
    const stale = computed != null && Math.abs(computed - shown) >= 0.05;
    const notes: string[] = [];
    if (capped) notes.push(`Capped from ${raw.toFixed(2)} to the 1–10 range.`);
    else if (!average) notes.push('Rounded to one decimal.');
    if (!average && duration != null && duration > 300) notes.push('Overtime: every point scaled back to five minutes.');
    if (average) notes.push('Each game is rounded and kept within 1–10 before averaging, so this can differ by a few hundredths.');
    if (stale) notes.push(`Stored as ${shown.toFixed(1)} when the game was added; today’s calibration gives ${computed!.toFixed(1)}.`);
    return (
        <>
            <ul className="flex flex-col gap-1">
                <Line label={average ? 'Started on (average)' : 'Started on'} points={start} base />
                <Group label="Added" total={up} tone="plus" />
                {plus.map((x) => (
                    <Line key={x.key} label={x.label} count={average ? 0 : x.count} points={x.points} info={RATING_EVENT.get(x.key)?.info} />
                ))}
                {!plus.length && <li className="text-fg-4 pl-3.5 text-[11.5px]">Nothing</li>}
                <Group label="Took away" total={down} tone="minus" />
                {minus.map((x) => (
                    <Line key={x.key} label={x.label} count={average ? 0 : x.count} points={x.points} info={RATING_EVENT.get(x.key)?.info} />
                ))}
                {!minus.length && <li className="text-fg-4 pl-3.5 text-[11.5px]">Nothing</li>}
            </ul>
            <div className="border-line mt-2 border-t pt-2">
                <div className="num text-fg-3 flex flex-wrap items-center gap-x-1 text-[11.5px]">
                    <span>{start.toFixed(2)}</span>
                    <span className="text-[#6ee7b7]">{signedPts(up)}</span>
                    <span className="text-[#ff9aa4]">{signedPts(down)}</span>
                    <span>= {raw.toFixed(2)}</span>
                    <span className="text-fg ml-auto text-[13px] font-semibold">
                        {average ? 'Average' : 'Rating'} {shown.toFixed(average ? 2 : 1)}
                    </span>
                </div>
                {notes.length > 0 && <p className="text-fg-4 mt-1 text-[11px] leading-snug">{notes.join(' ')}</p>}
            </div>
        </>
    );
}

function Group({ label, total, tone }: { label: string; total: number; tone: 'plus' | 'minus' }): React.ReactElement {
    return (
        <li className="mt-1 flex items-center gap-2 text-[11.5px] font-medium">
            <span className="text-fg-3">{label}</span>
            <span className={cn('num ml-auto', tone === 'plus' ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]')}>{signedPts(total)}</span>
        </li>
    );
}

function Line({ label, count, points, base = false, info }: { label: string; count?: number; points: number; base?: boolean; info?: string }): React.ReactElement {
    const shownCount = count != null && count > 1 ? (Number.isInteger(count) ? `×${count}` : `${count.toFixed(2)} xG`) : null;
    return (
        <li className={cn('flex items-center gap-2', !base && 'pl-1.5')} title={info}>
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', base ? 'bg-fg-4' : points >= 0 ? 'bg-[#34d399]' : 'bg-loss')} />
            <span className={cn('min-w-0 truncate', base ? 'text-fg-2 font-medium' : 'text-fg-2')}>{label}</span>
            {shownCount && <span className="num text-fg-4 text-[11.5px]">{shownCount}</span>}
            <span className={cn('num ml-auto font-medium', base ? 'text-fg' : points >= 0 ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]')}>
                {base ? points.toFixed(2) : signedPts(points)}
            </span>
        </li>
    );
}

/** The moments behind the rating: biggest swings first, or every one in match order. */
function Moments({
    moments,
    all,
    onAll,
    gameId,
    lineId,
    names
}: {
    moments: RatedMoment[];
    all: boolean;
    onAll: () => void;
    gameId?: string;
    lineId?: string;
    names?: Record<string, string>;
}): React.ReactElement {
    const listed = moments.filter((m) => Math.abs(m.points) >= 0.01 && m.key !== 'result');
    const shown = all ? listed : [...listed].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, TOP).sort((a, b) => a.t - b.t);
    return (
        <div className="border-line mt-2 border-t pt-2">
            <div className="text-fg-3 mb-1.5 flex items-center text-[11.5px]">
                {all ? `Every moment (${listed.length})` : 'Biggest moments'}
                {listed.length > TOP && (
                    <button type="button" onClick={onAll} className="text-signal hover:text-fg ml-auto cursor-pointer text-[11.5px]">
                        {all ? 'Biggest only' : `All ${listed.length}`}
                    </button>
                )}
            </div>
            <ul className="flex flex-col gap-0.5">
                {shown.map((m, i) => {
                    const ev = RATING_EVENT.get(m.key);
                    return (
                        <li key={`${m.t}-${m.key}-${i}`} className="grid grid-cols-[2.6rem_minmax(0,1fr)_auto_1.25rem] items-center gap-1.5">
                            <span className={cn('num text-[11.5px] font-medium', m.points >= 0 ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]')}>{signedPts(m.points)}</span>
                            <span className="text-fg-2 min-w-0 truncate text-[12px]" title={ev?.info}>
                                {momentText(m, m.with ? names?.[m.with] : null)}
                            </span>
                            <span className="num text-fg-4 text-[11px]">{m.clock != null ? fmtClock(m.clock) : ''}</span>
                            {gameId ? (
                                <Link
                                    href={watchHref(gameId, { t: m.t, player: lineId })}
                                    title="Watch in 3D"
                                    aria-label={`Watch ${momentText(m)} in 3D`}
                                    className="text-fg-4 hover:bg-ink-3 hover:text-fg inline-flex items-center justify-center rounded p-0.5"
                                >
                                    <Play className="h-3 w-3" />
                                </Link>
                            ) : (
                                <span />
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
