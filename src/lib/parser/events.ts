/**
 * Typed decoders for the v5 event lists (`game_events`, `ball_touches`; see
 * parser/src/stream.rs and parser/src/touches.rs for exact sources). Rows are
 * decoded by column name, so later parser versions can append columns. Both
 * return null for analyses older than v5.
 *
 * Players are roster indices: `analysis.track.players[i]`, `players_meta[i]`.
 * Times are replay seconds (same clock as the track and every other event).
 * World frame: team 0 (blue) defends −y.
 */
import type { Analysis, BallTouches, GameEventList, GameEvents } from './types';

export interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/** Column accessor for one list: `get(row, 'name')`, undefined if the column doesn't exist. */
function cols(columns: string[] | undefined) {
    const idx = new Map((columns ?? []).map((c, i) => [c, i]));
    return (row: number[], name: string): number => {
        const i = idx.get(name);
        return i == null ? NaN : row[i];
    };
}

const opt = (v: number) => (v == null || Number.isNaN(v) || v < 0 ? null : v);
const who = (v: number) => (v == null || Number.isNaN(v) || v < 0 ? null : v);

/** A change of one of the game's own scoreboard counters (TAGame.PRI_TA:*). */
export interface CounterEvent {
    t: number;
    player: number | null;
    /** e.g. 'ball_touches', 'shots', 'saves', 'epic_saves', 'clears', 'centers', 'aerial_hits', 'car_touches', 'first_touches', 'flip_resets', … */
    kind: string;
    delta: number;
}

/** MatchScore change: +2 touch, +10 center/shot, +20 clear, +50 save/assist, +75 epic save, +100 goal, … */
export interface ScoreEvent {
    t: number;
    player: number | null;
    delta: number;
}

/** Ball_TA:HitTeamNum changed: `team` touched last now (a possession flip). */
export interface PossessionFlip {
    t: number;
    team: 0 | 1;
    /** First touch after a kickoff. */
    kickoff: boolean;
}

/** The game's goal explosion: where the ball centre was when the goal registered (|y| ≈ 5,120 + radius). */
export interface GoalPoint {
    t: number;
    at: Vec3;
    scorer: number | null;
    /** Scoring team (team 0 scores on +y). */
    team: 0 | 1;
}

/** Car-to-car contact from paired PRI CarTouches increments. `a` drove into `b` harder. */
export interface Bump {
    t: number;
    a: number;
    b: number;
    sameTeam: boolean;
    aSpeed: number;
    bSpeed: number;
    aBoost: number;
    bBoost: number;
    /** Velocity component toward the other car on the frame before contact (uu/s). */
    aClosing: number;
    bClosing: number;
    /** Both counters moved within one frame (false: one side paired with the nearest car). */
    exact: boolean;
}

/** AirActivateCount reset: the game re-armed in-air actions = landing after an air boost/dodge/double jump. */
export interface AirReset {
    t: number;
    player: number;
    at: Vec3;
    /** Wheel-contact estimate at that frame. */
    surface: 'floor' | 'wall' | 'air' | 'unknown';
}

/** Exact double jump with the impulse the game applied (world frame). */
export interface DoubleJump {
    t: number;
    player: number;
    impulse: Vec3;
}

export interface Kickoff {
    /** Countdown hit 0: cars released. */
    go: number;
    /** Countdown showed 3 (null if not replicated). */
    countdown: number | null;
    /** bBallHasBeenHit (null if nobody touched it, e.g. time ran out). */
    firstTouch: number | null;
    firstTeam: 0 | 1 | null;
    /** From the MatchFirstTouches counter (null if not replicated). */
    firstPlayer: number | null;
    round: number | null;
}

export interface DistractedSpan {
    player: number;
    start: number;
    end: number;
}

export interface Demo {
    t: number;
    attacker: number;
    victim: number;
    /** Victim's boost (0–100) on the frame before the demo. */
    victimBoost: number;
    attackerSpeed: number;
    victimSpeed: number;
    at: Vec3;
    /** Victim's new car spawned (null if not seen before the replay ended). */
    respawn: number | null;
}

