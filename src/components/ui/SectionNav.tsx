'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface NavItem {
    id: string;
    label: string;
}

/**
 * Sticky "jump to" bar for long pages. Highlights the section in view and
 * scrolls smoothly to a section on click. Sections need matching ids (and
 * `scroll-mt-28` so they don't hide under the bars).
 */
export function SectionNav({
    items,
    className
}: {
    items: NavItem[];
    className?: string;
}): React.ReactElement | null {
    const [active, setActive] = useState(items[0]?.id);
    const bar = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const els = items
            .map((i) => document.getElementById(i.id))
            .filter((e): e is HTMLElement => !!e);
        if (els.length === 0) return;
        const visible = new Map<string, number>();
        const obs = new IntersectionObserver(
            (entries) => {
                for (const e of entries)
                    visible.set(
                        e.target.id,
                        e.isIntersecting ? e.boundingClientRect.top : Infinity
                    );
                // The topmost section that's on screen wins.
                const best = [...visible.entries()]
                    .filter(([, top]) => top !== Infinity)
                    .sort((a, b) => a[1] - b[1])[0];
                if (best) setActive(best[0]);
            },
            { rootMargin: '-120px 0px -55% 0px' }
        );
        els.forEach((e) => obs.observe(e));
        return () => obs.disconnect();
    }, [items]);

    // Keep the active chip visible in the scrollable bar.
    useEffect(() => {
        const el = bar.current?.querySelector<HTMLElement>(`[data-id="${active}"]`);
        el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [active]);

    if (items.length < 2) return null;
    return (
        <div
            className={cn(
                'border-line bg-ink-0/85 sticky top-14 z-30 -mx-4 border-b px-4 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10',
                className
            )}
        >
            <div ref={bar} className="scrollbar-none flex gap-1 overflow-x-auto py-2">
                {items.map((i) => (
                    <a
                        key={i.id}
                        data-id={i.id}
                        href={`#${i.id}`}
                        onClick={(e) => {
                            e.preventDefault();
                            document
                                .getElementById(i.id)
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            history.replaceState(null, '', `#${i.id}`);
                            setActive(i.id);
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
