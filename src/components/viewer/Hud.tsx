'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { cn } from '@/lib/utils';
import { mph } from '@/lib/format';
import type { LiveFrame, LiveStore } from './live';
import type { Moment } from './types';

/**
 * The in-game overlay, sized in `em` off the stage width so it scales from a
 * phone to fullscreen: scorebug and clock up top with the ball's speed and
 * last touch, team boost boards in the corners, nameplates over the cars,
 * the followed player's boost dial, kickoff countdown and goal banner.
 *
 * Fast-changing numbers are written straight to the DOM from the live store;
 * React only re-renders on slow changes (score, clock, who touched it last).
 */

export type HudTrack = {
    id: string;
    name: string;
    team: number;
    paint: number | null;
    car: string | null;
};

export const TEAM_HEX = ['#2b7bff', '#ff8a1f'] as const;
const TEAM_SOFT = ['rgba(28,92,214,0.88)', 'rgba(214,104,18,0.88)'] as const;
const SUPERSONIC = 2200;
const MAX_BALL = 6000;

const fmtMph = (uu: number) => Math.round(mph(uu));

function useLive<T>(
    store: LiveStore,
    hz: number,
    pick: (f: LiveFrame) => T,
    eq: (a: T, b: T) => boolean = Object.is
): T | null {
    const [v, setV] = useState<T | null>(() => (store.frame ? pick(store.frame) : null));
    const pickRef = useRef(pick);
    pickRef.current = pick;
    const eqRef = useRef(eq);
    eqRef.current = eq;
    useEffect(() => {
        let last = 0;
        let cur: T | null = null;
        return store.subscribe((f) => {
            const now = performance.now();
            if (now - last < 1000 / hz) return;
            last = now;
            const next = pickRef.current(f);
            if (cur === null || !eqRef.current(cur, next)) {
                cur = next;
                setV(next);
            }
        });
    }, [store, hz]);
    return v;
}

export type HudProps = {
    store: LiveStore;
    tracks: HudTrack[];
    score: [number, number];
    clock: { text: string; overtime: boolean };
    /** Track id the camera follows (player/ball/car cams), else null. */
    followed: string | null;
    showNameplates: boolean;
    lastTouch: (time: number) => { track: HudTrack; possession: [number, number] } | null;
    goal: { moment: Moment; key: number; explosion: string | null } | null;
    compact: boolean;
};

export function Hud(props: HudProps): React.ReactElement {
    const { store, tracks, score, clock, followed, showNameplates, goal, compact } = props;
    const blue = tracks.filter((t) => t.team === 0);
    const orange = tracks.filter((t) => t.team === 1);
    return (
        <div className="[container-type:size] pointer-events-none absolute inset-0 overflow-hidden font-sans text-white select-none">
            <div className="absolute inset-0" style={{ fontSize: 'clamp(9px, 1.35cqw, 17px)' }}>
                <HudStyles />
                {showNameplates && (
                    // Small stages (phones) get bigger plates so names stay readable.
                    <div
                        className="absolute inset-0"
                        style={compact ? { fontSize: '1.2em' } : undefined}
                    >
                        <Nameplates store={store} tracks={tracks} hide={followed} />
                    </div>
                )}
                <Scorebug
                    blue={blue}
                    orange={orange}
                    score={score}
                    clock={clock}
                    compact={compact}
                />
                <BallInfo store={store} lastTouch={props.lastTouch} compact={compact} />
                {!compact && (
                    <>
                        <TeamBoard store={store} tracks={blue} team={0} followed={followed} />
                        <TeamBoard store={store} tracks={orange} team={1} followed={followed} />
                    </>
                )}
                {followed && (
                    <BoostDial
                        store={store}
                        track={tracks.find((t) => t.id === followed) ?? null}
                        compact={compact}
                    />
                )}
                <Countdown store={store} />
                {goal && <GoalBanner key={goal.key} goal={goal} />}
            </div>
        </div>
    );
}

