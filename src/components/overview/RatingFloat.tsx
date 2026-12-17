'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

const GAP = 6;
const EDGE = 8;
/** Grace period for moving the mouse from the pill into the panel. */
const CLOSE_DELAY = 140;
/** Hover intent: passing over a pill doesn't open (or fetch) anything. */
const OPEN_DELAY = 80;
/** How long to hold a panel back while its data loads before showing the skeleton. */
const HOLD = 600;

/** Fixed-position placement: anchored by the edge nearest the trigger, so growing never moves it. */
export type FloatPos = { left: number; width: number } & ({ top: number } | { bottom: number });

/**
 * The one interaction every rating pill uses (single games and averages):
 * mouse hover or keyboard focus opens the panel; a click or tap pins it open
 * (and never follows a link the pill sits in, so pills inside clickable rows
 * behave the same everywhere); outside tap or Escape closes it. Navigation
 * lives inside the panel ("Open game →"). Portalled with fixed positioning,
 * clamped to the viewport and scrolling inside when taller than the screen,
 * so tables and overflow-hidden cards never clip it.
 */
export function RatingFloat({
    label,
    trigger,
    width,
    onIntent,
    ready = true,
    anchor,
    className,
    children
}: {
    /** Accessible name for the trigger. */
    label: string;
    trigger: React.ReactNode;
    width: number;
    /** Called when the user shows interest (hover, focus, tap): start loading. */
    onIntent?: () => void;
    /** False while the content is loading: the panel waits (briefly) so it opens at its final size. */
    ready?: boolean;
    /** Element id for the trigger; the panel opens pinned when the URL hash names it. */
    anchor?: string;
    className?: string;
    children: () => React.ReactNode;
}): React.ReactElement {
    const id = useId();
    const btn = useRef<HTMLButtonElement>(null);
    const pop = useRef<HTMLDivElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [pinned, setPinned] = useState(false);
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    const [pos, setPos] = useState<FloatPos | null>(null);
    const [waited, setWaited] = useState(false);
    const open = pinned || hover || focus;

    const enter = (now = false) => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        if (now || hover) {
            setHover(true);
            return;
        }
        timer.current = setTimeout(() => {
            onIntent?.();
            setHover(true);
        }, OPEN_DELAY);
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
        const w = Math.min(width, vw - EDGE * 2);
        const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - w / 2, vw - w - EDGE));
        const h = pop.current?.offsetHeight ?? 0;
        const spaceBelow = vh - EDGE - (r.bottom + GAP);
        const spaceAbove = r.top - GAP - EDGE;
        // Below when it fits (or there's more room below); otherwise above, pinned by its bottom edge.
        // max-height (set below) makes it scroll inside rather than leave the screen.
        if (h <= spaceBelow || spaceBelow >= spaceAbove) setPos({ left, top: r.bottom + GAP, width: w });
        else setPos({ left, bottom: vh - r.top + GAP, width: w });
    }, [width]);

    // Measured and placed before the first paint; revealed only once placed (and loaded, or after HOLD).
    useLayoutEffect(() => {
        if (open) place();
        else {
            setPos(null);
            setWaited(false);
        }
    }, [open, place]);
    // Place again once the real content is in (it's still hidden until then, so nothing jumps).
    // (Once the skeleton is showing it stays put: the panel is anchored by the edge nearest the pill.)
    useLayoutEffect(() => {
        if (open && ready && !waited) place();
    }, [open, ready, waited, place]);
    useEffect(() => {
        if (!open || ready) return;
        const t = setTimeout(() => setWaited(true), HOLD);
        return () => clearTimeout(t);
    }, [open, ready]);
    const shown = !!pos && (ready || waited);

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

    // Deep links (…#rating-<player>) open the matching panel.
    useEffect(() => {
        if (!anchor) return;
        const check = () => {
            if (window.location.hash !== `#${anchor}`) return;
            onIntent?.();
            btn.current?.scrollIntoView({ block: 'center' });
            setPinned(true);
        };
        check();
        window.addEventListener('hashchange', check);
        return () => window.removeEventListener('hashchange', check);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [anchor]);

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();

    return (
        <>
            <button
                ref={btn}
                id={anchor}
                type="button"
                aria-label={label}
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                onClick={(e) => {
                    // Never follow a row link the pill sits in.
                    e.preventDefault();
                    e.stopPropagation();
                    onIntent?.();
                    setPinned((p) => !p);
                }}
                onPointerDown={stop}
                onPointerEnter={(e) => e.pointerType === 'mouse' && enter()}
                onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
                onFocus={(e) => {
                    if (!e.currentTarget.matches(':focus-visible')) return;
                    onIntent?.();
                    setFocus(true);
                }}
                onBlur={() => setFocus(false)}
                className={cn(
                    'relative inline-flex shrink-0 cursor-pointer items-center rounded-md transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg-3',
                    'after:absolute after:-inset-1.5',
                    className
                )}
            >
                {trigger}
            </button>
            {open &&
                createPortal(
                    <div
                        ref={pop}
                        id={id}
                        role="dialog"
                        aria-label={label}
                        onClick={stop}
                        onPointerDown={stop}
                        onPointerEnter={(e) => e.pointerType === 'mouse' && enter(true)}
                        onPointerLeave={(e) => e.pointerType === 'mouse' && leave()}
                        style={{
                            ...floatStyle(pos, width),
                            visibility: shown ? 'visible' : 'hidden',
                            opacity: shown ? 1 : 0,
                            transform: shown ? 'none' : 'scale(0.98)'
                        }}
                        className="border-line-2 bg-ink-2 text-fg-2 fixed z-[80] origin-top transition-[opacity,transform] duration-100 ease-out overflow-y-auto overscroll-contain rounded-lg border p-3 text-left text-[12.5px] leading-snug font-normal tracking-normal whitespace-normal shadow-xl shadow-black/40"
                    >
                        {children()}
                    </div>,
                    document.body
                )}
        </>
    );
}

