/**
 * Per-goal classification, run at ingest on the built event rows:
 *  - style: the headline of how the goal was scored (one primary, more as extras)
 *  - finish dimensions: placement, power, range, angle, strike, build-up, defence
 *  - clutch: what it meant (game winner, equalizer, late, overtime)
 *  - blame: who was last back / low on boost when it went in
 *
 * Tags are appended after the buildup tag that stays first (UI reads tags[0]):
 *   style:<primary>, style:<extra>…, assisted | solo, clutch:<x>…,
 *   height:low|mid|high, side:near|far|middle|corner, power:soft|solid|rocket,
 *   range:close|mid|far|long, angle:central|wide|tight,
 *   strike:ground|half_volley|volley|aerial|wall|dribble, tech:flip,
 *   touch:first|settled, build:kickoff|rebound|give_and_go|cross|pass|solo|loose,
 *   def:open|touched|keeper|lane|recovering, path:bounced|post|bar|wall|ceiling
 *
 * Shot physics come from the parser's `goal_detail` (parser/src/goals.rs),
 * compacted into the goal row's `data.shot` by `goalShotFor`. Goals ingested
 * from older analyses (no shot detail) fall back to the event rows.
 */
import { makeClock } from '../components/game/clock';
import { FIELD } from './field';
import type { Analysis, GoalDetail } from './parser/types';

interface Row {
    type: string;
    time: number;
    playerId?: string | null;
    targetId?: string | null;
    team?: number | null;
    x?: number | null;
    y?: number | null;
    z?: number | null;
    ballX?: number | null;
    ballY?: number | null;
    ballZ?: number | null;
    value?: number | null;
    tags?: string[] | null;
    data?: unknown;
}

export const GOAL_STYLES = {
    flip_reset: { label: 'Flip reset', info: 'Scored after a flip reset in the air.' },
    air_dribble: { label: 'Air dribble', info: 'Scored at the end of an air dribble.' },
    ceiling: { label: 'Ceiling shot', info: 'Dropped off the ceiling and finished in the air.' },
    flick: { label: 'Flick', info: 'Scored with a flick off a dribble.' },
    double_tap: { label: 'Double tap', info: 'Shot off the backboard, then finished it in the air.' },
    pinch: { label: 'Pinch', info: 'Pinched the ball against a wall or another car to launch it in.' },
    one_timer_air: { label: 'Aerial one-timer', info: "Met a teammate's pass in the air (350+ uu up) and finished it first time." },
    one_timer_volley: { label: 'Volley one-timer', info: "Jumped to meet a teammate's pass before it landed and finished it first time." },
    one_timer: { label: 'Ground one-timer', info: "Finished a teammate's pass first time with the car on the ground." },
    wall: { label: 'Off the wall', info: 'Struck from the wall or off a wall aerial.' },
    aerial: { label: 'Aerial', info: 'Struck with the ball well off the ground (350+ uu).' },
    submarine: {
        label: 'Submarine',
        info: "Subbed: the ball went UNDER the defender. They were up in the air at the net, and the ball stayed low and slid in beneath their car."
    },
    bounce: {
        label: 'Bounce shot',
        info: 'Hit into the ground so it bounced up and over the goalie or defender who tried to block it.'
    },
    poop: {
        label: 'Poop shot',
        info: 'A really soft shot (under ~34 mph at the line) where the defender jumped or challenged, flew past it, and it trickled in.'
    },
    rebound: { label: 'Rebound', info: 'Put away the second ball, right after a save or a blocked shot.' },
    kickoff: { label: 'Kickoff', info: 'Scored within a few seconds of a kickoff.' },
    empty_net: { label: 'Empty net', info: 'No defender was anywhere near their goal.' },
    long_range: { label: 'Long range', info: 'Struck from more than ~5,000 uu (a bit under half the field) from goal.' },
    tap_in: { label: 'Tap-in', info: 'Finished from right in front of the net (within ~1,300 uu).' },
    dribble: { label: 'Dribble finish', info: 'Carried or dribbled it in close and finished it themselves.' },
    half_volley: { label: 'Half-volley', info: 'Struck the ball just after it bounced off the floor.' },
    volley: { label: 'Volley', info: 'Jumped and hit the ball out of the air before it landed (below aerial height).' },
    chip: { label: 'Chip', info: 'Lifted it up and over: launched 20°+ upward and peaked 400+ uu high.' },
    top_shelf: { label: 'Top shelf', info: 'Placed in the top third of the net, up under the bar.' },
    rocket: { label: 'Rocket', info: 'Smashed at 67+ mph off the strike.' },
    roller: { label: 'Along the ground', info: 'Kept it on the floor: rolled or skimmed into the bottom of the net.' },
    low_drive: { label: 'Low drive', info: 'Driven at mid pace into the bottom third of the net, just off the floor.' },
    placed: { label: 'Placed shot', info: 'A controlled, mid-pace shot into the middle height of the net, picking its spot rather than blasting it.' },
    ground: { label: 'Ground shot', info: 'A regular shot (no shot tracking for this goal).' }
} as const;
export type GoalStyle = keyof typeof GOAL_STYLES;

