'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ratingBand, type RatingResult } from '@/lib/rating';
import { RatingPill } from '@/components/overview/RatingPill';
import { cn } from '@/lib/utils';

const GAP = 6;
const EDGE = 8;
const WIDTH = 264;

const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

/**
 * A player's rating pill for one game. Hover or keyboard focus shows how the
 * rating was built (start on the calibrated base, about 6.0, every + and − with its points); a tap or
 * click pins it open for touch screens. Outside tap / Escape closes it.
 * Portalled with fixed positioning so the scrolling table never clips it.
 */
export function RatingPopover({
    value,
    breakdown,
    name,
    duration,
    top = false
}: {
    value: number | null;
    breakdown: RatingResult | null;
    name: string;
    duration: number;
    /** The game's top rating: gets a gold ring. */
    top?: boolean;
}): React.ReactElement {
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
        const width = Math.min(WIDTH, vw - EDGE * 2);
        const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - width / 2, vw - width - EDGE));
        const h = pop.current?.offsetHeight ?? 0;
        const below = r.bottom + GAP;
        const topPx = below + h > vh - EDGE && r.top - GAP - h >= EDGE ? r.top - GAP - h : below;
        setPos({ left, top: topPx, width });
    }, []);

    useLayoutEffect(() => {
        if (open) place();
        else setPos(null);
    }, [open, place]);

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
                            width: pos?.width ?? WIDTH,
                            visibility: pos ? 'visible' : 'hidden'
                        }}
                        className="border-line-2 bg-ink-2 text-fg-2 fixed z-[80] rounded-lg border p-3 text-left text-[12.5px] leading-snug font-normal shadow-xl shadow-black/40"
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
                            {breakdown.plus.map((x) => (
                                <Line key={x.key} label={x.label} count={x.count} points={x.points} />
                            ))}
                            {breakdown.minus.map((x) => (
                                <Line key={x.key} label={x.label} count={x.count} points={x.points} />
                            ))}
                        </ul>
                        <div className="border-line mt-2 flex items-center border-t pt-2">
                            <span className="text-fg-3">Rating</span>
                            <span className="num text-fg ml-auto font-semibold">{value.toFixed(1)}</span>
                        </div>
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
    const shownCount = count != null && count !== 1 ? (Number.isInteger(count) ? `×${count}` : `${count.toFixed(2)} xG`) : null;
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
