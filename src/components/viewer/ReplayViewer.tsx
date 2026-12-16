'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import { linkedMoment, momentLabel as label } from './labels';
import type { PlaybackFrame, ReplayPlayer } from '@rlrml/player';
import { cn } from '@/lib/utils';
import { fmtClock } from '@/lib/format';
import { VIEWER_ASSET_BASE } from './assets';
import { CLIP_AFTER, CLIP_BEFORE, watchHref, type MomentType } from './links';
import { patchTrailShaders } from './patchReplay';
import { createEffectsPlugin, type CarColors, type Effects } from './effects';
import { itemColor } from './cosmetics';
import {
    loadGameReplay,
    ReplayMissingError,
    type LoadProgress,
    type LoadStage
} from './loadReplay';
import { LiveStore, createLivePlugin } from './live';
import { createPadsPlugin } from './pads';
import { applyLook, createPaintPlugin, detectQuality, type Quality } from './look';
import { createDirector, type Director } from './cameras';
import { Hud, TEAM_HEX, type HudTrack } from './Hud';
import { Controls, TYPE_LABEL, type Marker } from './Controls';
import { cssHex } from './palette';
import type { CamMode, GameInfo, Moment, RosterPlayer, WatchInitial } from './types';

export type { Moment, WatchInitial } from './types';

type Focus = { time: number; label: string };

const STAGES: Record<LoadStage, { label: string; from: number; span: number }> = {
    download: { label: 'Downloading replay', from: 0, span: 0.15 },
    parse: { label: 'Reading frames', from: 0.15, span: 0.55 },
    build: { label: 'Building timeline', from: 0.7, span: 0.2 },
    assets: { label: 'Loading stadium and cars', from: 0.9, span: 0.1 }
};

/** Seconds of build-up before any moment we jump to. */
const LEAD_IN = CLIP_BEFORE;
const HARDEST_HITS = 8;
const POSSESSION_WINDOW = 30;

const CAM_MODES: { id: CamMode; label: string; hint: string }[] = [
    {
        id: 'player',
        label: 'Player',
        hint: 'Their own camera: their FOV, distance, height and ball-cam toggles'
    },
    { id: 'ball', label: 'Ball cam', hint: 'Their camera settings, locked on the ball' },
    { id: 'car', label: 'Car cam', hint: 'Their camera settings, facing where the car points' },
    { id: 'broadcast', label: 'Broadcast', hint: 'TV-style sideline camera that tracks the play' },
    { id: 'topdown', label: 'Top-down', hint: 'The whole pitch from above, for rotations' },
    { id: 'free', label: 'Free', hint: 'Drag to orbit, scroll or pinch to zoom' }
];
const FOLLOW_MODES: CamMode[] = ['player', 'ball', 'car'];

const GROUP_ORDER: MomentType[] = [
    'goal',
    'save',
    'demo',
    'touch-hard',
    'flick',
    'flip_reset',
    'air_dribble',
    'one_timer',
    'wall_shot',
    'shot',
    'pass',
    'fifty'
];

function subline(m: Moment): string | null {
    if (m.detail) return m.detail;
    if (m.type === 'goal') return m.other ? `Assist ${m.other}` : 'Unassisted';
    if (m.type === 'assist') return `Goal by ${m.actor}`;
    if (m.type === 'demo' && m.other) return `on ${m.other}`;
    if (m.type === 'pass' && m.other) return `to ${m.other}`;
    if (m.type === 'fifty' && m.other) return `vs ${m.other}`;
    return null;
}

const norm = (s: string) => s.trim().toLowerCase();

function readPref<T extends string>(key: string, ok: readonly T[]): T | null {
    try {
        const v = window.localStorage.getItem(key);
        return v && (ok as readonly string[]).includes(v) ? (v as T) : null;
    } catch {
        return null;
    }
}
function writePref(key: string, v: string): void {
    try {
        window.localStorage.setItem(key, v);
    } catch {
        /* private mode */
    }
}

/**
 * Overtime starts when the first kickoff after the regulation clock hits zero
 * finishes counting down; the clock then counts up from there.
 */
function overtimeStart(frames: PlaybackFrame[]): number | null {
    const end = frames.findIndex((f) => f.secondsRemaining === 0);
    if (end < 0) return null;
    let i = end;
    while (i < frames.length && !(frames[i]!.kickoffCountdown > 0)) i++;
    while (i < frames.length && frames[i]!.kickoffCountdown > 0) i++;
    return i < frames.length ? frames[i]!.time : null;
}

