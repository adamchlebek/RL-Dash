/**
 * Time to ball: how soon each player could reach the ball, per 15 Hz track
 * sample. Computed here from the track (position, velocity, facing, boost —
 * all already stored) rather than stored by the parser, so the model can be
 * re-tuned without re-parsing. Storing it as a deciseconds column would add
 * ~9.5 KB gzipped per game (~2 % of a v5 analysis); computing it costs ~100 ms
 * per 2v2 game (`ttbTable`, ~5,500 samples × 4 players).
 *
 * Sanity on 16 demo games: 0.5 s before a touch, the lowest-TTB player is the
 * one who touches it 72 % of the time (nearest-car baseline: 61 %); 1 s before:
 * 65 % (nearest: 48 %). The toucher's own TTB 0.5 s out is a little
 * pessimistic: median +0.10 s, p90 +0.9 s (real players beat the turn/aerial
 * allowances).
 *
 * Model (deliberately simple, documented so it can be calibrated later):
 *  1. Ball path: `predictBallPath` (gravity −650, floor/wall/ceiling bounces
 *     with restitution 0.6, goal mouths open), every 1/30 s for 4 s.
 *  2. For each future ball point (τ seconds ahead) the car needs:
 *      - turn:  `TURN_S_PER_RAD` × the angle between its nose and the target
 *               (≈1 s to turn around), on the ground plane;
 *      - drive: 1-D straight-line acceleration from its current speed along
 *               that direction (RLBot constants: throttle 1,600 uu/s² at rest
 *               falling linearly to 160 at 1,400 and 0 at 1,410; boost
 *               +991.67 uu/s² while boost > 0, burning 33.3 boost/s; max
 *               2,300) to cover the ground distance minus `REACH` (ball radius
 *               + half a car);
 *      - rise:  for a ball above `JUMP_REACH`, an aerial: needs ≥ `AERIAL_MIN_BOOST`
 *               boost and t_up = time to climb with 450 uu/s initial + 600 uu/s²
 *               net (a fast aerial reaches 1,000 uu in ~1.2 s); balls between
 *               ground reach and `JUMP_REACH` add a jump (h / 900 s). Climbing
 *               happens while driving, so the requirement is max(turn + drive, t_up).
 *     The TTB is the first τ the car meets, or null (≥ `HORIZON`).
 * Absent (demolished) cars get null.
 */
import type { Ball, Car, FrameTrack } from './track';

export const TTB_CONSTANTS = {
    HORIZON: 4,
    STEP: 1 / 30,
    GRAVITY: -650,
    RESTITUTION: 0.6,
    BALL_RADIUS: 92.75,
    /** Ground distance at which a car touches the ball (ball radius + ~half a car). */
    REACH: 140,
    /** Ball centre height a grounded car reaches without jumping. */
    GROUND_REACH: 160,
    /** Ball centre height reachable with a jump (no boost). */
    JUMP_REACH: 300,
    AERIAL_MIN_BOOST: 15,
    TURN_S_PER_RAD: 0.33,
    MAX_SPEED: 2300,
    BOOST_ACCEL: 991.667,
    BOOST_PER_S: 33.3,
    BRAKE: 3500
} as const;

const C = TTB_CONSTANTS;

export interface BallPoint {
    t: number;
    x: number;
    y: number;
    z: number;
}

/** Simple ball path: gravity plus planar bounces (floor, side/back walls outside the goal mouths, ceiling). */
export function predictBallPath(ball: Ball, horizon: number = C.HORIZON, step: number = C.STEP): BallPoint[] {
    let { x, y, z, vx, vy, vz } = ball;
    const out: BallPoint[] = [{ t: 0, x, y, z }];
    const R = C.BALL_RADIUS;
    const sub = 4;
    const h = step / sub;
    for (let t = step; t <= horizon + 1e-9; t += step) {
        for (let k = 0; k < sub; k++) {
            vz += C.GRAVITY * h;
            x += vx * h;
            y += vy * h;
            z += vz * h;
            if (z < R) {
                z = R;
                vz = Math.abs(vz) * C.RESTITUTION;
                if (vz < 60) vz = 0;
            }
            if (z > 2044 - R) {
                z = 2044 - R;
                vz = -Math.abs(vz) * C.RESTITUTION;
            }
            if (Math.abs(x) > 4096 - R) {
                x = Math.sign(x) * (4096 - R);
                vx = -vx * C.RESTITUTION;
            }
            const inMouth = Math.abs(x) < 893 - R && z < 643 - R;
            if (!inMouth && Math.abs(y) > 5120 - R) {
                y = Math.sign(y) * (5120 - R);
                vy = -vy * C.RESTITUTION;
            }
        }
        out.push({ t, x, y, z });
    }
    return out;
}