/** Extra search words people use for a goal type (site search). */
export const STYLE_ALIASES: Partial<Record<GoalStyle, string[]>> = {
    submarine: ['sub', 'subbed', 'submarine', 'under the goalie', 'under the keeper', 'nutmeg'],
    bounce: ['bounce shot', 'bounce', 'bounced over', 'over the goalie', 'over the keeper'],
    poop: ['poop shot', 'poop', 'soft goal', 'trickler', 'over-commit'],
    top_shelf: ['top bins', 'top corner', 'top shelf', 'under the bar', 'high'],
    rocket: ['banger', 'rocket', 'power shot', 'blast'],
    roller: ['rolling', 'along the ground', 'grounder', 'daisy cutter', 'low'],
    low_drive: ['low shot', 'low drive', 'drilled', 'low'],
    chip: ['lob', 'chip', 'lifted'],
    half_volley: ['half volley', 'bounce strike'],
    rebound: ['rebound', 'second ball', 'putback', 'follow up'],
    tap_in: ['tap in', 'doorstep', 'open goal'],
    one_timer_air: ['aerial one timer', 'air one timer', 'one timer', 'redirect'],
    one_timer_volley: ['volley one timer', 'one timer', 'first time'],
    one_timer: ['ground one timer', 'one timer', 'first time', 'redirect'],
    dribble: ['dribble', 'carry']
};

/** The three "embarrassing for the defender" goals, tracked per victim. */
export const VICTIM_STYLES = ['submarine', 'bounce', 'poop'] as const;
export type VictimStyle = (typeof VICTIM_STYLES)[number];

export const CLUTCH = {
    gwg: 'Game winner',
    equalizer: 'Equalizer',
    go_ahead: 'Go-ahead',
    late: 'Last minute',
    ot: 'Overtime winner'
} as const;

