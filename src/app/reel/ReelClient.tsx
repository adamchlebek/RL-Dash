'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
    ArrowLeft,
    ArrowUpRight,
    ChevronLeft,
    ChevronRight,
    Clapperboard,
    Play,
    Repeat
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtDate } from '@/lib/format';
import { BackButton } from '@/components/ui/BackButton';
import { LocalTime } from '@/components/ui/local-time';
import { ViewerLoading, WatchClient } from '@/components/viewer/WatchClient';
import { WatchShellContext, type ShellLayout, type WatchShell } from '@/components/viewer/shell';
import { warmReplay } from '@/components/viewer/loadReplay';
import { fetchViewerData, preloadViewerAssets, canInflate } from '@/components/viewer/prefetch';
import type { ReelControl } from '@/components/viewer/types';
import type { ViewerData } from '@/lib/watch';
import { loadReelGame } from './actions';
import type { ReelItem } from './queries';

const AUTOPLAY_PREF = 'rlv-reel-autoplay';
/** A phone (touch, short side no longer than a big phone's), as WatchModal decides it. */
const PHONE_MAX = 520;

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

function readAutoplay(): boolean {
    try {
        return window.localStorage.getItem(AUTOPLAY_PREF) !== 'off';
    } catch {
        return true;
    }
}

const whatLine = (it: ReelItem) =>
    [it.who, it.what?.toLowerCase()].filter(Boolean).join(' · ') || 'Clip';

/**
 * The highlight reel player: one viewer at a time, keyed by game, so clips of the
 * same game play on without a reload and the next game's data is fetched (and
 * its replay built) while the current clip plays.
 */
