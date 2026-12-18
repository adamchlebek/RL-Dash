/**
 * Play-by-play analysis: turns the parser's frame track plus its touch/stat
 * events into timestamped rating moments, each worth raw points measured in
 * goal-equivalents (one goal ≈ 1.0) before calibration.
 *
 * The backbone is an action-value model in the spirit of VAEP / StatsBomb OBV:
 * every touch is worth the change it caused in
 *     D = V(own team scores within ~5 s) − V(opponents score within ~5 s)
 * from just before contact to just before the next touch (≤ 1 s later), with V
 * from the trained threat model (value.ts). Touches then get a label (goal,
 * shot, save, gave it away, won it, created danger, cleared danger, loose
 * touch) and named mistakes the value model can't see off the ball are added
 * on top: out of the play, double commits, over-committing as last back,
 * being beaten on goals against, empty tank defending, and so on.
 *
 * Everything here is deterministic geometry; weights live in RATING_WEIGHTS.
 */
import type { Analysis } from '../parser/types';
import { ballTouches, gameEvents, type BallTouch, type DecodedGameEvents } from '../parser/events';
import { pathFrom, timeToBall, timeToPoint, ttbSampler } from './ttb';
import { pillarCounts } from './pillars';
import { FrameTrack, THIRD, closingSpeed, dist3, facing, sgn, zoneOf, type Zone, HALF_LENGTH } from './track';
import { teamValue } from './value';
import {
    approachOf,
    carEventsOf,
    findChains,
    findClashes,
    findPinches,
    findPreJumps,
    isGoing,
    passesOf,
    supportOf,
    supportLag,
    arrivalOrder,
    takeoffs,
    teamPlay,
    BIG_PADS,
    TEAMPLAY,
    type Chain,
    type Clash,
    type Pinch,
    type PreJump,
    type TeamPlayGame,
    type TpTouch
} from './teamplay';

const keyOf = (id: unknown) => JSON.stringify(id ?? null);
const num = (v: unknown, f = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : f);
const vec = (v: unknown) => (Array.isArray(v) ? { x: num(v[0]), y: num(v[1]), z: num(v[2]) } : { x: 0, y: 0, z: 0 });
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r0 = (v: number) => Math.round(v);

