/**
 * Everything the 3D viewer needs for one game, read from the database.
 * Shared by the full watch page (/games/[id]/watch) and the in-app modal
 * that intercepts links to it (@modal/(.)games/[id]/watch).
 */
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { fmtClock, mph } from '@/lib/format';
import { makeClock } from '@/components/game/clock';
import type {
    GameInfo,
    Moment,
    RosterPlayer,
    ViewerCamera,
    WatchInitial
} from '@/components/viewer/types';
import {
    CLIP_AFTER,
    CLIP_BEFORE,
    isCamMode,
    isMomentType,
    watchHref
} from '@/components/viewer/links';
import { linkedMoment, momentLabel, TYPE_LABEL } from '@/components/viewer/labels';
import { accentHex, primaryHex, type TeamPaint } from '@/components/viewer/palette';

type Query = Record<string, string | string[] | undefined>;

const EVENT_TYPES = [
    'goal',
    'shot',
    'save',
    'demo',
    'flick',
    'flip_reset',
    'air_dribble',
    'one_timer',
    'wall_shot',
    'pass',
    'fifty'
];

/** One query per request, however many of metadata / page / modal ask for it. */
export const loadWatchGame = cache(async (id: string) =>
    prisma.game.findUnique({
        where: { id },
        select: {
            id: true,
            playedAt: true,
            mapName: true,
            teamSize: true,
            overtime: true,
            blueScore: true,
            orangeScore: true,
            rawKey: true,
            players: {
                select: { id: true, name: true, team: true, loadout: true, camera: true },
                orderBy: [{ team: 'asc' }, { score: 'desc' }]
            },
            events: {
                // Touches feed the HUD; kickoffs only the match clock.
                where: { type: { in: [...EVENT_TYPES, 'touch', 'kickoff'] } },
                select: {
                    id: true,
                    type: true,
                    time: true,
                    playerId: true,
                    targetId: true,
                    team: true,
                    value: true,
                    tags: true
                },
                orderBy: { time: 'asc' }
            }
        }
    })
);

type WatchGame = NonNullable<Awaited<ReturnType<typeof loadWatchGame>>>;

/** "Alice & Bob" for one side. */
export function sideNames(game: Pick<WatchGame, 'players'>, team: number): string {
    return game.players
        .filter((p) => p.team === team)
        .map((p) => p.name)
        .join(' & ');
}

export function watchTitle(game: WatchGame): string {
    return `Watch ${sideNames(game, 0)} ${game.blueScore}–${game.orangeScore} ${sideNames(game, 1)}`;
}

/** Seconds of play → the scoreboard clock (regulation counts down from 5:00). */
function gameClock(elapsed: number): string {
    return elapsed < 300 ? `${fmtClock(300 - elapsed)} left` : `OT +${fmtClock(elapsed - 300)}`;
}

/** The same, as the scorebug shows it: "3:12" or "OT +0:32". */
function scoreClock(elapsed: number): string {
    return elapsed < 300 ? fmtClock(300 - elapsed) : `OT +${fmtClock(elapsed - 300)}`;
}

function num(v: string | string[] | undefined): number | undefined {
    const n = Number(Array.isArray(v) ? v[0] : v);
    return v != null && Number.isFinite(n) ? n : undefined;
}

function parseInitial(q: Query, playerIds: Set<string>): WatchInitial {
    const t = num(q.t);
    const clipRaw = typeof q.clip === 'string' ? q.clip : undefined;
    let clip: [number, number] | null = null;
    const m = clipRaw?.match(/^(-?[\d.]+)-(-?[\d.]+)$/);
    if (m && Number(m[2]) > Number(m[1])) clip = [Number(m[1]), Number(m[2])];
    else if (t != null && clipRaw !== 'off') clip = [t - CLIP_BEFORE, t + CLIP_AFTER];
    const player = typeof q.player === 'string' && playerIds.has(q.player) ? q.player : undefined;
    const moments = isMomentType(q.moments) ? q.moments : undefined;
    const cam = isCamMode(q.cam) ? q.cam : undefined;
    const montage = moments != null && t == null && clipRaw !== 'off';
    return { t, clip, player, moments, cam, montage };
}

type Json = Record<string, unknown> | null;
const obj = (v: unknown): Json =>
    v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const numOr = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** GamePlayer.loadout / .camera JSON → what the viewer draws with. */
