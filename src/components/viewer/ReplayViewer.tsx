'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, Pause, Play, Repeat } from 'lucide-react';
import type { PlaybackFrame, ReplayPlayer } from '@rlrml/player';
import { cn } from '@/lib/utils';
import { fmtClock } from '@/lib/format';
import { VIEWER_ASSET_BASE } from './assets';
import { CLIP_AFTER, CLIP_BEFORE, type MomentType } from './links';
import { createDemoExplosionPlugin, patchTrailShaders } from './patchReplay';
import { loadGameReplay, ReplayMissingError, type LoadProgress, type LoadStage } from './loadReplay';

/** One clickable moment. `time` is on the GameEvent clock; `player` is a GamePlayer id. */
export type Moment = {
    id: string;
    type: MomentType;
    time: number;
    player: string | null;
    /** The other GamePlayer involved: assister, receiver, victim, orange side of a 50/50. */
    target: string | null;
    team: number;
    actor: string;
    other: string | null;
    detail: string | null;
    value: number | null;
};

export type WatchInitial = { t?: number; clip: [number, number] | null; player?: string; moments?: MomentType };

type GamePlayerRef = { id: string; name: string; team: number };
type CamMode = 'player' | 'ball' | 'car' | 'overview';
type Track = { id: string; name: string; team: number };
type Focus = { time: number; label: string };

const STAGES: Record<LoadStage, { label: string; from: number; span: number }> = {
    download: { label: 'Downloading replay', from: 0, span: 0.15 },
    parse: { label: 'Reading frames', from: 0.15, span: 0.55 },
    build: { label: 'Building timeline', from: 0.7, span: 0.2 },
    assets: { label: 'Loading stadium and cars', from: 0.9, span: 0.1 }
};

const SPEEDS = [0.25, 0.5, 1, 2];
/** Seconds of build-up before any moment we jump to. */
const LEAD_IN = CLIP_BEFORE;
const HARDEST_HITS = 8;

const CAM_MODES: { id: CamMode; label: string; hint: string }[] = [
    { id: 'player', label: 'Player', hint: 'Their own camera, ball cam toggles and all' },
    { id: 'ball', label: 'Ball cam', hint: 'Behind the car, locked on the ball' },
    { id: 'car', label: 'Car cam', hint: 'Behind the car, facing forward' },
    { id: 'overview', label: 'Overview', hint: 'The whole pitch; drag to orbit' }
];

const TYPES: Record<MomentType, { one: string; many: string }> = {
    goal: { one: 'Goal', many: 'Goals' },
    save: { one: 'Save', many: 'Saves' },
    demo: { one: 'Demo', many: 'Demos' },
    'touch-hard': { one: 'Hard hit', many: 'Hardest hits' },
    flick: { one: 'Flick', many: 'Flicks' },
    flip_reset: { one: 'Flip reset', many: 'Flip resets' },
    air_dribble: { one: 'Air dribble', many: 'Air dribbles' },
    one_timer: { one: 'One-timer', many: 'One-timers' },
    wall_shot: { one: 'Wall shot', many: 'Wall shots' },
    shot: { one: 'Shot', many: 'Shots' },
    pass: { one: 'Pass', many: 'Passes' },
    fifty: { one: '50/50', many: '50/50s' },
    assist: { one: 'Assist', many: 'Assists' }
};

const GROUP_ORDER: MomentType[] = ['goal', 'save', 'demo', 'touch-hard', 'flick', 'flip_reset', 'air_dribble', 'one_timer', 'wall_shot', 'shot', 'pass', 'fifty'];

function subline(m: Moment): string | null {
    if (m.detail) return m.detail;
    if (m.type === 'goal') return m.other ? `Assist ${m.other}` : 'Unassisted';
    if (m.type === 'assist') return `Goal by ${m.actor}`;
    if (m.type === 'demo' && m.other) return `on ${m.other}`;
    if (m.type === 'pass' && m.other) return `to ${m.other}`;
    if (m.type === 'fifty' && m.other) return `vs ${m.other}`;
    return null;
}

const label = (m: Moment) => `${m.type === 'assist' ? (m.other ?? m.actor) : m.actor} · ${TYPES[m.type].one.toLowerCase()}`;
const norm = (s: string) => s.trim().toLowerCase();

