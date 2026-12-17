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
    /** Boost component active (v4+: and the tank not empty). */
    boosting: boolean;
    /**
     * Wheels on a surface. v4+ tracks: estimated from the car's distance to the
     * floor / ramp / wall / ceiling AND its roof pointing away from it (so a car
     * on its roof or side isn't "on its wheels"), and not just jumped off
     * (parser plays::wheel_contact). v3 tracks: a position-only guess.
     */
    grounded: boolean;
    /** v4+: on a wall, ramp or the ceiling rather than the floor (always false on v3 tracks). */
    onWall: boolean;
    /** v4+: jump component active (always false on v3 tracks). */
    jumping: boolean;
    /** v4+: double-jump component active. */
    doubleJumping: boolean;
    /** v4+: handbrake / powerslide held. */
    powerslide: boolean;
    /** v4+: replicated throttle and steer, −1..1 in steps of 0.25 (0 when not replicated / v3). */
    throttle: number;
    steer: number;
    /** v4+: direction of the active dodge from its torque, null when not dodging (or v3). */
    dodgeDir: DodgeDir | null;
    /** v4+: supersonic (inferred in the parser with the game's 2,200 / 2,100 hysteresis); v3: speed ≥ 2,200. */
    supersonic: boolean;
    /** v4+: airborne with a flip / double jump still in reserve (parser car_events::FlipState). */
    flipAvailable: boolean;
    /** A dodge (flip) is active. */
    dodging: boolean;
    /** v4+: unit vector the car's nose points along (world frame); null on v3 tracks. */
    fwd: Vec3 | null;
    /** v4+: unit vector out of the car's roof; null on v3 tracks. */
    up: Vec3 | null;
}

export type DodgeDir = 'forward' | 'diagonal' | 'side' | 'backDiagonal' | 'back';
const DODGE_DIRS: (DodgeDir | null)[] = [null, 'forward', 'diagonal', 'side', 'backDiagonal', 'back'];

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

const RAD = Math.PI / 180;

/**
 * Inverse of the parser's `orientation` (parser/src/plays.rs): forward from
 * yaw/pitch, then the roof rotated `roll` about the nose from "level" (world
 * +z with the forward component removed).
 */
export function axesFrom(yawDeg: number, pitchDeg: number, rollDeg: number): { fwd: Vec3; up: Vec3 } {
    const [cy, sy, cp, sp, cr, sr] = [Math.cos(yawDeg * RAD), Math.sin(yawDeg * RAD), Math.cos(pitchDeg * RAD), Math.sin(pitchDeg * RAD), Math.cos(rollDeg * RAD), Math.sin(rollDeg * RAD)];
    const f = { x: cp * cy, y: cp * sy, z: sp };
    let l = { x: -f.x * f.z, y: -f.y * f.z, z: 1 - f.z * f.z };
    if (l.x * l.x + l.y * l.y + l.z * l.z < 1e-6) l = { x: 1 - f.x * f.x, y: -f.y * f.x, z: -f.z * f.x };
    const ln = Math.hypot(l.x, l.y, l.z) || 1;
    l = { x: l.x / ln, y: l.y / ln, z: l.z / ln };
    const side = { x: f.y * l.z - f.z * l.y, y: f.z * l.x - f.x * l.z, z: f.x * l.y - f.y * l.x };
    return { fwd: f, up: { x: l.x * cr + side.x * sr, y: l.y * cr + side.y * sr, z: l.z * cr + side.z * sr } };
}

/**
 * How squarely the car's nose points at (tx, ty) on the ground plane: cosine
 * of the angle, 1 = straight at it, −1 = straight away. Null without
 * orientation (v3 tracks) or when the nose points straight up/down.
 */
export function facing(car: Car, tx: number, ty: number): number | null {
    if (!car.fwd) return null;
    const fh = Math.hypot(car.fwd.x, car.fwd.y);
    const d = Math.hypot(tx - car.x, ty - car.y);
    if (fh < 0.2 || d < 1) return null;
    return (car.fwd.x * (tx - car.x) + car.fwd.y * (ty - car.y)) / (fh * d);
}

export interface Ball {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    /** v4+: angular velocity (rad/s, world frame); null on v3 tracks. */
    spin: Vec3 | null;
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
    /** Samples per second. */
    readonly hz: number;
    readonly players: TrackPlayer[];
    readonly live: [number, number][];
    /** Whether the trained threat model ran (2v2 only). */
    readonly hasThreat: boolean;
    /** v4+ tracks carry car orientation and the wheel-contact estimate. */
    readonly hasOrientation: boolean;
    private readonly raw: Track;
    private readonly liveMask: Uint8Array;
    private readonly stride: number;
    private readonly ballStride: number;

    constructor(track: Track) {
        this.raw = track;
        this.stride = track.car_columns?.length || 8;
        this.ballStride = track.ball_columns?.length || 6;
        this.hasOrientation = this.stride >= 11 && track.car_columns[8] === 'yaw';
        this.t = Float64Array.from(track.t);
        this.n = track.t.length;
        this.hz = track.hz || 15;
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
        const o = i * this.ballStride;
        const spin = this.ballStride >= 9 ? { x: b[o + 6] / 10, y: b[o + 7] / 10, z: b[o + 8] / 10 } : null;
        return { x: b[o], y: b[o + 1], z: b[o + 2], vx: b[o + 3] * 10, vy: b[o + 4] * 10, vz: b[o + 5] * 10, spin };
    }

    car(p: number, i: number): Car {
        const c = this.raw.players[p].cars;
        const o = i * this.stride;
        const f = c[o + 7];
        const ax = this.hasOrientation && (f & 1) === 1 ? axesFrom(c[o + 8], c[o + 9], c[o + 10]) : null;
        // v4 `ctl`: dodge·81 + (throttle+4)·9 + (steer+4), throttle/steer in −4..4 (parser plays::controls).
        const ctl = this.stride >= 12 && (f & 1) === 1 ? c[o + 11] : 40;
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
            onWall: (f & 16) === 16,
            jumping: (f & 32) === 32,
            doubleJumping: (f & 64) === 64,
            powerslide: (f & 128) === 128,
            throttle: (Math.floor((ctl % 81) / 9) - 4) / 4,
            steer: ((ctl % 9) - 4) / 4,
            dodgeDir: DODGE_DIRS[Math.floor(ctl / 81)] ?? null,
            supersonic: this.stride >= 12 ? (f & 256) === 256 : Math.hypot(c[o + 3], c[o + 4], c[o + 5]) * 10 >= 2200,
            flipAvailable: (f & 512) === 512,
            dodging: (f & 8) === 8,
            fwd: ax?.fwd ?? null,
            up: ax?.up ?? null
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
