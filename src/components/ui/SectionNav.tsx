'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface NavItem {
    id: string;
    label: string;
}

/** Height of the top bar + this bar; sections land just below it. */
const OFFSET = 120;

/**
 * Sticky "jump to" bar for long pages. Highlights the section you're reading
 * and scrolls to a section on click. Sections need matching ids (and
 * `scroll-mt-28` so they land below the bars).
 *
 * - A click pins the highlight to that section until the scroll settles, so it
 *   doesn't flicker through every section on the way.
 * - Sections side by side share a top edge; the clicked one (or the first)
 *   wins instead of always the left one.
 * - At the very bottom of the page, sections that can't reach the top still
 *   get highlighted.
 */
export function SectionNav({ items, className }: { items: NavItem[]; className?: string }): React.ReactElement | null {
    const [active, setActive] = useState(items[0]?.id);
    const bar = useRef<HTMLDivElement>(null);
    const pinned = useRef<string | null>(null);
    const settle = useRef<ReturnType<typeof setTimeout> | null>(null);

    const compute = useCallback(() => {
        const sections = items
            .map((i) => ({ id: i.id, el: document.getElementById(i.id) }))
            .filter((s): s is { id: string; el: HTMLElement } => !!s.el)
            .map((s) => ({ id: s.id, top: Math.round(s.el.getBoundingClientRect().top) }));
        if (sections.length === 0) return;

        const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
        const pin = pinned.current;

        // A pinned (clicked) section wins as long as it's on screen.
        if (pin) {
            const s = sections.find((x) => x.id === pin);
            if (s && s.top < window.innerHeight && s.top > -10) return setActive(pin);
        }

        let current: string;
        if (atBottom) {
            // Can't scroll further: the lowest section that's started on screen.
            const visible = sections.filter((s) => s.top < window.innerHeight - 80);
            current = (visible.at(-1) ?? sections[0]).id;
        } else {
            // The last section whose top has reached the bars; ties keep list order.
            const passed = sections.filter((s) => s.top <= OFFSET + 8);
            if (passed.length === 0) current = sections[0].id;
            else {
                const top = Math.max(...passed.map((s) => s.top));
                current = passed.find((s) => s.top === top)!.id;
            }
        }
        setActive(current);
    }, [items]);

    useEffect(() => {
        let frame = 0;
        const onScroll = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                // While a click-scroll is running, hold the clicked section.
                if (pinned.current && settle.current) return;
                compute();
            });
            if (pinned.current) {
                if (settle.current) clearTimeout(settle.current);
                settle.current = setTimeout(() => {
                    settle.current = null;
                    compute();
                    // Release the pin once the user scrolls on their own.
                    const release = () => {
                        pinned.current = null;
                        window.removeEventListener('wheel', release);
                        window.removeEventListener('touchmove', release);
                        window.removeEventListener('keydown', release);
                    };
                    window.addEventListener('wheel', release, { passive: true, once: true });
                    window.addEventListener('touchmove', release, { passive: true, once: true });
                    window.addEventListener('keydown', release, { once: true });
                }, 140);
            }
        };
        compute();
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
        };
    }, [compute]);

    // Keep the active chip visible inside the bar without moving the page.
    useEffect(() => {
        const wrap = bar.current;
        const el = wrap?.querySelector<HTMLElement>(`[data-id="${active}"]`);
        if (!wrap || !el) return;
        const left = el.offsetLeft - wrap.clientWidth / 2 + el.clientWidth / 2;
        wrap.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
    }, [active]);

    const go = (id: string) => {
        const el = document.getElementById(id);
        if (!el) return;
        pinned.current = id;
        if (settle.current) clearTimeout(settle.current);
        settle.current = setTimeout(() => (settle.current = null), 1200);
        setActive(id);
        const y = el.getBoundingClientRect().top + window.scrollY - OFFSET + 8;
        window.scrollTo({ top: y, behavior: 'smooth' });
        history.replaceState(null, '', `#${id}`);
    };

    if (items.length < 2) return null;
    return (
        <div
            className={cn(
                'border-line bg-ink-0/85 sticky top-14 z-30 -mx-4 border-b px-4 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10',
                className
            )}
        >
            <div ref={bar} className="scrollbar-none relative flex gap-1 overflow-x-auto py-2">
                {items.map((i) => (
                    <a
                        key={i.id}
                        data-id={i.id}
                        href={`#${i.id}`}
                        aria-current={active === i.id ? 'location' : undefined}
                        onClick={(e) => {
                            e.preventDefault();
                            go(i.id);
                        }}
                        className={cn(
                            'shrink-0 rounded-lg px-2.5 py-1 text-[13px] font-medium whitespace-nowrap transition-colors',
                            active === i.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                        )}
                    >
                        {i.label}
                    </a>
                ))}
            </div>
        </div>
    );
}
