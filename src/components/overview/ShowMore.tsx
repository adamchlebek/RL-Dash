'use client';

import { Children, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A card grid that shows the first `initial` items and expands to the rest. */
export function ShowMore({
    children,
    initial = 8,
    label = 'items',
    className = 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
}: {
    children: React.ReactNode;
    initial?: number;
    label?: string;
    className?: string;
}): React.ReactElement {
    const [open, setOpen] = useState(false);
    const items = Children.toArray(children);
    const hidden = items.length - initial;
    return (
        <div>
            <div className={className}>{open ? items : items.slice(0, initial)}</div>
            {hidden > 0 && (
                <button
                    onClick={() => setOpen(!open)}
                    className="border-line bg-ink-1 text-fg-2 hover:border-line-2 hover:text-fg mx-auto mt-4 flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors"
                >
                    {open ? 'Show fewer' : `Show all ${items.length} ${label}`}
                    <ChevronDown
                        className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
                    />
                </button>
            )}
        </div>
    );
}
