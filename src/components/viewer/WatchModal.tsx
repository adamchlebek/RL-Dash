'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Maximize2, Smartphone, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { openFull, WatchShellContext, type ShellLayout, type WatchShell } from './shell';

/** A phone: touch, and a short side no longer than a big phone's. */
const PHONE_MAX = 520;
const ROTATE_PREF = 'rlv-rotate';

/** "w,h,phone" so the snapshot compares by value. */
function readViewport(): string {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const touch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    return `${w},${h},${touch && Math.min(w, h) <= PHONE_MAX ? 1 : 0}`;
}
function subscribeViewport(cb: () => void): () => void {
    window.addEventListener('resize', cb);
    window.addEventListener('orientationchange', cb);
    return () => {
        window.removeEventListener('resize', cb);
        window.removeEventListener('orientationchange', cb);
    };
}

function readRotatePref(): boolean {
    try {
        return window.localStorage.getItem(ROTATE_PREF) !== 'off';
    } catch {
        return true;
    }
}

/** Safe-area insets in the panel's own frame: turned with it when it's rotated. */
const SAFE: Record<ShellLayout, React.CSSProperties> = {
    sheet: {},
    landscape: {
        ['--sa-t' as string]: 'env(safe-area-inset-top, 0px)',
        ['--sa-r' as string]: 'env(safe-area-inset-right, 0px)',
        ['--sa-b' as string]: 'env(safe-area-inset-bottom, 0px)',
        ['--sa-l' as string]: 'env(safe-area-inset-left, 0px)'
    },
    // Turned 90° clockwise: the panel's top is the screen's right edge, its left the screen's top.
    rotated: {
        ['--sa-t' as string]: 'env(safe-area-inset-right, 0px)',
        ['--sa-r' as string]: 'env(safe-area-inset-bottom, 0px)',
        ['--sa-b' as string]: 'env(safe-area-inset-left, 0px)',
        ['--sa-l' as string]: 'env(safe-area-inset-top, 0px)'
    }
};