/** Finish dimensions: tag prefix → value → label + explanation. */
export const FINISH = {
    height: {
        label: 'Height',
        info: 'Where it crossed the line, by thirds of the goal height (642 uu).',
        values: {
            low: { label: 'Low', info: 'Bottom third: along the floor or skimming.' },
            mid: { label: 'Mid', info: 'Middle third of the net.' },
            high: { label: 'High', info: 'Top third: up under the crossbar.' }
        }
    },
    side: {
        label: 'Side',
        info: "Where it crossed, by thirds of the goal width, relative to the side the shooter struck from.",
        values: {
            near: { label: 'Near post', info: 'The side of the net nearest the shooter.' },
            middle: { label: 'Middle', info: 'The central third of the net.' },
            far: { label: 'Far post', info: 'Across the keeper to the far side of the net.' },
            corner: { label: 'Corner', info: 'A side third, struck from straight in front (no near/far post).' }
        }
    },
    power: {
        label: 'Power',
        info: 'Ball speed straight off the strike.',
        values: {
            soft: { label: 'Soft', info: 'Under ~45 mph (2,000 uu/s).' },
            solid: { label: 'Solid', info: '45–67 mph.' },
            rocket: { label: 'Rocket', info: '67+ mph (3,000 uu/s).' }
        }
    },
    range: {
        label: 'Range',
        info: 'Distance from the strike to the middle of the goal.',
        values: {
            close: { label: 'Doorstep', info: 'Within 1,300 uu: right in front of the net.' },
            mid: { label: 'Box', info: '1,300–3,000 uu: the usual shooting zone.' },
            far: { label: 'Outside', info: '3,000–5,000 uu: from distance.' },
            long: { label: 'Long range', info: '5,000+ uu: from around midfield or further.' }
        }
    },
    angle: {
        label: 'Angle',
        info: 'How far off the straight line to goal they struck from.',
        values: {
            central: { label: 'Central', info: 'Between the posts, or within 25° of straight on.' },
            wide: { label: 'Wide', info: 'Outside the posts, 25–50° off centre.' },
            tight: { label: 'Tight angle', info: 'Outside the posts and more than 50° off centre: near the byline.' }
        }
    },
    strike: {
        label: 'Strike',
        info: 'How the scoring touch met the ball.',
        values: {
            ground: { label: 'Off the floor', info: 'Ball on or near the ground when struck.' },
            half_volley: { label: 'Half-volley', info: 'Hit just after it bounced.' },
            volley: { label: 'Volley', info: 'Jumped and hit it out of the air (below aerial height).' },
            aerial: { label: 'Aerial', info: 'Ball 350+ uu up when struck.' },
            wall: { label: 'Off the wall', info: 'Struck while driving on the wall.' },
            dribble: { label: 'From a dribble', info: 'The last touch of a carry or dribble.' }
        }
    },
    build: {
        label: 'Build-up',
        info: 'Where the ball came from just before the strike.',
        values: {
            pass: { label: 'Pass', info: 'Fed by a teammate.' },
            cross: { label: 'Cross', info: 'Off a teammate centring it into the middle.' },
            give_and_go: { label: 'Give-and-go', info: 'Passed it, got it back, scored.' },
            solo: { label: 'Own setup', info: 'Set it up themselves (dribble, self-pass, second touch).' },
            loose: { label: 'Loose ball', info: 'Pounced on a bad clear or touch by the other team.' },
            rebound: { label: 'Rebound', info: 'Second ball after a save or blocked shot.' },
            kickoff: { label: 'Kickoff', info: 'Straight off a kickoff.' }
        }
    },
    def: {
        label: 'Defence',
        info: 'What stood between the shot and the net.',
        values: {
            keeper: { label: 'Beat the keeper', info: 'A defender was in or right in front of the net.' },
            touched: { label: 'Got a touch', info: 'A defender touched it on the way in and still could not stop it.' },
            lane: { label: 'Through traffic', info: 'A defender was in the shooting lane but out of the net.' },
            recovering: { label: 'Defence not set', info: 'Defenders were back but not between the ball and goal.' },
            open: { label: 'Open net', info: 'No defender anywhere near their goal.' }
        }
    }
} as const;
export type FinishDim = keyof typeof FINISH;

/** Compact shot physics kept on the goal row (`data.shot`). Distances in uu, speeds in uu/s. */
export interface GoalShot {
    /** Ball speed in / out of the strike, launch elevation (°), turn between in and out (°). */
    speedIn: number;
    speedOut: number;
    launch: number;
    turn: number;
    /** Seconds since a floor bounce before the strike (half-volley), if any. */
    bounceBefore: number | null;
    /** Strike ball height and ground distance to goal centre. */
    z: number;
    dist: number;
    flight: {
        secs: number;
        apex: number;
        bounces: number;
        firstBounce: number | null;
        walls: number;
        ceiling: number;
        post: boolean;
        bar: boolean;
        rolling: number;
        /** Touches between the strike and the line: game-player id, team, seconds after the strike. */
        touches: { id: string | null; team: number | null; dt: number }[];
    };
    /** Where and how it crossed the goal line. */
    line: { x: number; z: number; speed: number; angle: number; crossed: boolean };
    defenders: {
        id: string | null;
        x: number;
        y: number;
        z: number;
        goalDist: number;
        inGoal: boolean;
        inLane: boolean;
        goalSide: boolean;
        closest: number | null;
        maxZ: number;
        maxVz: number;
        toward: number;
        touched: boolean;
        /** Nearest horizontal pass of the ball by this car: xy gap, car z − ball z, seconds after strike, car's distance to goal. */
        pass: { xy: number; dz: number; dt: number; carZ: number; ballZ: number; goalDist: number } | null;
        passAfterBounce: GoalShot['defenders'][number]['pass'];
    }[];
    /** Upstream goal tags (`half_volley`, `pinch`, `ceiling_shot`, `demo`, …). */
    kinds: string[];
}

