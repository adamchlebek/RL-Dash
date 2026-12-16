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
