'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Play } from 'lucide-react';
import { momentText, RATING_EVENT, ratingBand, type RatedMoment, type RatingResult } from '@/lib/rating';
import { RatingPill } from '@/components/overview/RatingPill';
import { watchHref } from '@/components/viewer/links';
import { fmtClock } from '@/lib/format';
import { cn } from '@/lib/utils';

const GAP = 6;
const EDGE = 8;
const WIDTH = 264;
const WIDE = 340;
/** Moments listed before "show all". */
const TOP = 8;

const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

/**
 * A player's rating pill for one game. Hover or keyboard focus shows how the
 * rating was built (start on the calibrated base, every category's + and −);
 * for play-by-play games it also lists the moments behind it, biggest first,
 * each with its match time and a link to watch it in 3D. A tap or click pins
 * it open for touch screens. Outside tap / Escape closes it.
 * Portalled with fixed positioning so the scrolling table never clips it.
 */
export function RatingPopover({
    value,
    breakdown,
    name,
    duration,
    top = false,
    gameId,
    lineId,
    names
}: {
    value: number | null;
    breakdown: RatingResult | null;
    name: string;
    duration: number;
    /** The game's top rating: gets a gold ring. */
    top?: boolean;
    /** For "watch" links on moments. */
    gameId?: string;
    lineId?: string;
    /** GamePlayer id → name, for moments involving someone else. */
    names?: Record<string, string>;
}): React.ReactElement {
    const [all, setAll] = useState(false);
    const width = breakdown?.moments?.length ? WIDE : WIDTH;
    const id = useId();
    const btn = useRef<HTMLButtonElement>(null);
    const pop = useRef<HTMLDivElement>(null);
    const [pinned, setPinned] = useState(false);
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
    const open = pinned || hover || focus;

    const place = useCallback(() => {
        const b = btn.current;
        if (!b) return;
        const r = b.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        const width = Math.min(breakdown?.moments?.length ? WIDE : WIDTH, vw - EDGE * 2);
        const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - width / 2, vw - width - EDGE));
        const h = pop.current?.offsetHeight ?? 0;
        const below = r.bottom + GAP;
        const fitsAbove = r.top - GAP - h >= EDGE;
        let topPx = below + h > vh - EDGE && fitsAbove ? r.top - GAP - h : below;
        // Too tall for either side: keep it on screen (it scrolls inside).
        if (topPx + h > vh - EDGE) topPx = Math.max(EDGE, vh - EDGE - h);
        setPos({ left, top: topPx, width });
    }, [breakdown]);

    useLayoutEffect(() => {
        if (open) place();
        else setPos(null);
    }, [open, place, all]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setPinned(false);
                setHover(false);
                setFocus(false);
            }
        };
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node;
            if (btn.current?.contains(t) || pop.current?.contains(t)) return;
            setPinned(false);
            setHover(false);
        };
        window.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown, true);
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        return () => {
            window.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown, true);
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
        };
    }, [open, place]);

    if (value == null || !breakdown) return <RatingPill value={value} />;

    const band = ratingBand(value);
    const raw = breakdown.start + [...breakdown.plus, ...breakdown.minus].reduce((t, x) => t + x.points, 0);
    const capped = raw > 10 || raw < 1;

    return (
        <>
            <button
                ref={btn}
                type="button"
                aria-label={`Rating ${value.toFixed(1)}, ${band.label}. Show breakdown for ${name}`}
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setPinned((p) => !p);
                }}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setFocus(true)}
                onBlur={() => setFocus(false)}
                className={cn(
                    'relative inline-flex cursor-pointer rounded-md transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg-3',
                    'after:absolute after:-inset-1.5'
                )}
            >
                <RatingPill value={value} className={cn(top && 'ring-gold ring-offset-ink-1 ring-2 ring-offset-2')} />
            </button>
            {open &&
                createPortal(
                    <div
                        ref={pop}
                        id={id}
                        role="dialog"
                        aria-label={`${name}'s rating breakdown`}
                        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
                        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
                        style={{
                            left: pos?.left ?? 0,
                            top: pos?.top ?? 0,
                            width: pos?.width ?? width,
                            visibility: pos ? 'visible' : 'hidden'
                        }}
                        className="border-line-2 bg-ink-2 text-fg-2 fixed z-[80] max-h-[calc(100vh-16px)] overflow-y-auto overscroll-contain rounded-lg border p-3 text-left text-[12.5px] leading-snug font-normal shadow-xl shadow-black/40"
                    >
                        <div className="mb-2 flex items-center gap-2">
                            <span className="text-fg min-w-0 truncate font-medium">{name}</span>
                            <span className="ml-auto shrink-0 text-[11.5px] font-medium" style={{ color: band.color }}>
                                {band.label}
                            </span>
                            <RatingPill value={value} size="sm" />
                        </div>
                        <ul className="flex flex-col gap-1">
                            <Line label="Start" points={breakdown.start} base />
                            {cap(breakdown.plus, all).map((x) => (
                                <Line key={x.key} label={x.label} count={x.count} points={x.points} />
                            ))}
                            {cap(breakdown.minus, all).map((x) => (
                                <Line key={x.key} label={x.label} count={x.count} points={x.points} />
                            ))}
                        </ul>
                        <div className="border-line mt-2 flex items-center border-t pt-2">
                            <span className="text-fg-3">Rating</span>
                            <span className="num text-fg ml-auto font-semibold">{value.toFixed(1)}</span>
                        </div>
                        {breakdown.moments && breakdown.moments.length > 0 && (
                            <Moments
                                moments={breakdown.moments}
                                all={all}
                                onAll={() => setAll((a) => !a)}
                                gameId={gameId}
                                lineId={lineId}
                                names={names}
                            />
                        )}
                        {(capped || duration > 300) && (
                            <p className="text-fg-4 mt-1.5 text-[11px]">
                                {duration > 300 && 'Overtime: points scaled back to five minutes. '}
                                {capped && `Capped from ${raw.toFixed(1)} to the 1–10 range.`}
                            </p>
                        )}
                    </div>,
                    document.body
                )}
        </>
    );
}

function Line({ label, count, points, base = false }: { label: string; count?: number; points: number | null; base?: boolean }): React.ReactElement {
    const shownCount = count != null && count > 1 ? (Number.isInteger(count) ? `×${count}` : `${count.toFixed(2)} xG`) : null;
    return (
        <li className="flex items-center gap-2">
            <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', base ? 'bg-fg-4' : points! >= 0 ? 'bg-[#34d399]' : 'bg-loss')} />
            <span className={cn('min-w-0 truncate', base ? 'text-fg-3' : 'text-fg-2')}>{label}</span>
            {shownCount && <span className="num text-fg-4 text-[11.5px]">{shownCount}</span>}
            <span className={cn('num ml-auto font-medium', base ? 'text-fg-2' : points! >= 0 ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]')}>
                {base ? points!.toFixed(1) : signed(points!)}
            </span>
        </li>
    );
}

/** Categories shown per side before the rest fold into one "N more" line (all of them when expanded). */
const CATS = 5;
function cap(lines: RatingResult['plus'], all: boolean): RatingResult['plus'] {
    if (all || lines.length <= CATS + 1) return lines;
    const rest = lines.slice(CATS);
    const sum = rest.reduce((t, x) => t + x.points, 0);
    return [...lines.slice(0, CATS), { key: `rest${Math.sign(sum)}`, label: `${rest.length} more`, count: 0, points: sum }];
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
                            <span className={cn('num text-[11.5px] font-medium', m.points >= 0 ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]')}>{signed(m.points)}</span>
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