/**
 * The goal row's compact shot detail from the analysis, ids mapped to game players.
 * `index` is the goal's position in `core.goal_context`.
 */
export function goalShotFor(analysis: Analysis, index: number, pid: (id: unknown) => string | null): GoalShot | null {
    const d: GoalDetail | undefined = analysis.goal_detail?.find((g) => g.goal_index === index);
    const kinds: string[] = [];
    for (const [name, mod] of Object.entries(analysis.modules ?? {}))
        if (name.endsWith('_goal'))
            for (const e of mod.events ?? []) if (e.goal_index === index) kinds.push(name.slice(0, -5));
    if (!d?.strike || !d.flight || !d.line) return null;
    const team = (t: boolean | undefined) => (t === true ? 0 : t === false ? 1 : null);
    const pass = (p: unknown): GoalShot['defenders'][number]['pass'] => {
        const q = p as { xy: number; dz: number; dt: number; car_z: number; ball_z: number; goal_dist: number } | null | undefined;
        return q ? { xy: q.xy, dz: q.dz, dt: q.dt, carZ: q.car_z, ballZ: q.ball_z, goalDist: q.goal_dist } : null;
    };
    return {
        speedIn: d.strike.speed_in,
        speedOut: d.strike.speed_out,
        launch: d.strike.launch,
        turn: d.strike.turn,
        bounceBefore: d.strike.bounce_before,
        z: d.strike.ball[2],
        dist: d.strike.dist,
        flight: {
            secs: d.flight.secs,
            apex: d.flight.apex,
            bounces: d.flight.ground_bounces,
            firstBounce: d.flight.first_bounce,
            walls: d.flight.wall_bounces,
            ceiling: d.flight.ceiling,
            post: d.flight.post,
            bar: d.flight.bar,
            rolling: d.flight.rolling,
            touches: d.flight.touches_after.map((t) => ({ id: pid(t.player), team: team(t.is_team_0), dt: t.dt }))
        },
        line: { x: d.line.pos[0], z: d.line.pos[2], speed: d.line.speed, angle: d.line.angle, crossed: d.line.crossed },
        defenders: (d.defenders ?? []).map((x) => {
            const ext = x as typeof x & { pass?: unknown; pass_after_bounce?: unknown; max_z?: number; max_vz?: number; toward?: number; touched?: boolean };
            return {
                id: pid(x.player),
                x: x.at_strike[0],
                y: x.at_strike[1],
                z: x.at_strike[2],
                goalDist: x.goal_dist,
                inGoal: x.in_goal,
                inLane: x.in_lane,
                goalSide: x.goal_side,
                closest: x.closest,
                maxZ: ext.max_z ?? x.at_strike[2],
                maxVz: ext.max_vz ?? 0,
                toward: ext.toward ?? 0,
                touched: ext.touched ?? false,
                pass: pass(ext.pass),
                passAfterBounce: pass(ext.pass_after_bounce)
            };
        }),
        kinds
    };
}