/**
 * The sheet that in-app links to /games/[id]/watch open in (see
 * src/app/@modal/(.)games/[id]/watch). Closing goes back in history, so the
 * page underneath, which never unmounted, is exactly as it was.
 *
 * On a phone it becomes a landscape video player: held sideways the picture
 * fills the screen; held upright the whole player is turned 90° to fill it
 * (and the fullscreen button locks landscape where the browser allows).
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
    const [chrome, setChrome] = useState(true);

    const vp = useSyncExternalStore(subscribeViewport, readViewport, () => '0,0,0');
    const [w, h, phone] = vp.split(',').map(Number) as [number, number, number];
    const [rotate, setRotate] = useState<boolean | null>(null);
    const wantRotate = rotate ?? (phone ? readRotatePref() : false);
    const layout: ShellLayout = !phone
        ? 'sheet'
        : w > h
          ? 'landscape'
          : wantRotate
            ? 'rotated'
            : 'sheet';
    const immersive = layout !== 'sheet';

    const toggleRotate = useCallback(() => {
        const next = !wantRotate;
        setRotate(next);
        try {
            window.localStorage.setItem(ROTATE_PREF, next ? 'on' : 'off');
        } catch {
            /* private mode */
        }
    }, [wantRotate]);

    const close = useCallback(() => {
        if (closing.current) return;
        closing.current = true;
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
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

    const shell = useMemo<WatchShell>(
        () => ({
            layout,
            close,
            fullHref,
            setChrome,
            fullscreenTarget: () => dialogRef.current
        }),
        [layout, close, fullHref]
    );
    const showHeader = !immersive || chrome;

    return (
        <div
            className={cn(
                'fixed inset-0 z-[60] flex justify-center',
                !immersive && 'sm:p-4 lg:p-6'
            )}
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
                data-layout={layout}
                className={cn(
                    'relative flex flex-col overflow-hidden outline-none',
                    immersive
                        ? 'bg-black pr-[var(--sa-r)] pl-[var(--sa-l)]'
                        : 'border-line bg-ink-1 animate-rise h-full w-full max-w-[112rem] pb-[env(safe-area-inset-bottom)] sm:rounded-[14px] sm:border sm:pb-0 sm:shadow-2xl sm:shadow-black/60',
                    layout === 'landscape' && 'h-full w-full'
                )}
                style={{
                    ...SAFE[layout],
                    ...(layout === 'rotated'
                        ? {
                              position: 'fixed',
                              top: 0,
                              left: 0,
                              width: h,
                              height: w,
                              transformOrigin: 'top left',
                              transform: `translateX(${w}px) rotate(90deg)`
                          }
                        : null)
                }}
            >
                <header
                    className={cn(
                        'flex items-center gap-3',
                        immersive
                            ? 'absolute inset-x-0 top-0 z-30 bg-gradient-to-b from-black/80 via-black/45 to-transparent pt-[max(var(--sa-t),6px)] pr-[calc(var(--sa-r)+8px)] pb-6 pl-[calc(var(--sa-l)+14px)] transition-opacity duration-300'
                            : 'border-line border-b py-2 pr-2 pl-4',
                        immersive && !showHeader && 'pointer-events-none opacity-0'
                    )}
                >
                    {/* Over the picture: keep clear of the scorebug in the middle. */}
                    <div className="min-w-0 flex-1">
                        <div
                            className={cn(
                                'truncate font-medium',
                                immersive
                                    ? 'max-w-[calc(50%-5rem)] text-[13.5px] text-white drop-shadow'
                                    : 'text-fg text-[14px]'
                            )}
                        >
                            {title ?? <span className="bg-ink-3 inline-block h-3.5 w-40 rounded" />}
                        </div>
                        {sub && !immersive && (
                            <div
                                className={cn(
                                    'truncate text-[12px]',
                                    immersive ? 'text-white/65' : 'text-fg-3'
                                )}
                            >
                                {sub}
                            </div>
                        )}
                    </div>
                    {phone === 1 && w <= h && (
                        <button
                            type="button"
                            onClick={toggleRotate}
                            aria-label={wantRotate ? 'Upright view' : 'Landscape view'}
                            title={wantRotate ? 'Upright view' : 'Landscape view'}
                            className={cn(
                                'flex shrink-0 items-center justify-center rounded-[6px] transition-colors',
                                immersive
                                    ? 'h-10 w-10 text-white/85 hover:bg-white/10'
                                    : 'text-fg-2 hover:bg-ink-3 hover:text-fg h-8 w-8'
                            )}
                        >
                            <Smartphone
                                className={cn(
                                    'h-4.5 w-4.5 transition-transform',
                                    !wantRotate && 'rotate-90'
                                )}
                            />
                        </button>
                    )}
                    {fullHref && (
                        <a
                            href={fullHref}
                            onClick={(e) => {
                                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                                e.preventDefault();
                                // A full load, not a client navigation: that would be intercepted
                                // straight back into this modal. Replace, so Back returns to the
                                // page the modal was opened from.
                                openFull(fullHref);
                            }}
                            className={cn(
                                'flex shrink-0 items-center gap-1.5 rounded-[6px] border px-2.5 font-medium transition-colors',
                                immersive
                                    ? 'h-10 border-white/20 bg-black/30 text-[13px] text-white/90 hover:bg-white/10'
                                    : 'border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg h-8 text-[12.5px]'
                            )}
                        >
                            <Maximize2 className="h-3.5 w-3.5" />
                            <span className={immersive ? '' : 'hidden sm:inline'}>
                                View full replay
                            </span>
                            {!immersive && <span className="sm:hidden">Full replay</span>}
                        </a>
                    )}
                    <button
                        type="button"
                        onClick={close}
                        aria-label="Close (Esc)"
                        title="Close (Esc)"
                        className={cn(
                            'flex shrink-0 items-center justify-center rounded-[6px] transition-colors',
                            immersive
                                ? 'h-10 w-10 text-white hover:bg-white/10'
                                : 'text-fg-2 hover:bg-ink-3 hover:text-fg h-8 w-8'
                        )}
                    >
                        <X className="h-4.5 w-4.5" />
                    </button>
                </header>
                <div className="min-h-0 flex-1">
                    <WatchShellContext.Provider value={shell}>
                        {children}
                    </WatchShellContext.Provider>
                </div>
            </div>
        </div>
    );
}
