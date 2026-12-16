'use client';

import { useRef, useState } from 'react';
import {
    Check,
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
    onRestart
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
}): React.ReactElement {
    const barRef = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState<number | null>(null);
    const [tip, setTip] = useState<Marker | null>(null);
    const lo = range ? range[0] : 0;
    const span = range ? range[1] - range[0] : duration;
    const pct = (t: number) =>
        `${span > 0 ? Math.max(0, Math.min(100, ((t - lo) / span) * 100)) : 0}%`;

    const timeAt = (clientX: number) => {
        const r = barRef.current!.getBoundingClientRect();
        return lo + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * span;
    };
    const shown = range ? markers.filter((mk) => mk.at >= lo && mk.at <= lo + span) : markers;

    return (
        <div
            className={cn(
                'border-line bg-ink-1 flex flex-col border-t',
                disabled && 'pointer-events-none opacity-40'
            )}
        >
            {/* Scrubber: full width so it's easy to hit on a phone. */}
            <div
                ref={barRef}
                className="group relative mx-3 h-8 cursor-pointer touch-none"
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSeek(timeAt(e.clientX));
                }}
                onPointerMove={(e) => {
                    setHover(timeAt(e.clientX));
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(timeAt(e.clientX));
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

            <div className="flex items-center gap-1 px-2 pb-2">
                {!range && (
                    <IconBtn label="Previous goal (p)" onClick={onPrevGoal}>
                        <SkipBack className="h-3.5 w-3.5" fill="currentColor" />
                    </IconBtn>
                )}
                <button
                    onClick={onToggle}
                    aria-label={playing ? 'Pause (space)' : 'Play (space)'}
                    title={playing ? 'Pause (space)' : 'Play (space)'}
                    className="text-fg hover:bg-ink-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px]"
                >
                    {playing ? (
                        <Pause className="h-4 w-4" fill="currentColor" />
                    ) : (
                        <Play className="h-4 w-4" fill="currentColor" />
                    )}
                </button>
                {range ? (
                    onRestart && (
                        <IconBtn label="Replay the clip (r)" onClick={onRestart}>
                            <RotateCcw className="h-3.5 w-3.5" />
                        </IconBtn>
                    )
                ) : (
                    <IconBtn label="Next goal (n)" onClick={onNextGoal}>
                        <SkipForward className="h-3.5 w-3.5" fill="currentColor" />
                    </IconBtn>
                )}

                <span className="num text-fg-2 ml-1 shrink-0 font-mono text-[12px]">
                    {fmtClock(Math.max(0, time - lo))}{' '}
                    <span className="text-fg-4">/ {fmtClock(span)}</span>
                </span>

                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    <div className="hidden items-center gap-0.5 sm:flex">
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
                        className="num bg-ink-3 text-fg rounded-[3px] px-2 py-1 font-mono text-[11px] sm:hidden"
                        aria-label="Playback speed"
                    >
                        {speed}×
                    </button>
                    <IconBtn
                        label={copied ? 'Link copied' : 'Copy link to this moment'}
                        onClick={onShare}
                    >
                        {copied ? (
                            <Check className="text-signal h-4 w-4" />
                        ) : (
                            <Link2 className="h-4 w-4" />
                        )}
                    </IconBtn>
                    <IconBtn
                        label={fullscreen ? 'Exit fullscreen (f)' : 'Fullscreen (f)'}
                        onClick={onFullscreen}
                    >
                        {fullscreen ? (
                            <Minimize2 className="h-4 w-4" />
                        ) : (
                            <Maximize2 className="h-4 w-4" />
                        )}
                    </IconBtn>
                </div>
            </div>
        </div>
    );
}

function IconBtn({
    label,
    onClick,
    children
}: {
    label: string;
    onClick: () => void;
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <button
            onClick={onClick}
            title={label}
            aria-label={label}
            className="text-fg-2 hover:bg-ink-3 hover:text-fg flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] transition-colors"
        >
            {children}
        </button>
    );
}