/** Throttle acceleration (uu/s²) at forward speed v (RLBot wiki). */
function throttleAccel(v: number): number {
    if (v < 0) return C.BRAKE;
    if (v >= 1410) return 0;
    if (v >= 1400) return 160 * (1 - (v - 1400) / 10);
    return 1600 - (1440 * v) / 1400;
}

/** Distance covered driving straight for `time` from speed v0 with `boost` in the tank. */
export function driveDistance(v0: number, boost: number, time: number, dt = 1 / 60): number {
    let v = v0;
    let b = boost;
    let d = 0;
    for (let t = 0; t < time - 1e-9; t += dt) {
        const step = Math.min(dt, time - t);
        let a = throttleAccel(v);
        if (b > 0 && v < C.MAX_SPEED) {
            a += C.BOOST_ACCEL;
            b -= C.BOOST_PER_S * step;
        }
        v = Math.min(C.MAX_SPEED, v + a * step);
        d += v * step;
    }
    return d;
}

/**
 * driveDistance tabulated: start speed every 50 uu/s × boost every 5 × time
 * every STEP up to HORIZON (≈120k floats, built once), linearly interpolated in time.
 */
const V_STEP = 50;
const B_STEP = 5;
let table: Float32Array[] | null = null;
const NT = Math.round(C.HORIZON / C.STEP) + 1;
const NB = 100 / B_STEP + 1;

function distanceTable(): Float32Array[] {
    if (table) return table;
    table = [];
    const sub = 4;
    for (let vi = 0; vi * V_STEP <= C.MAX_SPEED; vi++) {
        for (let bi = 0; bi < NB; bi++) {
            const row = new Float32Array(NT);
            let v = vi * V_STEP;
            let b = bi * B_STEP;
            let d = 0;
            const h = C.STEP / sub;
            for (let k = 1; k < NT; k++) {
                for (let j = 0; j < sub; j++) {
                    let a = throttleAccel(v);
                    if (b > 0 && v < C.MAX_SPEED) {
                        a += C.BOOST_ACCEL;
                        b -= C.BOOST_PER_S * h;
                    }
                    v = Math.min(C.MAX_SPEED, v + a * h);
                    d += v * h;
                }
                row[k] = d;
            }
            table.push(row);
        }
    }
    return table;
}

/** Tabulated driveDistance (start speed and boost rounded to the grid). */
export function reachable(v0: number, boost: number, time: number): number {
    const tb = distanceTable();
    const vi = Math.max(0, Math.min(Math.round(v0 / V_STEP), Math.floor(C.MAX_SPEED / V_STEP)));
    const bi = Math.max(0, Math.min(Math.round(boost / B_STEP), NB - 1));
    const row = tb[vi * NB + bi];
    const f = Math.max(0, Math.min(time / C.STEP, NT - 1));
    const k = Math.floor(f);
    return k >= NT - 1 ? row[NT - 1] : row[k] + (row[k + 1] - row[k]) * (f - k);
}

/** Seconds to climb to ball-centre height z (null = can't reach it). */
function riseTime(z: number, boost: number): number | null {
    if (z <= C.GROUND_REACH) return 0;
    if (z <= C.JUMP_REACH) return (z - C.GROUND_REACH) / 900 + 0.1;
    if (boost < C.AERIAL_MIN_BOOST) return null;
    const h = z - 50;
    // 450 t + 300 t² = h
    return (-450 + Math.sqrt(450 * 450 + 4 * 300 * h)) / (2 * 300);
}

