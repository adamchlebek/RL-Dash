'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

const KEY = 'rl-dash:in-app-pages';

/**
 * Counts pages visited inside the site this tab, so "Back" knows whether
 * there's somewhere of ours to go back to. Mounted once in the layout.
 */
export function NavTracker(): null {
    const path = usePathname();
    useEffect(() => {
        try {
            sessionStorage.setItem(KEY, String(Number(sessionStorage.getItem(KEY) ?? 0) + 1));
        } catch {
            // private mode: Back just uses the fallback
        }
    }, [path]);
    return null;
}

/**
 * "Back" that returns to exactly where you were (same page, same scroll),
 * via browser history. Opened straight from a link with no earlier page on
 * the site, it goes to `fallback` instead.
 */
export function BackButton({ fallback, className }: { fallback: string; className?: string }): React.ReactElement {
    const router = useRouter();
    return (
        <button
            type="button"
            onClick={() => {
                let visited = 0;
                try {
                    visited = Number(sessionStorage.getItem(KEY) ?? 0);
                } catch {
                    visited = 0;
                }
                if (visited > 1 && window.history.length > 1) router.back();
                else router.push(fallback);
            }}
            className={cn('text-fg-3 hover:text-fg flex items-center gap-1.5 text-[13px] transition-colors', className)}
        >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
        </button>
    );
}