function rosterPlayer(p: {
    id: string;
    name: string;
    team: number;
    loadout: unknown;
    camera: unknown;
}): RosterPlayer {
    const loadout = obj(p.loadout);
    const items = obj(loadout?.items);
    const item = (slot: string) => str(obj(items?.[slot])?.name);
    const paintOf = (slot: string) => str(obj(obj(items?.[slot])?.paint)?.name);
    const paint = obj(loadout?.teamPaint) as TeamPaint | null;
    const cam = obj(p.camera);
    let camera: ViewerCamera | null = null;
    if (cam && numOr(cam.fov) != null && numOr(cam.distance) != null) {
        camera = {
            fov: numOr(cam.fov)!,
            height: numOr(cam.height) ?? 100,
            pitch: numOr(cam.pitch) ?? -3,
            distance: numOr(cam.distance)!,
            stiffness: numOr(cam.stiffness) ?? 0.5,
            swivel: numOr(cam.swivel_speed) ?? 5,
            transition: numOr(cam.transition_speed),
            ballCamPct: numOr(cam.ball_cam_pct)
        };
    }
    return {
        id: p.id,
        name: p.name,
        team: p.team,
        car: str(loadout?.car) ?? item('body'),
        primary: paint ? primaryHex(p.team, paint.primary_color) : null,
        accent: paint ? accentHex(paint.accent_color) : null,
        camera,
        goalExplosion: item('goal_explosion'),
        boost: item('boost'),
        boostPaint: paintOf('boost'),
        trail: item('trail'),
        trailPaint: paintOf('trail'),
        title: str(loadout?.title)
    };
}

/** Props for <WatchClient>, i.e. ReplayViewer. */
export type ViewerData = {
    gameId: string;
    hasReplay: boolean;
    players: RosterPlayer[];
    moments: Moment[];
    touches: [number, number][];
    info: GameInfo;
    initial: WatchInitial;
};

export type WatchData = {
    game: {
        id: string;
        mapName: string | null;
        teamSize: number;
        blueScore: number;
        orangeScore: number;
        blue: string;
        orange: string;
    };
    viewer: ViewerData;
    /** What the link points at, e.g. "Alice · goal", when it names a time. */
    focusLabel: string | null;
    /** A heading for the link: the moment and its clock, or what a whole-game link follows. */
    title: string;
    /** The in-game clock at the linked moment, as the scoreboard shows it: "1:25 left" or "OT +0:32". */
    focusClock: string | null;
    /** The same spot on the full page: whole game, clip off. */
    fullHref: string;
};

/** Load a game for the viewer and read the link's query (t, clip, player, moments, cam). Null when there's no such game. */
export async function loadWatch(id: string, q: Query): Promise<WatchData | null> {
    const game = await loadWatchGame(id);
    if (!game) return null;

    const byId = new Map(game.players.map((p) => [p.id, p]));
    const index = new Map(game.players.map((p, i) => [p.id, i]));
    // Every touch, compactly, for the HUD's last-touch and possession readouts.
    const touches: [number, number][] = game.events
        .filter((e) => e.type === 'touch' && e.playerId && index.has(e.playerId))
        .map((e) => [Math.round(e.time * 100) / 100, index.get(e.playerId!)!]);
    const matchClock = makeClock(game.events);
    const moments: Moment[] = game.events
        .filter((e) => e.type !== 'kickoff' && (e.type !== 'touch' || e.tags.includes('hard_hit')))
        .map((e) => {
            const actor = e.playerId ? byId.get(e.playerId) : undefined;
            const other = e.targetId ? byId.get(e.targetId) : undefined;
            const hard = e.type === 'touch';
            return {
                id: e.id.toString(),
                type: hard ? 'touch-hard' : (e.type as Moment['type']),
                time: e.time,
                player: e.playerId,
                target: e.targetId,
                team: e.team ?? actor?.team ?? 0,
                actor: actor?.name ?? 'Unknown',
                other: other?.name ?? null,
                detail: hard && e.value != null ? `${Math.round(mph(e.value))} mph` : null,
                value: e.value,
                tags: e.type === 'goal' ? e.tags : undefined,
                clock: scoreClock(matchClock.at(e.time))
            };
        });

    const initial = parseInitial(q, new Set(byId.keys()));
    const near = initial.t != null ? linkedMoment(moments, initial.t, initial.player) : undefined;
    const focusLabel = near ? momentLabel(near) : initial.t != null ? 'Linked moment' : null;
    const focusClock = initial.t != null ? gameClock(matchClock.at(initial.t)) : null;
    const who = initial.player ? byId.get(initial.player)?.name : undefined;

    return {
        game: {
            id: game.id,
            mapName: game.mapName,
            teamSize: game.teamSize,
            blueScore: game.blueScore,
            orangeScore: game.orangeScore,
            blue: sideNames(game, 0),
            orange: sideNames(game, 1)
        },
        viewer: {
            gameId: game.id,
            hasReplay: !!game.rawKey,
            players: game.players.map(rosterPlayer),
            moments,
            touches,
            info: {
                blueScore: game.blueScore,
                orangeScore: game.orangeScore,
                overtime: game.overtime,
                mapName: game.mapName
            },
            initial
        },
        focusLabel,
        focusClock,
        title: focusLabel
            ? [focusLabel, focusClock].filter(Boolean).join(' · ')
            : who && initial.moments
              ? `${who} · ${TYPE_LABEL[initial.moments].many.toLowerCase()}`
              : initial.moments
                ? `Every ${TYPE_LABEL[initial.moments].one.toLowerCase()} in the game`
                : who
                  ? `${who} · full game`
                  : 'Full game',
        // The whole game: a montage link's full replay is the game with its moments as chapters.
        fullHref: watchHref(game.id, {
            t: initial.t,
            clip: initial.t != null || initial.moments ? false : undefined,
            player: initial.player,
            moments: initial.moments,
            cam: initial.cam
        })
    };
}