/** Every kind of rating moment. Order = display order within each sign. */
export const MOMENT_KINDS = [
    'goal',
    'decisive',
    'assist',
    'shot',
    'setup',
    'read',
    'save',
    'created',
    'cleared',
    'defence',
    'won',
    'possession',
    'kickoff',
    'recovery',
    'demo',
    'boost',
    'result',
    'turnover',
    'looseTouch',
    'error',
    'outOfPlay',
    'doubleCommit',
    'spacing',
    'overcommit',
    'caughtOut',
    'lastBack',
    'whiff',
    'demoed',
    'bigMiss',
    // v7
    'clear',
    'firstToBall',
    'bump',
    'aerial',
    'afk'
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

/**
 * Kinds older stored games still carry, and the line they now belong to:
 * 50/50s fold into "Won the ball", empty-tank defending into "Boost".
 */
export const LEGACY_KINDS = { fifty: 'won', emptyTank: 'boost' } as const satisfies Record<string, MomentKind>;
export type LegacyKind = keyof typeof LEGACY_KINDS;

/**
 * Raw points (goal-equivalents). Priors: football action-value practice
 * (VAEP/OBV value every touch by ΔP(score) − ΔP(concede); losing the ball
 * costs more near your own goal; "error leading to goal" is the heaviest
 * single negative, as in SofaScore), RL coaching (double commits and last-man
 * over-commits only hurt when the opponent capitalises) and the scale of the
 * threat model (a goal ≈ 1.0, V moves ≤ ~0.3 on an ordinary touch).
 */
/** Missed chances (v11): chance before the strike for a big chance / an open net, how close the ball must be, and how long defenders need to get back. */
const MISS_BIG = 0.5;
const MISS_OPEN = 0.3;
const MISS_OPEN_DIST = 3000;
const MISS_OPEN_REACH = 1.0;

/** Seconds of slack when asking whether a defender could still have saved a ball that was going in (stolen goals). */
const STOLEN_REACH_SLACK = 0.25;

export const RATING_WEIGHTS = {
    /**
     * Goals: goalBase for scoring, plus the chance you got (goalChance × xG
     * before the strike) plus your finishing (goalFinish × how much the strike
     * itself raised it: post-strike xG − xG, never negative). The rest of a
     * goal (1 − post-strike xG: the keeper misjudging it, a lucky bounce) earns
     * nothing extra, so finishing luck moves the rating less.
     *
     * v8: goalBase 0.55 → 0.3 and the assist from a flat 0.35 to assistBase + assistChance × the
     * chance it created. On the group's games (125 goals) the scoring side was booked ~1.11
     * goal-equivalents per goal (goal 0.72, assist 0.20, chain touches 0.15, set-up, decisive)
     * while one defender's blame for it is capped at 0.5; in action-value terms (VAEP) the whole
     * move is worth about 1 − the value it started from. The outcome bonus shrinks, so the
     * chance-and-finish credit, the same for shots whether they go in or not, carries more of it.
     */
    goalBase: 0.3,
    /** Share of goalBase the scorer keeps for touching in a ball that was already going in (the striker gets a full goal's credit). */
    stolenShare: 0.4,
    goalChance: 0.3,
    goalFinish: 0.25,
    gameWinner: 0.15,
    equalizer: 0.1,
    /** Assist: assistBase + assistChance × the xG of the chance the pass set up (the strike's xG before contact). */
    assist: 0.1,
    assistChance: 0.3,
    /**
     * Shots that didn't score: shotBase + the same chance + finishing credit as a goal, capped.
     * (A goal of the same strike always earns goalBase − shotBase more.)
     */
    shotBase: 0.03,
    shotCap: 0.4,
    saveBase: 0.1,
    /** Multiplies every touch's ΔD (value added). */
    touchValue: 1.0,
    /** Unlabelled touches moving ΔD by less than this are noise: not listed as created / cleared / loose. */
    touchDeadband: 0.02,
    turnover: { def: -0.12, mid: -0.05, off: -0.015 } as Record<Zone, number>,
    /** Winning the ball, only when the change of possession swung ΔD by at least wonMinSwing. */
    won: { def: 0.06, mid: 0.05, off: 0.04 } as Record<Zone, number>,
    wonMinSwing: 0.05,
    errorShot: -0.08,
    errorGoal: -0.25,
    fiftyWin: 0.04,
    fiftyLoss: -0.04,
    fiftyOwnThird: 1.75,
    fiftyLossShot: -0.06,
    demo: 0.04,
    demoInvolved: 0.04,
    demoChance: 0.08,
    demoed: -0.03,
    demoedShot: -0.04,
    demoedGoal: -0.15,
    bigSteal: 0.015,
    smallSteal: 0.003,
    /** Per boost point (0–100) wasted by grabbing a big pad when not empty. */
    overfill: -0.0004,
    /**
     * Per second boosting on your wheels at top speed (≥ superSpeed uu/s; the
     * cap is 2,300), where boost can't add speed: ~33 boost a second for
     * nothing. Kept tiny (boost-usage stats barely relate to winning) and capped
     * per game. (Boosting between 2,200 and the cap still accelerates, so plain
     * "supersonic" isn't the line.)
     */
    supersonicBoost: -0.003,
    supersonicCap: -0.02,
    superSpeed: 2280,
    /** Per second on (near) empty as the last defender with the ball in your half. */
    emptyTank: -0.01,
    /** Per second out of the play while the ball is in your third, ×(1 + 4·danger). */
    outOfPlay: -0.012,
    doubleCommit: -0.08,
    doubleCommitShot: -0.1,
    doubleCommitGoal: -0.3,
    overcommit: -0.1,
    overcommitGoal: -0.25,
    caughtOut: -0.2,
    /**
     * Beaten as last defender: base + soft × softness, softness = 1 − post-strike
     * xG / lastBackHard (0 once the strike was that likely to go in). Judged on
     * the strike itself, so a well-placed shot costs almost nothing and a
     * slow roller that went in costs the most.
     */
    lastBackBase: -0.03,
    lastBackSoft: -0.3,
    lastBackHard: 0.8,
    lowBoostGoal: -0.04,
    /** Most a single player can lose for one goal against, all moments in its build-up together. */
    goalBlameCap: -0.5,
    whiff: -0.04,
    whiffOwnThird: -0.08,
    whiffShot: -0.08,
    win: 0.1,
    loss: -0.1,
    /** A clear chance (open net or ≥ 0.6 post-strike xG) that didn't go in. */
    bigMiss: -0.12,

    // ── v4: context the touch value misses ──
    /**
     * Pressure on a touch: each opponent's time to the ball, distance ÷
     * max(closing speed, pressSpeed); within pressHorizon seconds an opponent
     * presses with p = 1 − time / pressHorizon, combined as P = 1 − ∏(1 − p).
     * One opponent arriving in a second is P ≈ 0.33 ("pressured"); nobody
     * within ~1.3 s is P < 0.15 ("free").
     */
    pressSpeed: 1400,
    pressHorizon: 1.5,
    pressured: 0.33,
    pressFree: 0.15,
    /** Gave the ball away with nobody pressing (on top of the turnover charge). */
    freeGiveaway: -0.04,
    /** Completed a pass under pressure: passBase + keepPressed × P. */
    keepPressed: 0.04,
    passBase: 0.01,
    /** Clear out of your half: wide (|x| > 2,000) and out of your third, or through the middle and collected by them. */
    clearWide: 0.02,
    clearCentral: -0.03,
    possessionCap: 0.3,
    /** Shadow / stall as last back: stallBase at stallMin seconds, + stallPerSec per extra second (up to 2 more). */
    stallBase: 0.05,
    stallPerSec: 0.025,
    stallMin: 1.2,
    /** Stall geometry: attacker within stallControl of the ball; you within stallLane of the ball→goal line, 250–stallFar off the ball, velocity within stallMatch of the ball's. */
    stallControl: 1200,
    stallLane: 1000,
    stallFar: 2500,
    stallMatch: 1500,
    /**
     * v5: on v4+ tracks a shadow also needs your nose no more than 90° off the ball (cos ≥
     * stallFacing): facing the attacker, not turned your back on them racing to the net (on 16
     * games the old velocity-only test credited 5 shadows; 2 of them were full-speed retreats
     * with the ball directly behind the car).
     */
    stallFacing: 0,
    /** Danger (their V ≥ heldDanger) that ended without a real shot while you were the goal-side defender. */
    heldDanger: 0.35,
    /** Samples (15 Hz) at or above heldDanger before it counts as a chance. */
    heldMinSamples: 5,
    heldBase: 0.03,
    heldSlope: 0.1,
    heldMax: 0.06,
    defenceCap: 0.3,
    /** The passer/creator gets setup × xG of the shot or goal their touch set up. */
    setup: 0.15,
    setupCap: 0.3,
    /** Kickoff taker: kickoffValue × ΔD 2–3 s after first contact, capped either way. */
    kickoffValue: 0.25,
    kickoffMax: 0.05,
    kickoffCap: 0.15,
    /** A goal within kickoffGoalWindow s of the first touch, charged to the player responsible. */
    kickoffGoal: -0.2,
    kickoffGoalWindow: 5,
    /** Supporting player's spacing made a lost challenge unrecoverable (too close / too far / ahead of it). */
    spacingShot: -0.04,
    spacingGoal: -0.08,
    spacingClose: TEAMPLAY.supportClose,
    spacingFar: TEAMPLAY.supportFar,
    spacingCap: -0.2,
    /** Back on your wheels after an aerial / flip / challenge, when the opponents had a chance meanwhile. */
    recoveryFast: 0.01,
    recoveryFastS: 0.8,
    recoverySlow: -0.012,
    recoverySlowS: 2.0,
    recoveryCap: 0.05,
    /** v5: on v4+ tracks "facing the play" uses the car's nose: cos to the ball or your goal ≥ this. */
    recoveryFacing: 0.3,

    // ── v6: car events (jumps, dodges) ──
    /** Pre-jump: left the ground before the ball arrived, reading a pass or shot, and the touch became a shot, a pass or a big chance. */
    read: 0.02,
    readCap: 0.06,
    /** Faked a challenge (closed down without jumping in), and the attacker's touch made things worse for them. Counts under "Held attacks up". */
    fake: 0.03,
    /** An over-commit or lost 50/50 as last back costs × commitFlip when you flipped into it, × commitLow for a grounded, low challenge. */
    commitFlip: 1.25,
    commitLow: 0.75,
    /** The Boost line's charges together, per game. */
    boostCap: -0.1,

    // ── v7: parser v5 ball predictions, game event feed, time to ball ──
    /**
     * Post-shot xG (PSxG) of a strike headed on target: logistic in the margin (s) by which the
     * nearest defender could reach the ball's predicted path before it crosses the line (clamped
     * −1…2, −1 = nobody can), the time to the line (s, ≤ 3) and ball speed (1,000 uu/s). Fitted on
     * the 16 demo games (234 on-target strikes, 90 goals; AUC 0.84).
     */
    psxg: { c: 0.42, margin: -1.2, time: -0.75, speed: -0.08 },
    /** True saves: saveBase if the ball was on target without your touch, + savePsxg × the shot's PSxG (those two at most saveCap), + the danger the touch stopped. */
    savePsxg: 0.3,
    saveCap: 0.4,
    /** A crossbar / post hit or a miss within one ball diameter halves a big-chance-missed charge. */
    nearMiss: 185,
    /** Deflected into danger: the after-touch prediction crosses your goal within this many seconds (or they shot / scored). */
    deflectSoon: 1.5,
    /** Clear quality: own-third touches with their V ≥ clearDanger, judged on where the ball lands and who gets there first. */
    clearDanger: 0.02,
    clearGood: 0.04,
    clearBad: -0.04,
    clearMouth: -0.06,
    /** No opponent at the landing spot within this many seconds of the ball counts as safe. */
    clearFree: 1.5,
    clearCap: 0.2,
    /** Build-up: the touch two before a shot (same possession) earns buildup × the set-up credit. */
    buildup: 0.5,
    /** Controlled first touch: a ball arriving at firstTouchSpeed+ with an opponent within firstTouchPress s, kept by your team. */
    firstTouch: 0.02,
    firstTouchSpeed: 1000,
    firstTouchPress: 1.0,
    firstTouchCap: 0.1,
    /**
     * First to the ball: loose balls (no touch for looseGap s), by time to ball. On the demo games
     * the quicker team got there first 55% of the time with a lead under 0.25 s, 68–71% at
     * 0.25–0.5 s and 84–93% from 0.75 s, so only leads (and deficits) of 0.75 s+ are judged.
     */
    looseGap: 1.0,
    beatenLead: 0.75,
    beaten: -0.03,
    beatenOwnThird: 2,
    stoleTrail: 0.75,
    /**
     * Getting there first from 0.75 s+ behind. v7 switched this off because on 16 games it went
     * slightly with losing (r −0.13, about one standard error: noise at that sample size); v8
     * restores the hand-set +0.02 so the line credits as well as charges.
     */
    stole: 0.02,
    firstCap: 0.15,
    /** 50/50s: when the team favoured to the loose ball (by fiftyFavour s) isn't the one that came away with it, the call is close: × fiftyUnsure. */
    fiftyFavour: 0.2,
    fiftyUnsure: 0.5,
    /** Bumps that mattered: bumping their last defender or nearest challenger ≤ bumpWindow s before your teammate's shot. */
    bump: 0.03,
    bumpWindow: 1.5,
    bumpCap: 0.09,
    /** Demo credit × (demoBoostMin + victim boost / 100), i.e. 0.5–1.5. */
    demoBoostMin: 0.5,
    /** Double commits: the later-arriving player is blamed when both arrive within this many seconds. */
    arriveTie: 0.3,
    /** Support spacing: the supporter's time to the loose ball exceeds the nearest opponent's by more than this (unless covering: goal-side within coverZone uu of your goal). */
    supportLagMax: 1.0,
    coverZone: 3000,
    /** Clean landing: wheels down and this share of the landing speed kept 0.5 s later. */
    landKeep: 0.7,
    /** Wasted aerials: left the ground above aerialHeight for the ball, didn't get it, and their V rose by aerialRise before you landed. */
    aerialHeight: 300,
    aerialRise: 0.05,
    aerial: -0.03,
    aerialCap: -0.12,
    /** Kickoff support: the non-taker winning / losing the race to the ball after the kickoff. */
    kickoffSupport: 0.02,
    /** Away from the controls: a game-flagged distracted spell confirmed by no inputs, at least awayMin s. */
    awayMin: 1.0
};

export interface Moment {
    /** Replay seconds. */
    t: number;
    k: MomentKind;
    /** Raw points (goal-equivalents). */
    d: number;
    /** Player key (JSON remote id). */
    p: string;
    /** Short machine detail, e.g. "def" zone, "shot", "goal". */
    why?: string;
    /** The other player involved (teammate, victim, …), as a key. */
    w?: string;
    /** Headline value: ΔD for touches, seconds for episodes, chance quality for goals against. */
    v?: number;
    /** Episode length (s). */
    dur?: number;
    /** Player and ball position (world). */
    x?: number;
    y?: number;
    bx?: number;
    by?: number;
}

export interface PlayerPlayStats {
    touches: number;
    valueAdded: number;
    turnovers: number;
    turnoversOwnThird: number;
    possessionsWon: number;
    outOfPlaySeconds: number;
    doubleCommits: number;
    overcommits: number;
    errorsToShot: number;
    errorsToGoal: number;
    emptyTankSeconds: number;
    /** Saves weighted by the danger they stopped (Σ post-shot xG). */
    savesXg: number;
    clutchSaves: number;
    /** Opponent shots on target while you were the defender nearest goal, their post-shot xG, and how many went in. */
    shotsFaced: number;
    xgFaced: number;
    goalsFaced: number;
    openNetMisses: number;
    ownGoals: number;
    /** Longest stretch of live play without earning a single scoreboard point (s), and when it started. */
    pointDrought: number;
    pointDroughtAt: number | null;
    /** Solo crashes into a goal post or the crossbar that left the car out of control (replay times). */
    postMunches: number[];
}

/** Extra data for a stat event row (matched at ingest by type, player and time). */
export interface EventNote {
    type: 'shot' | 'goal' | 'save' | 'whiff';
    /** The stat event's own time (as on the GameEvent row). */
    t: number;
    key: string;
    data: Record<string, unknown>;
    tags: string[];
}

/** A clear chance missed without the game counting a shot (becomes a `miss` event). */
export interface MissNote {
    t: number;
    frame: number;
    key: string;
    team: 0 | 1;
    x: number;
    y: number;
    z: number;
    data: Record<string, unknown>;
    tags: string[];
}

export interface PlaysResult {
    moments: Moment[];
    stats: Map<string, PlayerPlayStats>;
    /** Whether V came from the trained model (2v2) or the fallback. */
    model: 'trained' | 'fallback';
    notes: EventNote[];
    misses: MissNote[];
    /** Per-team, per-pair team-play counts (chemistry inputs, see teamplay.ts). */
    teamplay: TeamPlayGame[];
    /** What the v6 detectors found, for checking them. */
    detect: {
        pinches: Pinch[];
        chains: Chain[];
        clashes: Clash[];
        preJumps: PreJump[];
        fakes: { t: number; key: string; att: string }[];
        whiffs: { t: number; key: string; committed: boolean; dist: number }[];
        kickoffs: { key: string; dd: number; tech: string | null; ttb: number }[];
        // v7
        saves: { t: number; key: string; onTarget: boolean; psxg: number | null; epic: boolean }[];
        clears: { t: number; key: string; d: number; why: string; land: [number, number]; mate: number; them: number; conf: number }[];
        firstTouches: { t: number; key: string; speed: number; press: number }[];
        first: { t: number; key: string; d: number; lead: number }[];
        bumps: { t: number; key: string; victim: string; role: string }[];
        aerials: { t: number; key: string; rise: number; dur: number }[];
        fifties: { t: number; module: 0 | 1; winner: 0 | 1; favoured: 0 | 1 | null }[];
    };
}

interface Touch {
    t: number;
    frame: number;
    key: string;
    team: 0 | 1;
    bx: number;
    by: number;
    bz: number;
    action: string | null;
    possession: string | null;
    kickoff: boolean;
    span: [number, number] | null;
    /** Set once a touch has been claimed by goal/shot/save. */
    label?: 'goal' | 'shot' | 'save';
    /** Own team's V just before contact (chance quality). */
    pre?: number;
    value?: { d: number; own: number; opp: number } | null;
}

interface StatEvent {
    t: number;
    key: string;
    team: 0 | 1;
}

const tagOf = (tags: unknown, group: string): string | null => {
    if (!Array.isArray(tags)) return null;
    const t = tags.find((x) => x && typeof x === 'object' && (x as { group?: string }).group === group) as { value?: string } | undefined;
    return t?.value ?? null;
};

export function analyzePlays(analysis: Analysis, winner: number | null): PlaysResult | null {
    if (!analysis.track || analysis.track.t.length < 10) return null;
    const tr = new FrameTrack(analysis.track);
    const W = RATING_WEIGHTS;
    const m = analysis.modules;
    const list = (mod: string, key = 'events') => (m[mod]?.[key] ?? []) as Record<string, unknown>[];
    const pIdx = new Map(tr.players.map((p) => [p.key, p]));
    const teamOfKey = (k: string): 0 | 1 | null => pIdx.get(k)?.team ?? null;
    const moments: Moment[] = [];
    const stats = new Map<string, PlayerPlayStats>();
    const st = (k: string) => {
        let s = stats.get(k);
        if (!s)
            stats.set(
                k,
                (s = {
                    touches: 0,
                    valueAdded: 0,
                    turnovers: 0,
                    turnoversOwnThird: 0,
                    possessionsWon: 0,
                    outOfPlaySeconds: 0,
                    doubleCommits: 0,
                    overcommits: 0,
                    errorsToShot: 0,
                    errorsToGoal: 0,
                    emptyTankSeconds: 0,
                    savesXg: 0,
                    clutchSaves: 0,
                    shotsFaced: 0,
                    xgFaced: 0,
                    goalsFaced: 0,
                    openNetMisses: 0,
                    ownGoals: 0,
                    pointDrought: 0,
                    pointDroughtAt: null,
                    postMunches: []
                })
            );
        return s;
    };
    for (const p of tr.players) st(p.key);

    const pos = (key: string, t: number) => {
        const p = pIdx.get(key);
        if (!p) return {};
        const i = tr.at(t);
        const c = tr.car(p.idx, i);
        const b = tr.ball(i);
        return c.present ? { x: r0(c.x), y: r0(c.y), bx: r0(b.x), by: r0(b.y) } : { bx: r0(b.x), by: r0(b.y) };
    };
    const push = (mo: Moment) => {
        if (!pIdx.has(mo.p) || !Number.isFinite(mo.d)) return;
        moments.push({ ...pos(mo.p, mo.t), ...mo, d: r3(mo.d), t: Math.round(mo.t * 100) / 100 });
    };

    const opp = (team: 0 | 1) => (1 - team) as 0 | 1;
    // ── V helpers ──
    const D = (team: 0 | 1, i: number): { d: number; own: number; opp: number } | null => {
        const own = teamValue(tr, team, i);
        const opp = teamValue(tr, (1 - team) as 0 | 1, i);
        return own == null || opp == null ? null : { d: own - opp, own, opp };
    };
    /** Last live sample at or before t (searching back up to 1 s). */
    const liveAt = (t: number): number | null => {
        let i = tr.at(t);
        const floor = t - 1;
        while (i > 0 && !tr.isLive(i) && tr.t[i] > floor) i--;
        return tr.isLive(i) ? i : null;
    };
    const maxV = (team: 0 | 1, t0: number, t1: number) => {
        let best = 0;
        for (let i = tr.at(t0); i < tr.n && tr.t[i] <= t1; i++) {
            const v = teamValue(tr, team, i);
            if (v != null && v > best) best = v;
        }
        return best;
    };

    // ── stat events ──
    const timeline = list('core', 'timeline');
    const evs = (kind: string): StatEvent[] =>
        timeline
            .filter((e) => e.kind === kind)
            .map((e) => ({ t: num(e.time), key: keyOf(e.player_id), team: e.is_team_0 === true ? 0 : 1 }) as StatEvent)
            .sort((a, b) => a.t - b.t);
    const goals = evs('Goal');
    const shots = evs('Shot');
    const saves = evs('Save');
    const assists = evs('Assist');
    const shotOrGoalBy = (team: 0 | 1, t0: number, t1: number) =>
        [...shots, ...goals].some((s) => s.team === team && s.t > t0 && s.t <= t1);
    const goalBy = (team: 0 | 1, t0: number, t1: number) => goals.find((g) => g.team === team && g.t > t0 && g.t <= t1) ?? null;

    // ── touches ──
    const touches: Touch[] = list('touch')
        .map((e) => {
            const b = vec(e.ball_position);
            const t = num(e.time);
            return {
                t,
                frame: Math.round(num(e.frame)),
                key: keyOf(e.player),
                team: (e.is_team_0 === true ? 0 : 1) as 0 | 1,
                bx: b.x,
                by: b.y,
                bz: b.z,
                action: tagOf(e.tags, 'action'),
                possession: tagOf(e.tags, 'possession'),
                kickoff: false,
                span: tr.spanOf(t)
            };
        })
        .filter((x) => x.span && pIdx.has(x.key))
        .sort((a, b) => a.t - b.t);
    // Kickoff touches: the opening exchanges of each live span.
    for (const x of touches) x.kickoff = x.t - x.span![0] < 2.5;
    for (const x of touches) st(x.key).touches++;
    const sameSpan = (a: Touch, b: Touch | undefined) => !!b && a.span === b.span;
    const nextOf = (k: number) => (sameSpan(touches[k], touches[k + 1]) ? touches[k + 1] : undefined);
    const lastTouchBefore = (key: string, t: number, window: number) => {
        for (let k = touches.length - 1; k >= 0; k--) {
            const x = touches[k];
            if (x.t > t + 0.3) continue;
            if (x.t < t - window) return null;
            if (x.key === key) return x;
        }
        return null;
    };

    // ── v7: parser v5 data: each touch's ball prediction, the game's own event feed, time to ball ──
    const gev: DecodedGameEvents | null = gameEvents(analysis);
    const btOf = new Map<Touch, BallTouch>();
    {
        const byPlayer = new Map<number, BallTouch[]>();
        for (const b of ballTouches(analysis) ?? []) (byPlayer.get(b.player) ?? byPlayer.set(b.player, []).get(b.player)!).push(b);
        for (const x of touches) {
            const list = byPlayer.get(pIdx.get(x.key)!.idx) ?? [];
            let best: BallTouch | null = null;
            for (const b of list) if (Math.abs(b.t - x.t) < 0.1 && (!best || Math.abs(b.t - x.t) < Math.abs(best.t - x.t))) best = b;
            if (best) btOf.set(x, best);
        }
    }
    const ttbAt = ttbSampler(tr);
    const keyAt = (idx: number) => tr.players[idx]?.key ?? null;

    // ── posts munched: a hard solo impact on a goal post or the crossbar, then no control ──
    // Posts are the vertical bars at x = ±893, y = ±5120 (0–643 up); the bar runs between them at z = 643.
    // An impact is a sudden velocity change (≥ 700 uu/s in one sample, from ≥ 900 uu/s) with the car's
    // body over the frame (not the back wall beside it), nobody within 500 uu and the ball well away
    // (not a challenge or a touch). "Munched" also needs the car to stay dead after: under half its old
    // speed for the next half second and not back on its wheels (floor or wall) for most of it.
    {
        const nearFrame = (x: number, y: number, z: number) => {
            const ay = Math.abs(y);
            const ax = Math.abs(x);
            if (Math.abs(ay - 5120) > 110) return null;
            if (z < 643 + 40 && ax < 893 + 45 && Math.hypot(ax - 893, ay - 5120) < 110) return 'post';
            if (ax < 893 && Math.abs(z - 643) < 90) return 'bar';
            return null;
        };
        for (const p of tr.players) {
            let lastAt = -Infinity;
            for (let i = 1; i < tr.n; i++) {
                if (!tr.isLive(i) || !tr.isLive(i - 1)) continue;
                const t = tr.t[i];
                const dt = t - tr.t[i - 1];
                if (dt <= 0 || dt > 0.2 || t - lastAt < 2) continue;
                const c0 = tr.car(p.idx, i - 1);
                const c1 = tr.car(p.idx, i);
                if (!c0.present || !c1.present) continue;
                const s0 = Math.hypot(c0.vx, c0.vy, c0.vz);
                if (s0 < 900) continue;
                const kind = nearFrame(c1.x, c1.y, c1.z) ?? nearFrame(c0.x, c0.y, c0.z);
                if (!kind) continue;
                const dvh = Math.hypot(c1.vx - c0.vx, c1.vy - c0.vy);
                const dvz = Math.abs(c1.vz - c0.vz);
                if (kind === 'post' ? dvh < 700 : Math.hypot(dvh, dvz) < 700) continue;
                const b = tr.ball(i);
                if (Math.hypot(b.x - c1.x, b.y - c1.y, b.z - c1.z) < 400) continue;
                let alone = true;
                for (const q of tr.players) {
                    if (q.idx === p.idx) continue;
                    const o = tr.car(q.idx, i);
                    if (o.present && Math.hypot(o.x - c1.x, o.y - c1.y, o.z - c1.z) < 500) alone = false;
                }
                if (!alone) continue;
                // Dead after it: slow, and not back on its wheels.
                let n = 0;
                let wheels = 0;
                let speed = 0;
                for (let j = i; j < tr.n && tr.t[j] - t <= 0.5; j++) {
                    const c = tr.car(p.idx, j);
                    if (!c.present || !tr.isLive(j)) break;
                    n++;
                    if (c.grounded || c.onWall) wheels++;
                    speed += Math.hypot(c.vx, c.vy, c.vz);
                }
                if (n < 3 || speed / n >= 0.5 * s0 || wheels / n > 0.3) continue;
                st(p.key).postMunches.push(Math.round(t * 10) / 10);
                lastAt = t;
            }
        }
    }

    // ── point drought: the longest live-play stretch between scoreboard points (MatchScore +) ──
    if (gev && tr.live.length) {
        const liveBetween = (a: number, b: number) => tr.live.reduce((sum, [s0, s1]) => sum + Math.max(0, Math.min(b, s1) - Math.max(a, s0)), 0);
        const start = tr.live[0][0];
        const end = tr.live[tr.live.length - 1][1];
        for (const p of tr.players) {
            const times = gev.score.filter((e) => e.player === p.idx && e.delta > 0).map((e) => e.t).sort((a, b) => a - b);
            const marks = [start, ...times.filter((t) => t > start && t < end), end];
            let best = 0;
            let at: number | null = null;
            for (let i = 1; i < marks.length; i++) {
                const d = liveBetween(marks[i - 1], marks[i]);
                if (d > best) {
                    best = d;
                    at = marks[i - 1];
                }
            }
            st(p.key).pointDrought = Math.round(best * 10) / 10;
            st(p.key).pointDroughtAt = at == null ? null : Math.round(at * 10) / 10;
        }
    }
    /** Seconds (null = can't get there within 4 s) for each player to reach the ball, at sample i. */
    const quickest = (team: 0 | 1, i: number, except?: string) => {
        const row = ttbAt(i);
        let best: { key: string; idx: number; t: number } | null = null;
        for (const p of tr.players) {
            if (p.team !== team || p.key === except) continue;
            const v = row[p.idx];
            if (v != null && (!best || v < best.t)) best = { key: p.key, idx: p.idx, t: v };
        }
        return best;
    };
    /**
     * Away from the controls: the game's own "distracted" flag (menu / alt-tab), counted only on
     * live samples where the car also had no inputs at all. On the demo games the flag alone
     * stayed set for minutes while the player drove at full throttle (2 of 9 spans).
     */
    const away = new Map<string, [number, number][]>();
    for (const d of gev?.distracted ?? []) {
        const p = tr.players[d.player];
        if (!p) continue;
        const out = away.get(p.key) ?? [];
        let run: [number, number] | null = null;
        const close = () => {
            if (run && run[1] - run[0] >= W.awayMin) out.push(run);
            run = null;
        };
        for (let i = tr.at(d.start); i < tr.n && tr.t[i] <= d.end; i++) {
            const c = tr.car(p.idx, i);
            const idle = tr.isLive(i) && c.present && c.throttle === 0 && c.steer === 0 && !c.boosting && !c.jumping && !c.dodging && !c.powerslide;
            if (idle && run && tr.t[i] - run[1] <= 0.2) run[1] = tr.t[i];
            else if (idle) {
                close();
                run = [tr.t[i], tr.t[i]];
            }
        }
        close();
        away.set(p.key, out);
    }
    const isAway = (key: string, t0: number, t1 = t0) => (away.get(key) ?? []).some(([a, b]) => a <= t1 + 0.5 && b >= t0 - 0.5);
    /**
     * PSxG of a strike headed on target at the other goal (null if the prediction says it misses
     * the frame or isn't a goal-plane crossing): see W.psxg.
     */
    const psxgOf = (b: BallTouch, team: 0 | 1): number | null => {
        if (b.after.kind !== 'goal' || b.after.at.y * sgn(team) < 0) return null;
        const T = b.after.t;
        const path = pathFrom(b.at, b.velOut, Math.min(4, T));
        const i = tr.at(b.t);
        let best: number | null = null;
        for (const p of tr.players) {
            if (p.team === team) continue;
            const v = timeToBall(tr.car(p.idx, i), path);
            if (v != null && (best == null || v < best)) best = v;
        }
        const margin = best == null ? -1 : Math.max(-1, Math.min(2, T - best));
        const z = W.psxg.c + W.psxg.margin * margin + W.psxg.time * Math.min(3, T) + (W.psxg.speed * Math.hypot(b.velOut.x, b.velOut.y, b.velOut.z)) / 1000;
        return 1 / (1 + Math.exp(-z));
    };
    /** The game's bump feed (v5): `victim` was driven into within [t0, t1]. */
    const bumpedIn = (victim: string, t0: number, t1: number) => (gev?.bumps ?? []).some((b) => keyAt(b.b) === victim && b.t >= t0 && b.t <= t1);

    /** Post-strike xG: the toucher's team V just after contact, before anyone else touches it (1 if it went straight in). */
    const postXg = (x: Touch): number | null => {
        const k = touches.indexOf(x);
        const next = nextOf(k);
        if (goals.some((g) => g.team === x.team && g.t > x.t && g.t <= x.t + 0.4 && (!next || next.t > g.t))) return 1;
        const j = Math.max(x.t + 0.05, Math.min(x.t + 0.3, next ? next.t - 0.05 : x.t + 0.3));
        const i = liveAt(j);
        return i == null ? null : teamValue(tr, x.team, i);
    };
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

    // Touch value ΔD.
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        const next = nextOf(k);
        const iB = liveAt(x.t - 0.12);
        const before = iB == null ? null : D(x.team, iB);
        x.pre = before?.own;
        if (!before) {
            x.value = null;
            continue;
        }
        // Terminal: this was the last touch before a goal.
        const g = goals.find((gg) => gg.t > x.t && gg.t <= x.t + 5 && (!next || next.t > gg.t));
        let after: number | null = null;
        if (g) after = g.team === x.team ? 1 : -1;
        else {
            const tAfter = Math.max(x.t + 0.2, Math.min(x.t + 1.0, next ? next.t - 0.05 : x.t + 1.0));
            const iA = liveAt(tAfter);
            const a = iA == null ? null : D(x.team, iA);
            after = a?.d ?? null;
            if (a) {
                x.value = { d: a.d - before.d, own: a.own - before.own, opp: a.opp - before.opp };
                continue;
            }
        }
        x.value = after == null ? null : { d: after - before.d, own: after > 0 ? 1 - before.own : -before.own, opp: after < 0 ? 1 - before.opp : -before.opp };
    }
    // Contested touches (opponents within 0.25 s of each other) are one duel:
    // both are valued over the whole exchange and share the swing, zero-sum.
    for (let k = 0; k + 1 < touches.length; k++) {
        const a = touches[k];
        const b = nextOf(k);
        if (!b || b.team === a.team || b.t - a.t >= 0.25 || !a.value || !b.value) continue;
        const beforeA = liveAt(a.t - 0.12);
        const dA = beforeA == null ? null : D(a.team, beforeA);
        if (!dA) continue;
        // b's "after" from a's side is −D_b(after); D_b(after) = D_b(before b) + Δb.
        const iBb = liveAt(b.t - 0.12);
        const dBb = iBb == null ? null : D(b.team, iBb);
        if (!dBb) continue;
        const swingA = -(dBb.d + b.value.d) - dA.d;
        a.value = { d: swingA / 2, own: a.value.own, opp: a.value.opp };
        b.value = { d: -swingA / 2, own: b.value.own, opp: b.value.opp };
        k++;
    }
    // One touch can't cost more than ~0.6 of a goal on value alone (a weak touch that
    // rolls into your own net); the goal-against blame below covers the rest.
    for (const x of touches) if (x.value && x.value.d < -0.6) x.value = { ...x.value, d: -0.6 };
    // Failed saves: touching a ball that was already likely going in (their V ≥ 0.2) and not
    // keeping it out mustn't cost more than leaving it; last-back blame covers the goal.
    for (const x of touches) {
        if (!x.value || x.value.d >= -0.1) continue;
        const opp = (1 - x.team) as 0 | 1;
        const g = goals.find((gg) => gg.team === opp && gg.t > x.t && gg.t <= x.t + 3);
        if (!g || touches.some((y) => y.t > x.t && y.t < g.t && y.team === opp)) continue;
        const i = liveAt(x.t - 0.12);
        const danger = i == null ? null : teamValue(tr, opp, i);
        if (danger != null && danger >= 0.2) x.value = { ...x.value, d: -0.1 };
    }

    // Pressure on every touch (see W.pressSpeed): how soon an opponent could be on the ball.
    const pressureAt = (team: 0 | 1, i: number): number => {
        const b = tr.ball(i);
        let keep = 1;
        for (const p of tr.players) {
            if (p.team === team) continue;
            const c = tr.car(p.idx, i);
            if (!c.present) continue;
            const tt = dist3(c, b) / Math.max(closingSpeed(c, b), W.pressSpeed);
            keep *= 1 - clamp01(1 - tt / W.pressHorizon);
        }
        return 1 - keep;
    };
    const pressureOf = new Map<Touch, number>();
    for (const x of touches) {
        const i = liveAt(x.t - 0.07);
        pressureOf.set(x, i == null ? 0 : pressureAt(x.team, i));
    }

    /** A defender's last touch put it in: the ball wasn't already going in (scorers' V < 0.5 just before). */
    const isOwnGoal = (x: Touch, scoringTeam: 0 | 1) => {
        // Touched at the same moment as an attacker's strike: a deflection, not an own goal.
        if (touches.some((y) => y.team === scoringTeam && y.t <= x.t && y.t >= x.t - 0.3)) return false;
        // v11: the ball prediction had it going into this defender's net anyway: a deflection.
        const b = btOf.get(x);
        if (b && b.without.kind === 'goal' && b.without.at.y * sgn(x.team) < 0) return false;
        const i = liveAt(x.t - 0.12);
        const v = i == null ? null : teamValue(tr, scoringTeam, i);
        return v == null || v < 0.5;
    };

    /**
     * The ball would have crossed the opponents' goal line within 3 s without this touch AND no
     * defender could have saved it: none in its path, and none able to reach it before the line
     * (time to ball, same model as PSxG, with STOLEN_REACH_SLACK seconds of benefit of the doubt).
     * If a defender could have got there, redirecting it past them was worth doing: a normal goal.
     */
    const goingInWithout = (x: Touch, b: BallTouch): boolean => {
        const w = b.without;
        if (w.kind !== 'goal' || w.at.y * sgn(x.team) <= 0 || w.t > 3) return false;
        const i = tr.at(x.t);
        const path = pathFrom(b.at, b.velIn, w.t);
        const defenders = tr.players.filter((q) => q.team !== x.team).map((q) => tr.car(q.idx, i)).filter((c) => c.present);
        if (path.some((pt) => defenders.some((c) => dist3(c, pt) < 200))) return false;
        return !defenders.some((c) => {
            const reach = timeToBall(c, path);
            return reach != null && reach <= w.t + STOLEN_REACH_SLACK;
        });
    };
    /** Strikers whose goal a teammate touched in (their assist for it isn't credited again). */
    const stolenFrom: { key: string; t: number }[] = [];

    // ── goals, decisive goals, assists ──
    const score = [0, 0];
    const finalScore = [goals.filter((g) => g.team === 0).length, goals.filter((g) => g.team === 1).length];
    let winnerGoals = 0;
    const loserFinal = winner == null ? 0 : finalScore[1 - winner];
    for (const g of goals) {
        score[g.team]++;
        const touch = lastTouchBefore(g.key, g.t, 5);
        if (touch && touch.team === g.team) touch.label = 'goal';
        const ownGoal = teamOfKey(g.key) != null && teamOfKey(g.key) !== g.team;
        const q = touch && touch.team === g.team ? (touch.pre ?? 0.5) : 0.5;
        // v7: the finish is judged on the strike's PSxG (placement, pace, how far the defenders were
        // from reaching it) when the ball prediction has it on target; otherwise the threat model.
        const gb = touch && touch.team === g.team ? btOf.get(touch) : undefined;
        const gps = gb ? psxgOf(gb, g.team) : null;
        const post = touch && touch.team === g.team ? (gps ?? postXg(touch) ?? q) : q;
        // Own goals (a defender redirected it in) still count for the credited scorer, but only the base.
        const lastAny = [...touches].reverse().find((y) => y.t <= g.t + 0.1 && y.t >= g.t - 8);
        const og = !!lastAny && lastAny.team !== g.team && isOwnGoal(lastAny, g.team);
        const credit = W.goalBase + W.goalChance * clamp01(q) + W.goalFinish * clamp01(post - q);
        // v9: a "stolen" goal. The ball was already going in before the scorer's touch (its
        // "without your touch" path crosses the opponents' goal line within 3 s with no
        // defender in the way), so the touch added nothing: the scorer keeps a small share of
        // the goal base and no chance/finish credit, and the teammate whose strike it was gets
        // the full goal credit for that strike (base + their chance + finish) and any
        // game-winner / equalizer bonus, as if they'd scored it. A ball that WASN'T going in and
        // gets touched in is a normal goal.
        // Only a teammate's strike counts: the last touch before the scorer's was a teammate's and
        // it sent the ball on its way into the net (touching in your own shot or dribble is your goal).
        const prev = touch ? [...touches].reverse().find((y) => y.t < touch.t - 0.02 && y.t >= touch.t - 4) : undefined;
        const sb = prev ? btOf.get(prev) : undefined;
        const stolen =
            !og && !ownGoal && !!touch && touch.team === g.team && !!gb && !!prev && !!sb &&
            prev.team === g.team && prev.key !== g.key && !prev.label &&
            sb.after.kind === 'goal' && sb.after.at.y * sgn(g.team) > 0 && goingInWithout(touch, gb);
        if (stolen && touch && prev && sb) {
            push({ t: touch.t, k: 'goal', d: W.goalBase * W.stolenShare, p: g.key, why: 'tapin' });
            prev.label = 'goal';
            const q2 = clamp01(prev.pre ?? 0.5);
            const post2 = psxgOf(sb, g.team) ?? postXg(prev) ?? q2;
            stolenFrom.push({ key: prev.key, t: g.t });
            push({ t: prev.t, k: 'goal', d: W.goalBase + W.goalChance * q2 + W.goalFinish * clamp01(post2 - q2), p: prev.key, v: r3(q2), why: `stolen${Math.round(clamp01(post2) * 100)}` });
        } else if (!ownGoal) push({ t: touch?.t ?? g.t, k: 'goal', d: og ? W.goalBase : credit, p: g.key, v: r3(q), why: og ? 'og' : `post${Math.round(clamp01(post) * 100)}` });
        // A stolen goal's game-winner / equalizer bonus goes to the player whose shot it was.
        const realScorer = stolenFrom.find((x) => x.t === g.t)?.key ?? g.key;
        if (winner != null && g.team === winner) {
            winnerGoals++;
            if (winnerGoals === loserFinal + 1 && !ownGoal) push({ t: g.t, k: 'decisive', d: W.gameWinner, p: realScorer, why: 'winner' });
        }
        if (score[0] === score[1] && !ownGoal) push({ t: g.t, k: 'decisive', d: W.equalizer, p: realScorer, why: 'equalizer' });
    }
    // v8: the assist is worth more the better the chance it set up (the strike's xG before contact).
    /** Assisting touches, so "Set up chances" doesn't credit the same pass a second time. */
    const assistTouches = new Set<Touch>();
    for (const a of assists) {
        // The striker of a goal a teammate touched in already has the goal credit for it.
        if (stolenFrom.some((x) => x.key === a.key && Math.abs(x.t - a.t) < 1.5)) continue;
        const touch = lastTouchBefore(a.key, a.t, 8);
        const g = goals.filter((gg) => gg.team === a.team && Math.abs(gg.t - a.t) < 1).sort((x, y) => Math.abs(x.t - a.t) - Math.abs(y.t - a.t))[0];
        const strike = g ? lastTouchBefore(g.key, g.t, 5) : null;
        const q = strike && strike.team === a.team && strike.key !== a.key ? clamp01(strike.pre ?? 0) : null;
        if (touch) assistTouches.add(touch);
        push({ t: touch?.t ?? a.t, k: 'assist', d: W.assist + W.assistChance * (q ?? 0.3), p: a.key, v: q != null ? r3(q) : undefined });
    }

    // ── shots & saves (claim their touches) ──
    for (const s of shots) {
        const touch = lastTouchBefore(s.key, s.t, 2.5);
        if (!touch || touch.label) continue;
        touch.label = 'shot';
        // Same chance + finishing credit as a goal (xG before the strike, plus what the strike added), capped.
        // v7: the finish is PSxG − xG; a strike predicted to miss the frame earns no shotBase and no finish.
        const q = clamp01(touch.pre ?? 0);
        const b = btOf.get(touch);
        const ps = b ? psxgOf(b, s.team) : null;
        const off = !!b && ps == null;
        const post = off ? 0 : (ps ?? postXg(touch) ?? q);
        const d = Math.min(W.shotCap, (off ? 0 : W.shotBase) + W.goalChance * q + W.goalFinish * clamp01(post - q));
        push({ t: touch.t, k: 'shot', d, p: s.key, v: r3(q), why: `post${Math.round(clamp01(post) * 100)}${off ? '-off' : ''}` });
    }
    /**
     * v7 true saves: the ball was on target (its "without your touch" prediction crosses your
     * goal frame within 4 s with no teammate in its path), worth saveBase + savePsxg × the PSxG of
     * the shot you stopped. A block of a ball going wide is valued like any other touch.
     */
    const saveLog: { t: number; key: string; onTarget: boolean; psxg: number | null; epic: boolean }[] = [];
    const trueSave = (x: Touch, b: BallTouch): { onTarget: boolean; psxg: number } => {
        const s = sgn(x.team);
        const w = b.without;
        let onTarget = w.kind === 'goal' && w.at.y * s < 0 && w.t <= 4;
        if (onTarget) {
            const i = tr.at(x.t);
            const path = pathFrom(b.at, b.velIn, w.t);
            const mates = tr.players.filter((q) => q.team === x.team && q.key !== x.key).map((q) => tr.car(q.idx, i)).filter((c) => c.present);
            if (path.some((pt) => mates.some((c) => dist3(c, pt) < 200))) onTarget = false;
        }
        const o = opp(x.team);
        const strike = [...touches].reverse().find((y) => y.t < x.t - 0.02 && y.t >= x.t - 4 && y.team === o);
        const sb = strike ? btOf.get(strike) : undefined;
        let ps = sb ? psxgOf(sb, o) : null;
        if (ps == null) {
            const iq = liveAt(x.t - 0.12);
            ps = clamp01((iq != null ? teamValue(tr, o, iq) : null) ?? 0);
        }
        return { onTarget, psxg: ps };
    };
    const epicSaves = (gev?.counters ?? []).filter((c) => c.kind === 'epic_saves');
    for (const s of saves) {
        const touch = lastTouchBefore(s.key, s.t, 2.5);
        if (touch && touch.label) continue;
        const sb = touch ? btOf.get(touch) : undefined;
        if (touch && sb) {
            const sv = trueSave(touch, sb);
            const epic = epicSaves.some((c) => c.player != null && keyAt(c.player) === s.key && Math.abs(c.t - s.t) < 0.5);
            saveLog.push({ t: touch.t, key: s.key, onTarget: sv.onTarget, psxg: r3(sv.psxg), epic });
            if (!sv.onTarget) continue;
            touch.label = 'save';
            // The danger it stopped (the touch's own value) is kept, as before v7.
            const dv = Math.max(0, touch.value?.d ?? 0) * W.touchValue;
            push({ t: touch.t, k: 'save', d: Math.min(W.saveCap, W.saveBase + W.savePsxg * sv.psxg) + dv, p: s.key, v: r3(sv.psxg), why: 'psxg' });
            continue;
        }
        if (touch) touch.label = 'save';
        const dv = touch?.value?.d ?? 0;
        push({ t: touch?.t ?? s.t, k: 'save', d: W.saveBase + Math.max(0, dv) * W.touchValue, p: s.key, v: r3(dv) });
    }

    // ── v6 detectors (teamplay.ts): car events, pinches, passing chains, same-ball clashes, pre-jumps ──
    const ce = carEventsOf(analysis, tr);
    const hasCarEvents = ce.some((e) => e != null);
    const passes = passesOf(analysis, teamOfKey);
    const pinches = findPinches(tr, touches);
    const chains = findChains(passes, touches);
    const clashes = findClashes(tr, touches, pinches, passes);
    const preJumps = findPreJumps(tr, ce, touches, passes);
    const approach = (key: string, t0: number, t1: number) => {
        const p = pIdx.get(key);
        return p ? approachOf(tr, ce[p.idx], p.idx, t0, t1) : null;
    };
    const allBumps = list('bump');
    /** Bumped (by anyone) in the second before t: the blame for what followed is waived. */
    const bumpedBefore = (key: string, t: number) =>
        gev ? bumpedIn(key, t - 1, t + 0.05) : allBumps.some((e) => keyOf(e.victim) === key && num(e.time) <= t + 0.05 && num(e.time) >= t - 1);
    const pinchAt = (team: 0 | 1, t: number) => pinches.some((p) => p.team === team && p.intentional && Math.abs(p.t - t) <= 0.6);
    /** How a challenge was made: × commitFlip when flipped into, × commitLow when grounded and low (v4+ car events; 1 otherwise). */
    const commitFactor = (key: string, t: number, bz: number) => {
        if (!hasCarEvents) return 1;
        const a = approach(key, t - 0.8, t + 0.1);
        if (a?.takeoff?.kind === 'dodge') return W.commitFlip;
        if (a?.grounded && bz < 150) return W.commitLow;
        return 1;
    };
    const mostBack = (team: 0 | 1, i: number): number | null => {
        let best: number | null = null;
        let by = Infinity;
        for (const p of tr.players) {
            if (p.team !== team) continue;
            const c = tr.car(p.idx, i);
            if (!c.present) continue;
            const ny = c.y * sgn(team);
            if (ny < by) {
                by = ny;
                best = p.idx;
            }
        }
        return best;
    };

    // ── possession: turnovers and balls won; everything else is created/cleared/loose ──
    const secured = (k: number): boolean => {
        const x = touches[k];
        const n2 = nextOf(k);
        if (n2 && n2.team === x.team) return true;
        if (n2 && n2.t - x.t < 0.3) return false; // immediately challenged: still a 50/50
        if (x.action === 'shot' || x.label === 'shot' || x.label === 'goal') return true;
        if (x.possession === 'control' || x.possession === 'advance') return true;
        const until = n2 ? Math.min(n2.t, x.t + 2) : x.t + 2;
        return maxV(x.team, x.t, until) >= 0.25;
    };
    const turnoverAt = new Map<Touch, { regain: Touch; zone: Zone }>();
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        const next = nextOf(k);
        if (!next || next.team === x.team) continue;
        if (next.t - x.t < 0.25) continue; // contested: a 50/50, scored as a duel
        const prev = k > 0 && sameSpan(touches[k - 1], x) ? touches[k - 1] : undefined;
        const duel = !!prev && prev.team !== x.team && x.t - prev.t < 0.25;
        if (!secured(k + 1)) continue;
        const s = sgn(x.team);
        const zone = zoneOf(next.by * s);
        // A loose ball the opponents collect 3+ s later wasn't given to them.
        const giveaway = !duel && next.t - x.t <= 3 && !x.kickoff && !x.label && x.action !== 'shot' && x.action !== 'save' && !(x.action === 'clear' && zone !== 'def');
        if (giveaway) turnoverAt.set(x, { regain: next, zone });
        if (!next.kickoff && !(x.label === 'shot' || x.action === 'shot')) {
            const wz = zoneOf(next.by * sgn(next.team));
            st(next.key).possessionsWon++;
            // Only wins that changed things count toward the rating (collecting a ball nobody
            // wanted isn't a skill): the swing in ΔD for the winning team from before the
            // opponents' touch to after the regain.
            const iX = liveAt(x.t - 0.12);
            const iN = liveAt(next.t - 0.12);
            const dX = iX == null ? null : D(x.team, iX);
            const dN = iN == null ? null : D(next.team, iN);
            const swing = dX && dN && next.value ? dN.d + next.value.d + dX.d : null;
            if (swing != null && swing >= W.wonMinSwing) push({ t: next.t, k: 'won', d: W.won[wz], p: next.key, why: wz, w: x.key, v: r3(swing) });
        }
    }
    for (const x of touches) {
        if (x.label || !x.value) continue;
        const dv = x.value.d * W.touchValue;
        st(x.key).valueAdded += x.value.d;
        const to = turnoverAt.get(x);
        if (to) {
            const s = st(x.key);
            s.turnovers++;
            if (to.zone === 'def') s.turnoversOwnThird++;
            push({ t: x.t, k: 'turnover', d: dv + W.turnover[to.zone], p: x.key, why: to.zone, w: to.regain.key, v: r3(x.value.d) });
            // Error leading to a shot / goal: opponents score or shoot before this team touches again.
            const opp = (1 - x.team) as 0 | 1;
            const back = touches.find((y) => y.t > to.regain.t && y.team === x.team);
            const horizon = Math.min(back ? back.t : Infinity, to.regain.t + 8);
            const g = goalBy(opp, x.t, horizon);
            if (g) {
                s.errorsToGoal++;
                push({ t: x.t, k: 'error', d: W.errorGoal, p: x.key, why: 'goal' });
            } else if (shotOrGoalBy(opp, x.t, Math.min(horizon, to.regain.t + 5))) {
                s.errorsToShot++;
                push({ t: x.t, k: 'error', d: W.errorShot, p: x.key, why: 'shot' });
            }
            continue;
        }
        if (Math.abs(dv) < W.touchDeadband) continue;
        if (dv > 0) push({ t: x.t, k: x.value.own >= -x.value.opp ? 'created' : 'cleared', d: dv, p: x.key, v: r3(x.value.d) });
        // A shot attempt the game didn't count as a shot isn't a loose touch.
        // v8: charged at the touch's own value, like created / cleared danger are credited. Before,
        // only this side was scaled (×0.6 under pressure to ×1.2 free), capped per touch (−0.25) and
        // per game (half rate past −0.4, never past −0.6): on the group's games that dropped 45% of
        // the negative touch value (−63.7 → −34.8 goal-equivalents over 16 games) while the positive
        // side kept 97%, which pinned the line near −0.4 for everyone (SD 0.14 a game, r with
        // winning 0.08). Booked symmetrically it spreads out (SD 0.38, r 0.14) and player averages
        // are more repeatable (split-half 0.41 → 0.51). Pressure is still named in `why`.
        else if (x.action !== 'shot') {
            const P = pressureOf.get(x) ?? 0;
            push({ t: x.t, k: 'looseTouch', d: dv, p: x.key, v: r3(x.value.d), why: P >= W.pressured ? 'pressed' : P < W.pressFree ? 'free' : undefined });
        }
    }

    // ── v7: deflected into danger ──
    // Your touch turned a ball that wasn't going in into one heading for your own goal (the
    // "without the touch" prediction had no goal, the "after" prediction crosses your goal frame):
    // charged like an error leading to a shot, or to a goal when it went in before anyone touched it.
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff || x.label) continue;
        const b = btOf.get(x);
        if (!b) continue;
        const s = sgn(x.team);
        if (b.after.kind !== 'goal' || b.after.at.y * s > 0) continue;
        if (b.without.kind === 'goal' && b.without.at.y * s < 0) continue;
        if (moments.some((mo) => mo.k === 'error' && mo.p === x.key && Math.abs(mo.t - x.t) < 0.05)) continue;
        const next = nextOf(k);
        if (next && next.key === x.key) continue; // your own dribble
        const g = goals.find((gg) => gg.team === opp(x.team) && gg.t > x.t && gg.t <= x.t + b.after.t + 1 && (!next || next.t > gg.t - 0.05));
        // Immediate danger only: it would cross within deflectSoon s, or they scored / shot before
        // your team touched it again (a slow ball rolling back toward your goal is a back-pass).
        const back = touches.find((y) => y.t > x.t + 0.05 && y.team === x.team);
        if (!g && b.after.t > W.deflectSoon && !shotOrGoalBy(opp(x.team), x.t, Math.min(back ? back.t : Infinity, x.t + 5))) continue;
        if (g) st(x.key).errorsToGoal++;
        else st(x.key).errorsToShot++;
        push({ t: x.t, k: 'error', d: g ? W.errorGoal : W.errorShot, p: x.key, why: g ? 'deflect-goal' : 'deflect-shot', v: r3(b.after.t) });
    }

    // ── 50/50s ──
    // v7: the winner is whoever collected the loose ball (the next touch after it resolved),
    // checked against which team was favoured to get there by time to ball: when the two
    // disagree the result was a toss-up and both sides' points are halved.
    const fiftyLog: { t: number; module: 0 | 1; winner: 0 | 1; favoured: 0 | 1 | null }[] = [];
    for (const e of list('fifty_fifty')) {
        if (e.is_kickoff) continue;
        let wt = e.winning_team_is_team_0 === true ? 0 : e.winning_team_is_team_0 === false ? 1 : null;
        if (wt == null) continue;
        const t = num(e.start_time);
        const mid = vec(e.midpoint);
        let unsure = 1;
        if (btOf.size) {
            const tr0 = num(e.resolve_time, t + 0.3);
            const next = touches.find((y) => y.t > tr0 + 0.05 && y.t <= tr0 + 2);
            const contact = [...touches].reverse().find((y) => y.t <= tr0 + 0.05 && y.t >= t - 0.05);
            const cb = contact ? btOf.get(contact) : undefined;
            let favoured: 0 | 1 | null = null;
            if (cb && cb.after.kind !== 'goal') {
                const i = tr.at(tr0);
                const arrive = (team: 0 | 1) => {
                    let best = Infinity;
                    for (const p of tr.players) {
                        if (p.team !== team) continue;
                        const v = timeToPoint(tr.car(p.idx, i), cb.after.at);
                        if (v != null) best = Math.min(best, Math.max(v, cb.after.t));
                    }
                    return best;
                };
                const a0 = arrive(0);
                const a1 = arrive(1);
                if (Number.isFinite(Math.min(a0, a1)) && Math.abs(a0 - a1) >= W.fiftyFavour) favoured = a0 < a1 ? 0 : 1;
            }
            const winner: 0 | 1 = next ? next.team : (favoured ?? (wt as 0 | 1));
            fiftyLog.push({ t, module: wt as 0 | 1, winner, favoured });
            wt = winner;
            if (favoured != null && favoured !== winner) unsure = W.fiftyUnsure;
        }
        for (const [key, team] of [
            [keyOf(e.team_zero_player), 0],
            [keyOf(e.team_one_player), 1]
        ] as [string, 0 | 1][]) {
            const own = zoneOf(mid.y * sgn(team)) === 'def';
            // Rated under "Won the ball" (why starts with "fifty-").
            if (team === wt) push({ t, k: 'won', d: W.fiftyWin * (own ? W.fiftyOwnThird : 1) * unsure, p: key, why: own ? 'fifty-won-def' : 'fifty-won' });
            else {
                const shot = shotOrGoalBy(wt as 0 | 1, t, t + 4);
                // Lost as last back: a flip into it is a bigger gamble than a grounded, low challenge.
                const p = pIdx.get(key);
                const last = !!p && mostBack(team, tr.at(t - 0.2)) === p.idx;
                const side = team === 0 ? 'team_zero' : 'team_one';
                const flipped = e[`${side}_dodge_contact`] === true;
                const f = !last || !hasCarEvents ? 1 : flipped ? W.commitFlip : mid.z < 150 ? W.commitLow : 1;
                push({ t, k: 'won', d: (W.fiftyLoss * (own ? W.fiftyOwnThird : 1) + (shot ? W.fiftyLossShot : 0)) * f * unsure, p: key, why: (own ? 'fifty-lost-def' : 'fifty-lost') + (shot ? '-shot' : '') });
            }
        }
    }

    const notes: EventNote[] = [];
    const misses: MissNote[] = [];

    // ── whiffs ──
    const whiffLog: { t: number; key: string; committed: boolean; dist: number }[] = [];
    for (const e of list('whiff')) {
        if (e.kind !== 'whiff') continue;
        const key = keyOf(e.player);
        const team = teamOfKey(key);
        if (team == null) continue;
        const t = num(e.time);
        const i = tr.at(t);
        const own = zoneOf(tr.ball(i).y * sgn(team)) === 'def';
        const opp = (1 - team) as 0 | 1;
        const goal = goalBy(opp, t, t + 5);
        const shot = shotOrGoalBy(opp, t, t + 4);
        // v4+: a real miss is a committed attempt (jumped or flipped at it); closing down without
        // leaving the ground is a fake / a decision not to challenge, and isn't charged.
        const a = hasCarEvents ? approach(key, num(e.start_time, t - 0.6), num(e.resolved_time, t + 0.3)) : null;
        const fake = !!a && a.grounded;
        whiffLog.push({ t, key, committed: !fake, dist: Math.round(a?.dist ?? 0) });
        const bumped = bumpedBefore(key, t);
        const cost = fake || bumped ? 0 : (own ? W.whiffOwnThird : W.whiff) + (shot ? W.whiffShot : 0);
        if (!fake) push({ t, k: 'whiff', d: cost, p: key, why: (own ? 'def' : 'mid') + (shot ? '-shot' : '') + (bumped ? '-bumped' : '') });
        notes.push({
            type: 'whiff',
            t,
            key,
            data: { ledTo: goal ? 'goal' : shotOrGoalBy(opp, t, t + 5) ? 'shot' : null, xg: r3(maxV(opp, t, t + 5)), cost: r3(cost), ownThird: own, fake, bumped },
            tags: [...(goal ? ['led_to_goal'] : []), ...(fake ? ['fake'] : [])]
        });
    }

    // ── demos ──
    for (const e of list('demo', 'demolitions')) {
        const t = num(e.time);
        const a = keyOf(e.attacker);
        const v = keyOf(e.victim);
        const at = teamOfKey(a);
        const vt = teamOfKey(v);
        if (at == null || vt == null || at === vt) continue;
        const i = tr.at(t - 0.1);
        const vp = pIdx.get(v)!;
        const vc = tr.car(vp.idx, i);
        const involved = dist3(vc, tr.ball(i)) < 2500 || mostBack(vt, i) === vp.idx;
        const chance = shotOrGoalBy(at, t, t + 5);
        // v7: × 0.5–1.5 by the victim's boost (demoing a full tank costs them more).
        const gd = gev?.demos.find((d) => keyAt(d.attacker) === a && keyAt(d.victim) === v && Math.abs(d.t - t) < 0.3);
        const bf = gd ? W.demoBoostMin + clamp01(gd.victimBoost / 100) : 1;
        push({ t, k: 'demo', d: (W.demo + (involved ? W.demoInvolved : 0) + (chance ? W.demoChance : 0)) * bf, p: a, w: v, why: chance ? 'chance' : involved ? 'involved' : '', v: gd ? Math.round(gd.victimBoost) : undefined });
        const g = goalBy(at, t, t + 5);
        push({ t, k: 'demoed', d: W.demoed + (g ? W.demoedGoal : shotOrGoalBy(at, t, t + 5) ? W.demoedShot : 0), p: v, w: a, why: g ? 'goal' : '' });
    }

    // ── boost ──
    for (const e of list('boost', 'pickup_events')) {
        if (e.activity && e.activity !== 'active') continue;
        const key = keyOf(e.player_id);
        if (!pIdx.has(key)) continue;
        const t = num(e.time);
        const big = e.pad_type === 'big';
        if (e.is_steal === true) push({ t, k: 'boost', d: big ? W.bigSteal : W.smallSteal, p: key, why: big ? 'steal-big' : 'steal-small' });
        const over = (num(e.overfill_amount) / 255) * 100;
        if (big && over > 20) push({ t, k: 'boost', d: W.overfill * over, p: key, why: 'overfill', v: Math.round(over) });
    }
    // Boosting on your wheels at top speed: one moment per stretch (≥ 0.4 s, live play),
    // W.supersonicBoost a second, at most W.supersonicCap a game per player.
    for (const p of tr.players) {
        const runs: { t0: number; t1: number }[] = [];
        let run: { t0: number; t1: number } | null = null;
        for (let i = 0; i < tr.n; i++) {
            const c = tr.car(p.idx, i);
            const on = tr.isLive(i) && c.present && c.boosting && c.grounded && Math.hypot(c.vx, c.vy, c.vz) >= W.superSpeed;
            if (on && run && tr.t[i] - run.t1 <= 0.15) run.t1 = tr.t[i];
            else if (on) runs.push((run = { t0: tr.t[i], t1: tr.t[i] }));
            else if (run && tr.t[i] - run.t1 > 0.15) run = null;
        }
        let left = W.supersonicCap;
        for (const r of runs) {
            const dur = r.t1 - r.t0 + 1 / 15;
            if (dur < 0.4 || left > -0.0005) continue;
            const d = Math.max(left, W.supersonicBoost * dur);
            left -= d;
            push({ t: r.t0, k: 'boost', d: r3(d), p: p.key, why: 'supersonic', dur: Math.round(dur * 10) / 10 });
        }
    }

    // ── off-ball scans (per player, per live sample) ──
    const is3 = tr.players.filter((p) => p.team === 0).length >= 3;
    for (const p of tr.players) {
        const s = sgn(p.team);
        const opp = (1 - p.team) as 0 | 1;
        let ep: { t0: number; t1: number; danger: number; n: number } | null = null;
        let tank: { t0: number; t1: number } | null = null;
        let respawnUntil = -Infinity;
        let wasPresent = true;
        const closeEp = () => {
            if (ep && ep.t1 - ep.t0 >= 1.0) {
                const dur = ep.t1 - ep.t0;
                const danger = ep.danger / Math.max(1, ep.n);
                st(p.key).outOfPlaySeconds += dur;
                push({ t: ep.t0, k: 'outOfPlay', d: W.outOfPlay * dur * (1 + 4 * danger), p: p.key, dur: Math.round(dur * 10) / 10, v: r3(danger) });
            }
            ep = null;
        };
        const closeTank = () => {
            if (tank && tank.t1 - tank.t0 >= 1.0) {
                const dur = tank.t1 - tank.t0;
                st(p.key).emptyTankSeconds += dur;
                push({ t: tank.t0, k: 'boost', d: W.emptyTank * dur, p: p.key, why: 'empty', dur: Math.round(dur * 10) / 10 });
            }
            tank = null;
        };
        for (let i = 0; i < tr.n; i++) {
            const t = tr.t[i];
            const c = tr.car(p.idx, i);
            if (!c.present) {
                wasPresent = false;
                closeEp();
                closeTank();
                continue;
            }
            if (!wasPresent) respawnUntil = t + 1.5;
            wasPresent = true;
            if (!tr.isLive(i) || t < respawnUntil) {
                closeEp();
                closeTank();
                continue;
            }
            const b = tr.ball(i);
            const bny = b.y * s;
            const cny = c.y * s;
            const vny = c.vy * s;
            // Out of the play: ball in your defensive third (or your half with the
            // opponents threatening), you're upfield of it, away
            // from it and not hurrying back. Rotating back hard (≥ 900 uu/s toward your
            // goal) is fine; so is being on the ball.
            const danger = teamValue(tr, opp, i) ?? 0;
            const defending = bny < -THIRD || (bny < 0 && danger >= 0.15);
            const out =
                !isAway(p.key, t) &&
                defending &&
                cny > bny + (is3 ? 1500 : 700) &&
                Math.hypot(c.x - b.x, c.y - b.y) > 2000 &&
                vny > -900;
            if (out) {
                if (ep && t - ep.t1 <= 0.35) {
                    ep.t1 = t;
                    ep.danger += danger;
                    ep.n++;
                } else {
                    closeEp();
                    ep = { t0: t, t1: t, danger, n: 1 };
                }
            } else if (ep && t - ep.t1 > 0.35) closeEp();
            // Empty tank as the last defender with the ball in your half.
            const last = mostBack(p.team, i) === p.idx;
            if (last && c.boost < 6 && bny < 0 && cny < bny) {
                if (tank && t - tank.t1 <= 0.35) tank.t1 = t;
                else {
                    closeTank();
                    tank = { t0: t, t1: t };
                }
            } else if (tank && t - tank.t1 > 0.35) closeTank();
        }
        closeEp();
        closeTank();
    }

    // ── double commits ──
    // Both going for it (the shared going test), or two teammates bumping each other right at
    // the ball. v4+ car events: at least one of them actually committed (jumped or flipped into
    // it near the ball); two cars closing down without leaving the ground is a shared press,
    // not a double commit. An intentional pinch is a team play, never a double commit.
    const lastDouble = [-Infinity, -Infinity];
    const bumps = allBumps.filter((e) => e.is_team_bump === true);
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff) continue;
        const i = tr.at(x.t - 0.05);
        const iEarly = tr.at(x.t - 1.2);
        const b = tr.ball(i);
        for (const team of [0, 1] as const) {
            if (x.t - lastDouble[team] < 2) continue;
            const mates = tr.players.filter((p) => p.team === team);
            let going = mates.filter((p) => isGoing(tr.car(p.idx, i), b));
            // Two teammates bumping into each other near the ball are both on it, whatever their
            // heading. (Before v6 this case was dead code: a bump-only pair was skipped right after
            // being let through.)
            const bump = bumps.find((e) => Math.abs(num(e.time) - x.t) < 0.8 && teamOfKey(keyOf(e.initiator)) === team && teamOfKey(keyOf(e.victim)) === team);
            const bumped = !!bump;
            if (going.length < 2 && bump) {
                const pair = mates.filter((p) => p.key === keyOf(bump.initiator) || p.key === keyOf(bump.victim));
                if (pair.length === 2 && pair.every((p) => dist3(tr.car(p.idx, i), b) < 1200)) going = pair;
            }
            if (going.length < 2) continue;
            if (pinchAt(team, x.t)) continue;
            if (hasCarEvents && !bumped && !going.some((p) => approach(p.key, x.t - 1, x.t + 0.3)?.committed)) continue;
            // Outcome: the other team gets the ball.
            const opp = (1 - team) as 0 | 1;
            let oppGot: Touch | undefined;
            if (x.team === team) {
                const n2 = nextOf(k);
                if (n2 && n2.team === opp && secured(k + 1)) oppGot = n2;
            } else if (secured(k)) oppGot = x;
            if (!oppGot) continue;
            lastDouble[team] = x.t;
            // Blame whoever arrived second: if both touched it in the last 0.8 s that's the
            // later toucher (this touch); if only one did, the teammate who also went;
            // if the opponents got there first, whoever came from further away (cut in).
            const touchedRecently = (key: string) => touches.some((y) => y.key === key && y.t <= x.t && y.t >= x.t - 0.8 && y !== x);
            let blamed = going.find((p) => p.key !== x.key)!;
            const bothTouched = x.team === team && going.some((p) => p.key !== x.key && touchedRecently(p.key));
            if (bothTouched) blamed = going.find((p) => p.key === x.key) ?? blamed;
            if (x.team !== team) {
                blamed = [...going].sort((a, c) => dist3(tr.car(c.idx, iEarly), tr.ball(iEarly)) - dist3(tr.car(a.idx, iEarly), tr.ball(iEarly)))[0];
            }
            // v7 (teamplay.ts arrivalOrder, shared with chemistry): unless both actually touched it,
            // the later-arriving player by time to ball. Arrivals more than arriveTie apart mean one
            // was clearly first: the second wasn't racing for it but crowding it (support spacing).
            let order: ReturnType<typeof arrivalOrder> = null;
            if (!bothTouched) {
                order = arrivalOrder(tr, ttbAt, going.map((p) => p.idx), tr.at(x.t - 0.6));
                if (order) {
                    if (order.gap > W.arriveTie) continue;
                    blamed = going.find((p) => p.idx === order!.later) ?? blamed;
                }
            }
            const partner = going.find((p) => p.key !== blamed.key)!;
            const goal = goalBy(opp, x.t, x.t + 7);
            const shot = !goal && shotOrGoalBy(opp, x.t, x.t + 5);
            st(blamed.key).doubleCommits++;
            push({
                t: x.t,
                k: 'doubleCommit',
                d: W.doubleCommit + (goal ? W.doubleCommitGoal : shot ? W.doubleCommitShot : 0),
                p: blamed.key,
                w: partner.key,
                why: (bumped ? 'bump' : '') + (goal ? '-goal' : shot ? '-shot' : ''),
                v: order ? r3(order.gap) : undefined
            });
        }
    }

    // ── last-man over-commits ──
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff || x.label) continue;
        const s = sgn(x.team);
        if (x.by * s < -THIRD) continue; // defending in your own third isn't stepping up
        const i = tr.at(x.t - 0.3);
        const p = pIdx.get(x.key)!;
        if (mostBack(x.team, i) !== p.idx) continue;
        const me = tr.car(p.idx, i);
        const others = tr.players.filter((q) => q.team === x.team && q.idx !== p.idx).map((q) => tr.car(q.idx, i)).filter((c) => c.present);
        // Only with the whole team on the pitch (a demoed teammate makes you "last" by default).
        if (others.length < tr.players.filter((q) => q.team === x.team).length - 1) continue;
        if (others.some((c) => c.y * s < me.y * s + 300)) continue;
        const next = nextOf(k);
        if (!next || next.team === x.team || !secured(k + 1)) continue;
        const opp = (1 - x.team) as 0 | 1;
        // Nobody got back: no teammate goal-side of the ball a second after the regain.
        const j = tr.at(next.t + 1);
        const bj = tr.ball(j).y * s;
        const covered = tr.players.some((q) => q.team === x.team && tr.car(q.idx, j).present && tr.car(q.idx, j).y * s < bj - 500);
        if (covered) continue;
        const danger = shotOrGoalBy(opp, next.t, next.t + 5) || maxV(opp, next.t, next.t + 5) >= 0.35;
        if (!danger) continue;
        const goal = goalBy(opp, next.t, next.t + 7);
        st(x.key).overcommits++;
        const f = commitFactor(x.key, x.t, x.bz);
        push({ t: x.t, k: 'overcommit', d: (W.overcommit + (goal ? W.overcommitGoal : 0)) * f, p: x.key, why: (goal ? 'goal' : 'shot') + (f > 1 ? '-flip' : f < 1 ? '-low' : '') });
    }

    // ── goals against: where was everyone when it was struck? ──
    for (const g of goals) {
        const touch = lastTouchBefore(g.key, g.t, 5);
        const ts = touch?.t ?? g.t - 0.5;
        const conceding = (1 - g.team) as 0 | 1;
        const s = sgn(conceding);
        const i = tr.at(ts);
        const b = tr.ball(i);
        const bny = b.y * s;
        // How stoppable the strike was: post-strike xG of the scoring touch (what goalkeeping's
        // "goals saved above expected" uses), not the chance before it.
        const post = touch && touch.team === g.team ? postXg(touch) : null;
        const defenders = tr.players.filter((p) => p.team === conceding).map((p) => ({ p, c: tr.car(p.idx, i) }));
        const toGoal = (c: { x: number; y: number }) => Math.hypot(c.x, c.y * s + HALF_LENGTH);
        // Last back = the defender nearest their own goal when it was struck.
        const deepest = defenders.filter(({ c }) => c.present).sort((a, c) => toGoal(a.c) - toGoal(c.c))[0];
        for (const { p, c } of defenders) {
            if (!c.present) continue; // demoed: handled with the demo
            // Caught upfield: well ahead of the ball, far from your goal and the play, and not
            // getting back (driving away from your goal or barely retreating), or stranded far upfield.
            const ahead = c.y * s - bny;
            const retreating = c.vy * s < -300;
            const upfield = ahead > 1200 && toGoal(c) > 3500 && Math.hypot(c.x - b.x, c.y - b.y) > 1500 && (!retreating || ahead > 3000);
            // Knocked off your line by a bump in the second before the strike: not your fault.
            const bumped = bumpedBefore(p.key, ts);
            // v7: away from the controls (confirmed) isn't a positional mistake.
            const awayNow = isAway(p.key, ts - 2, g.t);
            if (upfield)
                push({ t: ts, k: 'caughtOut', d: bumped || awayNow ? 0 : W.caughtOut, p: p.key, v: post != null ? r3(post) : undefined, why: bumped ? 'bumped' : awayNow ? 'away' : undefined });
            else if (deepest && deepest.p === p) {
                const q = post ?? 0.5;
                let soft = clamp01(1 - q / W.lastBackHard);
                // v7: soft vs unstoppable from where it actually crossed the line (the game's goal
                // feed) and whether you could have reached the ball's path before it got there.
                const gp = gev?.goals.find((gg) => gg.team === g.team && Math.abs(gg.t - g.t) < 0.6);
                const sb = touch && touch.team === g.team ? btOf.get(touch) : undefined;
                let reach: number | null = null;
                if (gp && touch && touch.team === g.team) {
                    const ballT = Math.max(0.05, gp.t - touch.t);
                    const path = sb ? pathFrom(sb.at, sb.velOut, Math.min(4, ballT)) : [];
                    const viaPath = path.length ? timeToBall(c, path) : null;
                    const toLine = timeToPoint(c, gp.at, Math.min(4, ballT + 0.5));
                    const best = Math.min(viaPath ?? Infinity, toLine ?? Infinity);
                    reach = Number.isFinite(best) ? Math.max(-1, Math.min(1, ballT - best)) : -1;
                    soft = clamp01(0.5 + reach);
                }
                push({
                    t: ts,
                    k: 'lastBack',
                    d: bumped ? 0 : W.lastBackBase + W.lastBackSoft * soft,
                    p: p.key,
                    v: r3(q),
                    why: bumped ? 'bumped' : reach != null ? `reach${reach >= 0 ? '+' : ''}${reach.toFixed(2)}` : undefined
                });
            }
            if (c.boost < 10 && c.y * s < bny) push({ t: ts, k: 'boost', d: W.lowBoostGoal, p: p.key, why: 'empty-goal' });
        }
    }

    // ══ v4: context the touch value misses (pressure, defending without the ball, ══
    // ══ creating chances, kickoffs, support spacing, recoveries). Each is small,  ══
    // ══ outcome-gated where it's about positioning, and capped per game.          ══
    const towardGoal = (team: 0 | 1, c: { x: number; y: number }) => Math.hypot(c.x, c.y * sgn(team) + HALF_LENGTH);
    /** The touch that struck a shot or goal, and the strike's xG (before contact). */
    const strikeXg = (ev: StatEvent, window: number) => {
        const x = lastTouchBefore(ev.key, ev.t, window);
        return x && x.team === ev.team ? { x, xg: clamp01(x.pre ?? 0) } : null;
    };
    /** A shot or goal by `team` in (t0, t1] worth at least `minXg` (goals always count). */
    const realChance = (team: 0 | 1, t0: number, t1: number, minXg: number) =>
        goals.some((g) => g.team === team && g.t > t0 && g.t <= t1) ||
        shots.some((sh) => {
            if (sh.team !== team || sh.t <= t0 || sh.t > t1) return false;
            const st2 = strikeXg(sh, 2.5);
            return !st2 || Math.max(st2.xg, postXg(st2.x) ?? 0) >= minXg;
        });

    // ── 1. On the ball under pressure ──
    const passOf = new Map<Touch, string>();
    for (const e of list('pass')) {
        const t0 = num(e.start_time, NaN);
        const key = keyOf(e.passer);
        const x = touches.find((y) => y.key === key && Math.abs(y.t - t0) < 0.08);
        if (x) passOf.set(x, keyOf(e.receiver));
    }
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff || x.label || !x.value || x.action === 'shot' || x.action === 'save') continue;
        const P = pressureOf.get(x) ?? 0;
        const next = nextOf(k);
        const prev = k > 0 && sameSpan(touches[k - 1], x) ? touches[k - 1] : undefined;
        const s = sgn(x.team);
        const to = turnoverAt.get(x);
        if (to) {
            // Handing it over with nobody on you is a choice, not a lost duel.
            if (P < W.pressFree && x.value.d < 0) push({ t: x.t, k: 'possession', d: W.freeGiveaway, p: x.key, why: 'free-giveaway', w: to.regain.key, v: r3(P) });
            continue;
        }
        // Found a teammate (a completed pass, as the parser detects them) with an opponent arriving,
        // and things didn't get worse. Keeping it yourself under pressure isn't credited: on our
        // games that just counted dribble touches.
        const pass = passOf.get(x);
        if (pass && x.value.d >= -0.01 && P >= W.pressured) {
            push({ t: x.t, k: 'possession', d: W.passBase + W.keepPressed * P, p: x.key, why: 'pass', w: pass, v: r3(P) });
            continue;
        }
        // Clears from your own half: wide (into the corners / side wall) is safe, through the middle invites a quick return.
        // (v5+ analyses: replaced by clear quality below.)
        if (btOf.size) continue;
        if (x.by * s >= 0 || (x.action !== 'clear' && x.action !== 'boom')) continue;
        const duel = (prev && prev.team !== x.team && x.t - prev.t < 0.25) || (next && next.team !== x.team && next.t - x.t < 0.25);
        if (duel) continue;
        const iA = liveAt(x.t + 0.2);
        if (iA == null || (next && next.t < x.t + 0.25)) continue;
        const bA = tr.ball(iA);
        if (bA.vy * s < 1000) continue;
        const iE = liveAt(Math.min(next ? next.t - 0.05 : Infinity, x.t + 1.2));
        const bE = iE != null ? tr.ball(iE) : bA;
        const wide = Math.abs(bE.x) > 2000 || (Math.abs(bE.x) > 1400 && Math.abs(bA.vx) > 0.5 * Math.abs(bA.vy) && Math.sign(bA.vx) === Math.sign(bE.x));
        const central = Math.abs(bE.x) < 1200 && Math.abs(bA.vx) < 0.4 * Math.abs(bA.vy);
        const o = opp(x.team);
        if (central && next && next.team === o && next.t - x.t <= 3 && secured(k + 1) && next.by * s < THIRD)
            push({ t: x.t, k: 'possession', d: W.clearCentral, p: x.key, why: 'clear-central', w: next.key, v: r0(bE.x) });
        else if (wide && bE.y * s > -THIRD && !shotOrGoalBy(o, x.t, x.t + 4)) push({ t: x.t, k: 'possession', d: W.clearWide, p: x.key, why: 'clear-wide', v: r0(bE.x) });
    }

    // ── 1b. v7: controlled first touch under pressure ──
    // A ball arriving fast (≥ firstTouchSpeed) from someone else's touch, an opponent able to be on
    // it within firstTouchPress s, and you controlled it: your team had the next touch and your
    // team's chances didn't drop. Under "On the ball under pressure".
    const firstTouchLog: { t: number; key: string; speed: number; press: number }[] = [];
    for (let k = 1; k < touches.length; k++) {
        const x = touches[k];
        const prev = touches[k - 1];
        if (x.kickoff || x.label || !x.value || !sameSpan(prev, x) || prev.key === x.key || x.t - prev.t < 0.25) continue;
        const b = btOf.get(x);
        if (!b) continue;
        const speed = Math.hypot(b.velIn.x, b.velIn.y, b.velIn.z);
        if (speed < W.firstTouchSpeed) continue;
        const next = nextOf(k);
        if (!next || next.team !== x.team || turnoverAt.has(x) || x.value.d < -W.touchDeadband) continue;
        const q = quickest(opp(x.team), tr.at(x.t - 0.07));
        if (!q || q.t >= W.firstTouchPress) continue;
        firstTouchLog.push({ t: x.t, key: x.key, speed: r0(speed), press: r3(q.t) });
        push({ t: x.t, k: 'possession', d: W.firstTouch, p: x.key, why: 'first-touch', w: q.key, v: r3(q.t) });
    }

    // ── 1c. v7: clear quality ──
    // A touch in your own third with the opponents threatening (their V ≥ clearDanger), judged on
    // where the ball comes down (the parser's ball prediction: first landing, or where it is after
    // 3 s) and who gets there first (time to that spot for every car, never before the ball):
    // past halfway or out wide with your team first or nobody of theirs within clearFree s is a good
    // clear; down the middle of your half with them first is a poor one; across your own goal mouth
    // is the worst. Soft control touches (you touch it again next) aren't clears. Predictions after
    // a wall bounce or with no landing are rough: half points.
    const clearLog: { t: number; key: string; d: number; why: string; land: [number, number]; mate: number; them: number; conf: number }[] = [];
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff || x.label) continue;
        const b = btOf.get(x);
        if (!b) continue;
        const s = sgn(x.team);
        if (b.at.y * s >= -THIRD) continue;
        const next = nextOf(k);
        const prev = k > 0 && sameSpan(touches[k - 1], x) ? touches[k - 1] : undefined;
        if (next && next.key === x.key) continue;
        if ((prev && prev.team !== x.team && x.t - prev.t < 0.25) || (next && next.team !== x.team && next.t - x.t < 0.25)) continue;
        if (Math.hypot(b.velOut.x, b.velOut.y, b.velOut.z) < 1000) continue;
        const iB = liveAt(x.t - 0.12);
        const danger = iB == null ? null : teamValue(tr, opp(x.team), iB);
        if (danger == null || danger < W.clearDanger) continue;
        const a = b.after;
        if (a.kind === 'goal' && a.at.y * s < 0) continue; // into your own goal: deflected into danger
        if (Math.abs(a.at.x) > 4200 || Math.abs(a.at.y) > 6100) continue; // a prediction off the pitch (unmodelled bounces)
        if (clearLog.some((c) => c.key === x.key && Math.abs(c.t - x.t) < 0.1)) continue;
        const i = tr.at(x.t);
        const arrive = (team: 0 | 1) => {
            let best = Infinity;
            for (const p of tr.players) {
                if (p.team !== team) continue;
                const v = timeToPoint(tr.car(p.idx, i), a.at);
                if (v != null) best = Math.min(best, Math.max(v, a.t));
            }
            return best;
        };
        const mate = a.kind === 'goal' ? Infinity : arrive(x.team);
        const them = a.kind === 'goal' ? Infinity : arrive(opp(x.team));
        const ly = a.at.y * s;
        const lx = Math.abs(a.at.x);
        const conf = a.bounces > 0 || a.kind === 'none' || a.kind === 'roll' ? 0.5 : 1;
        // Across your own goal mouth: in the next 1.5 s it crosses from one side of the box in
        // front of your goal to the other (|x| > 600 on both sides, within 1,300 uu of the line),
        // and the opponents are as quick to where it lands as your team.
        const box = pathFrom(b.at, b.velOut, 1.5).filter((pt) => pt.y * s < -3800 && pt.z < 500);
        const mouth = box.some((pt) => pt.x > 600) && box.some((pt) => pt.x < -600) && them <= mate + 0.3;
        let d = 0;
        let why = '';
        if (mouth) {
            d = W.clearMouth;
            why = 'clear-mouth';
        } else if ((ly > 0 || lx > 2500 || a.kind === 'goal') && (mate < them || them > a.t + W.clearFree)) {
            d = W.clearGood;
            why = ly > 0 || a.kind === 'goal' ? 'clear-long' : 'clear-wide';
        } else if (ly < 0 && lx < 1500 && them < mate) {
            d = W.clearBad;
            why = 'clear-central';
        }
        if (!d) continue;
        d *= conf;
        clearLog.push({ t: x.t, key: x.key, d, why, land: [r0(a.at.x), r0(a.at.y)], mate: r3(Math.min(9, mate)), them: r3(Math.min(9, them)), conf });
        push({ t: x.t, k: 'clear', d, p: x.key, why: conf < 1 ? `${why}-rough` : why, v: Number.isFinite(them - mate) ? r3(them - mate) : undefined });
    }

    // ── 2a. Last-man shadow / stall ──
    // You're your team's deepest player, an opponent has the ball under control in your half,
    // and you hold position goal-side, on the line to your goal, 250–2,500 uu off the ball and
    // moving with it, for 1.2+ s. Credited only if your teammate got goal-side before any shot
    // and no real chance (≥ 0.3 xG) or goal followed: a stall that ends in a goal isn't one.
    for (const team of [0, 1] as const) {
        const s = sgn(team);
        const o = opp(team);
        let ep: { t0: number; t1: number; def: number; att: string } | null = null;
        let ti = 0;
        const closeStall = () => {
            if (!ep) return;
            const e = ep;
            ep = null;
            const dur = e.t1 - e.t0;
            if (dur < W.stallMin) return;
            if (realChance(o, e.t0, e.t1 + 4, 0.3)) return;
            const firstShot = [...shots, ...goals].filter((sh) => sh.team === o && sh.t > e.t0).sort((a, b) => a.t - b.t)[0];
            const until = Math.min(firstShot ? firstShot.t : Infinity, e.t1 + 1.5);
            let covered = false;
            for (let i = tr.at(e.t0); i < tr.n && tr.t[i] <= until && !covered; i++) {
                const by = tr.ball(i).y * s;
                covered = tr.players.some((q) => q.team === team && q.idx !== e.def && tr.car(q.idx, i).present && tr.car(q.idx, i).y * s < by - 100);
            }
            if (!covered) return;
            const key = tr.players[e.def].key;
            push({ t: e.t0, k: 'defence', d: W.stallBase + W.stallPerSec * Math.min(2, dur - W.stallMin), p: key, why: 'stall', w: e.att, dur: Math.round(dur * 10) / 10 });
        };
        for (let i = 0; i < tr.n; i++) {
            const t = tr.t[i];
            while (ti < touches.length && touches[ti].t <= t) ti++;
            const last = ti > 0 ? touches[ti - 1] : undefined;
            let ok = false;
            let def = -1;
            if (tr.isLive(i) && last && last.team === o && t - last.t <= 2.5 && last.span === tr.spanOf(t)) {
                const b = tr.ball(i);
                const bny = b.y * s;
                const att = tr.car(pIdx.get(last.key)!.idx, i);
                // On the ground (a dribble or carry, not an air dribble), and coming at you or across, not away.
                if (bny < 0 && b.z < 800 && b.vy * s < 300 && att.present && dist3(att, b) < W.stallControl) {
                    const d = mostBack(team, i);
                    const c = d == null ? null : tr.car(d, i);
                    if (c && c.present && c.grounded && c.z < 60 && c.vy * s < 300) {
                        // Distance from the car to the line ball → own goal centre.
                        const gx = 0;
                        const gy = -HALF_LENGTH * s;
                        const lx = gx - b.x;
                        const ly = gy - b.y;
                        const len = Math.hypot(lx, ly) || 1;
                        const off = Math.abs((c.x - b.x) * ly - (c.y - b.y) * lx) / len;
                        const dist = Math.hypot(c.x - b.x, c.y - b.y);
                        const rel = Math.hypot(c.vx - b.vx, c.vy - b.vy);
                        // v4+ tracks: nose toward the ball (facing the attacker), not turned away from it.
                        const face = facing(c, b.x, b.y);
                        ok =
                            c.y * s < bny - 100 &&
                            off < W.stallLane &&
                            dist >= 250 &&
                            dist <= W.stallFar &&
                            rel < W.stallMatch &&
                            face != null &&
                            face >= W.stallFacing;
                        def = d!;
                    }
                }
            }
            if (ok) {
                if (ep && ep.def === def && t - ep.t1 <= 0.4) ep.t1 = t;
                else {
                    closeStall();
                    ep = { t0: t, t1: t, def, att: last!.key };
                }
            } else if (ep && t - ep.t1 > 0.4) closeStall();
        }
        closeStall();
    }

    // ── 2b. Chances held down ──
    // Their scoring chance climbed past heldDanger and fizzled out without a real shot, and
    // nobody on your team killed it with a touch (that's already "cleared danger"): the
    // goal-side defender nearest goal at the peak gets the credit for being in the way.
    for (const team of [0, 1] as const) {
        const s = sgn(team);
        const o = opp(team);
        let ep: { t0: number; t1: number; peak: number; ip: number; hot: number } | null = null;
        const closeHeld = () => {
            if (!ep) return;
            const e = ep;
            ep = null;
            // A one-frame spike in the threat model isn't a chance.
            if (e.hot < W.heldMinSamples) return;
            // Danger left over from a shot that just went wide or was saved isn't "held".
            if (realChance(o, e.t0 - 2, e.t1 + 1.5, 0.2)) return;
            if (touches.some((y) => y.team === team && y.t >= e.t0 - 0.3 && y.t <= e.t1 + 0.3 && (y.label === 'save' || (y.value?.d ?? 0) >= W.touchDeadband))) return;
            const b = tr.ball(e.ip);
            // v8: only an attack in your half. On the group's games half of these credits (5 of 10)
            // came from a long clear by the opponents out of their own end: the threat model spikes
            // for a moment as it flies toward your half, then "fizzles", and whoever stood goal-side
            // was credited with holding up an attack that never happened.
            if (b.y * s >= 0) return;
            const guard = tr.players
                .filter((q) => q.team === team && tr.car(q.idx, e.ip).present && tr.car(q.idx, e.ip).y * s < b.y * s)
                .sort((a, c) => towardGoal(team, tr.car(a.idx, e.ip)) - towardGoal(team, tr.car(c.idx, e.ip)))[0];
            if (!guard) return;
            if (moments.some((mo) => mo.p === guard.key && mo.k === 'defence' && mo.t <= e.t1 && mo.t + (mo.dur ?? 0) + 1 >= e.t0)) return;
            push({ t: tr.t[e.ip], k: 'defence', d: Math.min(W.heldMax, W.heldBase + W.heldSlope * (e.peak - W.heldDanger)), p: guard.key, why: 'held', v: r3(e.peak) });
        };
        let li = 0;
        for (let i = 0; i < tr.n; i++) {
            const v = teamValue(tr, o, i);
            const t = tr.t[i];
            while (li < tr.live.length && tr.live[li][1] < t) li++;
            // Play stopped (a goal or the end) isn't held; the kickoff's first seconds are noise.
            if (v == null || li >= tr.live.length || t - tr.live[li][0] < 3) {
                ep = null;
                continue;
            }
            if (v >= W.heldDanger) {
                if (!ep) ep = { t0: t, t1: t, peak: v, ip: i, hot: 0 };
                ep.t1 = t;
                ep.hot++;
                if (v > ep.peak) {
                    ep.peak = v;
                    ep.ip = i;
                }
            } else if (ep && v < 0.2) closeHeld();
            else if (ep) ep.t1 = t;
        }
    }

    // ── 2c. Fakes ──
    // v4+ car events: a defender closes the ball down in their own half without jumping or
    // flipping in (an uncommitted approach), the attacker touches it and it goes worse for
    // their side (their touch's ΔD drops): the fake bought the mistake. Small, under "Held
    // attacks up" and its cap. Shadowing (staying off the ball) is credited separately.
    const fakeLog: { t: number; key: string; att: string }[] = [];
    if (hasCarEvents) {
        const lastFake = new Map<string, number>();
        for (const x of touches) {
            if (x.kickoff || x.label || !x.value || x.value.d > -W.touchDeadband) continue;
            const team = opp(x.team);
            if (x.by * sgn(team) >= 0) continue;
            for (const p of tr.players) {
                if (p.team !== team || x.t - (lastFake.get(p.key) ?? -Infinity) < 2) continue;
                if (touches.some((y) => y.key === p.key && y.t >= x.t - 1.2 && y.t <= x.t + 0.3)) continue;
                const a = approachOf(tr, ce[p.idx], p.idx, x.t - 1.2, x.t);
                if (!a || a.committed || a.takeoff || a.dist > TEAMPLAY.commitDist || a.t > x.t - 0.05) continue;
                const j = tr.at(a.t - 0.2);
                const c = tr.car(p.idx, j);
                if (!c.present || closingSpeed(c, tr.ball(j)) < 300) continue;
                lastFake.set(p.key, x.t);
                fakeLog.push({ t: x.t, key: p.key, att: x.key });
                push({ t: x.t, k: 'defence', d: W.fake, p: p.key, why: 'fake', w: x.key, v: r3(x.value.d) });
            }
        }
    }

    // ── 3. Setting up chances ──
    const setups: { key: string; w: string; xg: number }[] = [];
    // The teammate whose touch set up a shot or goal (the touch right before the strike, within
    // 3 s, nobody else in between) shares in its quality: setup × xG before the strike.
    {
        const seen = new Set<Touch>();
        for (const ev of [...goals, ...shots]) {
            const st2 = strikeXg(ev, goals.includes(ev) ? 5 : 2.5);
            if (!st2 || seen.has(st2.x)) continue;
            seen.add(st2.x);
            const k = touches.indexOf(st2.x);
            const prev = k > 0 && sameSpan(touches[k - 1], st2.x) ? touches[k - 1] : undefined;
            if (!prev || prev.team !== st2.x.team || prev.key === st2.x.key || st2.x.t - prev.t > 3 || prev.kickoff) continue;
            setups.push({ key: prev.key, w: st2.x.key, xg: st2.xg });
            if (st2.xg * W.setup < 0.005) continue;
            // v8: an assisting pass is credited for the chance under "Assists" already (the build-up still counts).
            if (!assistTouches.has(prev)) push({ t: prev.t, k: 'setup', d: W.setup * st2.xg, p: prev.key, w: st2.x.key, v: r3(st2.xg), why: goals.includes(ev) ? 'goal' : 'shot' });
            // v7 build-up: the touch before the set-up, in the same possession (no flip to the
            // opponents in the game's own feed) and not the set-up man's own dribble (it can be the
            // striker starting a give-and-go), gets buildup × the set-up credit (within setupCap).
            const pp = k > 1 && sameSpan(touches[k - 2], prev) ? touches[k - 2] : undefined;
            if (!gev || !pp || pp.team !== st2.x.team || pp.key === prev.key || pp.kickoff || st2.x.t - pp.t > 6) continue;
            if (gev.possession.some((f) => f.team !== st2.x.team && f.t > pp.t + 0.02 && f.t < st2.x.t - 0.02)) continue;
            push({ t: pp.t, k: 'setup', d: W.buildup * W.setup * st2.xg, p: pp.key, w: prev.key, v: r3(st2.xg), why: 'buildup' });
        }
    }

    // ── 3b. Reading the play: pre-jumps ──
    // Left the ground before the ball arrived (reading a pass, a shot or a clear coming), met it
    // within a second, and the touch became a shot, a pass or a big rise in your team's chances.
    for (const pj of preJumps) push({ t: pj.t, k: 'read', d: W.read, p: pj.touch.key, why: pj.what, w: pj.from ?? undefined, dur: Math.round((pj.t - pj.jumpAt) * 100) / 100 });

    // ── 4a. Kickoffs ──
    const kickoffLog: { key: string; dd: number; tech: string | null; ttb: number }[] = [];
    /** v4+: speed flip (a diagonal dodge in the first second), front flip, or plain (no early dodge). */
    const kickoffTechnique = (key: string, t0: number): string | null => {
        const p = pIdx.get(key);
        if (!p || !ce[p.idx]) return null;
        const early = takeoffs(ce[p.idx], t0, t0 + 1).filter((x) => x.kind === 'dodge');
        return early.some((x) => x.dir === 2) ? 'speedflip' : early.some((x) => x.dir === 1) ? 'frontflip' : 'plain';
    };
    /** Non-taker on a kickoff: drove to their corner big pad ('boost'), pushed up the middle with throttle on ('cheat'), or stayed back. */
    const kickoffRole = (key: string, team: 0 | 1, t0: number, tf: number): 'boost' | 'cheat' | 'back' => {
        const p = pIdx.get(key)!;
        const s = sgn(team);
        let pad = Infinity;
        let up = -Infinity;
        let gas = 0;
        for (let i = tr.at(t0); i < tr.n && tr.t[i] <= tf + 1.5; i++) {
            const c = tr.car(p.idx, i);
            if (!c.present) continue;
            for (const [px, py] of BIG_PADS) if (py * s < -3000) pad = Math.min(pad, Math.hypot(c.x - px, c.y - py));
            up = Math.max(up, c.y * s);
            if (c.throttle > 0) gas++;
        }
        if (pad < 700) return 'boost';
        return up > -2500 && gas > 0 ? 'cheat' : 'back';
    };
    /** v7: seconds from the countdown's "go" (game feed) to the car first moving, for a kickoff first touched at tf. */
    const reactionOf = (key: string, tf: number): number | null => {
        const kk = gev?.kickoffs.find((q) => q.firstTouch != null && Math.abs(q.firstTouch - tf) < 0.3);
        const p = pIdx.get(key);
        if (!kk || !p) return null;
        for (let i = tr.at(kk.go); i < tr.n && tr.t[i] <= tf; i++) {
            const c = tr.car(p.idx, i);
            if (tr.t[i] >= kk.go && c.present && Math.hypot(c.vx, c.vy) > 50) return Math.max(0, tr.t[i] - kk.go);
        }
        return null;
    };
    // The taker is judged on where the kickoff left their team 2–3 s after first contact
    // (ΔD, both teams' scoring chances), and a goal straight off a kickoff (≤ 5 s) is charged
    // to whoever lost it: the taker if they were beaten clearly, otherwise a teammate who
    // wasn't back (not goal-side or far from goal when it was struck).
    for (const e of list('kickoff')) {
        const tf = num(e.first_touch_time, NaN);
        if (!Number.isFinite(tf)) continue;
        const span = tr.spanOf(tf);
        if (!span) continue;
        const sideOf = (team: 0 | 1) => (team === 0 ? 'team_zero' : 'team_one');
        const moveAt = num(e.movement_start_time, num(e.live_action_start_time, span[0]));
        const g = goals.find((gg) => gg.t > tf && gg.t <= Math.min(span[1] + 0.5, tf + W.kickoffGoalWindow));
        for (const team of [0, 1] as const) {
            const taker = keyOf((e[`${sideOf(team)}_taker`] as { player?: unknown } | null)?.player);
            if (!pIdx.has(taker)) continue;
            // Play goes live at the first contact; a kickoff starts level (D = 0 by symmetry).
            const before = 0;
            let after: number | null = null;
            const gEarly = goals.find((gg) => gg.t > tf && gg.t <= tf + 3 && gg.t <= span[1] + 0.5);
            if (gEarly) after = gEarly.team === team ? 1 : -1;
            else {
                let sum = 0;
                let n = 0;
                for (let i = tr.at(tf + 2); i < tr.n && tr.t[i] <= tf + 3; i++) {
                    const d = tr.t[i] <= span[1] ? D(team, i) : null;
                    if (d) {
                        sum += d.d;
                        n++;
                    }
                }
                after = n ? sum / n : null;
            }
            if (after == null) continue;
            const dd = after - before;
            const pts2 = Math.max(-W.kickoffMax, Math.min(W.kickoffMax, W.kickoffValue * dd));
            // Explanation only (the rating stays on the outcome): the taker's technique, their time to
            // the ball and (v7) their reaction time: the countdown's "go" to the car first moving.
            const tech = kickoffTechnique(taker, moveAt);
            const react = reactionOf(taker, tf);
            kickoffLog.push({ key: taker, dd, tech, ttb: r3(tf - moveAt) });
            if (Math.abs(pts2) >= 0.01)
                push({ t: tf, k: 'kickoff', d: pts2, p: taker, why: `${pts2 > 0 ? 'won' : 'lost'}:${tech ?? ''}${react != null ? `:r${Math.round(react * 1000)}` : ''}`, v: r3(dd), dur: Math.round((tf - moveAt) * 100) / 100 });
        }
        // v7 kickoff support: the non-takers' race to the ball once the kickoff contact is over.
        if (btOf.size) {
            const takers = ([0, 1] as const).map((team) => keyOf((e[`${sideOf(team)}_taker`] as { player?: unknown } | null)?.player));
            const nonTakers = (team: 0 | 1) => ((e[`${sideOf(team)}_non_takers`] as { player?: unknown }[] | null) ?? []).map((q) => keyOf(q.player)).filter((k) => pIdx.has(k));
            const won = touches.find((y) => y.t > tf + 0.35 && y.t <= tf + 4 && y.t <= span[1]);
            if (won && !takers.includes(won.key) && nonTakers(won.team).includes(won.key)) {
                push({ t: won.t, k: 'kickoff', d: W.kickoffSupport, p: won.key, why: 'support-won' });
                const row = ttbAt(tr.at(tf + 0.3));
                const wIdx = pIdx.get(won.key)!.idx;
                for (const k of nonTakers(opp(won.team))) {
                    const mine = row[pIdx.get(k)!.idx];
                    // In the race: could have been there within a second of the winner.
                    if (mine != null && mine - (row[wIdx] ?? 4.5) <= 1) push({ t: won.t, k: 'kickoff', d: -W.kickoffSupport, p: k, w: won.key, why: 'support-lost' });
                }
            }
        }
        if (!g) continue;
        const c = opp(g.team);
        const scorersWon = e.outcome === `${sideOf(g.team)}_win`;
        const band = String(e.win_strength_band ?? '');
        const takerC = keyOf((e[`${sideOf(c)}_taker`] as { player?: unknown } | null)?.player);
        const blamed: string[] = [];
        if (scorersWon && (band === 'clear' || band === 'strong') && pIdx.has(takerC)) blamed.push(takerC);
        else {
            const strike = lastTouchBefore(g.key, g.t, 5);
            const i = tr.at(strike?.t ?? g.t - 0.5);
            const b = tr.ball(i);
            const sc = sgn(c);
            const mates = ((e[`${sideOf(c)}_non_takers`] as { player?: unknown }[] | null) ?? []).map((q) => keyOf(q.player)).filter((k) => pIdx.has(k));
            for (const k of mates) {
                const car = tr.car(pIdx.get(k)!.idx, i);
                if (!car.present) continue;
                const upfield = car.y * sc > b.y * sc - 100;
                // Went for their corner boost (the standard 2s non-taker job) and still goal-side when it
                // was struck: the distance to goal alone isn't their fault. A cheat up the middle is.
                if (!upfield && kickoffRole(k, c, moveAt, tf) === 'boost') continue;
                if (upfield || towardGoal(c, car) > 3000) blamed.push(k);
            }
        }
        for (const k of blamed) push({ t: tf, k: 'kickoff', d: W.kickoffGoal, p: k, why: k === takerC ? 'goal-taker' : 'goal-support' });
    }

    // ── 4b. Support spacing ──
    // Your teammate challenged and lost it (gave it away or lost a 50/50) and the opponents
    // shot or scored before your team touched it again. Charged to the supporting player only
    // when their spacing made it unrecoverable: right on top of the challenge (< 1,200 uu),
    // miles away (> 5,000 uu from the ball), or upfield of the ball and not getting back.
    // Not charged when a double commit or the goal-against positional charge already covers it.
    {
        const lost: { t: number; key: string; team: 0 | 1 }[] = [];
        for (const x of turnoverAt.keys()) lost.push({ t: x.t, key: x.key, team: x.team });
        for (const e of list('fifty_fifty')) {
            if (e.is_kickoff) continue;
            const wt = e.winning_team_is_team_0 === true ? 0 : e.winning_team_is_team_0 === false ? 1 : null;
            if (wt == null) continue;
            const lt = opp(wt);
            lost.push({ t: num(e.start_time), key: keyOf(lt === 0 ? e.team_zero_player : e.team_one_player), team: lt });
        }
        lost.sort((a, b) => a.t - b.t);
        const lastAt = [-Infinity, -Infinity];
        for (const ch of lost) {
            if (!pIdx.has(ch.key) || ch.t - lastAt[ch.team] < 2) continue;
            const o = opp(ch.team);
            const back = touches.find((y) => y.t > ch.t + 0.3 && y.team === ch.team);
            const goal = goalBy(o, ch.t, Math.min(back ? back.t : Infinity, ch.t + 7));
            if (!goal && !shotOrGoalBy(o, ch.t, Math.min(back ? back.t : Infinity, ch.t + 5))) continue;
            lastAt[ch.team] = ch.t;
            if (moments.some((mo) => mo.k === 'doubleCommit' && teamOfKey(mo.p) === ch.team && Math.abs(mo.t - ch.t) <= 1.5)) continue;
            const i = tr.at(ch.t);
            const b = tr.ball(i);
            const chIdx = pIdx.get(ch.key)!.idx;
            const sup = tr.players
                .filter((q) => q.team === ch.team && q.key !== ch.key && tr.car(q.idx, i).present)
                .sort((a, c) => dist3(tr.car(a.idx, i), b) - dist3(tr.car(c.idx, i), b))[0];
            if (!sup) continue;
            if (isAway(sup.key, ch.t - 1, ch.t + 1)) continue;
            // The same support-spacing test chemistry's handoffs use (teamplay.ts supportOf).
            const sp = supportOf(tr, ch.team, chIdx, sup.idx, i);
            if (!sp) continue;
            const { close, far, ahead } = sp;
            // v7 (teamplay.ts supportLag): judged by time, not distance: the supporter's time to the
            // loose ball after the challenge against the nearest opponent's. Geometry only names it.
            const lag = btOf.size ? supportLag(tr, ttbAt, ch.team, sup.idx, tr.at(ch.t + 0.25)) : null;
            // Sitting goal-side near your own goal is cover, not a support failure, however long it takes to the ball.
            const supCar = tr.car(sup.idx, i);
            const covering = sp.goalside && towardGoal(ch.team, supCar) < W.coverZone;
            if (lag != null ? lag <= W.supportLagMax || covering : !close && !far && !ahead) continue;
            if (goal && moments.some((mo) => mo.p === sup.key && (mo.k === 'caughtOut' || mo.k === 'lastBack') && mo.t >= ch.t - 0.5 && mo.t <= goal.t + 0.5)) continue;
            push({
                t: ch.t,
                k: 'spacing',
                d: goal ? W.spacingGoal : W.spacingShot,
                p: sup.key,
                w: ch.key,
                why: (close ? 'close' : far ? 'far' : ahead ? 'ahead' : 'late') + (goal ? '-goal' : '-shot'),
                v: lag != null ? r3(lag) : undefined
            });
        }
    }

    // ── 5. Recoveries ──
    // After an aerial, a flip or a contested touch (the ones that can leave you upside down
    // or out of the play), the seconds until you're back on your wheels, moving at 1,400+
    // uu/s or goal-side, and facing the ball or your goal (v4+ tracks: the car's real
    // wheel contact and nose direction; older tracks: position and velocity heuristics). Only scored when it
    // mattered: the opponents had a chance (V ≥ 0.3 or a shot) while you were recovering.
    // No reward for speed itself.
    for (const p of tr.players) {
        const s = sgn(p.team);
        const o = opp(p.team);
        const mine = touches.filter((x) => x.key === p.key);
        for (let j = 0; j < mine.length; j++) {
            const x = mine[j];
            const nextMine = mine[j + 1];
            if (x.label === 'goal' || x.kickoff || (nextMine && nextMine.t - x.t < 1.0)) continue;
            const i0 = tr.at(x.t);
            const c0 = tr.car(p.idx, i0);
            const contested = touches.some((y) => y.team !== x.team && Math.abs(y.t - x.t) < 0.3);
            if (!c0.present || !(!c0.grounded || c0.z > 150 || c0.dodging || c0.jumping || c0.doubleJumping || contested)) continue;
            const stop = Math.min(x.t + 4, nextMine ? nextMine.t : Infinity, x.span![1]);
            let T: number | null = null;
            let cut = false;
            // v7: the game's own landing signal (air actions re-armed) when the flight used them; a
            // clean landing (on the wheels with ≥ landKeep of the speed 0.5 s later) is recovered.
            const land = gev?.airResets.find((a) => a.player === p.idx && a.t > x.t + 0.05 && a.t <= stop);
            if (land && land.t + 0.5 <= stop) {
                const c1 = tr.car(p.idx, tr.at(land.t));
                const j = tr.at(land.t + 0.5);
                const c2 = tr.car(p.idx, j);
                if (tr.isLive(j) && c1.present && c2.present && c2.grounded && Math.hypot(c2.vx, c2.vy) >= W.landKeep * Math.hypot(c1.vx, c1.vy)) T = land.t - x.t;
            }
            for (let i = tr.at(x.t + 0.1); T == null && i < tr.n && tr.t[i] <= stop; i++) {
                const c = tr.car(p.idx, i);
                if (!tr.isLive(i) || !c.present) {
                    cut = true;
                    break;
                }
                const b = tr.ball(i);
                const sp = Math.hypot(c.vx, c.vy);
                const goalside = c.y * s < b.y * s;
                // On its wheels per the parser's contact estimate, and the nose pointed at the ball
                // or your own goal (v4+ tracks; older tracks carry no orientation).
                const fb = facing(c, b.x, b.y);
                const fg = facing(c, 0, -HALF_LENGTH * s);
                // v4+ only (orientation): older tracks never count as recovered here.
                const heading = fb != null && fg != null && Math.max(fb, fg) >= W.recoveryFacing;
                const wheels = c.grounded;
                if (wheels && (sp >= 1400 || goalside) && heading) {
                    T = tr.t[i] - x.t;
                    break;
                }
            }
            if (T == null) {
                if (cut || stop < x.t + 4) continue;
                T = 4;
            }
            const mattered = maxV(o, x.t, x.t + Math.max(T, 0.5)) >= 0.3 || shotOrGoalBy(o, x.t, x.t + T + 0.5);
            if (!mattered) continue;
            if (T <= W.recoveryFastS) push({ t: x.t, k: 'recovery', d: W.recoveryFast, p: p.key, why: 'fast', dur: Math.round(T * 10) / 10 });
            else if (T >= W.recoverySlowS)
                push({ t: x.t, k: 'recovery', d: W.recoverySlow * (1 + Math.min(1, (T - W.recoverySlowS) / 2)), p: p.key, why: 'slow', dur: Math.round(T * 10) / 10 });
        }
    }

    // ══ v7 detectors: first to the ball, bumps that mattered, wasted aerials, away from the controls ══

    // ── First to the ball ──
    // Loose balls (nobody touched it for looseGap s): at the moment it came loose (≥ 0.25 s after the
    // last touch, at most 1.2 s before the next) everyone's time to the ball. Your team's quickest
    // player who led the nearest opponent by beatenLead+ s but saw them get there first, and their
    // touch raised their own chance of scoring, is charged; a player who trailed by stoleTrail+ s, got there first
    // and kept it for the team earns a little. Waived after a bump, while away, and for a defender
    // who was faking or shadowing (credited under "Held attacks up").
    const firstLog: { t: number; key: string; d: number; lead: number }[] = [];
    if (btOf.size) {
        for (let k = 1; k < touches.length; k++) {
            const y = touches[k];
            const prev = touches[k - 1];
            if (!sameSpan(prev, y) || y.kickoff || y.t - prev.t < W.looseGap) continue;
            const tS = Math.max(prev.t + 0.25, y.t - 1.2);
            const iS = tr.at(tS);
            if (!tr.isLive(iS)) continue;
            const o = opp(y.team);
            const Q = quickest(o, iS);
            const mine = quickest(y.team, iS);
            const yT = ttbAt(iS)[pIdx.get(y.key)!.idx] ?? 4.5;
            // Beaten to it.
            if (Q && (mine == null || mine.t - Q.t >= W.beatenLead) && y.value && y.value.own >= W.touchDeadband) {
                // v8: a defender goal-side of the ball and retreating toward their goal (≥ 500 uu/s) is
                // giving ground on purpose (staying between the ball and the net), not losing a race:
                // 9 of the 20 charges on the group's games were that.
                const qc = tr.car(Q.idx, iS);
                const so = sgn(o);
                const givingGround = qc.present && qc.y * so < tr.ball(iS).y * so && qc.vy * so < -500;
                const waived =
                    givingGround ||
                    bumpedIn(Q.key, tS - 0.5, y.t + 0.1) ||
                    isAway(Q.key, tS, y.t) ||
                    !tr.car(Q.idx, tr.at(y.t)).present ||
                    moments.some((mo) => mo.p === Q.key && mo.k === 'defence' && mo.t - 1 <= y.t && mo.t + (mo.dur ?? 0) + 1 >= tS);
                if (!waived) {
                    const own = y.by * sgn(o) < -THIRD;
                    const d = W.beaten * (own ? W.beatenOwnThird : 1);
                    const lead = (mine?.t ?? 4.5) - Q.t;
                    firstLog.push({ t: y.t, key: Q.key, d, lead: r3(lead) });
                    push({ t: tS, k: 'firstToBall', d, p: Q.key, w: y.key, why: own ? 'beaten-def' : 'beaten', v: r3(lead) });
                }
            }
            // Got there first from behind.
            const theirs = quickest(o, iS);
            if (W.stole > 0 && theirs && yT - theirs.t >= W.stoleTrail && y.value && y.value.d >= W.touchDeadband && (nextOf(k)?.team === y.team || (!nextOf(k) && secured(k)))) {
                firstLog.push({ t: y.t, key: y.key, d: W.stole, lead: r3(theirs.t - yT) });
                push({ t: y.t, k: 'firstToBall', d: W.stole, p: y.key, w: theirs.key, why: 'stole', v: r3(yT - theirs.t) });
            }
        }
    }

    // ── Bumps that mattered ──
    // From the game's bump feed: bumping the opponents' last defender or their player nearest the
    // ball, with a teammate's shot struck within bumpWindow s.
    const bumpLog: { t: number; key: string; victim: string; role: string }[] = [];
    for (const bp of gev?.bumps ?? []) {
        if (bp.sameTeam) continue;
        const a = tr.players[bp.a];
        const v = tr.players[bp.b];
        if (!a || !v) continue;
        const i = tr.at(bp.t);
        const last = mostBack(v.team, i) === v.idx;
        const b = tr.ball(i);
        const nearest = tr.players
            .filter((q) => q.team === v.team && tr.car(q.idx, i).present)
            .sort((p1, p2) => dist3(tr.car(p1.idx, i), b) - dist3(tr.car(p2.idx, i), b))[0];
        const challenger = nearest?.idx === v.idx;
        if (!last && !challenger) continue;
        const strike = [...shots, ...goals]
            .filter((e) => e.team === a.team && e.key !== a.key)
            .map((e) => lastTouchBefore(e.key, e.t, 3.5))
            .find((x) => !!x && x.team === a.team && x.t > bp.t && x.t <= bp.t + W.bumpWindow);
        if (!strike) continue;
        bumpLog.push({ t: bp.t, key: a.key, victim: v.key, role: last ? 'last' : 'challenger' });
        push({ t: bp.t, k: 'bump', d: W.bump, p: a.key, w: v.key, why: last ? 'last' : 'challenger' });
    }

    // ── Wasted aerials ──
    // Left the ground and climbed above aerialHeight going for the ball, never touched it in the
    // air, and the opponents' chance of scoring rose by aerialRise+ before you were back down. A
    // whiff already charged for the same flight isn't charged twice.
    const aerialLog: { t: number; key: string; rise: number; dur: number }[] = [];
    for (const p of tr.players) {
        let t0: number | null = null;
        let top = 0;
        let near = Infinity;
        let closing = 0;
        for (let i = 0; i < tr.n; i++) {
            const c = tr.car(p.idx, i);
            const t = tr.t[i];
            const flying = c.present && !c.grounded && tr.isLive(i);
            if (flying) {
                if (t0 == null) {
                    t0 = t;
                    top = 0;
                    near = Infinity;
                    closing = 0;
                }
                top = Math.max(top, c.z);
                near = Math.min(near, dist3(c, tr.ball(i)));
                if (t - t0 <= 0.5) closing = Math.max(closing, closingSpeed(c, tr.ball(i)));
                continue;
            }
            if (t0 == null) continue;
            const a0 = t0;
            const a1 = t;
            t0 = null;
            if (!c.present || top < W.aerialHeight || a1 - a0 < 0.4 || near > 1000 || closing < 300) continue;
            const span = tr.spanOf(a0);
            if (!span || a0 - span[0] < 2.5 || tr.t[i] > span[1]) continue;
            if (touches.some((y) => y.key === p.key && y.t >= a0 - 0.05 && y.t <= a1 + 0.05)) continue;
            if (touches.some((y) => y.team === p.team && y.key !== p.key && y.t >= a0 && y.t <= a1)) continue;
            if (moments.some((mo) => mo.p === p.key && mo.k === 'whiff' && mo.t >= a0 - 0.3 && mo.t <= a1 + 0.3)) continue;
            const iA = liveAt(a0);
            const iB = liveAt(a1);
            const v0 = iA == null ? null : teamValue(tr, opp(p.team), iA);
            const v1 = iB == null ? null : teamValue(tr, opp(p.team), iB);
            if (v0 == null || v1 == null || v1 - v0 < W.aerialRise) continue;
            aerialLog.push({ t: a0, key: p.key, rise: r3(v1 - v0), dur: Math.round((a1 - a0) * 10) / 10 });
            push({ t: a0, k: 'aerial', d: W.aerial, p: p.key, v: r3(v1 - v0), dur: Math.round((a1 - a0) * 10) / 10 });
        }
    }

    // ── Away from the controls (information only, no points) ──
    for (const [key, spans] of away) for (const [a, b] of spans) push({ t: a, k: 'afk', d: 0, p: key, why: 'away', dur: Math.round((b - a) * 10) / 10 });

    // Per-game caps on the v4 components (so busy players can't farm them).
    const capKind = (kind: MomentKind, lo: number, hi: number, pick: (mo: Moment) => boolean = () => true) => {
        for (const p of tr.players) {
            const mine = moments.filter((mo) => mo.p === p.key && mo.k === kind && pick(mo));
            const pos = mine.filter((mo) => mo.d > 0);
            const neg = mine.filter((mo) => mo.d < 0);
            const sp = pos.reduce((a, mo) => a + mo.d, 0);
            const sn = neg.reduce((a, mo) => a + mo.d, 0);
            if (sp > hi) for (const mo of pos) mo.d = r3((mo.d * hi) / sp);
            if (sn < lo) for (const mo of neg) mo.d = r3((mo.d * lo) / sn);
        }
    };
    capKind('defence', 0, W.defenceCap);
    capKind('setup', 0, W.setupCap);
    capKind('kickoff', -W.kickoffCap, W.kickoffCap, (mo) => !mo.why?.startsWith('goal'));
    capKind('spacing', W.spacingCap, 0);
    capKind('recovery', -W.recoveryCap, W.recoveryCap);
    capKind('read', 0, W.readCap);
    capKind('boost', W.boostCap, Infinity);
    capKind('clear', -W.clearCap, W.clearCap);
    capKind('firstToBall', -W.firstCap, W.firstCap);
    capKind('bump', 0, W.bumpCap);
    capKind('aerial', W.aerialCap, 0);
    capKind('possession', 0, W.firstTouchCap, (mo) => mo.why === 'first-touch');
    capKind('possession', -W.possessionCap, W.possessionCap);

    // ── one goal, one bill: cap what each defender loses for a single goal against ──
    // A named mistake that led to it (error, last-man over-commit, double commit) replaces
    // the positional blame (beaten as last back / caught upfield) rather than adding to it,
    // then everything charged to that player in the build-up (≤ 8 s, same live span) is
    // scaled down to at most goalBlameCap.
    const BLAME = new Set<MomentKind>(['turnover', 'error', 'looseTouch', 'whiff', 'doubleCommit', 'overcommit', 'lastBack', 'caughtOut', 'demoed', 'spacing', 'kickoff', 'possession', 'recovery', 'clear', 'firstToBall', 'aerial']);
    const isBlame = (mo: Moment) =>
        BLAME.has(mo.k) || (mo.k === 'boost' && !!mo.why?.startsWith('empty')) || (mo.k === 'won' && !!mo.why?.startsWith('fifty-lost'));
    const drop = new Set<Moment>();
    for (const g of goals) {
        const span = tr.spanOf(g.t);
        const t0 = Math.max(g.t - 8, span ? span[0] : -Infinity);
        const conceding = (1 - g.team) as 0 | 1;
        for (const p of tr.players) {
            if (p.team !== conceding) continue;
            const mine = moments.filter((mo) => mo.p === p.key && mo.d < 0 && mo.t >= t0 && mo.t <= g.t + 0.5 && isBlame(mo) && !drop.has(mo));
            const named = mine.some(
                (mo) =>
                    (mo.k === 'error' && (mo.why === 'goal' || mo.why === 'deflect-goal')) ||
                    (mo.k === 'overcommit' && mo.why === 'goal') ||
                    (mo.k === 'doubleCommit' && !!mo.why?.includes('goal')) ||
                    (mo.k === 'kickoff' && !!mo.why?.startsWith('goal'))
            );
            if (named) for (const mo of mine) if (mo.k === 'lastBack' || mo.k === 'caughtOut') drop.add(mo);
            const kept = mine.filter((mo) => !drop.has(mo));
            const total = kept.reduce((a, mo) => a + mo.d, 0);
            if (total < W.goalBlameCap) {
                const f = W.goalBlameCap / total;
                for (const mo of kept) mo.d = r3(mo.d * f);
            }
        }
    }
    if (drop.size) {
        const keep = moments.filter((mo) => !drop.has(mo));
        moments.length = 0;
        moments.push(...keep);
    }

    // ── per-event data: shot xG, save difficulty, open-net misses, own goals ──
    // xG here is the threat model's chance of the attacking team scoring:
    //  - `xg`         just before the strike (chance quality, like football xG)
    //  - `xgOnTarget` right after it, before anyone else touches it (post-shot xG,
    //                 what goalkeeping "goals saved above expected" uses)
    const elapsed = (t: number) => tr.live.reduce((a, [s0, s1]) => a + Math.max(0, Math.min(t, s1) - s0), 0);
    const scoreBefore = (t: number) => {
        const sc = [0, 0];
        for (const g of goals) if (g.t < t) sc[g.team]++;
        return sc;
    };
    /** Nobody defending the goal mouth: no opponent within 1,400 uu of goal or inside the ball→posts cone. */
    const openNet = (team: 0 | 1, i: number) => {
        const s = sgn(team);
        const b = tr.ball(i);
        const bx = b.x * s;
        const by = b.y * s;
        for (const p of tr.players) {
            if (p.team === team) continue;
            const c = tr.car(p.idx, i);
            if (!c.present) continue;
            const cx = c.x * s;
            const cy = c.y * s;
            if (Math.hypot(cx, cy - HALF_LENGTH) < 1400) return false;
            if (cy > by) {
                const f = Math.min(1, (cy - by) / Math.max(1, HALF_LENGTH - by));
                const left = bx + f * (-1043 - bx);
                const right = bx + f * (1043 - bx);
                if (cx >= Math.min(left, right) - 150 && cx <= Math.max(left, right) + 150) return false;
            }
        }
        if (Math.hypot(bx, by - HALF_LENGTH) >= MISS_OPEN_DIST) return false;
        // v11: and nobody can get back: every defender is more than MISS_OPEN_REACH s from the goal
        // mouth (time to point, same car model as time-to-ball). A defender 1,500 uu out but
        // already driving back isn't an open net.
        const mouth = { x: Math.max(-700, Math.min(700, b.x)), y: HALF_LENGTH * s, z: 150 };
        for (const p of tr.players) {
            if (p.team === team) continue;
            const c = tr.car(p.idx, i);
            if (!c.present) continue;
            const reach = timeToPoint(c, mouth);
            if (reach != null && reach < MISS_OPEN_REACH) return false;
        }
        return true;
    };
    const strikeOf = new Map<StatEvent, Touch | null>();
    /** The defender nearest their own goal at time t (who "faced" a shot). */
    const keeperAt = (def: 0 | 1, t: number) => {
        const ds = sgn(def);
        const i = tr.at(t);
        return tr.players
            .filter((p) => p.team === def && tr.car(p.idx, i).present)
            .sort((a, b) => {
                const ca = tr.car(a.idx, i);
                const cb = tr.car(b.idx, i);
                return Math.hypot(ca.x, ca.y * ds + HALF_LENGTH) - Math.hypot(cb.x, cb.y * ds + HALF_LENGTH);
            })[0];
    };
    const faced = new Set<Touch>();
    const scoredFrom = (x: Touch) =>
        goals.find((g) => g.team === x.team && g.t > x.t - 0.05 && g.t <= x.t + 6 && lastTouchBefore(g.key, g.t, 6) === x) ?? null;
    const lastMiss = new Map<string, number>();
    const crossbars = (gev?.counters ?? []).filter((c) => c.kind === 'crossbar_hits');
    const nearMissOf = (x: Touch): 'post' | 'near' | null => {
        if (crossbars.some((c) => c.player != null && keyAt(c.player) === x.key && c.t >= x.t - 0.05 && c.t <= x.t + 3.5)) return 'post';
        const b = btOf.get(x);
        if (!b) return null;
        const s = sgn(x.team);
        const pt = pathFrom(b.at, b.velOut, 4).find((q) => q.y * s >= HALF_LENGTH - 93.5);
        if (!pt) return null;
        // How far the ball centre was from fitting inside the frame (posts at ±893, bar at 643, ball radius 93).
        const off = Math.max(Math.abs(pt.x) - (893 - 93), pt.z - (643 - 93), 0);
        return off > 0 && off <= W.nearMiss ? 'near' : null;
    };
    /**
     * v11: a missed chance is judged on the chance BEFORE the strike (like football's "big chance
     * missed"), not the danger right after it: a strike near goal that's heading nowhere still
     * reads as dangerous after contact, which flagged long-range post hits and even a clearance in
     * the player's own half. Big chance: ≥ MISS_BIG before the strike; open net: ≥ MISS_OPEN with
     * nobody able to get back (openNet). A strike the ball prediction had going in is not a miss
     * (something stopped it).
     */
    const bigChance = (x: Touch, open: boolean) => {
        const pre = x.pre ?? 0;
        const b = btOf.get(x);
        if (b && b.after.kind === 'goal' && b.after.at.y * sgn(x.team) > 0) return false;
        return pre >= MISS_BIG || (open && pre >= MISS_OPEN);
    };
    const flagMiss = (x: Touch, xgOn: number | null, open: boolean) => {
        // Censored: play stopped (time ran out) before it could go in or wide.
        if (x.span && x.span[1] - x.t < 2.5 && !goals.some((g) => g.t > x.t && g.t <= x.span![1] + 1)) return false;
        if (x.t - (lastMiss.get(x.key) ?? -Infinity) < 1.5) return false;
        lastMiss.set(x.key, x.t);
        st(x.key).openNetMisses++;
        // v7 near miss: off the crossbar / post (the game's counter, which fires up to ~3.5 s late),
        // or predicted to miss the frame by less than a ball's width: half the charge.
        const near = nearMissOf(x);
        push({ t: x.t, k: 'bigMiss', d: near ? W.bigMiss / 2 : W.bigMiss, p: x.key, why: (open ? 'open' : 'big') + (near ? `-${near}` : ''), v: xgOn != null ? r3(xgOn) : undefined });
        return true;
    };
    for (const sh of shots) {
        const x = lastTouchBefore(sh.key, sh.t, 2.5);
        strikeOf.set(sh, x);
        const data: Record<string, unknown> = {};
        const tags: string[] = [];
        if (x) {
            const xgOn = postXg(x);
            const open = openNet(sh.team, tr.at(x.t + 0.15));
            data.xg = x.pre != null ? r3(x.pre) : null;
            data.xgOnTarget = xgOn != null ? r3(xgOn) : null;
            data.openNet = open;
            data.strikeTime = Math.round(x.t * 100) / 100;
            const scored = !!scoredFrom(x);
            data.scored = scored;
            // Missed, not stopped: no defender touched it before it went wide / off the post.
            const stopped = touches.some((y) => y.team !== sh.team && y.t > x.t && y.t <= x.t + 3) || saves.some((v) => v.team !== sh.team && v.t > x.t && v.t <= x.t + 3);
            data.stopped = stopped;
            // A miss: nobody touched it again (no block, no follow-up, no dribble on) and the team didn't score.
            const untouched = !touches.some((y) => y !== x && y.t > x.t && y.t <= x.t + 3);
            const teamScored = goals.some((g) => g.team === sh.team && g.t > x.t && g.t <= x.t + 4);
            if (!scored && !stopped && untouched && !teamScored && bigChance(x, open) && flagMiss(x, xgOn, open)) tags.push('open_net_miss');
            // Who faced it: the opponent nearest their own goal at the strike (goals are tallied below).
            const keeper = keeperAt((1 - sh.team) as 0 | 1, x.t);
            if (keeper && !faced.has(x)) {
                faced.add(x);
                const k = st(keeper.key);
                k.shotsFaced++;
                k.xgFaced += xgOn ?? 0;
                data.facedBy = keeper.key;
            }
        }
        notes.push({ type: 'shot', t: sh.t, key: sh.key, data, tags });
    }
    for (const g of goals) {
        const x = lastTouchBefore(g.key, g.t, 5);
        const data: Record<string, unknown> = {};
        const tags: string[] = [];
        if (x && x.team === g.team) {
            const xgOn = postXg(x);
            data.xg = x.pre != null ? r3(x.pre) : null;
            data.xgOnTarget = xgOn != null ? r3(xgOn) : null;
            data.strikeTime = Math.round(x.t * 100) / 100;
        }
        // Every goal counts against the defender nearest goal at the strike; a goal with no
        // matching shot event (rebound, deflection) also counts as a shot faced.
        const keeper = keeperAt((1 - g.team) as 0 | 1, x && x.team === g.team ? x.t : g.t - 0.5);
        if (keeper) {
            const k = st(keeper.key);
            k.goalsFaced++;
            data.facedBy = keeper.key;
            if (!x || x.team !== g.team || !faced.has(x)) {
                k.shotsFaced++;
                k.xgFaced += (data.xgOnTarget as number | null) ?? 0.5;
                if (x) faced.add(x);
            }
        }
        const lastAny = [...touches].reverse().find((y) => y.t <= g.t + 0.1 && y.t >= g.t - 8);
        if (lastAny && lastAny.team !== g.team) {
            if (isOwnGoal(lastAny, g.team)) {
                tags.push('own_goal');
                data.ownGoalBy = lastAny.key;
                // How avoidable it was: the scorers' chance just before the touch (low = made from
                // nothing), where the ball was going without it, and how hard it went in.
                const io = liveAt(lastAny.t - 0.12);
                data.ogDanger = io != null ? r3(teamValue(tr, g.team, io) ?? 0) : null;
                const ob = btOf.get(lastAny);
                if (ob) {
                    const w = ob.without;
                    const ownNet = w.kind === 'goal' && w.at.y * sgn(lastAny.team) < 0;
                    data.ogHeading = ownNet ? 'in' : w.kind === 'goal' ? 'away' : Math.abs(w.at.x) > 893 ? 'wide' : 'safe';
                    data.ogSpeed = Math.round(Math.hypot(ob.velOut.x, ob.velOut.y, ob.velOut.z));
                }
                st(lastAny.key).ownGoals++;
            } else {
                tags.push('deflected');
                data.deflectedBy = lastAny.key;
            }
            data.lastTouchTime = Math.round(lastAny.t * 100) / 100;
        }
        notes.push({ type: 'goal', t: g.t, key: g.key, data, tags });
    }
    for (const sv of saves) {
        const x = lastTouchBefore(sv.key, sv.t, 2.5);
        const shooter = (1 - sv.team) as 0 | 1;
        const iq = x ? liveAt(x.t - 0.12) : null;
        const danger = iq != null ? teamValue(tr, shooter, iq) : null;
        const strike = x ? [...touches].reverse().find((y) => y.t < x.t && y.t >= x.t - 3 && y.team === shooter) : undefined;
        const sc = scoreBefore(sv.t);
        const el = elapsed(sv.t);
        const late = el >= 240 && Math.abs(sc[0] - sc[1]) <= 1;
        const clutch = (danger ?? 0) >= 0.5 || late;
        const s = st(sv.key);
        s.savesXg += danger ?? 0;
        if (clutch) s.clutchSaves++;
        notes.push({
            type: 'save',
            t: sv.t,
            key: sv.key,
            data: {
                xg: danger != null ? r3(danger) : null,
                shotXg: strike?.pre != null ? r3(strike.pre) : null,
                shooter: strike?.key ?? null,
                clutch,
                clutchReason: (danger ?? 0) >= 0.5 ? 'danger' : late ? (el > 300 ? 'overtime' : 'late') : null
            },
            tags: clutch ? ['clutch'] : []
        });
    }
    // Clear chances the game never counted as a shot (missed the target, or nobody touched it in).
    const shotTouches = new Set([...strikeOf.values()].filter(Boolean));
    for (const x of touches) {
        if (x.label || shotTouches.has(x) || x.kickoff) continue;
        const xgOn = postXg(x);
        if (xgOn == null) continue;
        const open = openNet(x.team, tr.at(x.t + 0.15));
        if (!bigChance(x, open)) continue;
        // Stopped (block / save) or played on by anyone isn't a miss.
        if (touches.some((y) => y !== x && y.t > x.t && y.t <= x.t + 3)) continue;
        if (goals.some((g) => g.team === x.team && g.t > x.t && g.t <= x.t + 4)) continue;
        // A teammate following it up is a team move, not a miss.
        const k = touches.indexOf(x);
        const next = nextOf(k);
        if (next && next.team === x.team && next.t - x.t < 1.2) continue;
        if (!flagMiss(x, xgOn, open)) continue;
        const i = tr.at(x.t);
        const b = tr.ball(i);
        misses.push({
            t: Math.round(x.t * 1000) / 1000,
            frame: x.frame,
            key: x.key,
            team: x.team,
            x: r0(b.x),
            y: r0(b.y),
            z: r0(b.z),
            data: { xg: x.pre != null ? r3(x.pre) : null, xgOnTarget: r3(xgOn), openNet: open },
            tags: ['open_net_miss']
        });
    }

    // ── result ──
    if (winner != null) {
        const end = tr.t[tr.n - 1];
        for (const p of tr.players) push({ t: end, k: 'result', d: p.team === winner ? W.win : W.loss, p: p.key, why: p.team === winner ? 'win' : 'loss' });
    }

    moments.sort((a, b) => a.t - b.t);
    const teamplay = teamPlay({
        tr,
        touches,
        passes,
        pinches,
        chains,
        clashes,
        preJumps,
        setups,
        bumps: bumps.map((e) => ({ t: num(e.time), a: keyOf(e.initiator), b: keyOf(e.victim) })).filter((e) => pIdx.has(e.a) && pIdx.has(e.b)),
        bigPads: list('boost', 'pickup_events')
            .filter((e) => e.pad_type === 'big' && (!e.activity || e.activity === 'active') && pIdx.has(keyOf(e.player_id)))
            .map((e) => ({ t: num(e.time), key: keyOf(e.player_id), x: vec(e.player_position).x, y: vec(e.player_position).y }))
    });
    // Chemistry v2 inputs (parser v5+): the seven pillars' counts per team (pillars.ts).
    if (btOf.size) {
        const pillars = pillarCounts({
            tr,
            touches,
            passes,
            chains,
            clashes,
            pinches,
            preJumps,
            ce,
            ttbAt,
            gev,
            btOf: btOf as Map<TpTouch, BallTouch>,
            isAway,
            shots,
            goals,
            bigPads: list('boost', 'pickup_events')
                .filter((e) => e.pad_type === 'big' && (!e.activity || e.activity === 'active') && pIdx.has(keyOf(e.player_id)))
                .map((e) => ({ t: num(e.time), key: keyOf(e.player_id), x: vec(e.player_position).x, y: vec(e.player_position).y, steal: e.is_steal === true })),
            kickoffs: list('kickoff')
                .map((e) => {
                    const tf = num(e.first_touch_time, NaN);
                    const kk = gev?.kickoffs.find((q) => q.firstTouch != null && Math.abs(q.firstTouch - tf) < 0.3);
                    return { tf, go: kk?.go ?? num(e.movement_start_time, num(e.live_action_start_time, tf - 2)) };
                })
                .filter((k) => Number.isFinite(k.tf))
        });
        for (const tp of teamplay) tp.pillars = pillars.get(tp.team);
    }
    return {
        moments,
        stats,
        model: tr.hasThreat ? 'trained' : 'fallback',
        notes,
        misses,
        teamplay,
        detect: {
            pinches,
            chains,
            clashes,
            preJumps,
            fakes: fakeLog,
            whiffs: whiffLog,
            kickoffs: kickoffLog,
            saves: saveLog,
            clears: clearLog,
            firstTouches: firstTouchLog,
            first: firstLog,
            bumps: bumpLog,
            aerials: aerialLog,
            fifties: fiftyLog
        }
    };
}