function HudStyles(): React.ReactElement {
    return (
        <style>{`
@keyframes rlv-goal-in { 0% { transform: scale(1.6) skewX(-8deg); opacity: 0; filter: blur(6px) } 18% { transform: scale(0.96) skewX(-8deg); opacity: 1; filter: blur(0) } 26% { transform: scale(1) skewX(-8deg) } 86% { opacity: 1; transform: scale(1) skewX(-8deg) } 100% { opacity: 0; transform: scale(1.04) skewX(-8deg) } }
@keyframes rlv-wipe { 0% { transform: scaleX(0) } 14% { transform: scaleX(1) } 88% { transform: scaleX(1); opacity: 1 } 100% { transform: scaleX(1); opacity: 0 } }
@keyframes rlv-rise { 0%, 16% { transform: translateY(0.6em); opacity: 0 } 28% { transform: translateY(0); opacity: 1 } 86% { opacity: 1 } 100% { opacity: 0 } }
@keyframes rlv-count { 0% { transform: scale(1.8); opacity: 0 } 20% { transform: scale(1); opacity: 1 } 80% { opacity: 1 } 100% { transform: scale(0.9); opacity: 0.0 } }
@keyframes rlv-flash { 0% { opacity: 0.9 } 100% { opacity: 0 } }
`}</style>
    );
}

function Scorebug({
    blue,
    orange,
    score,
    clock,
    compact
}: {
    blue: HudTrack[];
    orange: HudTrack[];
    score: [number, number];
    clock: { text: string; overtime: boolean };
    compact: boolean;
}): React.ReactElement {
    const names = (ts: HudTrack[]) => ts.map((t) => t.name).join(' · ');
    return (
        <div className="absolute top-[0.7em] left-1/2 flex -translate-x-1/2 flex-col items-center">
            <div className="flex items-stretch overflow-hidden rounded-[0.25em] shadow-[0_0.3em_1.2em_rgba(0,0,0,0.45)]">
                {!compact && (
                    <div
                        className="flex max-w-[16em] items-center justify-end truncate px-[0.8em] text-[0.8em] font-semibold tracking-wide uppercase"
                        style={{
                            background:
                                'linear-gradient(90deg, rgba(10,14,24,0.55), rgba(16,40,92,0.92))'
                        }}
                    >
                        <span className="truncate">{names(blue)}</span>
                    </div>
                )}
                <Score value={score[0]} team={0} />
                <div className="flex min-w-[4.6em] flex-col items-center justify-center bg-[rgba(8,10,16,0.92)] px-[0.7em] py-[0.15em]">
                    <span className="num text-[1.45em] leading-none font-bold tracking-tight tabular-nums">
                        {clock.text}
                    </span>
                    {clock.overtime && (
                        <span className="mt-[0.15em] text-[0.55em] font-bold tracking-[0.2em] text-[#ffd34d]">
                            OVERTIME
                        </span>
                    )}
                </div>
                <Score value={score[1]} team={1} />
                {!compact && (
                    <div
                        className="flex max-w-[16em] items-center truncate px-[0.8em] text-[0.8em] font-semibold tracking-wide uppercase"
                        style={{
                            background:
                                'linear-gradient(270deg, rgba(10,14,24,0.55), rgba(96,44,8,0.92))'
                        }}
                    >
                        <span className="truncate">{names(orange)}</span>
                    </div>
                )}
            </div>
        </div>
    );
}

function Score({ value, team }: { value: number; team: 0 | 1 }): React.ReactElement {
    const [flash, setFlash] = useState(0);
    const prev = useRef(value);
    useEffect(() => {
        if (value > prev.current) setFlash((f) => f + 1);
        prev.current = value;
    }, [value]);
    return (
        <div
            className="relative flex w-[2.4em] items-center justify-center"
            style={{ background: TEAM_HEX[team] }}
        >
            <span className="num text-[1.7em] leading-none font-black tabular-nums drop-shadow-[0_0.06em_0_rgba(0,0,0,0.35)]">
                {value}
            </span>
            {flash > 0 && (
                <span
                    key={flash}
                    className="absolute inset-0 bg-white"
                    style={{ animation: 'rlv-flash 0.9s ease-out forwards' }}
                />
            )}
        </div>
    );
}

