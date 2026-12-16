'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';

const GAP = 6;
const EDGE = 8;
const WIDTH = 256;

/**
 * ⓘ with an explanation. Hover or keyboard focus shows it on desktop; a tap or
 * click pins it open (mobile). Outside tap / Escape closes it.
 *
 * The bubble is portalled to <body> with fixed positioning, clamped to the
 * viewport and flipped above the icon when there's no room below, so it is
 * never clipped by a scrolling table or an overflow-hidden panel.
 *
 * Clicks never reach a parent link or card.
 */
export function InfoTip({
    text,
    className,
    children
}: {
    text: string;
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
    const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
    const open = pinned || hover || focus;

    const place = useCallback(() => {
        const b = btn.current;
        if (!b) return;
        const r = b.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        const vh = window.innerHeight;
        const width = Math.min(WIDTH, vw - EDGE * 2);
        // Right-align to the icon (it usually sits at a card's right edge), then clamp.
        const left = Math.max(EDGE, Math.min(r.right - width, vw - width - EDGE));
        const h = tip.current?.offsetHeight ?? 0;
        const below = r.bottom + GAP;
        const top = below + h > vh - EDGE && r.top - GAP - h >= EDGE ? r.top - GAP - h : below;
        setPos({ left, top, width });
    }, []);

    // Measure after the bubble renders so we know its height for flipping.
    useLayoutEffect(() => {
        if (open) place();
        else setPos(null);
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
                onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
                onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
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
                        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(true)}
                        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(false)}
                        style={{
                            left: pos?.left ?? 0,
                            top: pos?.top ?? 0,
                            width: pos?.width ?? WIDTH,
                            visibility: pos ? 'visible' : 'hidden'
                        }}
                        className="border-line-2 bg-ink-2 text-fg-2 fixed z-[80] block rounded-lg border px-3 py-2 text-left text-[12px] leading-snug font-normal tracking-normal normal-case shadow-xl shadow-black/40"
                    >
                        {text}
                    </span>,
                    document.body
                )}
        </span>
    );
}