// ── thresholds (uu, uu/s, seconds, degrees) ────────────────────────────────
const T = {
    /** Strike ball height above which it's an aerial. */
    aerialZ: 350,
    /** Ball centre on/near the floor (radius 92.75 + a bit). */
    floorZ: 130,
    longRange: 5000,
    tapIn: 1300,
    /** Height thirds of the goal mouth (642.775 / 3). */
    lowZ: FIELD.goalHeight / 3,
    highZ: (FIELD.goalHeight * 2) / 3,
    /** Width thirds of the goal mouth (2 × 892.755 / 3 = 595 → ±297.6). */
    middleX: (FIELD.goalHalfWidth * 2) / 6,
    /** Shooter needs to be this far off centre for a near/far post. */
    offCentreX: 300,
    softOut: 2000,
    rocketOut: 3000,
    /** Poop shot: crossing the line slower than this (≈34 mph) and struck under softOut + 100. */
    poopLine: 1500,
    poopOut: 2100
} as const;

const near = (a: number, b: number, before: number, after: number) => a >= b - before && a <= b + after;

export interface GoalAnnotations {
    /** Per game-player id. */
    perPlayer: Map<
        string,
        { winning: number; equalizers: number; clutch: number; ot: number; lastBack: number; lowBoost: number }
    >;
    comeback: boolean;
    maxDeficit: number;
}

type Defender = GoalShot['defenders'][number];

/** Defender who was subbed: airborne over a low ball that slid under their car near the net. */
function submarineVictim(shot: GoalShot): Defender | null {
    for (const d of shot.defenders) {
        if (d.touched) continue;
        for (const p of [d.pass, d.passAfterBounce]) {
            if (!p) continue;
            if (p.xy < 350 && p.dz > 150 && p.carZ > 120 && p.ballZ < 260 && p.goalDist < 1500) return d;
        }
    }
    return null;
}

/** Defender the ball bounced over: hit into the floor first, then up and over a defender near the net who tried to block. */
function bounceVictim(shot: GoalShot): Defender | null {
    const fb = shot.flight.firstBounce;
    if (fb == null || fb > 1.0) return null;
    // The floor has to be the first thing it hits after the strike.
    if (shot.flight.touches.some((t) => t.dt < fb)) return null;
    if (shot.launch > 0 && fb > 0.5) return null;
    for (const d of shot.defenders) {
        const p = d.passAfterBounce;
        if (!p || d.touched) continue;
        const tried = d.toward > 500 || d.maxZ > 60 || d.maxVz > 250;
        if (p.xy < 700 && p.dz < -200 && p.goalDist < 1500 && tried) return d;
    }
    return null;
}

/** Defender who over-committed on a really soft shot that trickled in. */
function poopVictim(shot: GoalShot): Defender | null {
    if (shot.line.speed >= T.poopLine || shot.speedOut >= T.poopOut) return null;
    // Nobody got a piece of it: it trickled in untouched.
    if (shot.defenders.some((d) => d.touched)) return null;
    for (const d of shot.defenders) {
        if (d.closest == null || d.closest > 300 || !d.goalSide) continue;
        // A block attempt right at the strike is a challenge on the shooter, not a keeper flying past it.
        if (d.pass && d.pass.dt < 0.15) continue;
        const committed = d.maxZ > 100 || d.maxVz > 250 || d.toward > 600;
        // The miss happened defending the net, not challenging out at the strike.
        if (committed && (d.pass?.goalDist ?? d.goalDist) < 1500) return d;
    }
    return null;
}

/**
 * Mutates goal rows in place (tags, and ballX/ballZ to the exact line crossing
 * when tracked), returns the per-player clutch/blame tallies.
 * `strikeTime` is the time of the scoring touch, keyed by the goal row.
 */