function BallInfo({
    store,
    lastTouch,
    compact
}: {
    store: LiveStore;
    lastTouch: HudProps['lastTouch'];
    compact: boolean;
}): React.ReactElement {
    const numRef = useRef<HTMLSpanElement>(null);
    const barRef = useRef<HTMLSpanElement>(null);
    const touch = useLive(
        store,
        6,
        (f) => lastTouch(f.time),
        (a, b) => a?.track.id === b?.track.id && a?.possession[0] === b?.possession[0]
    );
    useEffect(() => {
        let smooth = 0;
        let shown = -1;
        return store.subscribe((f) => {
            // Ease the readout so it doesn't flicker frame to frame, but stay snappy on hits.
            smooth += (f.ball.speed - smooth) * (f.ball.speed > smooth ? 0.5 : 0.15);
            const v = fmtMph(smooth);
            if (v !== shown && numRef.current) {
                shown = v;
                numRef.current.textContent = String(v);
            }
            if (barRef.current)
                barRef.current.style.transform = `scaleX(${Math.min(1, smooth / MAX_BALL).toFixed(3)})`;
        });
    }, [store]);
    const team = touch?.track.team ?? null;
    const pos = touch?.possession;
    return (
        <div className="absolute top-[3.55em] left-1/2 flex -translate-x-1/2 flex-col items-center gap-[0.3em]">
            <div className="flex items-center gap-[0.6em] rounded-[0.25em] bg-[rgba(8,10,16,0.72)] px-[0.7em] py-[0.3em] backdrop-blur-[2px]">
                <span className="text-[0.58em] font-semibold tracking-[0.16em] text-white/60">
                    BALL
                </span>
                <span className="flex items-baseline gap-[0.25em]">
                    <span
                        ref={numRef}
                        className="num w-[1.9em] text-right text-[1.05em] font-bold tabular-nums"
                    >
                        0
                    </span>
                    <span className="text-[0.6em] font-semibold text-white/70">MPH</span>
                </span>
                <span className="relative h-[0.28em] w-[4.2em] overflow-hidden rounded-full bg-white/15">
                    <span
                        ref={barRef}
                        className="absolute inset-0 origin-left rounded-full transition-colors duration-300"
                        style={{
                            transform: 'scaleX(0)',
                            background:
                                team == null
                                    ? '#fff'
                                    : `linear-gradient(90deg, ${TEAM_HEX[team]}, ${team === 0 ? '#9cc4ff' : '#ffd09a'})`
                        }}
                    />
                </span>
                {touch && (
                    <span className="flex items-center gap-[0.35em] border-l border-white/15 pl-[0.6em] text-[0.7em] whitespace-nowrap">
                        {!compact && <span className="text-white/55">Last touch</span>}
                        <span
                            className="max-w-[9em] truncate font-semibold"
                            style={{ color: team === 1 ? '#ffb46b' : '#8ab8ff' }}
                        >
                            {touch.track.name}
                        </span>
                    </span>
                )}
            </div>
            {!compact && pos && pos[0] + pos[1] > 0 && (
                <div className="flex items-center gap-[0.4em] text-[0.55em] font-semibold tracking-[0.12em] text-white/60">
                    <span className="num tabular-nums">
                        {Math.round((pos[0] / (pos[0] + pos[1])) * 100)}%
                    </span>
                    <span className="flex h-[0.45em] w-[10em] overflow-hidden rounded-full bg-black/40">
                        <span
                            className="h-full transition-[width] duration-700"
                            style={{
                                width: `${(pos[0] / (pos[0] + pos[1])) * 100}%`,
                                background: TEAM_HEX[0]
                            }}
                        />
                        <span className="h-full flex-1" style={{ background: TEAM_HEX[1] }} />
                    </span>
                    <span className="num tabular-nums">
                        {Math.round((pos[1] / (pos[0] + pos[1])) * 100)}%
                    </span>
                    <span className="hidden @[520px]:inline">POSSESSION · 30S</span>
                </div>
            )}
        </div>
    );
}