/** Car_TA:DodgesRefreshedCounter increment: a real flip reset. */
export interface FlipReset {
    t: number;
    player: number;
    at: Vec3;
}

export interface DecodedGameEvents {
    counterKinds: string[];
    counters: CounterEvent[];
    score: ScoreEvent[];
    possession: PossessionFlip[];
    goals: GoalPoint[];
    bumps: Bump[];
    airResets: AirReset[];
    doubleJumps: DoubleJump[];
    kickoffs: Kickoff[];
    distracted: DistractedSpan[];
    demos: Demo[];
    flipResets: FlipReset[];
}

const SURFACES = ['floor', 'wall', 'air'] as const;

export function gameEvents(analysis: Pick<Analysis, 'game_events'>): DecodedGameEvents | null {
    const g: GameEvents | undefined = analysis.game_events;
    if (!g) return null;
    const list = <T>(name: GameEventList, f: (get: (r: number[], c: string) => number, r: number[]) => T): T[] => {
        const get = cols(g.columns?.[name]);
        return (g[name] ?? []).map((r) => f(get, r));
    };
    const v3 = (get: (r: number[], c: string) => number, r: number[], px = 'x', py = 'y', pz = 'z'): Vec3 => ({ x: get(r, px), y: get(r, py), z: get(r, pz) });
    return {
        counterKinds: g.counter_kinds ?? [],
        counters: list('counters', (get, r) => ({ t: get(r, 't'), player: who(get(r, 'player')), kind: g.counter_kinds[get(r, 'kind')] ?? 'unknown', delta: get(r, 'delta') })),
        score: list('score', (get, r) => ({ t: get(r, 't'), player: who(get(r, 'player')), delta: get(r, 'delta') })),
        possession: list('possession', (get, r) => ({ t: get(r, 't'), team: get(r, 'team') === 1 ? 1 : 0, kickoff: get(r, 'kickoff') === 1 })),
        goals: list('goals', (get, r) => ({ t: get(r, 't'), at: v3(get, r), scorer: who(get(r, 'scorer')), team: get(r, 'team') === 1 ? 1 : 0 })),
        bumps: list('bumps', (get, r) => ({
            t: get(r, 't'),
            a: get(r, 'a'),
            b: get(r, 'b'),
            sameTeam: get(r, 'same_team') === 1,
            aSpeed: get(r, 'a_speed'),
            bSpeed: get(r, 'b_speed'),
            aBoost: get(r, 'a_boost'),
            bBoost: get(r, 'b_boost'),
            aClosing: get(r, 'a_closing'),
            bClosing: get(r, 'b_closing'),
            exact: get(r, 'exact') === 1
        })),
        airResets: list('air_resets', (get, r) => ({ t: get(r, 't'), player: get(r, 'player'), at: v3(get, r), surface: SURFACES[get(r, 'surface')] ?? 'unknown' })),
        doubleJumps: list('double_jumps', (get, r) => ({ t: get(r, 't'), player: get(r, 'player'), impulse: v3(get, r, 'ix', 'iy', 'iz') })),
        kickoffs: list('kickoffs', (get, r) => {
            const team = get(r, 'first_team');
            return {
                go: get(r, 'go_t'),
                countdown: opt(get(r, 'countdown_t')),
                firstTouch: opt(get(r, 'first_touch_t')),
                firstTeam: team === 0 || team === 1 ? team : null,
                firstPlayer: who(get(r, 'first_player')),
                round: opt(get(r, 'round'))
            };
        }),
        distracted: list('distracted', (get, r) => ({ player: get(r, 'player'), start: get(r, 'start'), end: get(r, 'end') })),
        demos: list('demos', (get, r) => ({
            t: get(r, 't'),
            attacker: get(r, 'attacker'),
            victim: get(r, 'victim'),
            victimBoost: get(r, 'victim_boost'),
            attackerSpeed: get(r, 'attacker_speed'),
            victimSpeed: get(r, 'victim_speed'),
            at: v3(get, r),
            respawn: opt(get(r, 'respawn_t'))
        })),
        flipResets: list('flip_resets', (get, r) => ({ t: get(r, 't'), player: get(r, 'player'), at: v3(get, r) }))
    };
}