export function ReplayViewer({
    gameId,
    hasReplay,
    players,
    moments,
    initial
}: {
    gameId: string;
    hasReplay: boolean;
    players: GamePlayerRef[];
    moments: Moment[];
    initial: WatchInitial;
}): React.ReactElement {
    const frameRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const playerRef = useRef<ReplayPlayer | null>(null);
    /** Replay clock minus GameEvent clock (they normally agree; goals pin it down). */
    const offsetRef = useRef(0);
    const clipRef = useRef<[number, number] | null>(initial.clip);
    const framesRef = useRef<PlaybackFrame[] | null>(null);

    const [progress, setProgress] = useState<LoadProgress>({ stage: 'download', fraction: 0 });
    const [error, setError] = useState<string | null>(
        hasReplay ? null : "The original replay file for this game isn't stored, so it can't be played back."
    );
    const [ready, setReady] = useState(false);
    const [time, setTime] = useState(0);
    /** In-game clock (seconds remaining; counts up in overtime). */
    const [clock, setClock] = useState<number | null>(null);
    const [duration, setDuration] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(1);
    const [cam, setCam] = useState<CamMode>('player');
    const [target, setTarget] = useState<string | null>(null);
    const [tracks, setTracks] = useState<Track[]>([]);
    const [offset, setOffset] = useState(0);
    const [clip, setClipState] = useState<[number, number] | null>(initial.clip);
    const [focus, setFocus] = useState<Focus | null>(() => {
        if (initial.t == null) return null;
        const near = moments
            .filter((m) => Math.abs(m.time - initial.t!) < 0.75 && (!initial.player || m.player === initial.player || m.target === initial.player))
            .sort((x, y) => Math.abs(x.time - initial.t!) - Math.abs(y.time - initial.t!))[0];
        return { time: initial.t, label: near ? label(near) : 'Linked moment' };
    });
    const [chapter, setChapter] = useState(-1);
    const [fullscreen, setFullscreen] = useState(false);
    const [skipKickoffs, setSkipKickoffs] = useState(false);
    const [skipReplays, setSkipReplays] = useState(true);

    const setClip = useCallback((c: [number, number] | null) => {
        clipRef.current = c;
        setClipState(c);
    }, []);

    const chapters = useMemo(() => {
        const type = initial.moments;
        const who = initial.player;
        if (!type || !who) return [];
        const own =
            type === 'assist'
                ? moments.filter((m) => m.type === 'goal' && m.target === who).map((m) => ({ ...m, type: 'assist' as const }))
                : moments
                      .filter((m) => m.type === type && (m.player === who || (type === 'fifty' && m.target === who)))
                      // Tell a 50/50 from this player's side: "vs" their opponent.
                      .map((m) => (m.player === who ? m : { ...m, actor: m.other ?? m.actor, other: m.actor, team: 1 - m.team }));
        return own.sort((a, b) => a.time - b.time);
    }, [moments, initial.moments, initial.player]);

    const goals = useMemo(() => moments.filter((m) => m.type === 'goal'), [moments]);

    const groups = useMemo(
        () =>
            GROUP_ORDER.map((type) => {
                let items = moments.filter((m) => m.type === type);
                if (type === 'touch-hard') items = [...items].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, HARDEST_HITS);
                return { type, items };
            }).filter((g) => g.items.length > 0),
        [moments]
    );

    // Mount the player once per game.
    useEffect(() => {
        const container = stageRef.current;
        if (!container || !hasReplay) return;
        const abort = new AbortController();
        let player: ReplayPlayer | null = null;
        let raf = 0;
        let unsubscribe: (() => void) | null = null;

        (async () => {
            try {
                const parsed = await loadGameReplay(gameId, abort.signal, setProgress);
                if (abort.signal.aborted) return;
                setProgress({ stage: 'assets', fraction: 0 });

                const lib = await import('@rlrml/player');
                if (abort.signal.aborted) return;
                lib.setPlayerAssetBase(VIEWER_ASSET_BASE);
                patchTrailShaders();
                // Same plugin set as the library's own stats player: floating name + boost
                // pills, team boost HUDs, the followed player's HUD, and boost pickup flashes.
                const off = -parsed.replay.rawStartTime;
                offsetRef.current = off;
                setOffset(off);
                framesRef.current = parsed.replay.frames;
                const teamOf = new Map(parsed.replay.players.map((p) => [p.id, p.isTeamZero ? 0 : 1]));
                const demos = ((parsed.raw as unknown as { demolish_infos?: { frame: number; victim: unknown }[] }).demolish_infos ?? [])
                    .map((d) => {
                        const victimId = lib.playerIdToString(d.victim as Parameters<typeof lib.playerIdToString>[0]);
                        return { time: parsed.replay.frames[d.frame]?.time ?? -1, victimId, team: teamOf.get(victimId) ?? 0 };
                    })
                    .filter((d) => d.time >= 0);
                player = lib.createPlayerFromParsed(container, parsed, {
                    assetBase: VIEWER_ASSET_BASE,
                    autoplay: false,
                    motionInterpolation: 'hermite',
                    motionSmoothing: true,
                    initialSkipPostGoalTransitionsEnabled: true,
                    plugins: [
                        lib.createBoostPadsPlugin(),
                        lib.fromReplayPlayerPlugin(lib.createBallchasingOverlayPlugin()),
                        lib.fromReplayPlayerPlugin(lib.createBoostPickupAnimationPlugin()),
                        createDemoExplosionPlugin(demos)
                    ]
                });
                playerRef.current = player;
                // The player never sets a pixel ratio, which leaves it blurry on high-DPI screens.
                player.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                player.sceneState.resize?.();

                const list: Track[] = parsed.replay.players
                    .map((p) => ({ id: p.id, name: p.name, team: p.isTeamZero ? 0 : 1 }))
                    .sort((a, b) => a.team - b.team);
                setTracks(list);

                const wanted = initial.player ? players.find((p) => p.id === initial.player) : undefined;
                const first = (wanted && list.find((t) => norm(t.name) === norm(wanted.name))) ?? list[0];
                if (first) {
                    setTarget(first.id);
                    player.setAttachedPlayer(first.id);
                    player.setBallCamEnabled(null);
                } else {
                    setCam('overview');
                    player.setFreeCameraPreset('overhead', { instant: true });
                }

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

                let last = -1;
                const tick = () => {
                    const p = player!;
                    let t = p.getState().currentTime;
                    const c = clipRef.current;
                    if (c && p.getState().playing && t >= c[1] + offsetRef.current) {
                        t = Math.max(0, c[0] + offsetRef.current);
                        p.seek(t);
                    }
                    if (Math.abs(t - last) >= 0.1) {
                        last = t;
                        setTime(t);
                        const fr = framesRef.current?.[p.getState().frameIndex];
                        if (fr) setClock(fr.secondsRemaining);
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
            player?.destroy();
            playerRef.current = null;
        };
        // Everything else is fixed for the life of the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gameId]);

    const toReplay = useCallback((t: number) => t + offset, [offset]);

    // Timeline markers: goals, saves, demos and the showier mechanics. Goals draw last so they sit on top.
    const markers = useMemo(() => {
        const kinds: MomentType[] = ['save', 'demo', 'flick', 'flip_reset', 'air_dribble', 'goal'];
        return kinds.flatMap((k) => moments.filter((m) => m.type === k)).map((m) => ({ m, at: toReplay(m.time) }));
    }, [moments, toReplay]);

    const score = useMemo(() => {
        const s = [0, 0];
        for (const g of goals) if (toReplay(g.time) <= time) s[g.team === 1 ? 1 : 0]!++;
        return s;
    }, [goals, toReplay, time]);

    const seek = useCallback((t: number) => {
        const p = playerRef.current;
        if (!p) return;
        const clamped = Math.max(0, Math.min(p.duration, t));
        p.seek(clamped);
        setTime(clamped);
    }, []);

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

    const applyCam = useCallback((mode: CamMode, who: string | null) => {
        const p = playerRef.current;
        if (!p) return;
        if (mode === 'overview' || !who) {
            setCam('overview');
            p.setAttachedPlayer(null);
            p.setFreeCameraPreset('overhead');
            return;
        }
        setCam(mode);
        setTarget(who);
        p.setAttachedPlayer(who);
        p.setBallCamEnabled(mode === 'player' ? null : mode === 'ball');
    }, []);

    const follow = useCallback((id: string) => applyCam(cam === 'overview' ? 'player' : cam, id), [applyCam, cam]);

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
            if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const p = playerRef.current;
            if (!p) return;
            const step = e.shiftKey ? 1 : 5;
            const now = p.getState().currentTime;
            switch (e.key) {
                case ' ':
                case 'k':
                    p.togglePlayback();
                    break;
                case 'ArrowLeft':
                    seek(now - step);
                    break;
                case 'ArrowRight':
                    seek(now + step);
                    break;
                case 'ArrowUp':
                case 'ArrowDown': {
                    if (!tracks.length) return;
                    const i = tracks.findIndex((t) => t.id === target);
                    follow(tracks[(i + (e.key === 'ArrowDown' ? 1 : -1) + tracks.length) % tracks.length]!.id);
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
                case '1':
                case '2':
                case '3':
                case '4':
                    applyCam(CAM_MODES[Number(e.key) - 1]!.id, target ?? tracks[0]?.id ?? null);
                    break;
                case 'n':
                case 'p': {
                    const dir = e.key === 'n' ? 1 : -1;
                    if (chapters.length) {
                        goChapter(chapter < 0 ? (dir > 0 ? 0 : chapters.length - 1) : chapter + dir);
                    } else if (goals.length) {
                        // No chapter list: step between goals relative to the playhead.
                        const sorted = [...goals].sort((a, b) => a.time - b.time);
                        const g =
                            dir > 0
                                ? sorted.find((m) => toReplay(m.time) - LEAD_IN > now + 0.5)
                                : [...sorted].reverse().find((m) => toReplay(m.time) - LEAD_IN < now - 1.5);
                        if (g) jump(g);
                    }
                    break;
                }
                case 'l':
                    toggleLoop();
                    break;
                case 'f':
                    toggleFullscreen();
                    break;
                default:
                    return;
            }
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [ready, seek, follow, applyCam, toggleFullscreen, toggleLoop, goChapter, jump, toReplay, tracks, target, chapters, chapter, goals]);

    const stage = STAGES[progress.stage];
    const overall = Math.min(1, stage.from + stage.span * Math.max(0, Math.min(1, progress.fraction)));
    const isFocused = (m: Moment) => focus != null && Math.abs(focus.time - m.time) < 0.01;

    return (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-3">
                <div ref={frameRef} className={cn('panel flex flex-col overflow-hidden', fullscreen && '!rounded-none !border-0')}>
                    <div className={cn('relative bg-ink-0', fullscreen ? 'min-h-0 flex-1' : 'aspect-video max-h-[calc(100vh-15rem)] w-full')}>
                        <div ref={stageRef} className="absolute inset-0 [&_canvas]:block [&_canvas]:outline-none" />

                        {ready && (
                            <div className="pointer-events-none absolute top-3 left-3 flex items-stretch overflow-hidden rounded-[4px] border border-line-2 bg-ink-0/85 font-mono backdrop-blur-sm">
                                <span className="num flex items-center bg-blue/20 px-3 text-[17px] font-semibold text-blue">{score[0]}</span>
                                <span className="num flex min-w-[52px] items-center justify-center px-3 py-1 text-[13px] text-fg">
                                    {fmtClock(clock ?? time)}
                                </span>
                                <span className="num flex items-center bg-orange/20 px-3 text-[17px] font-semibold text-orange">{score[1]}</span>
                            </div>
                        )}

                        {!ready && !error && (
                            <div className="absolute inset-0 flex items-center justify-center bg-ink-0">
                                <div className="flex w-64 flex-col gap-2.5">
                                    <div className="flex items-baseline justify-between">
                                        <span className="text-[13px] text-fg-2">{stage.label}</span>
                                        <span className="num font-mono text-[11px] text-fg-3">{Math.round(overall * 100)}%</span>
                                    </div>
                                    <div className="h-[3px] overflow-hidden rounded-full bg-ink-3">
                                        <div className="h-full bg-signal transition-[width] duration-200" style={{ width: `${overall * 100}%` }} />
                                    </div>
                                    <span className="label h-4">{progress.detail ?? ''}</span>
                                </div>
                            </div>
                        )}

                        {error && (
                            <div className="absolute inset-0 flex items-center justify-center bg-ink-0 px-6">
                                <p className="max-w-sm text-center text-fg-2">{error}</p>
                            </div>
                        )}
                    </div>

                    {focus && ready && (
                        <div className="flex items-center gap-3 border-t border-line bg-ink-1 px-4 py-1.5 text-[12px]">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-signal" />
                            <span className="truncate text-fg-2">{focus.label}</span>
                            <span className="num font-mono text-fg-4">{fmtClock(toReplay(focus.time))}</span>
                            <div className="ml-auto flex shrink-0 items-center gap-1">
                                <button
                                    onClick={toggleLoop}
                                    className={cn(
                                        'flex items-center gap-1.5 rounded-[3px] px-2 py-1 transition-colors',
                                        clip ? 'bg-signal/15 text-signal' : 'text-fg-3 hover:text-fg-2'
                                    )}
                                >
                                    <Repeat className="h-3 w-3" />
                                    {clip ? 'Looping' : 'Loop'}
                                </button>
                                {clip && (
                                    <button onClick={() => setClip(null)} className="rounded-[3px] px-2 py-1 text-fg-2 hover:bg-ink-3 hover:text-fg">
                                        Play full game
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <Controls
                        disabled={!ready}
                        playing={playing}
                        time={time}
                        duration={duration}
                        speed={speed}
                        markers={markers}
                        onMarker={jump}
                        focus={focus ? toReplay(focus.time) : null}
                        clip={clip ? [toReplay(clip[0]), toReplay(clip[1])] : null}
                        fullscreen={fullscreen}
                        onToggle={() => playerRef.current?.togglePlayback()}
                        onSeek={seek}
                        onSpeed={(s) => playerRef.current?.setPlaybackRate(s)}
                        onFullscreen={toggleFullscreen}
                    />
                </div>

                <Keys hasChapters={chapters.length > 0} />
            </div>

            <aside className="flex min-w-0 flex-col gap-4">
                {chapters.length > 0 && (
                    <div className="panel overflow-hidden">
                        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
                            <div className="min-w-0">
                                <h3 className="truncate text-[14px] font-medium text-fg">
                                    {players.find((p) => p.id === initial.player)?.name ?? chapters[0]!.actor} ·{' '}
                                    {TYPES[initial.moments!].many.toLowerCase()}
                                </h3>
                                <span className="label">
                                    {chapter >= 0 ? `${chapter + 1} of ${chapters.length}` : `${chapters.length} in this game`}
                                </span>
                            </div>
                            <div className="ml-auto flex shrink-0 gap-1">
                                <IconButton label="Previous (p)" disabled={!ready} onClick={() => goChapter(chapter - 1)}>
                                    <ChevronLeft className="h-4 w-4" />
                                </IconButton>
                                <IconButton label="Next (n)" disabled={!ready} onClick={() => goChapter(chapter + 1)}>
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
                    <div className="grid grid-cols-4 gap-1 rounded-[5px] bg-ink-0 p-1">
                        {CAM_MODES.map((m, i) => (
                            <button
                                key={m.id}
                                disabled={!ready}
                                title={`${m.hint} (${i + 1})`}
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
                    <p className="mt-2 text-[11px] text-fg-4">{CAM_MODES.find((m) => m.id === cam)!.hint}</p>
                    {tracks.length > 0 && (
                        <ul className="mt-2 flex flex-col">
                            {tracks.map((t) => {
                                const active = cam !== 'overview' && t.id === target;
                                return (
                                    <li key={t.id}>
                                        <button
                                            onClick={() => follow(t.id)}
                                            className={cn(
                                                'flex w-full items-center gap-2.5 rounded-[3px] px-2 py-1.5 text-left text-[13px] transition-colors',
                                                active ? 'bg-ink-3 text-fg' : 'text-fg-2 hover:bg-ink-2 hover:text-fg'
                                            )}
                                        >
                                            <span className={cn('h-3.5 w-[3px] shrink-0 rounded-full', t.team === 1 ? 'bg-orange' : 'bg-blue')} />
                                            <span className="truncate">{t.name}</span>
                                            {active && <span className="label ml-auto !text-signal">Following</span>}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>

                <div className="panel flex flex-col gap-1 p-4">
                    <h3 className="label mb-2">Playback</h3>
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
                </div>

                <div className="panel p-1.5">
                    <h3 className="label px-2.5 pt-2.5 pb-1">Moments</h3>
                    {groups.length === 0 ? (
                        <p className="px-2.5 pb-3 text-[13px] text-fg-3">Nothing notable recorded for this game.</p>
                    ) : (
                        groups.map((g) => (
                            <details key={g.type} open={g.type === 'goal' || g.type === initial.moments} className="group/d">
                                <summary className="flex cursor-pointer list-none items-center gap-2 rounded-[3px] px-2.5 py-2 text-[13px] text-fg-2 select-none hover:bg-ink-2 hover:text-fg [&::-webkit-details-marker]:hidden">
                                    <ChevronRight className="h-3.5 w-3.5 text-fg-4 transition-transform group-open/d:rotate-90" />
                                    {TYPES[g.type].many}
                                    <span className="num ml-auto font-mono text-[11px] text-fg-4">{g.items.length}</span>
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
                    'group flex w-full items-center gap-3 rounded-[3px] px-2 py-1.5 text-left transition-colors hover:bg-ink-2 disabled:pointer-events-none',
                    active && 'bg-ink-2'
                )}
            >
                <span className="num w-9 shrink-0 font-mono text-[11px] text-fg-3">{index != null ? `#${index}` : fmtClock(at)}</span>
                <span className={cn('h-6 w-[3px] shrink-0 rounded-full', m.team === 1 ? 'bg-orange' : 'bg-blue')} />
                <span className="flex min-w-0 flex-col leading-tight">
                    <span className={cn('truncate text-[13px] font-medium group-hover:text-signal', active ? 'text-signal' : 'text-fg')}>
                        {index != null ? fmtClock(at) : m.actor}
                    </span>
                    {sub && <span className="truncate text-[11px] text-fg-3">{sub}</span>}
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
            className="flex items-center justify-between rounded-[3px] py-1 text-left text-[13px] text-fg-2 hover:text-fg disabled:opacity-40"
        >
            {label}
            <span className={cn('relative h-4 w-7 rounded-full transition-colors', on ? 'bg-signal' : 'bg-ink-4')}>
                <span className={cn('absolute top-0.5 h-3 w-3 rounded-full bg-fg transition-[left]', on ? 'left-3.5' : 'left-0.5')} />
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
            className="flex h-7 w-7 items-center justify-center rounded-[4px] border border-line-2 text-fg-2 transition-colors hover:bg-ink-3 hover:text-fg disabled:opacity-40"
        >
            {children}
        </button>
    );
}

function Keys({ hasChapters }: { hasChapters: boolean }): React.ReactElement {
    const keys: [string, string][] = [
        ['Space', 'play / pause'],
        ['← →', '5s (shift 1s)'],
        [', .', 'frame step'],
        ['↑ ↓', 'switch player'],
        ['1–4', 'camera'],
        ['n p', hasChapters ? 'next / previous' : 'next / previous goal'],
        ['L', 'loop moment'],
        ['F', 'fullscreen']
    ];
    return (
        <div className="flex flex-col gap-2 px-1 text-[11px] text-fg-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                {keys.map(([k, v]) => (
                    <span key={k} className="flex items-center gap-1.5">
                        <kbd className="rounded-[3px] border border-line-2 bg-ink-2 px-1.5 py-px font-mono text-[10px] text-fg-3">{k}</kbd>
                        {v}
                    </span>
                ))}
            </div>
            <p>
                3D playback by{' '}
                <a href="https://github.com/rlrml/subtr-actor" target="_blank" rel="noreferrer" className="underline decoration-line-2 hover:text-fg-3">
                    subtr-actor
                </a>{' '}
                (MIT). Ball model by Jako,{' '}
                <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="underline decoration-line-2 hover:text-fg-3">
                    CC BY 4.0
                </a>
                .
            </p>
        </div>
    );
}

function Controls({
    disabled,
    playing,
    time,
    duration,
    speed,
    markers,
    onMarker,
    focus,
    clip,
    fullscreen,
    onToggle,
    onSeek,
    onSpeed,
    onFullscreen
}: {
    disabled: boolean;
    playing: boolean;
    time: number;
    duration: number;
    speed: number;
    markers: { m: Moment; at: number }[];
    onMarker: (m: Moment) => void;
    focus: number | null;
    clip: [number, number] | null;
    fullscreen: boolean;
    onToggle: () => void;
    onSeek: (t: number) => void;
    onSpeed: (s: number) => void;
    onFullscreen: () => void;
}): React.ReactElement {
    const barRef = useRef<HTMLDivElement>(null);
    const [hover, setHover] = useState<number | null>(null);
    const pct = (t: number) => `${duration > 0 ? Math.max(0, Math.min(100, (t / duration) * 100)) : 0}%`;

    const timeAt = (clientX: number) => {
        const r = barRef.current!.getBoundingClientRect();
        return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * duration;
    };

    return (
        <div className={cn('flex items-center gap-3 border-t border-line bg-ink-1 px-3 py-2', disabled && 'pointer-events-none opacity-40')}>
            <button
                onClick={onToggle}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-fg hover:bg-ink-3"
            >
                {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="h-4 w-4" fill="currentColor" />}
            </button>

            <span className="num hidden w-[84px] shrink-0 font-mono text-[12px] text-fg-2 sm:block">
                {fmtClock(time)} <span className="text-fg-4">/ {fmtClock(duration)}</span>
            </span>

            <div
                ref={barRef}
                className="group relative h-7 flex-1 cursor-pointer touch-none"
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSeek(timeAt(e.clientX));
                }}
                onPointerMove={(e) => {
                    setHover(timeAt(e.clientX));
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) onSeek(timeAt(e.clientX));
                }}
                onPointerLeave={() => setHover(null)}
            >
                <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-ink-4">
                    <div className="h-full rounded-full bg-fg-3" style={{ width: pct(time) }} />
                </div>
                {clip && (
                    <div
                        className="absolute top-1/2 h-[9px] -translate-y-1/2 rounded-[2px] border border-signal/50 bg-signal/20"
                        style={{ left: pct(clip[0]), width: `calc(${pct(clip[1])} - ${pct(clip[0])})` }}
                    />
                )}
                {markers.map(({ m, at }) => {
                    const goal = m.type === 'goal';
                    const team = m.team === 1 ? 'bg-orange' : 'bg-blue';
                    return (
                        <button
                            key={m.id}
                            title={`${TYPES[m.type].one} · ${m.actor} · ${fmtClock(at)}`}
                            aria-label={`${TYPES[m.type].one} by ${m.actor}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => onMarker(m)}
                            className="absolute top-1/2 flex h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center hover:z-10 [&>span]:hover:scale-150"
                            style={{ left: pct(at) }}
                        >
                            {goal ? (
                                <span className={cn('h-3.5 w-[3px] rounded-full transition-transform', team)} />
                            ) : m.type === 'demo' ? (
                                <span className="h-[5px] w-[5px] rotate-45 bg-loss transition-transform" />
                            ) : m.type === 'save' ? (
                                <span className={cn('h-[5px] w-[5px] rounded-full opacity-70 ring-1 ring-ink-0 transition-transform', team)} />
                            ) : (
                                <span className="h-[5px] w-[5px] rounded-full bg-signal ring-1 ring-ink-0 transition-transform" />
                            )}
                        </button>
                    );
                })}
                {focus != null && (
                    <span
                        className="absolute top-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-signal"
                        style={{ left: pct(focus) }}
                    />
                )}
                <span
                    className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fg opacity-0 shadow transition-opacity group-hover:opacity-100"
                    style={{ left: pct(time) }}
                />
                {hover != null && (
                    <span
                        className="num pointer-events-none absolute -top-6 -translate-x-1/2 rounded-[3px] bg-ink-3 px-1.5 py-px font-mono text-[10px] text-fg-2"
                        style={{ left: pct(hover) }}
                    >
                        {fmtClock(hover)}
                    </span>
                )}
            </div>

            <div className="flex shrink-0 items-center gap-0.5">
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
                onClick={onFullscreen}
                aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] text-fg-2 hover:bg-ink-3 hover:text-fg"
            >
                {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
        </div>
    );
}