export function ReelClient({
    title,
    items,
    skipped,
    first
}: {
    title: string;
    items: ReelItem[];
    /** Clips in the link that couldn't be played (no such game, no replay, bad entry). */
    skipped: number;
    /** The first clip's game, read with the page. */
    first: ViewerData | null;
}): React.ReactElement {
    const [index, setIndex] = useState(0);
    const [autoplay, setAutoplayState] = useState<boolean | null>(null);
    const auto = autoplay ?? true;
    /** Viewer props by game id; null when the game couldn't be read. */
    const [games, setGames] = useState<Record<string, ViewerData | null>>(() =>
        first ? { [first.gameId]: first } : {}
    );
    /** Games whose replay wouldn't load in the viewer. */
    const [broken, setBroken] = useState<Set<string>>(() => new Set());
    const [notice, setNotice] = useState<string | null>(
        skipped > 0
            ? `${skipped} ${skipped === 1 ? 'clip' : 'clips'} in this link couldn't be found and ${skipped === 1 ? 'was' : 'were'} skipped.`
            : null
    );
    const [ready, setReady] = useState(false);
    const [chrome, setChrome] = useState(true);
    const requested = useRef(new Set<string>(first ? [first.gameId] : []));
    const boxRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLOListElement>(null);

    const n = items.length;
    const cur = items[index];
    const data = cur ? games[cur.gameId] : undefined;

    // The autoplay preference only exists in the browser; read it after hydration.
    useEffect(() => setAutoplayState(readAutoplay()), []);
    const setAutoplay = useCallback((on: boolean) => {
        setAutoplayState(on);
        try {
            window.localStorage.setItem(AUTOPLAY_PREF, on ? 'on' : 'off');
        } catch {
            /* private mode */
        }
    }, []);

    /** Read a game's viewer props (once). */
    const need = useCallback((gameId: string) => {
        if (requested.current.has(gameId)) return;
        requested.current.add(gameId);
        loadReelGame(gameId)
            .catch(() => null)
            .then((d) => {
                if (d) preloadViewerAssets(d.players.map((p) => p.car));
                setGames((g) => ({ ...g, [gameId]: d }));
            });
    }, []);

    useEffect(() => {
        if (cur) need(cur.gameId);
    }, [cur, need]);

    const indexRef = useRef(index);
    const go = useCallback(
        (i: number) => {
            const k = Math.max(0, Math.min(n - 1, i));
            const was = indexRef.current;
            if (k === was) return;
            indexRef.current = k;
            // Another game: a new viewer mounts and reports when it's playing.
            if (items[was]?.gameId !== items[k]?.gameId) setReady(false);
            setIndex(k);
        },
        [n, items]
    );

    /** The next game after the current clip's run of clips from the same game. */
    const nextGame = useMemo(() => {
        if (!cur) return null;
        return items.slice(index + 1).find((it) => it.gameId !== cur.gameId)?.gameId ?? null;
    }, [items, index, cur]);

    // While this clip plays: the next game's props and bytes now, its replay built a moment later
    // (building runs on the main thread; give the clip's start a clear run first).
    useEffect(() => {
        if (!ready || !nextGame) return;
        need(nextGame);
        if (canInflate()) fetchViewerData(nextGame);
        const id = window.setTimeout(() => warmReplay(nextGame), 1500);
        return () => window.clearTimeout(id);
    }, [ready, nextGame, need]);

    /** Skip a clip that can't play: on to the next one (when autoplaying), with a note. */
    const skipBroken = useCallback(
        (what: string) => {
            setNotice(`Clip ${index + 1} ${what}, so it was skipped.`);
            if (auto && index < n - 1) go(index + 1);
        },
        [auto, go, index, n]
    );
    useEffect(() => {
        if (data !== null) return;
        const id = window.setTimeout(() => skipBroken("couldn't be loaded"), 1200);
        return () => window.clearTimeout(id);
    }, [data, skipBroken]);
    const curBroken = cur ? broken.has(cur.gameId) : false;
    useEffect(() => {
        if (!curBroken) return;
        const id = window.setTimeout(() => skipBroken("replay couldn't be played"), 1800);
        return () => window.clearTimeout(id);
    }, [curBroken, skipBroken]);

    // N / P before the viewer is up (it handles them itself once it's playing).
    useEffect(() => {
        if (ready) return;
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
                return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const key = e.key.toLowerCase();
            if (key !== 'n' && key !== 'p') return;
            e.preventDefault();
            go(index + (key === 'n' ? 1 : -1));
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [ready, go, index]);

    // Keep the playing clip in view in the list (without scrolling the page).
    useEffect(() => {
        const list = listRef.current;
        const row = list?.querySelector<HTMLElement>(`[data-clip="${index}"]`);
        if (!list || !row) return;
        const top = row.offsetTop - list.offsetTop;
        if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight)
            list.scrollTo({ top: top - 8, behavior: 'smooth' });
    }, [index]);

    // Phone held sideways: the picture fills the screen, like the watch modal.
    const vp = useSyncExternalStore(subscribeViewport, readViewport, () => '0,0,0');
    const [w, h, phone] = vp.split(',').map(Number) as [number, number, number];
    const layout: ShellLayout = phone && w > h ? 'landscape' : 'sheet';
    const immersive = layout !== 'sheet';

    const shell = useMemo<WatchShell>(
        () => ({
            layout,
            close: () => {
                if (window.history.length > 1) window.history.back();
                else window.location.assign('/');
            },
            fullHref: cur?.href ?? null,
            setChrome,
            fullscreenTarget: () => boxRef.current
        }),
        [layout, cur?.href]
    );

    const reel = useMemo<ReelControl | null>(
        () =>
            cur
                ? {
                      index,
                      count: n,
                      clip: cur.clip,
                      t: cur.t,
                      player: cur.player,
                      kicker: `Clip ${index + 1} of ${n}`,
                      line: [whatLine(cur), fmtDate(cur.playedAt)].join(' · '),
                      team: cur.team,
                      titles: items.map(
                          (it, i) => `${i + 1}. ${whatLine(it)} · ${fmtDate(it.playedAt)}`
                      ),
                      autoplay: auto,
                      go,
                      onReady: () => setReady(true),
                      onError: () => setBroken((s) => new Set(s).add(cur.gameId))
                  }
                : null,
        [cur, index, n, items, auto, go]
    );

    if (!n) return <EmptyReel title={title} skipped={skipped} />;

    const viewer = (
        <WatchShellContext.Provider value={shell}>
            {data && reel ? (
                <WatchClient
                    key={cur!.gameId}
                    {...data}
                    initial={{ t: cur!.t, clip: cur!.clip, player: cur!.player ?? undefined }}
                    variant="modal"
                    reel={reel}
                />
            ) : data === null ? (
                <div className="bg-ink-0 text-fg-2 flex h-full items-center justify-center p-6 text-center text-[13px]">
                    This clip&apos;s game couldn&apos;t be loaded.
                </div>
            ) : (
                <ViewerLoading label={`Clip ${index + 1} of ${n} · ${whatLine(cur!)}`} />
            )}
        </WatchShellContext.Provider>
    );

    const counter = (
        <span className="text-fg-2 text-[12.5px] whitespace-nowrap">
            Clip <span className="num font-mono">{index + 1}</span>
            <span className="text-fg-4">
                {' '}
                of <span className="num font-mono">{n}</span>
            </span>
        </span>
    );

    const autoplayButton = (dark: boolean) => (
        <button
            type="button"
            onClick={() => setAutoplay(!auto)}
            aria-pressed={auto}
            title={auto ? 'Autoplay on: clips play back to back' : 'Autoplay off: the clip loops'}
            className={cn(
                'flex shrink-0 items-center gap-1.5 rounded-[6px] border px-2.5 font-medium transition-colors',
                dark
                    ? 'h-10 border-white/20 bg-black/30 text-[13px] text-white/90 hover:bg-white/10'
                    : 'border-line-2 hover:bg-ink-3 h-8 text-[12.5px]',
                !dark && (auto ? 'text-fg' : 'text-fg-3')
            )}
        >
            {auto ? <Play className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
            Autoplay {auto ? 'on' : 'off'}
        </button>
    );

    if (immersive)
        return (
            <div
                ref={boxRef}
                className="fixed inset-0 z-[60] bg-black pr-[var(--sa-r)] pl-[var(--sa-l)]"
                style={
                    {
                        '--sa-t': 'env(safe-area-inset-top, 0px)',
                        '--sa-r': 'env(safe-area-inset-right, 0px)',
                        '--sa-b': 'env(safe-area-inset-bottom, 0px)',
                        '--sa-l': 'env(safe-area-inset-left, 0px)'
                    } as React.CSSProperties
                }
            >
                <header
                    className={cn(
                        'absolute inset-x-0 top-0 z-30 flex items-center gap-3 bg-gradient-to-b from-black/80 via-black/45 to-transparent pt-[max(var(--sa-t),6px)] pr-[calc(var(--sa-r)+8px)] pb-6 pl-[calc(var(--sa-l)+14px)] transition-opacity duration-300',
                        !chrome && 'pointer-events-none opacity-0'
                    )}
                >
                    <button
                        type="button"
                        onClick={shell.close}
                        aria-label="Back"
                        title="Back"
                        className="-ml-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] text-white hover:bg-white/10"
                    >
                        <ArrowLeft className="h-4.5 w-4.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                        <div className="max-w-[calc(50%-7rem)] truncate text-[13.5px] font-medium text-white drop-shadow">
                            {title}
                        </div>
                        <div className="num text-[11.5px] text-white/65">
                            Clip {index + 1} of {n}
                        </div>
                    </div>
                    {autoplayButton(true)}
                    <a
                        href={cur!.href}
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-[6px] border border-white/20 bg-black/30 px-2.5 text-[13px] font-medium text-white/90 hover:bg-white/10"
                    >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        Full game
                    </a>
                </header>
                <div className="h-full">{viewer}</div>
            </div>
        );

    return (
        <div className="flex flex-col gap-5">
            <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
                <BackButton fallback="/" />
                <span className="bg-line-2 h-4 w-px" />
                <h1 className="text-fg flex min-w-0 items-center gap-2 text-[15px] font-medium">
                    <Clapperboard className="text-signal h-4 w-4 shrink-0" />
                    <span className="truncate">{title}</span>
                </h1>
                <div className="ml-auto flex items-center gap-2">
                    {counter}
                    <IconButton
                        label="Previous clip (p)"
                        onClick={() => go(index - 1)}
                        disabled={index === 0}
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </IconButton>
                    <IconButton
                        label="Next clip (n)"
                        onClick={() => go(index + 1)}
                        disabled={index >= n - 1}
                    >
                        <ChevronRight className="h-4 w-4" />
                    </IconButton>
                    {autoplayButton(false)}
                </div>
            </header>

            {notice && (
                <div className="border-line bg-ink-1 text-fg-2 flex items-center gap-3 rounded-[8px] border px-3 py-2 text-[12.5px]">
                    <span className="bg-fg-4 h-1.5 w-1.5 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1">{notice}</span>
                    <button
                        type="button"
                        onClick={() => setNotice(null)}
                        className="text-fg-3 hover:text-fg shrink-0 text-[12px]"
                    >
                        Dismiss
                    </button>
                </div>
            )}

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
                <div className="@container min-w-0">
                    <div
                        ref={boxRef}
                        className="panel h-[calc(56.25cqw+7.5rem)] max-h-[calc(100dvh-10rem)] min-h-[300px] overflow-hidden"
                    >
                        {viewer}
                    </div>
                </div>

                <aside className="panel flex min-w-0 flex-col overflow-hidden xl:max-h-[calc(100dvh-10rem)]">
                    <div className="border-line flex items-center gap-2 border-b px-4 py-3">
                        <span className="label">Clips</span>
                        <span className="num text-fg-4 ml-auto font-mono text-[11px]">{n}</span>
                    </div>
                    <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1.5">
                        {items.map((it, i) => (
                            <ClipRow
                                key={`${i}-${it.gameId}-${it.t}`}
                                i={i}
                                it={it}
                                active={i === index}
                                broken={games[it.gameId] === null || broken.has(it.gameId)}
                                onPick={() => go(i)}
                            />
                        ))}
                    </ol>
                </aside>
            </div>
        </div>
    );
}

function ClipRow({
    i,
    it,
    active,
    broken,
    onPick
}: {
    i: number;
    it: ReelItem;
    active: boolean;
    broken: boolean;
    onPick: () => void;
}): React.ReactElement {
    return (
        <li data-clip={i} className="relative">
            <button
                type="button"
                onClick={onPick}
                aria-current={active || undefined}
                className={cn(
                    'flex w-full items-start gap-3 rounded-[6px] py-2 pr-10 pl-2.5 text-left transition-colors',
                    active ? 'bg-ink-3' : 'hover:bg-ink-2',
                    broken && 'opacity-50'
                )}
            >
                <span
                    className={cn(
                        'num mt-px w-5 shrink-0 text-right font-mono text-[12px]',
                        active ? 'text-signal' : 'text-fg-4'
                    )}
                >
                    {i + 1}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                        <span
                            className={cn(
                                'h-2 w-[3px] shrink-0 rounded-full',
                                it.team === 1 ? 'bg-orange' : it.team === 0 ? 'bg-blue' : 'bg-fg-4'
                            )}
                        />
                        <span className="text-fg truncate text-[13px] font-medium">
                            {whatLine(it)}
                        </span>
                    </span>
                    <span className="text-fg-3 truncate text-[11.5px]">
                        <LocalTime date={it.playedAt} format="date" />
                        {' · '}
                        <span className="num font-mono">
                            <span className="text-blue">{it.blueScore}</span>–
                            <span className="text-orange">{it.orangeScore}</span>
                        </span>{' '}
                        {it.blue} v {it.orange}
                    </span>
                    {broken && (
                        <span className="text-fg-3 text-[11px]">Couldn&apos;t be loaded</span>
                    )}
                </span>
            </button>
            {/* A full page load: a client navigation would open the watch modal over the reel. */}
            <a
                href={it.href}
                title="Open the full game at this moment"
                aria-label={`Open clip ${i + 1}'s full game`}
                className="text-fg-3 hover:bg-ink-3 hover:text-fg absolute top-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-[5px] transition-colors"
            >
                <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
        </li>
    );
}

function IconButton({
    label,
    onClick,
    disabled,
    children
}: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
            className="border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg flex h-8 w-8 items-center justify-center rounded-[6px] border transition-colors disabled:opacity-35 disabled:hover:bg-transparent"
        >
            {children}
        </button>
    );
}

function EmptyReel({ title, skipped }: { title: string; skipped: number }): React.ReactElement {
    return (
        <div className="flex flex-col gap-5">
            <header className="flex items-center gap-5">
                <BackButton fallback="/" />
                <span className="bg-line-2 h-4 w-px" />
                <h1 className="text-fg truncate text-[15px] font-medium">{title}</h1>
            </header>
            <div className="panel flex flex-col items-center gap-3 px-6 py-16 text-center">
                <Clapperboard className="text-fg-4 h-6 w-6" />
                <div className="text-fg text-[15px] font-medium">Nothing to play here</div>
                <p className="text-fg-3 max-w-sm text-[13px]">
                    {skipped > 0
                        ? `None of the ${skipped === 1 ? 'clip' : `${skipped} clips`} in this link could be found. The games may have been deleted, or their replays aren't stored.`
                        : 'This reel link has no clips in it.'}
                </p>
                <Link
                    href="/games"
                    className="border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg mt-2 flex h-9 items-center rounded-[8px] border px-3.5 text-[13px] font-medium transition-colors"
                >
                    Browse games
                </Link>
            </div>
        </div>
    );
}