export type ContactRegion = 'unknown' | 'nose' | 'roof' | 'side' | 'underside' | 'back' | 'corner';

/**
 * Ball-only prediction from a touch (subtr-actor ballistics, no further touches):
 *  - 'goal':  crosses a goal plane inside the mouth within 4 s with ≤ 2 bounces; `at` = crossing
 *             point (at.y = ±5,120: + is orange's goal, i.e. team 0 scores)
 *  - 'land':  otherwise the first floor landing within 3 s
 *  - 'roll':  a ball rolling on the floor from the start: where it is after 1 s
 *  - 'none':  none of these (e.g. along a wall): where it is after 3 s
 */
export interface BallPrediction {
    kind: 'none' | 'goal' | 'land' | 'roll';
    at: Vec3;
    /** Seconds after the touch. */
    t: number;
    /** Surface bounces before `at`. */
    bounces: number;
}

const PRED_KINDS = ['none', 'goal', 'land', 'roll'] as const;

export interface BallTouch {
    t: number;
    player: number;
    /** Seconds between the before/after ball states (one replay frame, ~0.046 s). */
    dt: number;
    /** Frame of the after-state minus the reported touch frame (0 = impulse on the reported frame). */
    lag: number;
    /** Ball position just before the touch. */
    at: Vec3;
    /** Ball velocity (uu/s) and spin (rad/s) just before / just after. */
    velIn: Vec3;
    spinIn: Vec3;
    velOut: Vec3;
    spinOut: Vec3;
    /** Closest point on the car's hitbox, hitbox-local uu (x forward, y right, z up). */
    contact: Vec3;
    region: ContactRegion;
    /** Ball surface to hitbox distance at the read frame (≈0 = clean read). */
    gap: number;
    /** Where the ball goes after the touch. */
    after: BallPrediction;
    /** Where it would have gone without the touch. */
    without: BallPrediction;
}

export function ballTouches(analysis: Pick<Analysis, 'ball_touches'>): BallTouch[] | null {
    const b: BallTouches | undefined = analysis.ball_touches;
    if (!b) return null;
    const get = cols(b.columns);
    const v = (r: number[], x: string, y: string, z: string, scale = 1): Vec3 => ({ x: get(r, x) * scale, y: get(r, y) * scale, z: get(r, z) * scale });
    const pred = (r: number[], p: 'p0' | 'p1'): BallPrediction => ({
        kind: PRED_KINDS[get(r, `${p}_kind`)] ?? 'none',
        at: v(r, `${p}_x`, `${p}_y`, `${p}_z`),
        t: get(r, `${p}_t`),
        bounces: get(r, `${p}_bounces`)
    });
    return b.rows.map((r) => ({
        t: get(r, 't'),
        player: get(r, 'player'),
        dt: get(r, 'dt'),
        lag: get(r, 'lag'),
        at: v(r, 'bx', 'by', 'bz'),
        velIn: v(r, 'vx0', 'vy0', 'vz0'),
        spinIn: v(r, 'wx0', 'wy0', 'wz0', 0.1),
        velOut: v(r, 'vx1', 'vy1', 'vz1'),
        spinOut: v(r, 'wx1', 'wy1', 'wz1', 0.1),
        contact: v(r, 'cx', 'cy', 'cz'),
        region: (b.regions?.[get(r, 'region')] ?? 'unknown') as ContactRegion,
        gap: get(r, 'gap'),
        after: pred(r, 'p1'),
        without: pred(r, 'p0')
    }));
}
