'use client';

import { useRef, useState } from 'react';
import {
    Check,
    ChevronLeft,
    ChevronRight,
    Link2,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    RotateCcw,
    SkipBack,
    SkipForward
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtClock } from '@/lib/format';
import { TYPE_LABEL } from './labels';
import type { Moment } from './types';

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

export { TYPE_LABEL };

export type Marker = { m: Moment; at: number };

/** A montage's clips, shown as one segment each in place of the scrubber. */
export type MontageBar = {
    index: number;
    count: number;
    ended: boolean;
    /** "Demo": for "Demo 2/4". */
    label: string;
    /** Tooltip per segment. */
    titles: string[];
    onPick: (i: number) => void;
    onPrev: () => void;
    onNext: () => void;
    onReplayAll: () => void;
};

export function Controls({
    disabled,
    playing,
    time,
    duration,
    speed,
    markers,
    focus,
    clip,
    fullscreen,
    copied,
    onMarker,
    onToggle,
    onSeek,
    onSpeed,
    onFullscreen,
    onPrevGoal,
    onNextGoal,
    onShare,
    range = null,
    onRestart,
    montage = null,
    overlay = false,
    rotated = false,
    hidden = false,
    onActivity,
    extra
}: {
    disabled: boolean;
    playing: boolean;
    time: number;
    duration: number;
    speed: number;
    markers: Marker[];
    focus: number | null;
    clip: [number, number] | null;
    fullscreen: boolean;
    copied: boolean;
    onMarker: (m: Moment) => void;
    onToggle: () => void;
    onSeek: (t: number) => void;
    onSpeed: (s: number) => void;
    onFullscreen: () => void;
    onPrevGoal: () => void;
    onNextGoal: () => void;
    onShare: () => void;
    /**
     * Trim the timeline to [start, end] (replay seconds): the modal's clip. The
     * scrubber, markers and clock then cover just that window.
     */
    range?: [number, number] | null;
    /** Back to the start of the trimmed window (shown with `range`). */
    onRestart?: () => void;
    /** Montage: clip segments instead of the scrubber, and clip-to-clip buttons. */
    montage?: MontageBar | null;
    /** Float over the picture (phone landscape): bigger targets, no panel. */
    overlay?: boolean;
    /** The player is turned 90° (phone held upright): the bar runs down the screen. */
    rotated?: boolean;
    /** Faded out (phone landscape, while playing). */
    hidden?: boolean;
    /** Any touch on the controls, to keep them shown. */
    onActivity?: () => void;
    /** More buttons before fullscreen. */
    extra?: React.ReactNode;
}): React.ReactElement {
    const barRef = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState<number | null>(null);
    const [tip, setTip] = useState<Marker | null>(null);
    const lo = range ? range[0] : 0;
    const span = range ? range[1] - range[0] : duration;
    const pct = (t: number) =>
        `${span > 0 ? Math.max(0, Math.min(100, ((t - lo) / span) * 100)) : 0}%`;

    const timeAt = (e: { clientX: number; clientY: number }, el = barRef.current!) =>
        lo + fractionAt(el, e, rotated) * span;
    const shown = range ? markers.filter((mk) => mk.at >= lo && mk.at <= lo + span) : markers;
    const btn = overlay ? 'h-11 w-11' : 'h-8 w-8';
    const canFullscreen = typeof document === 'undefined' || document.fullscreenEnabled !== false;

    return (
        <div
            className={cn(
                'flex flex-col',
                overlay
                    ? 'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/55 to-transparent pt-6 pr-[var(--sa-r,0px)] pb-[var(--sa-b,0px)] pl-[var(--sa-l,0px)] text-white transition-[opacity,transform] duration-300 [--fg-2:rgba(255,255,255,0.88)] [--fg-3:rgba(255,255,255,0.7)] [--fg-4:rgba(255,255,255,0.55)] [--ink-3:rgba(255,255,255,0.14)] [--ink-4:rgba(255,255,255,0.28)]'
                    : 'border-line bg-ink-1 border-t',
                overlay && hidden && 'pointer-events-none translate-y-2 opacity-0',
                disabled && 'pointer-events-none opacity-40'
            )}
            onPointerDownCapture={onActivity}
        >
            {montage ? (
                <MontageSegments
                    m={montage}
                    progress={span > 0 ? Math.max(0, Math.min(1, (time - lo) / span)) : 0}
                    rotated={rotated}
                    onScrub={(f) => onSeek(lo + f * span)}
                />
            ) : (
                /* Scrubber: full width so it's easy to hit on a phone. */
                <div
                    ref={barRef}
                    className="group relative mx-3 h-8 cursor-pointer touch-none"
                    onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        onSeek(timeAt(e));
                    }}
                    onPointerMove={(e) => {
                        setHover(timeAt(e));
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(timeAt(e));
                    }}
                    onPointerLeave={() => {
                        setHover(null);
                        setTip(null);
                    }}
                >
                    <div className="bg-ink-4 absolute inset-x-0 top-1/2 h-[4px] -translate-y-1/2 overflow-hidden rounded-full transition-[height] group-hover:h-[6px]">
                        {hover != null && (
                            <div
                                className="bg-fg-4/40 absolute inset-y-0 left-0"
                                style={{ width: pct(hover) }}
                            />
                        )}
                        <div
                            className="bg-fg-2 absolute inset-y-0 left-0"
                            style={{ width: pct(time) }}
                        />
                    </div>
                    {clip && !range && (
                        <div
                            className="border-signal/60 bg-signal/20 pointer-events-none absolute top-1/2 h-[12px] -translate-y-1/2 rounded-[2px] border"
                            style={{
                                left: pct(clip[0]),
                                width: `calc(${pct(clip[1])} - ${pct(clip[0])})`
                            }}
                        />
                    )}
                    {shown.map((mk) => {
                        const { m, at } = mk;
                        const color = m.team === 1 ? 'bg-orange' : 'bg-blue';
                        return (
                            <button
                                key={m.id}
                                aria-label={`${TYPE_LABEL[m.type].one} by ${m.actor} at ${fmtClock(at)}`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onPointerEnter={() => setTip(mk)}
                                onPointerLeave={() => setTip(null)}
                                onClick={() => onMarker(m)}
                                className="absolute top-1/2 z-[1] flex h-6 w-3 -translate-x-1/2 -translate-y-1/2 items-center justify-center hover:z-10 [&>span]:hover:scale-150"
                                style={{ left: pct(at) }}
                            >
                                {m.type === 'goal' ? (
                                    <span
                                        className={cn(
                                            'ring-ink-0 h-[18px] w-[4px] rounded-full ring-1 transition-transform',
                                            color
                                        )}
                                    />
                                ) : m.type === 'demo' ? (
                                    <span className="bg-loss ring-ink-0 h-[6px] w-[6px] rotate-45 ring-1 transition-transform" />
                                ) : m.type === 'save' ? (
                                    <span
                                        className={cn(
                                            'bg-ink-1 h-[8px] w-[8px] rounded-full border-2 transition-transform',
                                            m.team === 1 ? 'border-orange' : 'border-blue'
                                        )}
                                    />
                                ) : m.type === 'shot' ? (
                                    <span
                                        className={cn(
                                            'h-[5px] w-[5px] rounded-full opacity-80 transition-transform',
                                            color
                                        )}
                                    />
                                ) : (
                                    <span className="bg-signal ring-ink-0 h-[5px] w-[5px] rounded-full ring-1 transition-transform" />
                                )}
                            </button>
                        );
                    })}
                    {focus != null && (
                        <span
                            className="border-t-signal pointer-events-none absolute top-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent"
                            style={{ left: pct(focus) }}
                        />
                    )}
                    <span
                        className="bg-fg ring-ink-0 pointer-events-none absolute top-1/2 z-[2] h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow ring-2"
                        style={{ left: pct(time) }}
                    />
                    {(tip || hover != null) && (
                        <span
                            className="num bg-ink-3 text-fg-2 pointer-events-none absolute -top-6 z-20 -translate-x-1/2 rounded-[3px] px-1.5 py-px font-mono text-[10px] whitespace-nowrap shadow"
                            style={{ left: pct(tip ? tip.at : hover!) }}
                        >
                            {tip
                                ? `${TYPE_LABEL[tip.m.type].one} · ${tip.m.actor} · ${fmtClock(tip.at)}`
                                : fmtClock(hover!)}
                        </span>
                    )}
                </div>
            )}

            <div className={cn('flex items-center gap-1 px-2', overlay ? 'pb-1.5' : 'pb-2')}>
                {montage ? (
                    <IconBtn label="Previous clip (p)" onClick={montage.onPrev} className={btn}>
                        <ChevronLeft className="h-5 w-5" />
                    </IconBtn>
                ) : (
                    !range && (
                        <IconBtn label="Previous goal (p)" onClick={onPrevGoal} className={btn}>
                            <SkipBack className="h-3.5 w-3.5" fill="currentColor" />
                        </IconBtn>
                    )
                )}
                <button
                    onClick={onToggle}
                    aria-label={playing ? 'Pause (space)' : 'Play (space)'}
                    title={playing ? 'Pause (space)' : 'Play (space)'}
                    className={cn(
                        'text-fg hover:bg-ink-3 flex shrink-0 items-center justify-center rounded-[4px]',
                        btn,
                        overlay && 'hover:bg-white/10'
                    )}
                >
                    {playing ? (
                        <Pause className={overlay ? 'h-5 w-5' : 'h-4 w-4'} fill="currentColor" />
                    ) : (
                        <Play className={overlay ? 'h-5 w-5' : 'h-4 w-4'} fill="currentColor" />
                    )}
                </button>
                {montage ? (
                    <>
                        <IconBtn label="Next clip (n)" onClick={montage.onNext} className={btn}>
                            <ChevronRight className="h-5 w-5" />
                        </IconBtn>
                        <IconBtn
                            label="Replay the montage (r)"
                            onClick={montage.onReplayAll}
                            className={btn}
                        >
                            <RotateCcw className="h-3.5 w-3.5" />
                        </IconBtn>
                    </>
                ) : range ? (
                    onRestart && (
                        <IconBtn label="Replay the clip (r)" onClick={onRestart} className={btn}>
                            <RotateCcw className="h-3.5 w-3.5" />
                        </IconBtn>
                    )
                ) : (
                    <IconBtn label="Next goal (n)" onClick={onNextGoal} className={btn}>
                        <SkipForward className="h-3.5 w-3.5" fill="currentColor" />
                    </IconBtn>
                )}

                {montage ? (
                    <span className="num text-fg-2 ml-1 shrink-0 font-mono text-[12px]">
                        {montage.label} {montage.ended ? montage.count : montage.index + 1}
                        <span className="text-fg-4">/{montage.count}</span>
                    </span>
                ) : (
                    <span className="num text-fg-2 ml-1 shrink-0 font-mono text-[12px]">
                        {fmtClock(Math.max(0, time - lo))}{' '}
                        <span className="text-fg-4">/ {fmtClock(span)}</span>
                    </span>
                )}

                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <div className={cn('hidden items-center gap-0.5', !overlay && 'sm:flex')}>
                        {SPEEDS.map((s) => (
                            <button
                                key={s}
                                onClick={() => onSpeed(s)}
                                className={cn(
                                    'num rounded-[3px] px-1.5 py-1 font-mono text-[11px] transition-colors',
                                    speed === s ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                                )}
                            >
                                {s}×
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={() =>
                            onSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)
                        }
                        className={cn(
                            'num bg-ink-3 text-fg rounded-[3px] font-mono',
                            overlay
                                ? 'bg-white/15 px-2.5 py-1.5 text-[12px]'
                                : 'px-2 py-1 text-[11px] sm:hidden'
                        )}
                        aria-label="Playback speed"
                    >
                        {speed}×
                    </button>
                    {extra}
                    <IconBtn
                        label={copied ? 'Link copied' : 'Copy link to this moment'}
                        onClick={onShare}
                        className={cn(btn, overlay && 'hidden min-[700px]:flex')}
                    >
                        {copied ? (
                            <Check className="text-signal h-4 w-4" />
                        ) : (
                            <Link2 className="h-4 w-4" />
                        )}
                    </IconBtn>
                    {canFullscreen && (
                        <IconBtn
                            label={fullscreen ? 'Exit fullscreen (f)' : 'Fullscreen (f)'}
                            onClick={onFullscreen}
                            className={btn}
                        >
                            {fullscreen ? (
                                <Minimize2 className="h-4 w-4" />
                            ) : (
                                <Maximize2 className="h-4 w-4" />
                            )}
                        </IconBtn>
                    )}
                </div>
            </div>
        </div>
    );
}

/** 0–1 along a horizontal bar; down the screen when the player is turned 90° clockwise. */
function fractionAt(
    el: HTMLElement,
    e: { clientX: number; clientY: number },
    rotated: boolean
): number {
    const r = el.getBoundingClientRect();
    const f = rotated ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.max(0, Math.min(1, f));
}

/** One segment per clip: done, playing (filled as far as it's got), to come. Tap one to go to it. */
function MontageSegments({
    m,
    progress,
    rotated,
    onScrub
}: {
    m: MontageBar;
    progress: number;
    rotated: boolean;
    onScrub: (fraction: number) => void;
}): React.ReactElement {
    return (
        <div className="mx-3 flex h-8 items-center gap-1" role="group" aria-label="Montage clips">
            {Array.from({ length: m.count }, (_, i) => {
                const fill = m.ended || i < m.index ? 1 : i === m.index ? progress : 0;
                const active = i === m.index && !m.ended;
                return (
                    <button
                        key={i}
                        type="button"
                        title={m.titles[i]}
                        aria-label={m.titles[i]}
                        aria-current={active || undefined}
                        className="group relative flex h-full min-w-0 flex-1 cursor-pointer touch-none items-center"
                        onPointerDown={(e) => {
                            if (!active) return;
                            // The playing clip scrubs; the others are a tap to jump.
                            e.currentTarget.setPointerCapture(e.pointerId);
                            onScrub(fractionAt(e.currentTarget, e, rotated));
                        }}
                        onPointerMove={(e) => {
                            if (active && e.currentTarget.hasPointerCapture(e.pointerId))
                                onScrub(fractionAt(e.currentTarget, e, rotated));
                        }}
                        onClick={() => !active && m.onPick(i)}
                    >
                        <span
                            className={cn(
                                'bg-ink-4 relative h-[4px] w-full overflow-hidden rounded-full transition-[height] group-hover:h-[6px]',
                                active && 'h-[6px]'
                            )}
                        >
                            <span
                                className={cn(
                                    'absolute inset-y-0 left-0',
                                    active ? 'bg-signal' : 'bg-fg-2'
                                )}
                                style={{ width: `${fill * 100}%` }}
                            />
                        </span>
                    </button>
                );
            })}
        </div>
    );
}

function IconBtn({
    label,
    onClick,
    children,
    className = 'h-8 w-8'
}: {
    label: string;
    onClick: () => void;
    children: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <button
            onClick={onClick}
            title={label}
            aria-label={label}
            className={cn(
                'text-fg-2 hover:bg-ink-3 hover:text-fg flex shrink-0 items-center justify-center rounded-[4px] transition-colors',
                className
            )}
        >
            {children}
        </button>
    );
}
