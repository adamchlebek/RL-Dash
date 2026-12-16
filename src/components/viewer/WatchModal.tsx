'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Maximize2, X } from 'lucide-react';

/**
 * The sheet that in-app links to /games/[id]/watch open in (see
 * src/app/@modal/(.)games/[id]/watch). Closing goes back in history, so the
 * page underneath, which never unmounted, is exactly as it was.
 */
export function WatchModal({
    title,
    sub,
    fullHref,
    children
}: {
    /** What the link points at, e.g. "Alice · goal · 2:41". Null while loading. */
    title: React.ReactNode;
    sub?: React.ReactNode;
    /** The full watch page at the same spot. Null while loading. */
    fullHref: string | null;
    children: React.ReactNode;
}): React.ReactElement {
    const router = useRouter();
    const dialogRef = useRef<HTMLDivElement>(null);
    const closing = useRef(false);

    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true;
        router.back();
    }, [router]);

    // Escape closes (unless it's leaving fullscreen, which the browser handles).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || document.fullscreenElement) return;
            e.preventDefault();
            e.stopPropagation();
            close();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [close]);

    // Hold the page still underneath; hand focus back to the link on close.
    useEffect(() => {
        const html = document.documentElement;
        const before = { overflow: html.style.overflow, pad: document.body.style.paddingRight };
        const gutter = window.innerWidth - html.clientWidth;
        html.style.overflow = 'hidden';
        if (gutter > 0) document.body.style.paddingRight = `${gutter}px`;
        const opener = document.activeElement as HTMLElement | null;
        dialogRef.current?.focus({ preventScroll: true });
        return () => {
            html.style.overflow = before.overflow;
            document.body.style.paddingRight = before.pad;
            opener?.focus?.({ preventScroll: true });
        };
    }, []);

    return (
        <div
            className="fixed inset-0 z-[60] flex justify-center sm:p-4 lg:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Replay"
        >
            <div
                className="absolute inset-0 bg-black/70 backdrop-blur-sm"
                onClick={close}
                aria-hidden
            />
            <div
                ref={dialogRef}
                tabIndex={-1}
                className="border-line bg-ink-1 animate-rise relative flex h-full w-full max-w-[112rem] flex-col overflow-hidden pb-[env(safe-area-inset-bottom)] outline-none sm:rounded-[14px] sm:border sm:pb-0 sm:shadow-2xl sm:shadow-black/60"
            >
                <header className="border-line flex items-center gap-3 border-b py-2 pr-2 pl-4">
                    <div className="min-w-0 flex-1">
                        <div className="text-fg truncate text-[14px] font-medium">
                            {title ?? <span className="bg-ink-3 inline-block h-3.5 w-40 rounded" />}
                        </div>
                        {sub && <div className="text-fg-3 truncate text-[12px]">{sub}</div>}
                    </div>
                    {fullHref && (
                        <a
                            href={fullHref}
                            onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                                e.preventDefault();
                                // A full load, not a client navigation: that would be intercepted
                                // straight back into this modal. Replace, so Back returns to the
                                // page the modal was opened from.
                                window.location.replace(fullHref);
                            }}
                            className="border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] border px-2.5 text-[12.5px] font-medium transition-colors"
                        >
                            <Maximize2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">View full replay</span>
                            <span className="sm:hidden">Full replay</span>
                        </a>
                    )}
                    <button
                        type="button"
                        onClick={close}
                        aria-label="Close (Esc)"
                        title="Close (Esc)"
                        className="text-fg-2 hover:bg-ink-3 hover:text-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] transition-colors"
                    >
                        <X className="h-4.5 w-4.5" />
                    </button>
                </header>
                <div className="min-h-0 flex-1">{children}</div>
            </div>
        </div>
    );
}