/** left / width plus top or bottom, and a max-height that keeps the panel on screen (it scrolls inside). */
export function floatStyle(pos: FloatPos | null, width: number): React.CSSProperties {
    if (!pos) return { left: 0, top: 0, width };
    const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
    const room = 'top' in pos ? vh - EDGE - pos.top : vh - EDGE - pos.bottom;
    return { left: pos.left, width: pos.width, maxHeight: Math.max(160, room), ...('top' in pos ? { top: pos.top } : { bottom: pos.bottom }) };
}

/** Shimmering placeholder lines shaped like a breakdown, shown if loading takes longer than HOLD. */
export function SkeletonLines({ lines = 14 }: { lines?: number }): React.ReactElement {
    return (
        <div className="flex animate-pulse flex-col gap-[9px] py-1" aria-label="Loading">
            {Array.from({ length: lines }, (_, i) => (
                <div key={i} className="flex items-center gap-2">
                    <span className="bg-ink-3 h-1.5 w-1.5 rounded-full" />
                    <span className="bg-ink-3 h-2.5 rounded" style={{ width: `${40 + ((i * 37) % 35)}%` }} />
                    <span className="bg-ink-3 ml-auto h-2.5 w-9 rounded" />
                </div>
            ))}
        </div>
    );
}

/** Fetch once per key for the whole page (shared by every pill that asks for it). */
const cache = new Map<string, Promise<unknown>>();
export function loadOnce<T>(url: string): Promise<T> {
    let p = cache.get(url) as Promise<T> | undefined;
    if (!p) {
        p = fetch(url).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(String(r.status)))));
        p.catch(() => cache.delete(url));
        cache.set(url, p);
    }
    return p;
}

/** State for data a panel loads on first interest. */
export function useLazy<T>(url: string | null, preset?: T | null): { data: T | null; error: boolean; load: () => void } {
    const [data, setData] = useState<T | null>(preset ?? null);
    const [error, setError] = useState(false);
    const load = useCallback(() => {
        if (data || !url) return;
        setError(false);
        loadOnce<T>(url).then(setData, () => setError(true));
    }, [data, url]);
    return { data: preset ?? data, error, load };
}