function TeamBoard({
    store,
    tracks,
    team,
    followed
}: {
    store: LiveStore;
    tracks: HudTrack[];
    team: 0 | 1;
    followed: string | null;
}): React.ReactElement {
    const rows = useRef(
        new Map<
            string,
            { bar: HTMLSpanElement | null; num: HTMLSpanElement | null; last: number }
        >()
    );
    useEffect(() => {
        return store.subscribe((f) => {
            for (const c of f.cars) {
                const r = rows.current.get(c.id);
                if (!r) continue;
                const b = Math.round(c.boost);
                if (b === r.last) continue;
                r.last = b;
                if (r.bar) r.bar.style.transform = `scaleX(${(b / 100).toFixed(3)})`;
                if (r.num) r.num.textContent = String(b);
            }
        });
    }, [store]);
    return (
        <div
            className={cn(
                'absolute top-[0.7em] flex w-[12.5em] flex-col gap-[0.25em]',
                team === 0 ? 'left-[0.7em]' : 'right-[0.7em]'
            )}
        >
            {tracks.map((t) => (
                <div
                    key={t.id}
                    className={cn(
                        'relative flex flex-col gap-[0.25em] overflow-hidden rounded-[0.2em] bg-[rgba(8,10,16,0.72)] px-[0.6em] py-[0.35em] backdrop-blur-[2px]',
                        followed === t.id && 'ring-1 ring-white/70'
                    )}
                >
                    <span
                        className={cn(
                            'absolute inset-y-0 w-[0.22em]',
                            team === 0 ? 'left-0' : 'right-0'
                        )}
                        style={{ background: TEAM_HEX[team] }}
                    />
                    <div
                        className={cn(
                            'flex items-baseline gap-[0.4em]',
                            team === 1 && 'flex-row-reverse'
                        )}
                    >
                        <span
                            className="min-w-0 flex-1 truncate text-[0.78em] font-semibold"
                            style={{ textAlign: team === 1 ? 'right' : 'left' }}
                        >
                            {t.name}
                        </span>
                        <span
                            ref={(el) => {
                                const r = rows.current.get(t.id) ?? {
                                    bar: null,
                                    num: null,
                                    last: -1
                                };
                                r.num = el;
                                rows.current.set(t.id, r);
                            }}
                            className="num text-[0.85em] font-bold tabular-nums"
                        >
                            0
                        </span>
                    </div>
                    <span className="relative h-[0.32em] overflow-hidden rounded-full bg-white/12">
                        <span
                            ref={(el) => {
                                const r = rows.current.get(t.id) ?? {
                                    bar: null,
                                    num: null,
                                    last: -1
                                };
                                r.bar = el;
                                rows.current.set(t.id, r);
                            }}
                            className={cn(
                                'absolute inset-0 rounded-full',
                                team === 0 ? 'origin-left' : 'origin-right'
                            )}
                            style={{
                                transform: 'scaleX(0)',
                                background: `linear-gradient(${team === 0 ? 90 : 270}deg, ${TEAM_HEX[team]}, #ffe27a)`
                            }}
                        />
                    </span>
                </div>
            ))}
        </div>
    );
}

