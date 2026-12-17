/**
 * Decoded frame track (parser `track`, v3+) with team-relative geometry.
 *
 * "Team frame": every position is flipped so the team in question defends −y
 * (blue already does in world space; orange is rotated 180° about z). So for
 * any player, `ny < −THIRD` is their own defensive third and `vy < 0` is
 * moving back toward their own goal.
 */
import type { Track } from '../parser/types';

export const HALF_LENGTH = 5120;
export const HALF_WIDTH = 4096;
/** Thirds split the 10,240 uu pitch at ±1,707. */
export const THIRD = HALF_LENGTH / 3;
export const GOAL_HALF_WIDTH = 893;

export type Zone = 'def' | 'mid' | 'off';

export interface Car {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    boost: number;
    present: boolean;
    boosting: boolean;
    /** Parser heuristic: near the floor, or hugging a wall / the ceiling with little vertical speed. */
    grounded: boolean;
    /** A dodge (flip) is active. */
    dodging: boolean;
}

export interface Ball {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
}

export interface TrackPlayer {
    /** JSON of the remote id (same key ingest uses). */
    key: string;
    team: 0 | 1;
    name: string | null;
    idx: number;
}

export class FrameTrack {
    readonly t: Float64Array;
    readonly n: number;
    readonly players: TrackPlayer[];
    readonly live: [number, number][];
    /** Whether the trained threat model ran (2v2 only). */
    readonly hasThreat: boolean;
    private readonly raw: Track;
    private readonly liveMask: Uint8Array;

    constructor(track: Track) {
        this.raw = track;
        this.t = Float64Array.from(track.t);
        this.n = track.t.length;
        this.live = track.live ?? [];
        this.players = track.players.map((p, idx) => ({
            key: JSON.stringify(p.player_id ?? null),
            team: p.is_team_0 ? 0 : 1,
            name: p.name,
            idx
        }));
        this.liveMask = new Uint8Array(this.n);
        let s = 0;
        for (let i = 0; i < this.n; i++) {
            const t = this.t[i];
            while (s < this.live.length && this.live[s][1] < t) s++;
            if (s < this.live.length && t >= this.live[s][0] && t <= this.live[s][1]) this.liveMask[i] = 1;
        }
        let threatSamples = 0;
        for (let i = 0; i < this.n; i++) if (track.threat[2 * i] >= 0) threatSamples++;
        this.hasThreat = threatSamples > this.n * 0.2;
    }

    /** Index of the last sample at or before `time` (0 if none). */
    at(time: number): number {
        let lo = 0;
        let hi = this.n - 1;
        if (time <= this.t[0]) return 0;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (this.t[mid] <= time) lo = mid;
            else hi = mid - 1;
        }
        return lo;
    }

    isLive(i: number): boolean {
        return this.liveMask[i] === 1;
    }

    /** The live span containing `time`, if any. */
    spanOf(time: number): [number, number] | null {
        for (const s of this.live) if (time >= s[0] - 0.05 && time <= s[1] + 0.05) return s;
        return null;
    }

    ball(i: number): Ball {
        const b = this.raw.ball;
        const o = i * 6;
        return { x: b[o], y: b[o + 1], z: b[o + 2], vx: b[o + 3] * 10, vy: b[o + 4] * 10, vz: b[o + 5] * 10 };
    }

    car(p: number, i: number): Car {
        const c = this.raw.players[p].cars;
        const o = i * 8;
        const f = c[o + 7];
        return {
            x: c[o],
            y: c[o + 1],
            z: c[o + 2],
            vx: c[o + 3] * 10,
            vy: c[o + 4] * 10,
            vz: c[o + 5] * 10,
            boost: c[o + 6],
            present: (f & 1) === 1,
            boosting: (f & 2) === 2,
            grounded: (f & 4) === 4,
            dodging: (f & 8) === 8
        };
    }

    /** Trained threat V for `team` at sample i, or null if unavailable. */
    threat(team: 0 | 1, i: number): number | null {
        const v = this.raw.threat[2 * i + team];
        return v >= 0 ? v / 1000 : null;
    }
}

/** Flip a world point/vector into `team`'s frame (own goal at −y). */
export const sgn = (team: 0 | 1) => (team === 0 ? 1 : -1);

export function zoneOf(ny: number): Zone {
    return ny < -THIRD ? 'def' : ny > THIRD ? 'off' : 'mid';
}

export const dist2 = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
export const dist3 = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Speed of `car` toward `target` (uu/s, negative = moving away). */
export function closingSpeed(car: Car, target: { x: number; y: number; z?: number }): number {
    const dx = target.x - car.x;
    const dy = target.y - car.y;
    const d = Math.hypot(dx, dy) || 1;
    return (car.vx * dx + car.vy * dy) / d;
}