export function ReplayViewer({
    gameId,
    hasReplay,
    players,
    moments,
    touches,
    info,
    initial,
    variant = 'page'
}: {
    gameId: string;
    hasReplay: boolean;
    players: RosterPlayer[];
    moments: Moment[];
    /** [GameEvent time, index into players] for every touch. */
    touches: [number, number][];
    info: GameInfo;
    initial: WatchInitial;
    /**
     * page: the full viewer with its sidebar. modal: just the picture, a
     * timeline trimmed to the clip, and a light camera bar (the in-app modal).
     */
    variant?: 'page' | 'modal';
}): React.ReactElement {
    const modal = variant === 'modal';
    const frameRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<ReplayPlayer | null>(null);
    const directorRef = useRef<Director | null>(null);
    const setQualityRef = useRef<((q: Quality) => void) | null>(null);
    const effectsRef = useRef<Effects | null>(null);
    const qualityRef = useRef<Quality>('high');
    /** Replay clock minus GameEvent clock (they normally agree; goals pin it down). */
    const offsetRef = useRef(0);
    const clipRef = useRef<[number, number] | null>(initial.clip);
    const framesRef = useRef<PlaybackFrame[] | null>(null);
    const otRef = useRef<number | null>(null);
    const store = useMemo(() => new LiveStore(), []);

    const [progress, setProgress] = useState<LoadProgress>({ stage: 'download', fraction: 0 });
    const [error, setError] = useState<string | null>(
        hasReplay
            ? null
            : "The original replay file for this game isn't stored, so it can't be played back."
    );
    const [ready, setReady] = useState(false);
    const [time, setTime] = useState(0);
    /** In-game clock: seconds remaining, or seconds into overtime. */
    const [clock, setClock] = useState<{ text: string; overtime: boolean }>({
        text: '5:00',
        overtime: false
    });
    const [duration, setDuration] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(1);
    const [cam, setCam] = useState<CamMode>(initial.cam ?? 'player');
    const [target, setTarget] = useState<string | null>(null);
    const [tracks, setTracks] = useState<HudTrack[]>([]);
    const [offset, setOffset] = useState(0);
    const [clip, setClipState] = useState<[number, number] | null>(initial.clip);
    const [focus, setFocus] = useState<Focus | null>(() => {
        if (initial.t == null) return null;
        const near = linkedMoment(moments, initial.t, initial.player);
        return { time: initial.t, label: near ? label(near) : 'Linked moment' };
    });
    const [chapter, setChapter] = useState(-1);
    const [fullscreen, setFullscreen] = useState(false);
    const [skipKickoffs, setSkipKickoffs] = useState(false);
    const [skipReplays, setSkipReplays] = useState(true);
    const [hudOn, setHudOn] = useState(true);
    const [plates, setPlates] = useState(true);
    const [quality, setQuality] = useState<Quality>('high');
    const [goalBanner, setGoalBanner] = useState<{
        moment: Moment;
        key: number;
        explosion: string | null;
    } | null>(null);
    const [copied, setCopied] = useState(false);
    const [compact, setCompact] = useState(false);

    const setClip = useCallback((c: [number, number] | null) => {
        clipRef.current = c;
        setClipState(c);
    }, []);

    const rosterByName = useMemo(() => new Map(players.map((p) => [norm(p.name), p])), [players]);

    const chapters = useMemo(() => {
        const type = initial.moments;
        const who = initial.player;
        if (!type || !who) return [];
        const own =
            type === 'assist'
                ? moments
                      .filter((m) => m.type === 'goal' && m.target === who)
                      .map((m) => ({ ...m, type: 'assist' as const }))
                : moments
                      .filter(
                          (m) =>
                              m.type === type &&
                              (m.player === who || (type === 'fifty' && m.target === who))
                      )
                      // Tell a 50/50 from this player's side: "vs" their opponent.
                      .map((m) =>
                          m.player === who
                              ? m
                              : {
                                    ...m,
                                    actor: m.other ?? m.actor,
                                    other: m.actor,
                                    team: 1 - m.team
                                }
                      );
        return own.sort((a, b) => a.time - b.time);
    }, [moments, initial.moments, initial.player]);

    const goals = useMemo(
        () => moments.filter((m) => m.type === 'goal').sort((a, b) => a.time - b.time),
        [moments]
    );

    const groups = useMemo(
        () =>
            GROUP_ORDER.map((type) => {
                let items = moments.filter((m) => m.type === type);
                if (type === 'touch-hard')
                    items = [...items]
                        .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
                        .slice(0, HARDEST_HITS);
                return { type, items };
            }).filter((g) => g.items.length > 0),
        [moments]
    );

    const toReplay = useCallback((t: number) => t + offset, [offset]);

    // Goal banners fire as playback crosses a goal, read from refs inside the tick loop.
    const goalsRef = useRef(goals);
    goalsRef.current = goals;
    const explosionOf = useCallback(
        (m: Moment) => players.find((p) => p.id === m.player)?.goalExplosion ?? null,
        [players]
    );
    const explosionRef = useRef(explosionOf);
    explosionRef.current = explosionOf;

    // Mount the player once per game.
    useEffect(() => {
        const container = canvasRef.current;
        if (!container || !hasReplay) return;
        const abort = new AbortController();
        let player: ReplayPlayer | null = null;
        let raf = 0;
        let unsubscribe: (() => void) | null = null;
        let disposeLook: (() => void) | null = null;

        (async () => {
            try {
                const parsed = await loadGameReplay(gameId, abort.signal, setProgress);
                if (abort.signal.aborted) return;
                setProgress({ stage: 'assets', fraction: 0 });

                const lib = await import('@rlrml/player');
                if (abort.signal.aborted) return;
                lib.setPlayerAssetBase(VIEWER_ASSET_BASE);
                patchTrailShaders();
                const off = -parsed.replay.rawStartTime;
                offsetRef.current = off;
                setOffset(off);
                framesRef.current = parsed.replay.frames;
                otRef.current = info.overtime ? overtimeStart(parsed.replay.frames) : null;
                const teamOf = new Map(
                    parsed.replay.players.map((p) => [p.id, p.isTeamZero ? 0 : 1])
                );
                const demos = (
                    (
                        parsed.raw as unknown as {
                            demolish_infos?: { frame: number; victim: unknown }[];
                        }
                    ).demolish_infos ?? []
                )
                    .map((d) => {
                        const victimId = lib.playerIdToString(
                            d.victim as Parameters<typeof lib.playerIdToString>[0]
                        );
                        return {
                            time: parsed.replay.frames[d.frame]?.time ?? -1,
                            victimId,
                            team: teamOf.get(victimId) ?? 0
                        };
                    })
                    .filter((d) => d.time >= 0);

                const list: HudTrack[] = parsed.replay.players
                    .map((p) => {
                        const r = rosterByName.get(norm(p.name));
                        const team = p.isTeamZero ? 0 : 1;
                        return {
                            id: p.id,
                            name: p.name,
                            team,
                            paint: r?.team === team ? r.primary : null,
                            car: r?.car ?? null
                        };
                    })
                    .sort((a, b) => a.team - b.team);

                const director = createDirector(() => playerRef.current);
                directorRef.current = director;
                // Boost and supersonic trail colours from each player's loadout.
                const colors = new Map<string, CarColors>();
                for (const p of parsed.replay.players) {
                    const r = rosterByName.get(norm(p.name));
                    if (!r) continue;
                    const boost = itemColor({ name: r.boost, paint: r.boostPaint });
                    const trail = itemColor({ name: r.trail, paint: r.trailPaint });
                    const team = p.isTeamZero ? 0 : 1;
                    const fallback = team === 0 ? 0x48a4ff : 0xff8a2a;
                    colors.set(p.name, {
                        boost: boost ?? trail ?? fallback,
                        trail: trail ?? boost ?? fallback
                    });
                }
                const effects = createEffectsPlugin({
                    demos,
                    colors,
                    quality: () => qualityRef.current,
                    shakes: () => {
                        const mode = director.get();
                        if (mode) return mode === 'broadcast';
                        return playerRef.current?.getState().attachedPlayerId != null;
                    }
                });
                effectsRef.current = effects;
                player = lib.createPlayerFromParsed(container, parsed, {
                    assetBase: VIEWER_ASSET_BASE,
                    autoplay: false,
                    motionInterpolation: 'hermite',
                    motionSmoothing: true,
                    initialSkipPostGoalTransitionsEnabled: true,
                    plugins: [
                        createPadsPlugin(),
                        effects,
                        createPaintPlugin(new Map(list.map((t) => [t.name, t.paint]))),
                        director,
                        createLivePlugin(store)
                    ]
                });
                playerRef.current = player;
                if (process.env.NODE_ENV !== 'production')
                    (window as unknown as { __rlv?: unknown }).__rlv = { player, lib, parsed };

                const q = readPref<Quality | 'auto'>('rlv-quality', ['high', 'low', 'auto']);
                const startQ = q && q !== 'auto' ? q : detectQuality();
                setQuality(startQ);
                qualityRef.current = startQ;
                const look = applyLook(player, startQ, lib);
                setQualityRef.current = look.setQuality;
                disposeLook = look.dispose;
                setTracks(list);

                const wanted = initial.player
                    ? players.find((p) => p.id === initial.player)
                    : undefined;
                const first =
                    (wanted && list.find((t) => norm(t.name) === norm(wanted.name))) ?? list[0];
                if (first) setTarget(first.id);
                applyCamRef.current(
                    initial.cam ?? (first ? 'player' : 'free'),
                    first?.id ?? null,
                    true
                );

                setDuration(player.duration);
                unsubscribe = player.subscribe((s) => {
                    setPlaying(s.playing);
                    setSpeed(s.speed);
                });

                // Starting point: the clip, the linked moment, or the first chapter.
                const start = clipRef.current
                    ? clipRef.current[0] + off
                    : initial.t != null
                      ? initial.t + off - LEAD_IN
                      : chapters[0]
                        ? chapters[0].time + off - LEAD_IN
                        : 0;
                if (!clipRef.current && initial.t == null && chapters[0]) {
                    setChapter(0);
                    setFocus({ time: chapters[0].time, label: label(chapters[0]) });
                }
                if (start > 0) player.seek(Math.min(player.duration, start));

                await player.ready;
                if (abort.signal.aborted) return;
                setReady(true);
                player.play();
                if (process.env.NODE_ENV !== 'production')
                    (window as unknown as { __rlvReady?: boolean }).__rlvReady = true;

                let last = -1;
                let prevT = player.getState().currentTime;
                const tick = () => {
                    const p = player!;
                    const st = p.getState();
                    let t = st.currentTime;
                    const c = clipRef.current;
                    if (c && st.playing && t >= c[1] + offsetRef.current) {
                        t = Math.max(0, c[0] + offsetRef.current);
                        p.seek(t);
                    }
                    if (st.playing && t > prevT) {
                        const g = goalsRef.current.find((m) => {
                            const at = m.time + offsetRef.current;
                            return at > prevT && at <= t && at - prevT < 0.6;
                        });
                        if (g) effectsRef.current?.goal(g.team, explosionRef.current(g));
                        if (g)
                            setGoalBanner({
                                moment: g,
                                key: performance.now(),
                                explosion: explosionRef.current(g)
                            });
                    }
                    prevT = t;
                    if (Math.abs(t - last) >= 0.1) {
                        last = t;
                        setTime(t);
                        const fr = framesRef.current?.[st.frameIndex];
                        const ot = otRef.current;
                        if (ot != null && fr && fr.time >= ot - 0.05)
                            setClock({ text: `+${fmtClock(fr.time - ot)}`, overtime: true });
                        else if (fr)
                            setClock({ text: fmtClock(fr.secondsRemaining), overtime: false });
                    }
                    raf = requestAnimationFrame(tick);
                };
                raf = requestAnimationFrame(tick);
            } catch (err) {
                if (abort.signal.aborted) return;
                console.error('replay viewer:', err);
                setError(
                    err instanceof ReplayMissingError
                        ? "The original replay file for this game isn't stored, so it can't be played back."
                        : /webgl/i.test(String(err))
                          ? "Your browser couldn't start WebGL, which the 3D viewer needs."
                          : `Couldn't load the replay: ${err instanceof Error ? err.message : String(err)}`
                );
            }
        })();

        return () => {
            abort.abort();
            cancelAnimationFrame(raf);
            unsubscribe?.();
            disposeLook?.();
            const canvas = player ? container.querySelector('canvas') : null;
            const scene = (player as unknown as { sceneManager?: { renderer: unknown } } | null)
                ?.sceneManager;
            player?.destroy();
            // A skybox still downloading when the viewer closes lands on the disposed (nulled)
            // renderer and throws (library bug); give it something harmless to write to.
            if (scene && scene.renderer == null) scene.renderer = {};
            // renderer.dispose() frees buffers but leaves the WebGL context for GC; browsers cap
            // live contexts (~16), so release it now. Opening many moments in a row stays clean.
            const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
            gl?.getExtension('WEBGL_lose_context')?.loseContext();
            if (process.env.NODE_ENV !== 'production') {
                const w = window as unknown as { __rlv?: unknown; __rlvReady?: boolean };
                if ((w.__rlv as { player?: unknown } | undefined)?.player === player) {
                    delete w.__rlv;
                    w.__rlvReady = false;
                }
            }
            playerRef.current = null;
            directorRef.current = null;
            effectsRef.current = null;
        };
        // Everything else is fixed for the life of the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameId]);

    // Compact HUD on small stages.
    useEffect(() => {
        const el = stageRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const ro = new ResizeObserver(([e]) => setCompact((e?.contentRect.width ?? 1000) < 640));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // Timeline markers: goals, shots, saves, demos and the showier mechanics. Goals draw last so they sit on top.
    const markers = useMemo<Marker[]>(() => {
        const kinds: MomentType[] = [
            'shot',
            'save',
            'demo',
            'flick',
            'flip_reset',
            'air_dribble',
            'goal'
        ];
        return kinds
            .flatMap((k) => moments.filter((m) => m.type === k))
            .map((m) => ({ m, at: toReplay(m.time) }));
    }, [moments, toReplay]);

    const score = useMemo<[number, number]>(() => {
        const s: [number, number] = [0, 0];
        for (const g of goals) if (toReplay(g.time) <= time + 0.05) s[g.team === 1 ? 1 : 0]++;
        return s;
    }, [goals, toReplay, time]);

    /** Last touch and 30-second possession at a replay time. */
    const lastTouch = useMemo(() => {
        const byIndex = players.map(
            (p) => tracks.find((t) => norm(t.name) === norm(p.name)) ?? null
        );
        const sorted = [...touches].sort((a, b) => a[0] - b[0]);
        return (replayTime: number) => {
            const t = replayTime - offsetRef.current;
            let lo = 0;
            let hi = sorted.length - 1;
            let idx = -1;
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (sorted[mid]![0] <= t) {
                    idx = mid;
                    lo = mid + 1;
                } else hi = mid - 1;
            }
            if (idx < 0) return null;
            const track = byIndex[sorted[idx]![1]];
            if (!track) return null;
            const pos: [number, number] = [0, 0];
            let end = t;
            for (let i = idx; i >= 0 && end > t - POSSESSION_WINDOW; i--) {
                const [at, who] = sorted[i]!;
                const team = byIndex[who]?.team;
                const from = Math.max(at, t - POSSESSION_WINDOW);
                if (team === 0 || team === 1) pos[team] += Math.max(0, end - from);
                end = at;
            }
            return { track, possession: pos };
        };
    }, [touches, players, tracks]);

    const seek = useCallback(
        (t: number) => {
            const p = playerRef.current;
            if (!p) return;
            let lo = 0;
            let hi = p.duration;
            // The modal's timeline is the clip, so keys and the scrubber stay inside it.
            const c = clipRef.current;
            if (modal && c) {
                lo = Math.max(lo, c[0] + offsetRef.current);
                hi = Math.min(hi, c[1] + offsetRef.current);
            }
            const clamped = Math.max(lo, Math.min(hi, t));
            p.seek(clamped);
            setTime(clamped);
            setGoalBanner(null);
        },
        [modal]
    );

    /** Back to the start of the clip and play. */
    const restart = useCallback(() => {
        const c = clipRef.current;
        if (!c) return;
        seek(toReplay(c[0]));
        playerRef.current?.play();
    }, [seek, toReplay]);

    /** Jump to a moment: a few seconds of build-up, mark it, and keep looping if a clip is on. */
    const jump = useCallback(
        (m: Moment) => {
            setFocus({ time: m.time, label: label(m) });
            if (clipRef.current) setClip([m.time - CLIP_BEFORE, m.time + CLIP_AFTER]);
            seek(toReplay(m.time) - LEAD_IN);
            playerRef.current?.play();
        },
        [seek, setClip, toReplay]
    );

    const goChapter = useCallback(
        (i: number) => {
            if (!chapters.length) return;
            const next = (i + chapters.length) % chapters.length;
            setChapter(next);
            jump(chapters[next]!);
        },
        [chapters, jump]
    );

    const stepGoal = useCallback(
        (dir: 1 | -1) => {
            const p = playerRef.current;
            if (!p || !goals.length) return;
            const now = p.getState().currentTime;
            const g =
                dir > 0
                    ? goals.find((m) => toReplay(m.time) - LEAD_IN > now + 0.5)
                    : [...goals].reverse().find((m) => toReplay(m.time) - LEAD_IN < now - 1.5);
            if (g) jump(g);
        },
        [goals, jump, toReplay]
    );

    /** Switch camera; `who` is a replay track id. */
    const applyCam = useCallback(
        (mode: CamMode, who: string | null, instant = false) => {
            const p = playerRef.current;
            const director = directorRef.current;
            if (!p) return;
            if (FOLLOW_MODES.includes(mode) && who) {
                director?.set(null);
                setCam(mode);
                setTarget(who);
                // The replay carries each player's camera; fill in from the database if it didn't.
                const track = tracks.find((t) => t.id === who) ?? null;
                const recorded = p.adapter.playerList.find((x) => x.id === who)?.cameraSettings;
                const own = track ? rosterByName.get(norm(track.name))?.camera : null;
                p.setCustomCameraSettings(
                    !recorded && own
                        ? {
                              fov: own.fov,
                              height: own.height,
                              angle: own.pitch,
                              distance: own.distance,
                              stiffness: own.stiffness,
                              swivelSpeed: own.swivel,
                              transitionSpeed: own.transition ?? undefined
                          }
                        : null
                );
                p.setAttachedPlayer(who);
                p.setBallCamEnabled(mode === 'player' ? null : mode === 'ball');
                return;
            }
            const m: CamMode = FOLLOW_MODES.includes(mode) ? 'free' : mode;
            setCam(m);
            if (m === 'broadcast' || m === 'topdown') {
                director?.set(m);
            } else {
                director?.set(null);
                p.setAttachedPlayer(null);
                p.setFreeCameraPreset('side', { instant });
            }
        },
        [tracks, rosterByName]
    );
    const applyCamRef = useRef(applyCam);
    applyCamRef.current = applyCam;

    const follow = useCallback(
        (id: string) => applyCam(FOLLOW_MODES.includes(cam) ? cam : 'player', id),
        [applyCam, cam]
    );

    const cycleCam = useCallback(
        (dir: 1 | -1) => {
            const i = CAM_MODES.findIndex((m) => m.id === cam);
            applyCam(
                CAM_MODES[(i + dir + CAM_MODES.length) % CAM_MODES.length]!.id,
                target ?? tracks[0]?.id ?? null
            );
        },
        [applyCam, cam, target, tracks]
    );

    const toggleLoop = useCallback(() => {
        if (clipRef.current) setClip(null);
        else if (focus) {
            setClip([focus.time - CLIP_BEFORE, focus.time + CLIP_AFTER]);
            seek(toReplay(focus.time - CLIP_BEFORE));
            playerRef.current?.play();
        }
    }, [focus, seek, setClip, toReplay]);

    const toggleFullscreen = useCallback(() => {
        const el = frameRef.current;
        if (!el) return;
        if (document.fullscreenElement) void document.exitFullscreen();
        else void el.requestFullscreen?.();
    }, []);

    const share = useCallback(() => {
        const p = playerRef.current;
        if (!p) return;
        const now = p.getState().currentTime - offsetRef.current;
        const who = tracks.find((t) => t.id === target);
        const gp = who ? players.find((x) => norm(x.name) === norm(who.name)) : undefined;
        const href = watchHref(gameId, {
            // The link opens LEAD_IN before t, so point t at what's on screen plus the lead-in.
            t: Math.max(0, now + LEAD_IN),
            clip: false,
            player: FOLLOW_MODES.includes(cam) ? gp?.id : undefined,
            cam: cam === 'player' ? undefined : cam
        });
        const url = new URL(href, window.location.origin).toString();
        void navigator.clipboard?.writeText(url).then(
            () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
            },
            () => window.prompt('Copy this link', url)
        );
    }, [gameId, tracks, target, players, cam]);

    const changeQuality = useCallback((q: Quality | 'auto') => {
        writePref('rlv-quality', q);
        const next = q === 'auto' ? detectQuality() : q;
        setQuality(next);
        qualityRef.current = next;
        setQualityRef.current?.(next);
    }, []);

    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === frameRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    // Keyboard controls.
    useEffect(() => {
        if (!ready) return;
        const onKey = (e: KeyboardEvent) => {
            const el = e.target as HTMLElement | null;
            if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
                return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const p = playerRef.current;
            if (!p) return;
            const step = e.shiftKey ? 1 : 5;
            const now = p.getState().currentTime;
            const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
            if (/^[1-8]$/.test(key)) {
                const t = tracks[Number(key) - 1];
                if (t) follow(t.id);
                e.preventDefault();
                return;
            }
            switch (key) {
                case ' ':
                case 'k':
                    p.togglePlayback();
                    break;
                case 'ArrowLeft':
                case 'j':
                    seek(now - step);
                    break;
                case 'ArrowRight':
                    seek(now + step);
                    break;
                case 'ArrowUp':
                case 'ArrowDown': {
                    if (!tracks.length) return;
                    const i = tracks.findIndex((t) => t.id === target);
                    follow(
                        tracks[
                            (i + (e.key === 'ArrowDown' ? 1 : -1) + tracks.length) % tracks.length
                        ]!.id
                    );
                    break;
                }
                case ',':
                    p.pause();
                    p.stepBackwardFrame();
                    break;
                case '.':
                    p.pause();
                    p.stepForwardFrame();
                    break;
                case 'c':
                    cycleCam(e.shiftKey ? -1 : 1);
                    break;
                case 'b':
                    if (target) applyCam(cam === 'ball' ? 'car' : 'ball', target);
                    break;
                case 'r':
                    if (!clipRef.current) return;
                    restart();
                    break;
                case 'n':
                case 'p': {
                    // A trimmed clip has nowhere to step to.
                    if (modal && clipRef.current) return;
                    const dir = key === 'n' ? 1 : -1;
                    if (chapters.length)
                        goChapter(
                            chapter < 0 ? (dir > 0 ? 0 : chapters.length - 1) : chapter + dir
                        );
                    else stepGoal(dir);
                    break;
                }
                case 'l':
                    if (modal) return;
                    toggleLoop();
                    break;
                case 'f':
                    toggleFullscreen();
                    break;
                case 'h':
                    setHudOn((v) => !v);
                    break;
                case '[':
                case ']': {
                    const SP = [0.25, 0.5, 1, 1.5, 2, 4];
                    const i = SP.indexOf(p.getState().speed);
                    p.setPlaybackRate(
                        SP[
                            Math.max(
                                0,
                                Math.min(SP.length - 1, (i < 0 ? 2 : i) + (key === ']' ? 1 : -1))
                            )
                        ]!
                    );
                    break;
                }
                default:
                    return;
            }
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [
        ready,
        seek,
        follow,
        applyCam,
        cycleCam,
        toggleFullscreen,
        toggleLoop,
        goChapter,
        stepGoal,
        restart,
        modal,
        tracks,
        target,
        chapters,
        chapter,
        cam
    ]);

    // Click or tap the picture to pause / play (a drag still orbits in free cam).
    const press = useRef<{ x: number; y: number; t: number } | null>(null);

    const stage = STAGES[progress.stage];
    const overall = Math.min(
        1,
        stage.from + stage.span * Math.max(0, Math.min(1, progress.fraction))
    );
    const isFocused = (m: Moment) => focus != null && Math.abs(focus.time - m.time) < 0.01;
    const followed = FOLLOW_MODES.includes(cam) ? target : null;
    const followedTrack = tracks.find((t) => t.id === target) ?? null;
    const followedRoster = followedTrack ? rosterByName.get(norm(followedTrack.name)) : undefined;

    // In the modal the timeline is just the clip.
    const range: [number, number] | null =
        modal && clip && duration > 0
            ? [Math.max(0, toReplay(clip[0])), Math.min(duration, toReplay(clip[1]))]
            : null;
    const onMarker = range
        ? (m: Moment) => {
              seek(toReplay(m.time) - 2);
              playerRef.current?.play();
          }
        : jump;

    const stageEl = (
        <div
            ref={stageRef}
            className={cn(
                'bg-ink-0 relative',
                fullscreen || modal
                    ? 'min-h-0 flex-1'
                    : 'aspect-video max-h-[calc(100vh-15rem)] w-full'
            )}
            onPointerDown={(e) =>
                (press.current = { x: e.clientX, y: e.clientY, t: performance.now() })
            }
            onPointerUp={(e) => {
                const s = press.current;
                press.current = null;
                if (!s || !ready) return;
                if (
                    Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6 &&
                    performance.now() - s.t < 300
                )
                    playerRef.current?.togglePlayback();
            }}
        >
            <div
                ref={canvasRef}
                className="absolute inset-0 [&_canvas]:block [&_canvas]:outline-none"
            />

            {ready && hudOn && (
                <Hud
                    store={store}
                    tracks={tracks}
                    score={score}
                    clock={clock}
                    followed={followed}
                    showNameplates={plates}
                    lastTouch={lastTouch}
                    goal={goalBanner}
                    compact={compact}
                />
            )}

            {ready && !playing && (
                <div className="pointer-events-none absolute bottom-3 left-3 rounded-[3px] bg-black/55 px-2 py-0.5 text-[11px] font-semibold tracking-[0.18em] text-white/80">
                    PAUSED
                </div>
            )}

            {!ready && !error && (
                <div className="bg-ink-0 absolute inset-0 flex items-center justify-center">
                    <div className="flex w-64 flex-col gap-2.5">
                        {modal && focus && (
                            <span className="text-fg mb-1 truncate text-center text-[15px] font-medium">
                                {focus.label}
                            </span>
                        )}
                        <div className="flex items-baseline justify-between">
                            <span className="text-fg-2 text-[13px]">{stage.label}</span>
                            <span className="num text-fg-3 font-mono text-[11px]">
                                {Math.round(overall * 100)}%
                            </span>
                        </div>
                        <div className="bg-ink-3 h-[3px] overflow-hidden rounded-full">
                            <div
                                className="bg-signal h-full transition-[width] duration-200"
                                style={{ width: `${overall * 100}%` }}
                            />
                        </div>
                        <span className="label h-4">{progress.detail ?? ''}</span>
                    </div>
                </div>
            )}

            {error && (
                <div className="bg-ink-0 absolute inset-0 flex items-center justify-center px-6">
                    <p className="text-fg-2 max-w-sm text-center">{error}</p>
                </div>
            )}
        </div>
    );

    const controls = (
        <Controls
            disabled={!ready}
            playing={playing}
            time={time}
            duration={duration}
            speed={speed}
            markers={markers}
            onMarker={onMarker}
            focus={focus ? toReplay(focus.time) : null}
            clip={clip ? [toReplay(clip[0]), toReplay(clip[1])] : null}
            fullscreen={fullscreen}
            copied={copied}
            onToggle={() => playerRef.current?.togglePlayback()}
            onSeek={seek}
            onSpeed={(s) => playerRef.current?.setPlaybackRate(s)}
            onFullscreen={toggleFullscreen}
            onPrevGoal={() => stepGoal(-1)}
            onNextGoal={() => stepGoal(1)}
            onShare={share}
            range={range}
            onRestart={restart}
        />
    );

    if (modal)
        return (
            <div className="flex h-full min-h-0 flex-col">
                <div
                    ref={frameRef}
                    className="bg-ink-0 flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                    {stageEl}
                    {controls}
                </div>
                <div className="border-line bg-ink-1 flex items-center gap-3 overflow-x-auto border-t px-3 py-2 [scrollbar-width:none]">
                    <div className="bg-ink-0 flex shrink-0 gap-0.5 rounded-[5px] p-0.5">
                        {CAM_MODES.map((m) => (
                            <button
                                key={m.id}
                                disabled={!ready}
                                title={`${m.hint} (C cycles)`}
                                onClick={() => applyCam(m.id, target ?? tracks[0]?.id ?? null)}
                                className={cn(
                                    'rounded-[3px] px-2 py-1 text-[12px] font-medium whitespace-nowrap transition-colors disabled:opacity-40',
                                    cam === m.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                                )}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>
                    {tracks.length > 0 && <span className="bg-line-2 h-4 w-px shrink-0" />}
                    <div className="flex shrink-0 gap-1">
                        {tracks.map((t, i) => {
                            const active = FOLLOW_MODES.includes(cam) && t.id === target;
                            return (
                                <button
                                    key={t.id}
                                    onClick={() => follow(t.id)}
                                    title={`Follow ${t.name} (${i + 1})`}
                                    className={cn(
                                        'flex items-center gap-1.5 rounded-[3px] px-2 py-1 text-[12px] whitespace-nowrap transition-colors',
                                        active
                                            ? 'bg-ink-3 text-fg'
                                            : 'text-fg-2 hover:bg-ink-2 hover:text-fg'
                                    )}
                                >
                                    <span
                                        className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                                        style={{
                                            background:
                                                t.paint != null
                                                    ? cssHex(t.paint)
                                                    : TEAM_HEX[t.team === 1 ? 1 : 0]
                                        }}
                                    />
                                    {t.name}
                                </button>
                            );
                        })}
                    </div>
                    {chapters.length > 0 && !clip && (
                        <>
                            <span className="bg-line-2 h-4 w-px shrink-0" />
                            <div className="flex shrink-0 items-center gap-1">
                                <IconButton
                                    label="Previous (p)"
                                    disabled={!ready}
                                    onClick={() => goChapter(chapter - 1)}
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </IconButton>
                                <span className="num text-fg-2 font-mono text-[12px] whitespace-nowrap">
                                    {TYPE_LABEL[initial.moments!].one}{' '}
                                    {chapter >= 0 ? chapter + 1 : '–'}/{chapters.length}
                                </span>
                                <IconButton
                                    label="Next (n)"
                                    disabled={!ready}
                                    onClick={() => goChapter(chapter + 1)}
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </IconButton>
                            </div>
                        </>
                    )}
                    <span className="text-fg-4 ml-auto hidden shrink-0 text-[11px] whitespace-nowrap lg:block">
                        Space play{clip ? ' · R replay' : ' · ← → seek'} · C camera
                        {tracks.length > 0 ? ` · 1–${tracks.length} player` : ''} · Esc close
                    </span>
                </div>
            </div>
        );

    return (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-3">
                <div
                    ref={frameRef}
                    className={cn(
                        'panel flex flex-col overflow-hidden',
                        fullscreen && '!rounded-none !border-0'
                    )}
                >
                    {stageEl}

                    {focus && ready && (
                        <div className="border-line bg-ink-1 flex items-center gap-3 border-t px-4 py-1.5 text-[12px]">
                            <span className="bg-signal h-1.5 w-1.5 shrink-0 rounded-full" />
                            <span className="text-fg-2 truncate">{focus.label}</span>
                            <span className="num text-fg-4 font-mono">
                                {fmtClock(toReplay(focus.time))}
                            </span>
                            <div className="ml-auto flex shrink-0 items-center gap-1">
                                <button
                                    onClick={toggleLoop}
                                    className={cn(
                                        'flex items-center gap-1.5 rounded-[3px] px-2 py-1 transition-colors',
                                        clip
                                            ? 'bg-signal/15 text-signal'
                                            : 'text-fg-3 hover:text-fg-2'
                                    )}
                                >
                                    <Repeat className="h-3 w-3" />
                                    {clip ? 'Looping' : 'Loop'}
                                </button>
                                {clip && (
                                    <button
                                        onClick={() => setClip(null)}
                                        className="text-fg-2 hover:bg-ink-3 hover:text-fg rounded-[3px] px-2 py-1"
                                    >
                                        Play full game
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {controls}
                </div>

                <Keys hasChapters={chapters.length > 0} players={tracks.length || players.length} />
            </div>

            <aside className="flex min-w-0 flex-col gap-4">
                {chapters.length > 0 && (
                    <div className="panel overflow-hidden">
                        <div className="border-line flex items-center gap-2 border-b px-4 py-3">
                            <div className="min-w-0">
                                <h3 className="text-fg truncate text-[14px] font-medium">
                                    {players.find((p) => p.id === initial.player)?.name ??
                                        chapters[0]!.actor}{' '}
                                    · {TYPE_LABEL[initial.moments!].many.toLowerCase()}
                                </h3>
                                <span className="label">
                                    {chapter >= 0
                                        ? `${chapter + 1} of ${chapters.length}`
                                        : `${chapters.length} in this game`}
                                </span>
                            </div>
                            <div className="ml-auto flex shrink-0 gap-1">
                                <IconButton
                                    label="Previous (p)"
                                    disabled={!ready}
                                    onClick={() => goChapter(chapter - 1)}
                                >
                                    <ChevronLeft className="h-4 w-4" />
                                </IconButton>
                                <IconButton
                                    label="Next (n)"
                                    disabled={!ready}
                                    onClick={() => goChapter(chapter + 1)}
                                >
                                    <ChevronRight className="h-4 w-4" />
                                </IconButton>
                            </div>
                        </div>
                        <ol className="max-h-64 overflow-y-auto p-1.5">
                            {chapters.map((m, i) => (
                                <MomentRow
                                    key={m.id}
                                    m={m}
                                    at={toReplay(m.time)}
                                    index={i + 1}
                                    active={chapter === i}
                                    disabled={!ready}
                                    onClick={() => goChapter(i)}
                                />
                            ))}
                        </ol>
                    </div>
                )}

                <div className="panel p-4">
                    <h3 className="label mb-3">Camera</h3>
                    <div className="bg-ink-0 grid grid-cols-3 gap-1 rounded-[5px] p-1">
                        {CAM_MODES.map((m) => (
                            <button
                                key={m.id}
                                disabled={!ready}
                                title={`${m.hint} (C cycles)`}
                                onClick={() => applyCam(m.id, target ?? tracks[0]?.id ?? null)}
                                className={cn(
                                    'rounded-[3px] px-1 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors disabled:opacity-40',
                                    cam === m.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                                )}
                            >
                                {m.label}
                            </button>
                        ))}
                    </div>
                    <p className="text-fg-4 mt-2 text-[11px]">
                        {CAM_MODES.find((m) => m.id === cam)!.hint}
                    </p>
                    {tracks.length > 0 && (
                        <ul className="mt-2 flex flex-col">
                            {tracks.map((t, i) => {
                                const active = FOLLOW_MODES.includes(cam) && t.id === target;
                                return (
                                    <li key={t.id}>
                                        <button
                                            onClick={() => follow(t.id)}
                                            className={cn(
                                                'flex w-full items-center gap-2.5 rounded-[3px] px-2 py-1.5 text-left text-[13px] transition-colors',
                                                active
                                                    ? 'bg-ink-3 text-fg'
                                                    : 'text-fg-2 hover:bg-ink-2 hover:text-fg'
                                            )}
                                        >
                                            <span
                                                className="h-3.5 w-3.5 shrink-0 rounded-[3px] ring-2"
                                                style={{
                                                    background:
                                                        t.paint != null
                                                            ? cssHex(t.paint)
                                                            : TEAM_HEX[t.team === 1 ? 1 : 0],
                                                    ['--tw-ring-color' as string]:
                                                        TEAM_HEX[t.team === 1 ? 1 : 0]
                                                }}
                                                title={
                                                    t.paint != null ? 'Their team paint' : undefined
                                                }
                                            />
                                            <span className="min-w-0 truncate">{t.name}</span>
                                            {t.car && (
                                                <span className="text-fg-4 truncate text-[11px]">
                                                    {t.car}
                                                </span>
                                            )}
                                            <kbd className="border-line-2 text-fg-4 ml-auto rounded-[3px] border px-1 font-mono text-[10px]">
                                                {i + 1}
                                            </kbd>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {followedTrack && FOLLOW_MODES.includes(cam) && followedRoster?.camera && (
                        <CameraCard camera={followedRoster.camera} />
                    )}
                </div>

                <div className="panel flex flex-col gap-1 p-4">
                    <h3 className="label mb-2">Playback</h3>
                    <Toggle label="HUD (H)" on={hudOn} onChange={setHudOn} />
                    <Toggle label="Nameplates" on={plates} disabled={!hudOn} onChange={setPlates} />
                    <Toggle
                        label="Skip goal replays"
                        on={skipReplays}
                        disabled={!ready}
                        onChange={(v) => {
                            setSkipReplays(v);
                            playerRef.current?.setSkipPostGoalTransitionsEnabled(v);
                        }}
                    />
                    <Toggle
                        label="Skip kickoff countdowns"
                        on={skipKickoffs}
                        disabled={!ready}
                        onChange={(v) => {
                            setSkipKickoffs(v);
                            playerRef.current?.setSkipKickoffsEnabled(v);
                        }}
                    />
                    <div className="text-fg-2 mt-1 flex items-center justify-between text-[13px]">
                        Graphics
                        <div className="bg-ink-0 flex gap-0.5 rounded-[4px] p-0.5">
                            {(['high', 'low'] as const).map((q) => (
                                <button
                                    key={q}
                                    disabled={!ready}
                                    onClick={() => changeQuality(q)}
                                    className={cn(
                                        'rounded-[3px] px-2 py-0.5 text-[12px] capitalize transition-colors',
                                        quality === q
                                            ? 'bg-ink-3 text-fg'
                                            : 'text-fg-3 hover:text-fg-2'
                                    )}
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="panel p-1.5">
                    <h3 className="label px-2.5 pt-2.5 pb-1">Moments</h3>
                    {groups.length === 0 ? (
                        <p className="text-fg-3 px-2.5 pb-3 text-[13px]">
                            Nothing notable recorded for this game.
                        </p>
                    ) : (
                        groups.map((g) => (
                            <details
                                key={g.type}
                                open={g.type === 'goal' || g.type === initial.moments}
                                className="group/d"
                            >
                                <summary className="text-fg-2 hover:bg-ink-2 hover:text-fg flex cursor-pointer list-none items-center gap-2 rounded-[3px] px-2.5 py-2 text-[13px] select-none [&::-webkit-details-marker]:hidden">
                                    <ChevronRight className="text-fg-4 h-3.5 w-3.5 transition-transform group-open/d:rotate-90" />
                                    {TYPE_LABEL[g.type].many}
                                    <span className="num text-fg-4 ml-auto font-mono text-[11px]">
                                        {g.items.length}
                                    </span>
                                </summary>
                                <ol className="pb-1 pl-3">
                                    {g.items.map((m) => (
                                        <MomentRow
                                            key={m.id}
                                            m={m}
                                            at={toReplay(m.time)}
                                            active={isFocused(m)}
                                            disabled={!ready}
                                            onClick={() => jump(m)}
                                        />
                                    ))}
                                </ol>
                            </details>
                        ))
                    )}
                </div>
            </aside>
        </div>
    );
}

function CameraCard({
    camera
}: {
    camera: NonNullable<RosterPlayer['camera']>;
}): React.ReactElement {
    const rows: [string, string][] = [
        ['FOV', `${Math.round(camera.fov)}`],
        ['Distance', `${Math.round(camera.distance)}`],
        ['Height', `${Math.round(camera.height)}`],
        ['Angle', `${Math.round(camera.pitch)}`],
        ['Stiffness', camera.stiffness.toFixed(2)],
        ['Swivel', camera.swivel.toFixed(1)]
    ];
    return (
        <div className="border-line mt-3 border-t pt-3">
            <div className="mb-1.5 flex items-baseline justify-between">
                <span className="label">Their camera settings</span>
                {camera.ballCamPct != null && (
                    <span className="text-fg-4 text-[11px]">
                        ball cam {Math.round(camera.ballCamPct)}%
                    </span>
                )}
            </div>
            <dl className="grid grid-cols-3 gap-x-3 gap-y-1">
                {rows.map(([k, v]) => (
                    <div key={k} className="flex flex-col">
                        <dt className="text-fg-4 text-[10px]">{k}</dt>
                        <dd className="num text-fg-2 font-mono text-[12px]">{v}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function MomentRow({
    m,
    at,
    index,
    active,
    disabled,
    onClick
}: {
    m: Moment;
    at: number;
    index?: number;
    active: boolean;
    disabled: boolean;
    onClick: () => void;
}): React.ReactElement {
    const sub = subline(m);
    return (
        <li>
            <button
                disabled={disabled}
                onClick={onClick}
                className={cn(
                    'group hover:bg-ink-2 flex w-full items-center gap-3 rounded-[3px] px-2 py-1.5 text-left transition-colors disabled:pointer-events-none',
                    active && 'bg-ink-2'
                )}
            >
                <span className="num text-fg-3 w-9 shrink-0 font-mono text-[11px]">
                    {index != null ? `#${index}` : fmtClock(at)}
                </span>
                <span
                    className={cn(
                        'h-6 w-[3px] shrink-0 rounded-full',
                        m.team === 1 ? 'bg-orange' : 'bg-blue'
                    )}
                />
                <span className="flex min-w-0 flex-col leading-tight">
                    <span
                        className={cn(
                            'group-hover:text-signal truncate text-[13px] font-medium',
                            active ? 'text-signal' : 'text-fg'
                        )}
                    >
                        {index != null ? fmtClock(at) : m.actor}
                    </span>
                    {sub && <span className="text-fg-3 truncate text-[11px]">{sub}</span>}
                </span>
            </button>
        </li>
    );
}

function Toggle({
    label,
    on,
    disabled,
    onChange
}: {
    label: string;
    on: boolean;
    disabled?: boolean;
    onChange: (v: boolean) => void;
}): React.ReactElement {
    return (
        <button
            role="switch"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(!on)}
            className="text-fg-2 hover:text-fg flex items-center justify-between rounded-[3px] py-1 text-left text-[13px] disabled:opacity-40"
        >
            {label}
            <span
                className={cn(
                    'relative h-4 w-7 rounded-full transition-colors',
                    on ? 'bg-signal' : 'bg-ink-4'
                )}
            >
                <span
                    className={cn(
                        'bg-fg absolute top-0.5 h-3 w-3 rounded-full transition-[left]',
                        on ? 'left-3.5' : 'left-0.5'
                    )}
                />
            </span>
        </button>
    );
}

function IconButton({
    label,
    disabled,
    onClick,
    children
}: {
    label: string;
    disabled?: boolean;
    onClick: () => void;
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <button
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className="border-line-2 text-fg-2 hover:bg-ink-3 hover:text-fg flex h-7 w-7 items-center justify-center rounded-[4px] border transition-colors disabled:opacity-40"
        >
            {children}
        </button>
    );
}

function Keys({
    hasChapters,
    players
}: {
    hasChapters: boolean;
    players: number;
}): React.ReactElement {
    const keys: [string, string][] = [
        ['Space', 'play / pause'],
        ['← →', '5s (shift 1s)'],
        [', .', 'frame step'],
        [`1–${Math.min(8, players)}`, 'follow player'],
        ['↑ ↓', 'switch player'],
        ['C', 'camera'],
        ['B', 'ball / car cam'],
        ['n p', hasChapters ? 'next / previous' : 'next / previous goal'],
        ['[ ]', 'speed'],
        ['L', 'loop moment'],
        ['H', 'HUD'],
        ['F', 'fullscreen']
    ];
    return (
        <div className="text-fg-4 flex flex-col gap-2 px-1 text-[11px]">
            <div className="hidden flex-wrap items-center gap-x-4 gap-y-1.5 sm:flex">
                {keys.map(([k, v]) => (
                    <span key={k} className="flex items-center gap-1.5">
                        <kbd className="border-line-2 bg-ink-2 text-fg-3 rounded-[3px] border px-1.5 py-px font-mono text-[10px]">
                            {k}
                        </kbd>
                        {v}
                    </span>
                ))}
            </div>
            <p>
                3D playback by{' '}
                <a
                    href="https://github.com/rlrml/subtr-actor"
                    target="_blank"
                    rel="noreferrer"
                    className="decoration-line-2 hover:text-fg-3 underline"
                >
                    subtr-actor
                </a>{' '}
                (MIT). Ball model by Jako,{' '}
                <a
                    href="https://creativecommons.org/licenses/by/4.0/"
                    target="_blank"
                    rel="noreferrer"
                    className="decoration-line-2 hover:text-fg-3 underline"
                >
                    CC BY 4.0
                </a>
                . Stadium sky:{' '}
                <a
                    href="https://polyhaven.com/a/stadium_01"
                    target="_blank"
                    rel="noreferrer"
                    className="decoration-line-2 hover:text-fg-3 underline"
                >
                    Poly Haven
                </a>{' '}
                (CC0).
            </p>
        </div>
    );
}