/** Time for `car` to reach the ball following `path`, or null within the horizon. */
export function timeToBall(car: Car, path: BallPoint[]): number | null {
    if (!car.present) return null;
    const fx = car.fwd ? car.fwd.x : car.vx;
    const fy = car.fwd ? car.fwd.y : car.vy;
    const fl = Math.hypot(fx, fy);
    for (const p of path) {
        const dx = p.x - car.x;
        const dy = p.y - car.y;
        const dist = Math.hypot(dx, dy);
        const need = Math.max(0, dist - C.REACH);
        const rise = riseTime(p.z, car.boost);
        if (rise == null) continue;
        let turn = 0;
        let v0 = 0;
        if (dist > 1) {
            const ux = dx / dist;
            const uy = dy / dist;
            v0 = car.vx * ux + car.vy * uy;
            if (fl > 1e-3) {
                const cos = Math.max(-1, Math.min(1, (fx * ux + fy * uy) / fl));
                turn = Math.acos(cos) * C.TURN_S_PER_RAD;
            }
        }
        if (turn >= p.t) continue;
        // While turning the car keeps (roughly) its speed toward the target, never negative.
        const reach = reachable(Math.max(0, v0), car.boost, p.t - turn);
        if (reach >= need && rise <= p.t) return p.t;
    }
    return null;
}

/**
 * TTB for every player at every track sample (null = not within the horizon /
 * absent). `every` > 1 computes only every n-th sample (others copy the last).
 */
export function ttbTable(track: FrameTrack, every = 1): (number | null)[][] {
    const out = track.players.map(() => new Array<number | null>(track.n).fill(null));
    for (let i = 0; i < track.n; i += every) {
        const path = predictBallPath(track.ball(i));
        for (const p of track.players) {
            const v = timeToBall(track.car(p.idx, i), path);
            for (let k = i; k < Math.min(track.n, i + every); k++) out[p.idx][k] = v;
        }
    }
    return out;
}

/**
 * Seconds for `car` to reach a fixed point (a predicted landing spot, a goal
 * crossing), same model as timeToBall with the target standing still; null if
 * not within `horizon`.
 */
export function timeToPoint(car: Car, p: { x: number; y: number; z: number }, horizon: number = C.HORIZON): number | null {
    if (!car.present) return null;
    const dx = p.x - car.x;
    const dy = p.y - car.y;
    const dist = Math.hypot(dx, dy);
    const need = Math.max(0, dist - C.REACH);
    const rise = riseTime(p.z, car.boost);
    if (rise == null) return null;
    let turn = 0;
    let v0 = 0;
    if (dist > 1) {
        const fx = car.fwd ? car.fwd.x : car.vx;
        const fy = car.fwd ? car.fwd.y : car.vy;
        const fl = Math.hypot(fx, fy);
        v0 = (car.vx * dx + car.vy * dy) / dist;
        if (fl > 1e-3) turn = Math.acos(Math.max(-1, Math.min(1, (fx * dx + fy * dy) / (fl * dist)))) * C.TURN_S_PER_RAD;
    }
    for (let t = C.STEP; t <= horizon + 1e-9; t += C.STEP) {
        if (t <= turn) continue;
        if (rise <= t && reachable(Math.max(0, v0), car.boost, t - turn) >= need) return t;
    }
    return null;
}

/** The ball path from an explicit state (e.g. a touch's after-state). */
export function pathFrom(at: { x: number; y: number; z: number }, vel: { x: number; y: number; z: number }, horizon: number = C.HORIZON): BallPoint[] {
    return predictBallPath({ x: at.x, y: at.y, z: at.z, vx: vel.x, vy: vel.y, vz: vel.z, spin: null }, horizon);
}

/**
 * TTB of every player at one track sample, computed on demand and cached
 * (cheaper than the whole table when only a few hundred moments need it).
 */
export function ttbSampler(track: FrameTrack): (i: number) => (number | null)[] {
    const cache = new Map<number, (number | null)[]>();
    return (i: number) => {
        let row = cache.get(i);
        if (!row) {
            const path = predictBallPath(track.ball(i));
            row = track.players.map((p) => timeToBall(track.car(p.idx, i), path));
            cache.set(i, row);
        }
        return row;
    };
}