export function annotateGoals(
    rows: Row[],
    { winner, overtime, strikeTime }: { winner: number; overtime: boolean; strikeTime: Map<Row, number> }
): GoalAnnotations {
    const perPlayer: GoalAnnotations['perPlayer'] = new Map();
    const tally = (id: string | null | undefined) => {
        if (!id) return null;
        let t = perPlayer.get(id);
        if (!t) perPlayer.set(id, (t = { winning: 0, equalizers: 0, clutch: 0, ot: 0, lastBack: 0, lowBoost: 0 }));
        return t;
    };

    const clock = makeClock(rows.map((r) => ({ type: r.type, time: r.time })));
    const goals = rows.filter((r) => r.type === 'goal').sort((a, b) => a.time - b.time);
    const touches = rows.filter((r) => r.type === 'touch').sort((a, b) => a.time - b.time);
    const byType = (type: string, pid: string | null | undefined) =>
        rows.filter((r) => r.type === type && r.playerId === pid);
    const kickoffStarts = rows
        .filter((r) => r.type === 'fifty' && r.tags?.includes('kickoff'))
        .map((r) => r.time)
        .sort((a, b) => a - b);

    const loserFinal = goals.filter((g) => g.team !== winner).length;
    let winnerGoals = 0;
    const score = [0, 0];
    let maxDeficit = 0;

    for (const g of goals) {
        const team = g.team ?? 0;
        const before = [...score];
        score[team]++;
        if (team === winner) winnerGoals++;
        const loser = 1 - winner;
        maxDeficit = Math.max(maxDeficit, score[loser] - score[winner]);

        const t = strikeTime.get(g) ?? g.time;
        const pid = g.playerId;
        const tags = [...(g.tags ?? [])];
        const data = (g.data ?? {}) as {
            players?: { id: string | null; team: number | null; boost: number; x?: number; y?: number }[];
            defendingMostBack?: string | null;
            shot?: GoalShot | null;
            victim?: Partial<Record<VictimStyle, string | null>>;
        };
        const shot = data.shot ?? null;

        // ── geometry ──
        const target = team === 0 ? FIELD.halfLength : -FIELD.halfLength;
        const dist = shot?.dist ?? (g.x != null && g.y != null ? Math.hypot(g.x, g.y - target) : null);
        const strikeZ = shot?.z ?? g.z ?? 0;
        if (shot?.line.crossed) {
            g.ballX = shot.line.x;
            g.ballZ = shot.line.z;
        }
        const lineZ = shot?.line.z ?? g.ballZ ?? null;
        const lineX = shot?.line.x ?? g.ballX ?? null;
        const defenders = (data.players ?? []).filter((p) => p.team != null && p.team !== team);
        const emptyNet =
            defenders.length > 0 &&
            defenders.every((p) => p.x != null && p.y != null && Math.hypot(p.x, p.y - target) > 3000);
        const kickoff = kickoffStarts.some((k) => t >= k && t - k <= 5);

        // ── the strike touch and what came before it ──
        const strike = touches.filter((x) => x.playerId === pid && Math.abs(x.time - t) < 0.02).at(-1) ?? null;
        const prior = touches.filter((x) => x.time < t - 0.02 && x.time >= t - 6);
        const last = prior.at(-1) ?? null;
        const recent = prior.filter((x) => x.time >= t - 3);
        const sTags = strike?.tags ?? [];
        const firstTime = sTags.includes('first_touch');
        const surface = sTags.includes('wall') ? 'wall' : sTags.includes('air') ? 'air' : 'ground';
        // Own touches since the last opponent touch, within 2.5s.
        let ownRun = 0;
        for (let i = prior.length - 1; i >= 0; i--) {
            const x = prior[i];
            if (x.team !== team || x.time < t - 2.5) break;
            if (x.playerId === pid) ownRun++;
        }
        const dribble = !firstTime && ownRun >= 2;

        const has = (type: string, b: number, a: number) => byType(type, pid).some((e) => near(e.time, t, b, a));
        const kinds = new Set(shot?.kinds ?? []);
        const rebound =
            recent.some((x) => x.team !== team && x.tags?.includes('save')) ||
            rows.some((r) => r.type === 'save' && r.team !== team && near(r.time, t, 3, 0)) ||
            recent.some((x) => x.team === team && x.tags?.includes('shot') && x.time < t - 0.3);

        // ── victims ──
        const sub = shot ? submarineVictim(shot) : null;
        const bounce = shot ? bounceVictim(shot) : null;
        const poop = shot ? poopVictim(shot) : null;

        // ── primary style ──
        const halfVolley = kinds.has('half_volley') || (shot?.bounceBefore != null && strikeZ > 110);
        const volley = strikeZ > 150 && strikeZ <= T.aerialZ && surface === 'air';
        const speedOut = shot?.speedOut ?? null;
        let style: GoalStyle = 'ground';
        if (has('flip_reset', 5, 0.3)) style = 'flip_reset';
        else if (has('air_dribble', 5, 0.3)) style = 'air_dribble';
        else if (kinds.has('ceiling_shot')) style = 'ceiling';
        else if (has('flick', 1.5, 0.3)) style = 'flick';
        else if (has('double_tap', 2, 0.3) || kinds.has('double_tap')) style = 'double_tap';
        else if (kinds.has('pinch')) style = 'pinch';
        else if (has('one_timer', 0.5, 0.5)) style = strikeZ > T.aerialZ ? 'one_timer_air' : volley ? 'one_timer_volley' : 'one_timer';
        else if (has('wall_shot', 1, 0.5) || surface === 'wall') style = 'wall';
        else if (strikeZ > T.aerialZ) style = 'aerial';
        else if (sub) style = 'submarine';
        else if (bounce) style = 'bounce';
        else if (poop) style = 'poop';
        else if (kickoff) style = 'kickoff';
        else if (rebound && firstTime) style = 'rebound';
        else if (emptyNet) style = 'empty_net';
        else if (dist != null && dist > T.longRange) style = 'long_range';
        else if (dist != null && dist < T.tapIn) style = 'tap_in';
        else if (shot) {
            if (dribble) style = 'dribble';
            else if (halfVolley) style = 'half_volley';
            else if (volley) style = 'volley';
            else if (shot.launch >= 20 && shot.flight.apex >= 400) style = 'chip';
            else if (lineZ != null && lineZ > T.highZ) style = 'top_shelf';
            else if (speedOut != null && speedOut >= T.rocketOut) style = 'rocket';
            else if (shot.flight.rolling >= 0.5 || (lineZ != null && lineZ < 120 && shot.flight.apex < 160)) style = 'roller';
            else if (lineZ != null && lineZ < T.lowZ) style = 'low_drive';
            else style = 'placed';
        }
        const musty = style === 'flick' && byType('flick', pid).some((e) => near(e.time, t, 1.5, 0.3) && e.tags?.includes('musty'));

        tags.push(`style:${style}`);
        if (musty) tags.push('style:musty');
        for (const [extra, on] of [
            ['submarine', !!sub],
            ['bounce', !!bounce],
            ['poop', !!poop],
            ['kickoff', kickoff],
            ['rebound', rebound && firstTime],
            ['empty_net', emptyNet]
        ] as const)
            if (on && style !== extra) tags.push(`style:${extra}`);
        tags.push(g.targetId ? 'assisted' : 'solo');

        // ── finish dimensions ──
        if (lineZ != null) tags.push(`height:${lineZ < T.lowZ ? 'low' : lineZ > T.highZ ? 'high' : 'mid'}`);
        if (lineX != null && g.x != null) {
            const side =
                Math.abs(lineX) < T.middleX
                    ? 'middle'
                    : Math.abs(g.x) < T.offCentreX
                      ? 'corner'
                      : Math.sign(lineX) === Math.sign(g.x)
                        ? 'near'
                        : 'far';
            tags.push(`side:${side}`);
        }
        if (speedOut != null) tags.push(`power:${speedOut < T.softOut ? 'soft' : speedOut >= T.rocketOut ? 'rocket' : 'solid'}`);
        if (dist != null)
            tags.push(`range:${dist < T.tapIn ? 'close' : dist < 3000 ? 'mid' : dist < T.longRange ? 'far' : 'long'}`);
        if (g.x != null && g.y != null) {
            const deg = (Math.atan2(Math.abs(g.x), Math.abs(target - g.y)) * 180) / Math.PI;
            const outsidePosts = Math.abs(g.x) > FIELD.goalHalfWidth;
            tags.push(`angle:${deg < 25 || !outsidePosts ? 'central' : deg < 50 ? 'wide' : 'tight'}`);
        }
        if (strike || shot) {
            const kind =
                surface === 'wall' || style === 'wall'
                    ? 'wall'
                    : strikeZ > T.aerialZ
                      ? 'aerial'
                      : dribble
                        ? 'dribble'
                        : halfVolley
                          ? 'half_volley'
                          : volley
                            ? 'volley'
                            : 'ground';
            tags.push(`strike:${kind}`);
        }
        if (sTags.includes('dodge')) tags.push('tech:flip');
        if (strike) tags.push(`touch:${firstTime ? 'first' : 'settled'}`);

        // Build-up: where the ball came from.
        const lastTeammate = last && last.team === team && last.playerId !== pid && last.time >= t - 3 ? last : null;
        const crossed = lastTeammate && rows.some((r) => r.type === 'center' && r.playerId === lastTeammate.playerId && near(r.time, t, 4, 0));
        // Scorer → teammate → scorer, with no opponent touch since the scorer let it go.
        const handOff = lastTeammate
            ? prior.filter((x) => x.playerId === pid && x.time < lastTeammate.time && x.time >= lastTeammate.time - 4).at(-1)
            : undefined;
        const giveAndGo = !!handOff && !prior.some((x) => x.team !== team && x.time > handOff.time);
        const build = kickoff
            ? 'kickoff'
            : rebound
              ? 'rebound'
              : giveAndGo
                ? 'give_and_go'
                : crossed
                  ? 'cross'
                  : lastTeammate
                    ? 'pass'
                    : last && last.team !== team && last.time >= t - 3
                      ? 'loose'
                      : 'solo';
        tags.push(`build:${build}`);

        // Defence: what stood between the shot and the net.
        if (shot) {
            const touchedBy = shot.flight.touches.some((x) => x.team != null && x.team !== team);
            const keeper = shot.defenders.some((d) => d.inGoal || (d.goalSide && d.goalDist < 1200));
            const lane = shot.defenders.some((d) => d.inLane);
            tags.push(`def:${emptyNet ? 'open' : touchedBy ? 'touched' : keeper ? 'keeper' : lane ? 'lane' : 'recovering'}`);
            if (shot.flight.bounces > 0) tags.push('path:bounced');
            if (shot.flight.post) tags.push('path:post');
            if (shot.flight.bar) tags.push('path:bar');
            if (shot.flight.walls > 0) tags.push('path:wall');
            if (shot.flight.ceiling > 0) tags.push('path:ceiling');
        }

        // Who got subbed / bounced over / poop-shotted.
        const victim: Partial<Record<VictimStyle, string | null>> = {};
        if (sub) victim.submarine = sub.id;
        if (bounce) victim.bounce = bounce.id;
        if (poop) victim.poop = poop.id;
        if (Object.keys(victim).length) g.data = { ...data, victim };

        // ── clutch ──
        const mine = tally(pid);
        const elapsed = clock.at(g.time);
        const isOt = overtime && g === goals.at(-1);
        if (team === winner && winnerGoals === loserFinal + 1) {
            tags.push('clutch:gwg');
            if (mine) mine.winning++;
        }
        if (score[0] === score[1]) {
            tags.push('clutch:equalizer');
            if (mine) mine.equalizers++;
        } else if (before[0] === before[1]) tags.push('clutch:go_ahead');
        if (isOt) {
            tags.push('clutch:ot');
            if (mine) mine.ot++;
        }
        // Last minute of regulation with the game within a goal before it.
        if (!isOt && elapsed >= 240 && Math.abs(before[0] - before[1]) <= 1) tags.push('clutch:late');
        if (isOt || (elapsed >= 240 && Math.abs(before[0] - before[1]) <= 1)) if (mine) mine.clutch++;

        // ── blame ──
        const lastBack = tally(data.defendingMostBack);
        if (lastBack) lastBack.lastBack++;
        for (const d of defenders)
            if (d.boost < 10) {
                const x = tally(d.id);
                if (x) x.lowBoost++;
            }

        g.tags = tags;
    }

    return { perPlayer, comeback: maxDeficit >= 2, maxDeficit };
}

/** Value of a `prefix:` tag, e.g. `tagValue(tags, 'height')` → 'high'. */
export function tagValue(tags: readonly string[], prefix: string): string | null {
    const t = tags.find((x) => x.startsWith(`${prefix}:`));
    return t ? t.slice(prefix.length + 1) : null;
}
