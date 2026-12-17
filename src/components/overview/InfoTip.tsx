'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { floatStyle, type FloatPos } from './RatingFloat';

const GAP = 6;
const EDGE = 8;
const WIDTH = 256;
/** A little wider once the "More" detail is showing, so long explanations aren't a narrow column. */
const WIDTH_MORE = 320;
/** Grace period for moving the mouse from the icon into the bubble (no flicker across the gap). */
const CLOSE_DELAY = 140;

/**
 * ⓘ with an explanation. Hover or keyboard focus shows it on desktop; a tap or
 * click pins it open (mobile). Outside tap / Escape closes it.
 *
 * The bubble is portalled to <body> with fixed positioning, clamped to the
 * viewport and flipped above the icon when there's no room below, so it is
 * never clipped by a scrolling table or an overflow-hidden panel.
 *
 * Clicks never reach a parent link or card.
 *
 * `text` is the short version (and the accessible label). Pass `more` for the
 * few tips that need depth: a "More" toggle inside the bubble reveals it below.
 */
export function InfoTip({
    text,
    more,
    className,
    children
}: {
    text: string;
    /** Optional longer detail, hidden behind a "More" / "Less" toggle inside the bubble. */
    more?: React.ReactNode | string;
    className?: string;
    /** Custom trigger (e.g. a label) instead of the ⓘ icon: hovering or tapping it shows the tip. */
    children?: React.ReactNode;
}): React.ReactElement {
    const id = useId();
    const btn = useRef<HTMLButtonElement>(null);
    const tip = useRef<HTMLSpanElement>(null);
    const [pinned, setPinned] = useState(false);
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    const [pos, setPos] = useState<FloatPos | null>(null);
    const [expanded, setExpanded] = useState(false);
    const open = pinned || hover || focus;
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const enter = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        setHover(true);
    };
    const leave = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setHover(false), CLOSE_DELAY);
    };
    useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

    const place = useCallback(() => {
        const b = btn.current;
        if (!b) return;
        const r = b.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        const width = Math.min(expanded ? WIDTH_MORE : WIDTH, vw - EDGE * 2);
        // Right-align to the icon (it usually sits at a card's right edge), then clamp.
        const left = Math.max(EDGE, Math.min(r.right - width, vw - width - EDGE));
        const el = tip.current;
        // Measure at the width it's about to get, and its full content height (not the
        // max-height-clamped box), so an expanded "More" can still flip above the icon.
        if (el) el.style.width = `${width}px`;
        const h = el ? el.scrollHeight + el.offsetHeight - el.clientHeight : 0;
        // Below when it fits, else above pinned by its bottom edge (so it never shifts if it reflows).
        if (r.bottom + GAP + h <= vh - EDGE || r.top - GAP - h < EDGE) setPos({ left, top: r.bottom + GAP, width });
        else setPos({ left, bottom: vh - r.top + GAP, width });
    }, [expanded]);

    // Measure after the bubble renders so we know its height for flipping (and again
    // after "More" expands it, so it re-clamps / flips). Closing collapses it again.
    useLayoutEffect(() => {
        if (open) place();
        else {
            setPos(null);
            setExpanded(false);
        }
    }, [open, place, text]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setPinned(false);
                setHover(false);
                if (document.activeElement === btn.current) btn.current?.blur();
                setFocus(false);
            }
        };
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node;
            if (btn.current?.contains(t) || tip.current?.contains(t)) return;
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

    const stop = (e: React.SyntheticEvent) => {
        e.preventDefault();
        e.stopPropagation();
    };

    return (
        <span className={cn('relative inline-flex', className)}>
            <button
                ref={btn}
                type="button"
                aria-label={children ? undefined : text}
                aria-expanded={open}
                aria-describedby={open ? id : undefined}
                onClick={(e) => {
                    stop(e);
                    setPinned((p) => !p);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerEnter={(e) => e.pointerType === 'mouse' && enter()}
                onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
                onFocus={(e) => e.currentTarget.matches(':focus-visible') && setFocus(true)}
                onBlur={() => setFocus(false)}
                className={
                    children
                        ? cn(
                              'decoration-fg-4 hover:decoration-fg-2 min-w-0 cursor-help text-left underline decoration-dotted underline-offset-[3px] transition-colors',
                              pinned && 'decoration-fg-2'
                          )
                        : cn(
                              'text-fg-4 hover:text-fg-2 focus-visible:text-fg-2 relative flex h-5 w-5 items-center justify-center rounded-full transition-colors',
                              // Bigger hit area for thumbs without changing the layout.
                              'after:absolute after:-inset-2.5',
                              pinned && 'text-fg-2'
                          )
                }
            >
                {children ?? <Info className="h-3.5 w-3.5" />}
            </button>
            {open &&
                createPortal(
                    <span
                        ref={tip}
                        id={id}
                        role="tooltip"
                        onClick={stop}
                        onPointerEnter={(e) => e.pointerType === 'mouse' && enter()}
                        onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
                        style={{
                            // Rendered hidden at its final width, measured and placed before paint, then faded in.
                            ...floatStyle(pos, WIDTH),
                            visibility: pos ? 'visible' : 'hidden',
                            opacity: pos ? 1 : 0,
                            transform: pos ? 'none' : 'scale(0.98)'
                        }}
                        className="transition-[opacity,transform] duration-100 ease-out border-line-2 bg-ink-2 text-fg-2 fixed z-[80] block overflow-y-auto overscroll-contain rounded-lg border px-3 py-2 text-left text-[12px] leading-snug font-normal tracking-normal normal-case shadow-xl shadow-black/40"
                    >
                        {text}
                        {more != null && (
                            <>
                                {expanded && <span className="border-line text-fg-3 mt-2 block border-t pt-2">{more}</span>}
                                <button
                                    type="button"
                                    aria-expanded={expanded}
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                        stop(e);
                                        setExpanded((x) => !x);
                                    }}
                                    className="text-fg-3 hover:text-fg focus-visible:text-fg mt-1.5 block text-[11.5px] font-medium underline decoration-dotted underline-offset-2 transition-colors"
                                >
                                    {expanded ? 'Less' : 'More'}
                                </button>
                            </>
                        )}
                    </span>,
                    document.body
                )}
        </span>
    );
}