/** Rocket League's bottom-right boost dial, for the followed player. */
function BoostDial({
    store,
    track,
    compact
}: {
    store: LiveStore;
    track: HudTrack | null;
    compact: boolean;
}): React.ReactElement | null {
    const arcRef = useRef<SVGCircleElement>(null);
    const numRef = useRef<SVGTextElement>(null);
    const speedRef = useRef<SVGTSpanElement>(null);
    const ssRef = useRef<HTMLSpanElement>(null);
    const R = 42;
    const C = 2 * Math.PI * R;
    const SWEEP = 0.75;
    useEffect(() => {
        if (!track) return;
        let lastB = -1;
        let lastS = -1;
        let lastSS: boolean | null = null;
        return store.subscribe((f) => {
            const c = f.cars.find((x) => x.id === track.id);
            if (!c) return;
            const b = Math.round(c.boost);
            if (b !== lastB) {
                lastB = b;
                arcRef.current?.setAttribute(
                    'stroke-dasharray',
                    `${((b / 100) * SWEEP * C).toFixed(1)} ${C}`
                );
                if (numRef.current) numRef.current.textContent = String(b);
            }
            const s = fmtMph(c.speed);
            if (s !== lastS && speedRef.current) {
                lastS = s;
                speedRef.current.textContent = String(s);
            }
            const ss = c.speed >= SUPERSONIC - 10;
            if (ss !== lastSS && ssRef.current) {
                lastSS = ss;
                ssRef.current.style.opacity = ss ? '1' : '0';
            }
        });
    }, [store, track, C]);
    if (!track) return null;
    const color = TEAM_HEX[track.team === 1 ? 1 : 0];
    return (
        // --hud-lift: room for controls laid over the picture (the phone landscape layout).
        <div
            className="absolute right-[1em] flex flex-col items-center transition-[bottom] duration-300"
            style={{ bottom: 'calc(0.9em + var(--hud-lift, 0px))' }}
        >
            <svg
                viewBox="0 0 100 100"
                className={cn(
                    'drop-shadow-[0_0.2em_0.6em_rgba(0,0,0,0.5)]',
                    compact ? 'h-[5.4em] w-[5.4em]' : 'h-[7.2em] w-[7.2em]'
                )}
            >
                <circle cx="50" cy="50" r="47" fill="rgba(8,10,16,0.72)" />
                <g transform="rotate(135 50 50)">
                    <circle
                        cx="50"
                        cy="50"
                        r={R}
                        fill="none"
                        stroke="rgba(255,255,255,0.13)"
                        strokeWidth="7"
                        strokeDasharray={`${SWEEP * C} ${C}`}
                    />
                    <circle
                        ref={arcRef}
                        cx="50"
                        cy="50"
                        r={R}
                        fill="none"
                        stroke={color}
                        strokeWidth="7"
                        strokeLinecap="butt"
                        strokeDasharray={`0 ${C}`}
                        style={{ filter: `drop-shadow(0 0 3px ${color})` }}
                    />
                </g>
                <text
                    ref={numRef}
                    x="50"
                    y="55"
                    textAnchor="middle"
                    fontSize="30"
                    fontWeight="900"
                    fill="#fff"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                    0
                </text>
                <text
                    x="50"
                    y="71"
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    letterSpacing="2"
                    fill="rgba(255,255,255,0.6)"
                >
                    BOOST
                </text>
                <text
                    x="50"
                    y="90"
                    textAnchor="middle"
                    fontSize="8.5"
                    fontWeight="700"
                    fill="rgba(255,255,255,0.85)"
                >
                    <tspan ref={speedRef}>0</tspan> MPH
                </text>
            </svg>
            <span
                className="mt-[0.15em] max-w-[9em] truncate text-[0.75em] font-semibold"
                style={{ color: track.team === 1 ? '#ffb46b' : '#8ab8ff' }}
            >
                {track.name}
            </span>
            <span
                ref={ssRef}
                className="mt-[0.15em] text-[0.55em] font-bold tracking-[0.2em] text-[#ffd34d] opacity-0 transition-opacity"
            >
                SUPERSONIC
            </span>
        </div>
    );
}

type Plate = {
    root: HTMLDivElement | null;
    bar: HTMLSpanElement | null;
    last: number;
    /** Unscaled size in CSS px, measured once the plate is first shown. */
    w: number;
    h: number;
};
const newPlate = (): Plate => ({ root: null, bar: null, last: -1, w: 0, h: 0 });

