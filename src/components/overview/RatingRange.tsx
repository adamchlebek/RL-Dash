'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { ratingBand } from '@/lib/rating';
import type { AvgRatingInfo } from '@/lib/ratingBreakdown';
import { RatingSum } from '@/components/game/RatingPopover';
import { RatingPill } from './RatingPill';
import { RatingFloat, SkeletonLines, useLazy } from './RatingFloat';
import { cn } from '@/lib/utils';

/** The shared scale for every range bar, so bars down a column compare. */
const LO = 5;
const HI = 9;
const pos = (v: number) => ((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * 100;

/** What RatingRange needs from playerRating (src/lib/rating.ts). */
export interface AvgRating {
    avg: number | null;
    games: number;
    low: number;
    high: number;
    early: boolean;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * A player's average rating, the same way everywhere (leaderboard, ranking,
 * player page, players list, stat page, career leaders): the pill (hollow
 * when early, like Power) and a mini bar on a fixed 5–9 scale with the likely
 * range (± 1.96 SE) as a soft band and a tick at the average. Hover or tap
 * explains the range and shows what the average is made of per game (loaded
 * on first interest from /api/ratings/player).
 */
export function RatingRange({
    rating,
    playerId,
    name,
    teamSize,
    size = 'sm',
    showLink = true,
    className
}: {
    rating: AvgRating;
    playerId: string;
    name: string;
    /** The list is filtered to one mode: break down the same games. */
    teamSize?: number;
    size?: 'sm' | 'md' | 'lg';
    /** "Player page →" in the panel (off on the player page itself). */
    showLink?: boolean;
    className?: string;
}): React.ReactElement {
    const url = `/api/ratings/player?player=${playerId}${teamSize ? `&size=${teamSize}` : ''}`;
    const { data, error, load } = useLazy<AvgRatingInfo>(rating.avg != null ? url : null);
    if (rating.avg == null) return <span className={cn('text-fg-4', className)}>–</span>;
    const avg = rating.avg;
    const band = ratingBand(avg);
    return (
        <span className={cn('inline-flex items-center justify-end gap-1.5', className)}>
            <RatingFloat
                label={`${name}: average rating ${avg.toFixed(1)} over ${plural(rating.games, 'game')}. Show what it's made of`}
                width={288}
                onIntent={load}
                ready={!!data || error}
                className="gap-1.5"
                trigger={
                    <>
                        <RatingPill value={avg} size={size} early={rating.early} title={false} />
                        <RangeBar low={rating.low} high={rating.high} mid={avg} color={band.color} wide={size === 'lg'} />
                    </>
                }
            >
                {() => (
                    <>
                        <div className="mb-1.5 flex items-center gap-2">
                            <span className="text-fg min-w-0 truncate font-medium">{name}</span>
                            <span className="ml-auto shrink-0 text-[11.5px] font-medium" style={{ color: band.color }}>
                                {band.label}
                            </span>
                            <RatingPill value={avg} size="sm" early={rating.early} title={false} />
                        </div>
                        <p className="text-fg-2 text-[12px]">
                            <span className="num">{avg.toFixed(1)}</span> average over {plural(rating.games, 'game')} · likely between{' '}
                            <span className="num">{rating.low.toFixed(1)}</span> and <span className="num">{rating.high.toFixed(1)}</span>
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                            <span className="num text-fg-4 text-[10.5px]">{LO.toFixed(1)}</span>
                            <RangeBar low={rating.low} high={rating.high} mid={avg} color={band.color} full />
                            <span className="num text-fg-4 text-[10.5px]">{HI.toFixed(1)}</span>
                        </div>
                        <p className="text-fg-3 mt-1.5 text-[11.5px] leading-snug">
                            The bar shows where the true average probably sits (
                            <span className="num">
                                {rating.low.toFixed(1)}–{rating.high.toFixed(1)}
                            </span>
                            ). The wider it is, the less sure we are; more games narrow it down and lock the score in.
                        </p>
                        {rating.early && (
                            <p className="text-gold mt-1 text-[11.5px] leading-snug">
                                Only {plural(rating.games, 'game')} so far, so it can still move a lot.
                            </p>
                        )}
                        <div className="border-line mt-2 border-t pt-2">
                            <div className="text-fg-3 mb-1 text-[11.5px]">What it’s made of, per game on average</div>
                            {data ? (
                                <RatingSum start={data.start} plus={data.plus} minus={data.minus} shown={data.avg} average />
                            ) : (
                                error ? <p className="text-fg-3 py-1 text-[12px]">Couldn’t load it. Tap again to retry.</p> : <SkeletonLines lines={22} />
                            )}
                        </div>
                        {showLink && (
                            <div className="border-line mt-2 border-t pt-2 text-[12px]">
                                <Link href={`/players/${playerId}#rating`} className="text-signal hover:text-fg inline-flex items-center gap-1">
                                    Every game on {name}’s page <ArrowRight className="h-3 w-3" />
                                </Link>
                            </div>
                        )}
                    </>
                )}
            </RatingFloat>
        </span>
    );
}

/** Faint track, the likely range as a soft band in the rating's colour, a tick at the average. */
function RangeBar({ low, high, mid, color, wide = false, full = false }: { low: number; high: number; mid: number; color: string; wide?: boolean; full?: boolean }): React.ReactElement {
    return (
        <span className={cn('bg-ink-3 relative inline-block h-1.5 rounded-full', full ? 'flex-1' : wide ? 'w-16' : 'w-12')} aria-hidden>
            <span className="absolute top-0 h-full rounded-full opacity-45" style={{ left: `${pos(low)}%`, right: `${100 - pos(high)}%`, background: color }} />
            <span className="absolute top-[-2px] h-2.5 w-[3px] -translate-x-1/2 rounded-sm" style={{ left: `${pos(mid)}%`, background: color, boxShadow: '0 0 0 1px var(--ink-1)' }} />
        </span>
    );
}
