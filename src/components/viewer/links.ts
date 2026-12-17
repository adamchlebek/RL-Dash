/**
 * Links into the 3D viewer at /games/[id]/watch.
 *
 * Times are replay seconds, the same clock as GameEvent.time.
 *   t        the exact event time; the viewer opens 8s before it and marks it on the timeline
 *   clip     loop [start, end]; defaults to t-8 → t+4 when t is given
 *   player   GamePlayer id to follow
 *   moments  that player's events of this type (every one in the game without player),
 *            played back to back as a montage; fifty matches either side, assist =
 *            goals they set up. With clip=off: the whole game, the moments as chapters (n / p)
 *   cam      camera to open with: player, ball, car, broadcast, topdown or free
 */
import type { CamMode } from './types';

export const MOMENT_TYPES = [
    'goal',
    'shot',
    'save',
    'demo',
    'flick',
    'flip_reset',
    'air_dribble',
    'one_timer',
    'wall_shot',
    'touch-hard',
    'pass',
    'fifty',
    /** Goals the player assisted (chapters only). */
    'assist'
] as const;

export type MomentType = (typeof MOMENT_TYPES)[number];

export type WatchOptions = {
    t?: number;
    clip?: [number, number] | false;
    player?: string;
    moments?: MomentType;
    cam?: CamMode;
};

/** Build-up shown before a moment, and how long a clip runs after it. */
export const CLIP_BEFORE = 8;
export const CLIP_AFTER = 4;

export function watchHref(gameId: string, opts: WatchOptions = {}): string {
    const q = new URLSearchParams();
    if (opts.t != null) q.set('t', opts.t.toFixed(2));
    if (opts.clip) q.set('clip', `${opts.clip[0].toFixed(2)}-${opts.clip[1].toFixed(2)}`);
    if (opts.clip === false) q.set('clip', 'off');
    if (opts.player) q.set('player', opts.player);
    if (opts.moments) q.set('moments', opts.moments);
    if (opts.cam) q.set('cam', opts.cam);
    const s = q.toString();
    return `/games/${gameId}/watch${s ? `?${s}` : ''}`;
}

export function isMomentType(v: unknown): v is MomentType {
    return typeof v === 'string' && (MOMENT_TYPES as readonly string[]).includes(v);
}

export const CAM_IDS: readonly CamMode[] = [
    'player',
    'ball',
    'car',
    'broadcast',
    'topdown',
    'free'
];

export function isCamMode(v: unknown): v is CamMode {
    return typeof v === 'string' && (CAM_IDS as readonly string[]).includes(v);
}

/**
 * A cross-game highlight reel at /reel: clips from any games played back to back in the 3D
 * viewer (each clip runs CLIP_BEFORE s before `t` to CLIP_AFTER s after, following `player`
 * when given). Used by the AI chat's compilations and anywhere a list of moments spans games.
 *
 *   /reel?c=<gameId>~<t>[~<gamePlayerId>],...&title=<text>
 */
export type ReelClip = { gameId: string; t: number; player?: string | null; label?: string };

/** Most clips a reel link carries (URL length and watch time). */
export const REEL_MAX = 25;

export function reelHref(clips: ReelClip[], title?: string): string {
    const c = clips
        .slice(0, REEL_MAX)
        .map((x) => [x.gameId, x.t.toFixed(2), x.player ?? ''].filter((v, i) => i < 2 || v).join('~'))
        .join(',');
    const q = new URLSearchParams({ c });
    if (title) q.set('title', title.slice(0, 80));
    return `/reel?${q.toString()}`;
}

/** Parses reelHref's `c` param; skips malformed entries. */
export function parseReel(c: string | null | undefined): ReelClip[] {
    if (!c) return [];
    return c
        .split(',')
        .map((s) => s.split('~'))
        .filter((p) => p.length >= 2 && /^[0-9a-f-]{8,}$/i.test(p[0]) && Number.isFinite(Number(p[1])))
        .slice(0, REEL_MAX)
        .map((p) => ({ gameId: p[0], t: Number(p[1]), player: p[2] || null }));
}