/** Name and boost over every car, like the game's spectator nameplates. */
function Nameplates({
    store,
    tracks,
    hide
}: {
    store: LiveStore;
    tracks: HudTrack[];
    hide: string | null;
}): React.ReactElement {
    const els = useRef(new Map<string, Plate>());
    const hideRef = useRef(hide);
    hideRef.current = hide;
    useEffect(() => {
        const v = new THREE.Vector3();
        const shown: { e: Plate; x: number; y: number; s: number; d: number }[] = [];
        let stageW = 0;
        return store.subscribe((f) => {
            const camPos = f.camera.position;
            shown.length = 0;
            // Plates are sized in em off the stage width: re-measure when it changes.
            if (f.width !== stageW) {
                stageW = f.width;
                for (const e of els.current.values()) e.w = 0;
            }
            for (const c of f.cars) {
                const e = els.current.get(c.id);
                if (!e?.root) continue;
                v.copy(c.pos);
                v.y += 95;
                const d = v.distanceTo(camPos);
                v.project(f.camera);
                const show =
                    c.visible &&
                    c.id !== hideRef.current &&
                    v.z < 1 &&
                    Math.abs(v.x) < 1.2 &&
                    Math.abs(v.y) < 1.2;
                if (!show) {
                    if (e.root.style.opacity !== '0') e.root.style.opacity = '0';
                    continue;
                }
                if (!e.w) {
                    e.w = e.root.offsetWidth;
                    e.h = e.root.offsetHeight;
                }
                shown.push({
                    e,
                    x: ((v.x + 1) / 2) * f.width,
                    y: ((1 - v.y) / 2) * f.height,
                    s: THREE.MathUtils.clamp(2200 / d, 0.72, 1.05),
                    d
                });
                const b = Math.round(c.boost);
                if (b !== e.last && e.bar) {
                    e.last = b;
                    e.bar.style.transform = `scaleX(${(b / 100).toFixed(3)})`;
                }
            }
            // Nearest first; a plate that would cover one already placed stacks above it.
            shown.sort((a, b) => a.d - b.d);
            for (let i = 0; i < shown.length; i++) {
                const p = shown[i]!;
                for (let pass = 0; pass < 3; pass++) {
                    let moved = false;
                    for (let j = 0; j < i; j++) {
                        const o = shown[j]!;
                        const oTop = o.y - o.e.h * o.s;
                        const w = (p.e.w * p.s + o.e.w * o.s) / 2 + 2;
                        if (Math.abs(p.x - o.x) < w && p.y > oTop - 1 && p.y - p.e.h * p.s < o.y) {
                            p.y = oTop - 2;
                            moved = true;
                        }
                    }
                    if (!moved) break;
                }
                p.e.root!.style.opacity = '1';
                p.e.root!.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) translate(-50%, -100%) scale(${p.s.toFixed(3)})`;
            }
        });
    }, [store]);
    return (
        <>
            {tracks.map((t) => (
                <div
                    key={t.id}
                    ref={(el) => {
                        const r = els.current.get(t.id) ?? newPlate();
                        r.root = el;
                        r.w = 0;
                        els.current.set(t.id, r);
                    }}
                    className="absolute top-0 left-0 flex origin-bottom flex-col items-center gap-[0.18em] opacity-0 will-change-transform"
                >
                    <span
                        className="max-w-[10em] truncate rounded-[0.2em] px-[0.45em] py-[0.05em] text-[0.72em] font-bold whitespace-nowrap shadow-[0_0.1em_0.4em_rgba(0,0,0,0.4)]"
                        style={{ background: TEAM_SOFT[t.team === 1 ? 1 : 0] }}
                    >
                        {t.name}
                    </span>
                    <span className="relative h-[0.26em] w-[4.6em] overflow-hidden rounded-full bg-black/55">
                        <span
                            ref={(el) => {
                                const r = els.current.get(t.id) ?? newPlate();
                                r.bar = el;
                                els.current.set(t.id, r);
                            }}
                            className="absolute inset-0 origin-left rounded-full"
                            style={{ transform: 'scaleX(0)', background: '#ffd34d' }}
                        />
                    </span>
                </div>
            ))}
        </>
    );
}

function Countdown({ store }: { store: LiveStore }): React.ReactElement | null {
    const n = useLive(store, 15, (f) => (f.playing ? f.countdown : null));
    const prev = useRef<number | null>(null);
    const [go, setGo] = useState(0);
    useEffect(() => {
        if (prev.current === 1 && n == null) setGo((g) => g + 1);
        prev.current = n;
    }, [n]);
    useEffect(() => {
        if (!go) return;
        const id = setTimeout(() => setGo(0), 800);
        return () => clearTimeout(id);
    }, [go]);
    const label = n != null ? String(n) : go ? 'GO!' : null;
    if (!label) return null;
    return (
        <div className="absolute inset-x-0 top-[34%] flex justify-center">
            <span
                key={label}
                className="text-[5.5em] leading-none font-black italic drop-shadow-[0_0.05em_0.25em_rgba(0,0,0,0.6)]"
                style={{
                    animation: 'rlv-count 0.95s ease-out forwards',
                    color: label === 'GO!' ? '#ffd34d' : '#fff'
                }}
            >
                {label}
            </span>
        </div>
    );
}

const STYLE_LABEL: Record<string, string> = {
    ground: 'Ground shot',
    aerial: 'Aerial',
    one_timer: 'One-timer',
    tap_in: 'Tap-in',
    flick: 'Flick',
    air_dribble: 'Air dribble',
    ceiling: 'Ceiling shot',
    double_tap: 'Double tap',
    flip_reset: 'Flip reset',
    redirect: 'Redirect',
    wall: 'Wall shot',
    dribble: 'Dribble',
    lob: 'Lob',
    pinch: 'Pinch',
    bank: 'Bank shot',
    long_range: 'Long range',
    rebound: 'Rebound',
    counter: 'Counter'
};
const CLUTCH_LABEL: Record<string, string> = {
    gwg: 'Game winner',
    go_ahead: 'Go-ahead',
    equalizer: 'Equalizer',
    tying: 'Equalizer',
    ot: 'Overtime winner',
    overtime: 'Overtime winner',
    buzzer: 'Buzzer beater',
    last_second: 'Buzzer beater'
};

function GoalBanner({ goal }: { goal: NonNullable<HudProps['goal']> }): React.ReactElement {
    const { moment: m, explosion } = goal;
    const team = m.team === 1 ? 1 : 0;
    const tag = (prefix: string) => m.tags?.find((t) => t.startsWith(prefix))?.slice(prefix.length);
    const style = tag('style:');
    const clutch = tag('clutch:');
    const chips = [
        m.value != null ? `${fmtMph(m.value)} MPH` : null,
        style ? (STYLE_LABEL[style] ?? style.replace(/_/g, ' ')) : null,
        clutch ? (CLUTCH_LABEL[clutch] ?? clutch.replace(/_/g, ' ')) : null
    ].filter(Boolean) as string[];
    const [visible, setVisible] = useState(true);
    useEffect(() => {
        const id = setTimeout(() => setVisible(false), 4200);
        return () => clearTimeout(id);
    }, []);
    if (!visible) return <></>;
    return (
        <div className="absolute inset-x-0 top-[30%] flex flex-col items-center">
            <div className="relative flex items-center justify-center px-[3em] py-[0.25em]">
                <span
                    className="absolute inset-0 origin-center"
                    style={{
                        background: `linear-gradient(90deg, transparent, ${TEAM_HEX[team]} 18%, ${TEAM_HEX[team]} 82%, transparent)`,
                        animation: 'rlv-wipe 4.2s cubic-bezier(.2,.8,.2,1) forwards',
                        opacity: 0.92
                    }}
                />
                <span
                    className="relative text-[4.4em] leading-none font-black tracking-tight italic drop-shadow-[0_0.04em_0_rgba(0,0,0,0.35)]"
                    style={{ animation: 'rlv-goal-in 4.2s cubic-bezier(.2,.8,.2,1) forwards' }}
                >
                    GOAL!
                </span>
            </div>
            <div
                className="mt-[0.6em] flex flex-col items-center gap-[0.4em]"
                style={{ animation: 'rlv-rise 4.2s ease-out forwards' }}
            >
                <span className="rounded-[0.2em] bg-[rgba(8,10,16,0.8)] px-[0.8em] py-[0.2em] text-[1.15em] font-bold">
                    {m.actor}
                    {m.other && (
                        <span className="ml-[0.5em] text-[0.75em] font-medium text-white/65">
                            assist {m.other}
                        </span>
                    )}
                </span>
                {(chips.length > 0 || explosion) && (
                    <span className="flex flex-wrap items-center justify-center gap-[0.35em] text-[0.72em] font-semibold">
                        {chips.map((c, i) => (
                            <span
                                key={c}
                                className={cn(
                                    'rounded-[0.2em] px-[0.6em] py-[0.15em]',
                                    i === 0 ? 'bg-white text-black' : 'bg-[rgba(8,10,16,0.75)]'
                                )}
                            >
                                {c}
                            </span>
                        ))}
                        {explosion && (
                            <span className="rounded-[0.2em] bg-[rgba(8,10,16,0.55)] px-[0.6em] py-[0.15em] text-white/70">
                                {explosion}
                            </span>
                        )}
                    </span>
                )}
            </div>
        </div>
    );
}
