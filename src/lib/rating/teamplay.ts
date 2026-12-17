/**
 * Team play from the frame track and the v4 car events: the detectors the
 * rating and the chemistry score share (who was going for the ball, who
 * committed to a challenge, intentional pinches, passing chains, pre-jumps,
 * support spacing), and the per-game, per-pair counts chemistry is built from
 * (chemistry.ts aggregates them across games).
 *
 * Everything is in replay seconds and world units; "team frame" geometry as in
 * track.ts (own goal at −y after flipping by sgn(team)).
 */
import type { Analysis } from '../parser/types';
import { FrameTrack, HALF_LENGTH, THIRD, closingSpeed, dist3, facing, sgn, type Car } from './track';
import { teamValue } from './value';
import type { TeamPillars } from './pillars';

// ───────────────────────── thresholds ─────────────────────────

export const TEAMPLAY = {
    /** "Going for it" (the double-commit test): within goingDist and closing ≥ goingClose, nose at it (cos ≥ goingFace) or jumping / flipping. */
    goingDist: 900,
    goingClose: 400,
    goingFace: 0.5,
    /** Two teammates going for the same ball within this many seconds of each other. */
    sameBallWindow: 0.8,
    /** Committed: a jump or dodge starts within commitWindow s of the closest approach, closer than commitDist, nose cos ≥ goingFace. */
    commitWindow: 0.5,
    commitDist: 600,
    /** Pinch: both teammates touch within pinchWindow s, from directions at least ~60° apart (cos ≤ pinchCos), and the ball leaves ≥ pinchGain × and ≥ pinchMinGain uu/s faster. */
    pinchWindow: 0.25,
    pinchCos: 0.5,
    pinchGain: 1.35,
    pinchMinGain: 500,
    /** Passing chains: consecutive passes A→B→A… with at most chainGap s between one pass arriving and the next leaving. */
    chainGap: 3,
    /**
     * Pre-jump: jumped ≥ preMin and ≤ preMax s before the touch, the ball still ≥ preDist uu away and
     * arriving, played by a teammate's pass to you or an opponent's shot / hard hit (≥ preHit uu/s).
     * (A jump 0.15–0.3 s before contact is just jumping into the ball: on our games that was most of them.)
     */
    preMin: 0.3,
    preHit: 1500,
    preMax: 1.0,
    preDist: 350,
    /** Support spacing, shared by the rating (support spacing) and chemistry (handoffs): the band a supporting teammate should sit in. */
    supportClose: 1200,
    supportFar: 5000,
    supportFace: 0.3,
    /** Clumping: teammates closer than this (ground distance). */
    clump: 1300,
    /** Frames with the ball this close to your own goal don't count for clumping (everyone collapses on defence). */
    clumpGoalZone: 2500,
    /** Cover: someone this far goal-side of the ball. */
    coverDepth: 300,
    /** Seconds after each kickoff left out of the frame-based shares. */
    kickoffSkip: 3,
    /** Leaving a loose ball: both within looseNear, nobody within looseFree of it, neither closing ≥ goingClose / 2, for ≥ looseMin s. */
    looseNear: 2500,
    looseFree: 600,
    looseMin: 1,
    /** Big-pad contention: both within padNear of the same big pad within padWindow s. */
    padNear: 600,
    padWindow: 1
};
const T = TEAMPLAY;

/** Big boost pads (world). */
export const BIG_PADS: [number, number][] = [
    [-3072, -4096],
    [3072, -4096],
    [-3584, 0],
    [3584, 0],
    [-3072, 4096],
    [3072, 4096]
];

// ───────────────────────── car events ─────────────────────────

export interface CarEv {
    /** Jump starts (s). */
    jumps: number[];
    /** Dodge starts and direction (1 forward, 2 forward diagonal, 3 side, 4 back diagonal, 5 back, 0 unknown). */
    dodges: { t: number; dir: number }[];
}

/** v4+ car events per track player index (null on older analyses). */
export function carEventsOf(analysis: Analysis, tr: FrameTrack): (CarEv | null)[] {
    const ce = analysis.car_events;
    if (!ce) return tr.players.map(() => null);
    const col = (list: 'jump' | 'dodge', name: string) => Math.max(0, ce.columns[list]?.indexOf(name) ?? 0);
    const jT = col('jump', 't');
    const dT = col('dodge', 't');
    const dD = col('dodge', 'dir');
    const byKey = new Map(ce.players.map((p) => [JSON.stringify(p.player_id ?? null), p]));
    return tr.players.map((p) => {
        const e = byKey.get(p.key);
        if (!e) return null;
        return {
            jumps: e.jump.map((r) => r[jT]).sort((a, b) => a - b),
            dodges: e.dodge.map((r) => ({ t: r[dT], dir: r[dD] })).sort((a, b) => a.t - b.t)
        };
    });
}

/** Jump or dodge starts by this player in [t0, t1]. */
export function takeoffs(ev: CarEv | null, t0: number, t1: number): { t: number; kind: 'jump' | 'dodge'; dir?: number }[] {
    if (!ev) return [];
    return [
        ...ev.jumps.filter((t) => t >= t0 && t <= t1).map((t) => ({ t, kind: 'jump' as const })),
        ...ev.dodges.filter((d) => d.t >= t0 && d.t <= t1).map((d) => ({ t: d.t, kind: 'dodge' as const, dir: d.dir }))
    ].sort((a, b) => a.t - b.t);
}

// ───────────────────────── going / committed ─────────────────────────

/** The double-commit "going for it" test on one sample. */
export function isGoing(c: Car, b: { x: number; y: number; z: number }): boolean {
    if (!c.present) return false;
    const d = dist3(c, b);
    if (d <= 250) return true;
    if (d > T.goingDist || closingSpeed(c, b) < T.goingClose) return false;
    const face = facing(c, b.x, b.y);
    // v3 tracks carry no orientation: closing speed alone.
    return face == null || face >= T.goingFace || c.jumping || c.dodging;
}

export interface Approach {
    /** Time and distance of the closest approach to the ball in the window. */
    t: number;
    dist: number;
    /** Nose cos toward the ball at the closest approach (null on v3). */
    face: number | null;
    /** A jump / dodge started within commitWindow of the closest approach. */
    takeoff: { t: number; kind: 'jump' | 'dodge'; dir?: number } | null;
    /** Committed: close, and jumped or flipped into it (nose on), or already in the air. */
    committed: boolean;
    /** On its wheels at the closest approach, with no takeoff around it (a fake / a shadow, not an attempt). */
    grounded: boolean;
}

/** Closest approach of player `idx` to the ball in [t0, t1] and whether they committed to it. */
export function approachOf(tr: FrameTrack, ev: CarEv | null, idx: number, t0: number, t1: number): Approach | null {
    let best: { i: number; d: number } | null = null;
    for (let i = tr.at(t0); i < tr.n && tr.t[i] <= t1; i++) {
        const c = tr.car(idx, i);
        if (!c.present) continue;
        const d = dist3(c, tr.ball(i));
        if (!best || d < best.d) best = { i, d };
    }
    if (!best) return null;
    const t = tr.t[best.i];
    const c = tr.car(idx, best.i);
    const b = tr.ball(best.i);
    const face = facing(c, b.x, b.y);
    const off = takeoffs(ev, t - T.commitWindow, t + T.commitWindow);
    const takeoff = off.length ? off.reduce((a, x) => (Math.abs(x.t - t) < Math.abs(a.t - t) ? x : a)) : null;
    // Already in the air at the closest approach (an aerial jumped earlier, or mid-flip) is
    // committed too; the nose test is skipped there (an aerial car points up, not at the ball).
    const airborne = !c.grounded || c.dodging || c.jumping || c.doubleJumping;
    const committed = best.d < T.commitDist && (!!takeoff || airborne) && (airborne || face == null || face >= T.goingFace);
    return { t, dist: best.d, face, takeoff, committed, grounded: !airborne && !takeoff };
}

// ───────────────────────── spacing (shared) ─────────────────────────

export interface Support {
    /** Ground distance between the two teammates. */
    mate: number;
    /** Supporter's ground distance to the ball. */
    ball: number;
    /** Supporter goal-side of the ball (team frame). */
    goalside: boolean;
    /** Supporter upfield of the ball by 200+ and not retreating hard. */
    ahead: boolean;
    /** Nose cos toward the ball (null on v3). */
    face: number | null;
    /** In the support band: not on top of the challenger, not miles away. */
    inBand: boolean;
    /** Too close to the challenger / too far from the ball (the rating's support-spacing failures). */
    close: boolean;
    far: boolean;
}

/** Where `sup` stands relative to the challenging teammate `ch` and the ball at sample i. */
export function supportOf(tr: FrameTrack, team: 0 | 1, chIdx: number, supIdx: number, i: number): Support | null {
    const c = tr.car(supIdx, i);
    const h = tr.car(chIdx, i);
    if (!c.present) return null;
    const b = tr.ball(i);
    const s = sgn(team);
    const mate = h.present ? Math.hypot(c.x - h.x, c.y - h.y) : Infinity;
    const ball = Math.hypot(c.x - b.x, c.y - b.y);
    const close = mate < T.supportClose;
    const far = ball > T.supportFar;
    return {
        mate,
        ball,
        goalside: c.y * s < b.y * s,
        ahead: c.y * s > b.y * s + 200 && c.vy * s > -900,
        face: facing(c, b.x, b.y),
        inBand: !close && !far && ball >= T.supportClose,
        close,
        far
    };
}

// ───────────────────────── time to ball (shared, v7) ─────────────────────────

/** TTB of every player at a track sample (ttb.ts ttbSampler), null = can't get there within 4 s. */
export type TtbAt = (i: number) => (number | null)[];
/** Seconds standing in for "can't get there" when comparing times. */
const TTB_NEVER = 4.5;

/**
 * Who of these players gets to the ball later, by time to ball at sample i, and by how much.
 * Null when neither can get there. Used for double commits (rating) and rotation order (chemistry).
 */
export function arrivalOrder(tr: FrameTrack, ttbAt: TtbAt, idxs: number[], i: number): { first: number; later: number; gap: number } | null {
    if (idxs.length < 2) return null;
    const row = ttbAt(i);
    const ts = idxs.map((k) => ({ k, t: row[k] ?? TTB_NEVER })).sort((a, b) => a.t - b.t);
    if (ts[0].t >= TTB_NEVER) return null;
    return { first: ts[0].k, later: ts[1].k, gap: ts[1].t - ts[0].t };
}

/**
 * Support by time: how much later than the nearest opponent the supporting teammate would
 * reach the ball at sample i (positive = the opponents are there first). Null when nobody can.
 */
export function supportLag(tr: FrameTrack, ttbAt: TtbAt, team: 0 | 1, supIdx: number, i: number): number | null {
    const row = ttbAt(i);
    let opp = TTB_NEVER;
    for (const p of tr.players) if (p.team !== team && row[p.idx] != null) opp = Math.min(opp, row[p.idx]!);
    const sup = row[supIdx] ?? TTB_NEVER;
    if (opp >= TTB_NEVER && sup >= TTB_NEVER) return null;
    return sup - opp;
}

// ───────────────────────── touches & passes ─────────────────────────

/** The minimum a touch needs for the detectors (plays.ts Touch is a superset). */
export interface TpTouch {
    t: number;
    key: string;
    team: 0 | 1;
    bx: number;
    by: number;
    bz: number;
    span: [number, number] | null;
    kickoff: boolean;
    label?: 'goal' | 'shot' | 'save';
    action: string | null;
    value?: { d: number } | null;
}

export interface PassEv {
    /** Pass touch and reception times. */
    t0: number;
    t1: number;
    from: string;
    to: string;
    team: 0 | 1;
}

const keyOf = (id: unknown) => JSON.stringify(id ?? null);
const num = (v: unknown, f = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : f);

export function passesOf(analysis: Analysis, teamOf: (k: string) => 0 | 1 | null): PassEv[] {
    const out: PassEv[] = [];
    for (const e of (analysis.modules.pass?.events ?? []) as Record<string, unknown>[]) {
        const from = keyOf(e.passer);
        const to = keyOf(e.receiver);
        const team = teamOf(from);
        if (team == null || teamOf(to) !== team || from === to) continue;
        out.push({ t0: num(e.start_time, num(e.time)), t1: num(e.time), from, to, team });
    }
    return out.sort((a, b) => a.t0 - b.t0);
}

// ───────────────────────── pinches ─────────────────────────

export interface Pinch {
    t: number;
    team: 0 | 1;
    a: string;
    b: string;
    /** Ball speed in / out (uu/s) and the angle cos between the two cars' directions to the ball. */
    sin: number;
    sout: number;
    cos: number;
    zone: 'def' | 'mid' | 'off';
    /** Intentional: angled contacts, real speed gain, and a purposeful result. */
    intentional: boolean;
    /** Intentional and it worked: the team kept it, shot, or its chances rose. */
    good: boolean;
    why: string;
}

/**
 * Teammates hitting the ball at (nearly) the same moment. Intent is judged from
 * the mechanics, anywhere on the pitch: contacts from clearly different
 * directions (not one car straight behind the other), the ball leaving much
 * faster than it came in, and a purposeful result (upfield / toward their
 * goal, the team's chances jumping, or danger at your own goal cleared).
 * Everything else (the ball dies, they collect it, one behind the other) is a
 * messy collision: a same-ball clash, not a pinch.
 */
export function findPinches(tr: FrameTrack, touches: TpTouch[]): Pinch[] {
    const out: Pinch[] = [];
    const P = new Map(tr.players.map((p) => [p.key, p]));
    for (let k = 0; k + 1 < touches.length; k++) {
        const x = touches[k];
        const y = touches[k + 1];
        if (x.kickoff || y.team !== x.team || y.key === x.key || y.span !== x.span || y.t - x.t > T.pinchWindow) continue;
        if (out.length && out[out.length - 1].team === x.team && x.t - out[out.length - 1].t < 0.5) continue;
        const pa = P.get(x.key);
        const pb = P.get(y.key);
        if (!pa || !pb) continue;
        const team = x.team;
        const s = sgn(team);
        const o = (1 - team) as 0 | 1;
        const i0 = tr.at(x.t - 0.1);
        const i1 = tr.at(y.t + 0.2);
        const ix = tr.at(x.t);
        const iy = tr.at(y.t);
        const b = tr.ball(ix);
        const ca = tr.car(pa.idx, ix);
        const cb = tr.car(pb.idx, iy);
        if (!ca.present || !cb.present) continue;
        const ua = [b.x - ca.x, b.y - ca.y, b.z - ca.z];
        const ub = [b.x - cb.x, b.y - cb.y, b.z - cb.z];
        const cos = (ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2]) / (Math.hypot(...ua) * Math.hypot(...ub) || 1);
        const b0 = tr.ball(i0);
        const b1 = tr.ball(i1);
        const sin = Math.hypot(b0.vx, b0.vy, b0.vz);
        const sout = Math.hypot(b1.vx, b1.vy, b1.vz);
        const bny = b.y * s;
        const zone = bny < -THIRD ? 'def' : bny > THIRD ? 'off' : 'mid';
        const angled = cos <= T.pinchCos;
        const fast = sout >= sin * T.pinchGain && sout - sin >= T.pinchMinGain;
        // Outcome 0.6 s after the second contact.
        const iA = tr.at(y.t + 0.6);
        const v0 = teamValue(tr, team, i0);
        const v1 = teamValue(tr, team, iA);
        const w0 = teamValue(tr, o, i0);
        const w1 = teamValue(tr, o, iA);
        const dOwn = v0 != null && v1 != null ? v1 - v0 : 0;
        const dOpp = w0 != null && w1 != null ? w1 - w0 : 0;
        const upfield = b1.vy * s >= 500;
        const purposeful = upfield || dOwn - dOpp >= 0.05 || dOpp <= -0.1;
        const intentional = angled && fast && purposeful && dOpp < 0.1;
        // Worked: their side didn't collect it at once (next touch ours, or theirs only after 1.5 s), or a shot followed.
        const next = touches.slice(k + 2).find((z) => z.t > y.t + 0.05 && z.span === y.span);
        const kept = !next || next.team === team || next.t - y.t > 1.5;
        const shot = touches.slice(k + 2).some((z) => z.team === team && z.t <= y.t + 3 && (z.label === 'shot' || z.label === 'goal' || z.action === 'shot'));
        const good = intentional && (kept || shot || dOwn - dOpp >= 0.1);
        out.push({
            t: x.t,
            team,
            a: x.key,
            b: y.key,
            sin: Math.round(sin),
            sout: Math.round(sout),
            cos: Math.round(cos * 100) / 100,
            zone,
            intentional,
            good,
            why: !angled ? 'one behind the other' : !fast ? 'no speed gain' : !purposeful ? 'no purpose' : dOpp >= 0.1 ? 'set them up' : good ? 'worked' : 'they collected'
        });
    }
    return out;
}

// ───────────────────────── passing chains ─────────────────────────

export interface Chain {
    team: 0 | 1;
    t0: number;
    t1: number;
    /** Passes in the chain. */
    len: number;
    /** Players in order (passer of the first pass, then each receiver). */
    keys: string[];
    /** The team shot or scored within 2.5 s of the last reception (before the opponents touched it). */
    shot: boolean;
}

/** Consecutive completed passes where each receiver passes on (A→B→A…), no opponent touch between. */
export function findChains(passes: PassEv[], touches: TpTouch[]): Chain[] {
    const chains: Chain[] = [];
    let cur: Chain | null = null;
    const oppBetween = (team: 0 | 1, t0: number, t1: number) => touches.some((x) => x.team !== team && x.t > t0 + 0.05 && x.t < t1 - 0.05);
    const close = () => {
        if (!cur) return;
        const c = cur;
        const nextOpp = touches.find((x) => x.team !== c.team && x.t > c.t1);
        const until = Math.min(c.t1 + 2.5, nextOpp ? nextOpp.t : Infinity);
        c.shot = touches.some((x) => x.team === c.team && x.t >= c.t1 - 0.05 && x.t <= until && (x.label === 'shot' || x.label === 'goal' || x.action === 'shot'));
        chains.push(c);
        cur = null;
    };
    for (const p of passes) {
        if (cur && cur.team === p.team && p.from === cur.keys[cur.keys.length - 1] && p.t0 - cur.t1 <= T.chainGap && p.t0 >= cur.t1 - 0.05 && !oppBetween(p.team, cur.t1, p.t0)) {
            cur.len++;
            cur.t1 = p.t1;
            cur.keys.push(p.to);
            continue;
        }
        close();
        cur = { team: p.team, t0: p.t0, t1: p.t1, len: 1, keys: [p.from, p.to], shot: false };
    }
    close();
    return chains;
}

/** Superlinear chain weight: 1 pass = 1, 2 = 3, 3 = 6, 4 = 10 …, × 1.5 when it ended in a shot. */
export const chainWeight = (c: { len: number; shot: boolean }) => ((c.len * (c.len + 1)) / 2) * (c.shot ? 1.5 : 1);

// ───────────────────────── pre-jumps ─────────────────────────

export interface PreJump {
    t: number;
    /** The touch it led to. */
    touch: TpTouch;
    jumpAt: number;
    /** Who played the ball to them (last touch before the jump). */
    from: string | null;
    fromTeam: 0 | 1 | null;
    what: 'shot' | 'pass' | 'threat';
}

/**
 * Jumped before the ball arrived (reading a pass or shot), then touched it
 * within a second, and that touch was a shot, a pass, or a big rise in the
 * team's chances. The ball has to be on its way from someone else's touch,
 * still ≥ preDist away and coming toward the car when they left the ground.
 */
export function findPreJumps(tr: FrameTrack, ce: (CarEv | null)[], touches: TpTouch[], passes: PassEv[]): PreJump[] {
    const out: PreJump[] = [];
    const P = new Map(tr.players.map((p) => [p.key, p]));
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff) continue;
        const p = P.get(x.key);
        if (!p) continue;
        const ev = ce[p.idx];
        const jumps = (ev?.jumps ?? []).filter((t) => t <= x.t - T.preMin && t >= x.t - T.preMax);
        if (!jumps.length) continue;
        const tj = jumps[jumps.length - 1];
        // Nobody (incl. themselves) touched it between the jump and the contact; the last touch before was someone else's.
        const prev = [...touches.slice(0, k)].reverse().find((y) => y.t < x.t);
        if (!prev || prev.t >= tj || prev.key === x.key || x.t - prev.t > 3) continue;
        const i = tr.at(tj);
        const c = tr.car(p.idx, i);
        const b = tr.ball(i);
        if (!c.present || dist3(c, b) < T.preDist) continue;
        // Ball coming toward the car.
        const dx = c.x - b.x;
        const dy = c.y - b.y;
        const dz = c.z - b.z;
        const d = Math.hypot(dx, dy, dz) || 1;
        if ((b.vx * dx + b.vy * dy + b.vz * dz) / d < 300) continue;
        // Read a pass to you, or an opponent's shot / hard hit coming your way.
        const passedToMe = prev.team === x.team && passes.some((q) => q.from === prev.key && q.to === x.key && Math.abs(q.t0 - prev.t) < 0.15);
        const theirStrike = prev.team !== x.team && (prev.label === 'shot' || prev.label === 'goal' || prev.action === 'shot' || Math.hypot(b.vx, b.vy, b.vz) >= T.preHit);
        if (!passedToMe && !theirStrike) continue;
        const isPass = passes.some((q) => q.from === x.key && Math.abs(q.t0 - x.t) < 0.1);
        const shot = x.label === 'shot' || x.label === 'goal' || x.action === 'shot';
        const threat = (x.value?.d ?? 0) >= 0.08;
        if (!shot && !isPass && !threat) continue;
        out.push({ t: x.t, touch: x, jumpAt: tj, from: prev.key, fromTeam: prev.team, what: shot ? 'shot' : isPass ? 'pass' : 'threat' });
    }
    return out;
}

// ───────────────────────── same ball ─────────────────────────

export interface Clash {
    t: number;
    team: 0 | 1;
    a: string;
    b: string;
}

/**
 * Two teammates both going for the same ball (the going test, within
 * sameBallWindow s of each other) around a touch, once per 2 s per team,
 * whatever the outcome. Intentional pinches and one passing to the other are
 * purposeful, not clashes.
 */
export function findClashes(tr: FrameTrack, touches: TpTouch[], pinches: Pinch[], passes: PassEv[]): Clash[] {
    const out: Clash[] = [];
    const last = [-Infinity, -Infinity];
    for (const x of touches) {
        if (x.kickoff || !x.span || x.t - x.span[0] < TEAMPLAY.kickoffSkip) continue;
        for (const team of [0, 1] as const) {
            if (x.t - last[team] < 2) continue;
            const mates = tr.players.filter((p) => p.team === team);
            if (mates.length < 2) continue;
            // When each teammate last passed the going test in the window.
            // (Not counting the half second after a player's own touch: that's them leaving the ball.)
            const goingAt = new Map<string, number>();
            for (let i = tr.at(x.t - T.sameBallWindow); i < tr.n && tr.t[i] <= x.t; i++) {
                if (!tr.isLive(i)) continue;
                const b = tr.ball(i);
                const ti = tr.t[i];
                for (const p of mates) {
                    if (touches.some((y) => y.key === p.key && y.t < ti && y.t >= ti - 0.5)) continue;
                    if (isGoing(tr.car(p.idx, i), b)) goingAt.set(p.key, ti);
                }
            }
            const going = mates.filter((p) => goingAt.has(p.key));
            if (going.length < 2) continue;
            const [a, b] = going.sort((p, q) => goingAt.get(q.key)! - goingAt.get(p.key)!);
            if (Math.abs(goingAt.get(a.key)! - goingAt.get(b.key)!) > T.sameBallWindow) continue;
            if (pinches.some((pp) => pp.team === team && pp.intentional && Math.abs(pp.t - x.t) <= 0.6)) continue;
            if (passes.some((q) => q.team === team && q.t0 >= x.t - 1 && q.t0 <= x.t + 0.3 && ((q.from === a.key && q.to === b.key) || (q.from === b.key && q.to === a.key)))) continue;
            // One followed the other up into a shot: a team play.
            if (touches.some((y) => y.team === team && y.t >= x.t - 0.05 && y.t <= x.t + 1.5 && (y.label === 'shot' || y.label === 'goal' || y.action === 'shot'))) continue;
            last[team] = x.t;
            out.push({ t: x.t, team, a: a.key, b: b.key });
        }
    }
    return out;
}

// ───────────────────────── per-game pair counts (chemistry inputs) ─────────────────────────

export interface PairStats {
    /** Player keys (sorted). */
    a: string;
    b: string;
    /** Eligible live frames (15 Hz, both present, kickoffs skipped). */
    frames: number;
    /** Clumping: frames counted (ball not at your goal), teammates < clump apart, same 3×3 cell. */
    clumpFrames: number;
    close: number;
    cell: number;
    /** Cover: frames with one of them coverDepth+ goal-side; opponent-possession frames and those with both ahead of the ball. */
    cover: number;
    oppPoss: number;
    bothAhead: number;
    /** Handoffs: challenges outside your own third, and how many had the other in the support band. */
    chal: number;
    backed: number;
    /** Same-ball clashes. */
    clashes: number;
    /** Link-up: passes between them, Σ chain weight, longest chain, xG set up for each other, good pinches, pre-jumps onto each other's pass. */
    passes: number;
    chainW: number;
    chainMax: number;
    setupXg: number;
    pinchGood: number;
    pinchMessy: number;
    prejump: number;
    /** In each other's way: team bumps, loose own-half balls both left, big-pad contention. */
    bumps: number;
    leaves: number;
    pads: number;
}

export interface TeamClip {
    t: number;
    kind: 'pinch' | 'chain' | 'clash' | 'prejump';
    keys: string[];
    /** Chain length (passes). */
    n?: number;
    good?: boolean;
    shot?: boolean;
}

export interface TeamPlayGame {
    team: 0 | 1;
    /** Seconds of eligible live play. */
    seconds: number;
    pairs: PairStats[];
    /** Trios (3v3): frames with the last man ≥ 2,000 uu goal-side of the ball. */
    trio?: { frames: number; lastMan: number };
    clips: TeamClip[];
    /** Chemistry v2 pillar counts (pillars.ts; parser v5+ analyses only). */
    pillars?: TeamPillars;
}

export interface TeamPlayInputs {
    tr: FrameTrack;
    touches: TpTouch[];
    passes: PassEv[];
    pinches: Pinch[];
    chains: Chain[];
    clashes: Clash[];
    preJumps: PreJump[];
    /** Setups: the passer's key, the shooter's key and the chance's xG. */
    setups: { key: string; w: string; xg: number }[];
    bumps: { t: number; a: string; b: string }[];
    /** Big-pad pickups: who, when, where (world). */
    bigPads: { t: number; key: string; x: number; y: number }[];
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function teamPlay(inp: TeamPlayInputs): TeamPlayGame[] {
    const { tr, touches } = inp;
    const out: TeamPlayGame[] = [];
    const cellOf = (x: number, y: number) => `${x < -1365 ? 0 : x > 1365 ? 2 : 1}${y < -THIRD ? 0 : y > THIRD ? 2 : 1}`;
    for (const team of [0, 1] as const) {
        const s = sgn(team);
        const mates = tr.players.filter((p) => p.team === team);
        if (mates.length < 2) continue;
        const pairs = new Map<string, PairStats & { ia: number; ib: number }>();
        for (let i = 0; i < mates.length; i++)
            for (let j = i + 1; j < mates.length; j++) {
                const [pa, pb] = mates[i].key < mates[j].key ? [mates[i], mates[j]] : [mates[j], mates[i]];
                pairs.set(pairKey(pa.key, pb.key), {
                    a: pa.key,
                    b: pb.key,
                    ia: pa.idx,
                    ib: pb.idx,
                    frames: 0,
                    clumpFrames: 0,
                    close: 0,
                    cell: 0,
                    cover: 0,
                    oppPoss: 0,
                    bothAhead: 0,
                    chal: 0,
                    backed: 0,
                    clashes: 0,
                    passes: 0,
                    chainW: 0,
                    chainMax: 0,
                    setupXg: 0,
                    pinchGood: 0,
                    pinchMessy: 0,
                    prejump: 0,
                    bumps: 0,
                    leaves: 0,
                    pads: 0
                });
            }
        const pairOf = (a: string, b: string) => pairs.get(pairKey(a, b));
        let seconds = 0;
        const trio = mates.length >= 3 ? { frames: 0, lastMan: 0 } : undefined;
        // Loose-ball episodes per pair.
        const loose = new Map<string, { t0: number; t1: number } | null>();
        const leaveEps: { key: string; t0: number; t1: number }[] = [];
        let ti = 0;
        for (let i = 0; i < tr.n; i++) {
            const t = tr.t[i];
            while (ti < touches.length && touches[ti].t <= t) ti++;
            const span = tr.isLive(i) ? tr.spanOf(t) : null;
            if (!span || t - span[0] < T.kickoffSkip) {
                for (const k of pairs.keys()) {
                    const ep = loose.get(k);
                    if (ep && ep.t1 - ep.t0 >= T.looseMin) leaveEps.push({ key: k, ...ep });
                    loose.set(k, null);
                }
                continue;
            }
            seconds += 1 / tr.hz;
            const b = tr.ball(i);
            const bny = b.y * s;
            const ballNearGoal = Math.hypot(b.x, b.y * s + HALF_LENGTH) < T.clumpGoalZone;
            const last = ti > 0 ? touches[ti - 1] : undefined;
            const oppPoss = !!last && last.team !== team && t - last.t <= 2.5 && last.span === span;
            const nobodyNear = tr.players.every((p) => {
                const c = tr.car(p.idx, i);
                return !c.present || dist3(c, b) > T.looseFree;
            });
            for (const [k, ps] of pairs) {
                const ca = tr.car(ps.ia, i);
                const cb = tr.car(ps.ib, i);
                if (!ca.present || !cb.present) continue;
                ps.frames++;
                const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
                if (!ballNearGoal) {
                    ps.clumpFrames++;
                    if (d < T.clump) ps.close++;
                    if (cellOf(ca.x, ca.y * s) === cellOf(cb.x, cb.y * s)) ps.cell++;
                }
                if (Math.min(ca.y * s, cb.y * s) < bny - T.coverDepth) ps.cover++;
                if (oppPoss) {
                    ps.oppPoss++;
                    if (ca.y * s > bny && cb.y * s > bny) ps.bothAhead++;
                }
                // Both leaving a loose ball in your half.
                const leaving =
                    bny < 0 &&
                    nobodyNear &&
                    dist3(ca, b) < T.looseNear &&
                    dist3(cb, b) < T.looseNear &&
                    closingSpeed(ca, b) < T.goingClose / 2 &&
                    closingSpeed(cb, b) < T.goingClose / 2;
                const ep = loose.get(k);
                if (leaving) loose.set(k, ep && t - ep.t1 <= 0.2 ? { t0: ep.t0, t1: t } : { t0: t, t1: t });
                else if (ep && t - ep.t1 > 0.2) {
                    if (ep.t1 - ep.t0 >= T.looseMin) leaveEps.push({ key: k, ...ep });
                    loose.set(k, null);
                }
            }
            if (trio) {
                const cars = mates.map((p) => tr.car(p.idx, i)).filter((c) => c.present);
                if (cars.length === mates.length) {
                    trio.frames++;
                    if (Math.min(...cars.map((c) => c.y * s)) < bny - 2000) trio.lastMan++;
                }
            }
        }
        for (const [k] of pairs) {
            const ep = loose.get(k);
            if (ep && ep.t1 - ep.t0 >= T.looseMin) leaveEps.push({ key: k, ...ep });
        }
        // A leave only counts when the opponents got there first.
        for (const ep of leaveEps) {
            const next = touches.find((x) => x.t > ep.t0);
            if (next && next.team !== team) pairs.get(ep.key)!.leaves++;
        }
        // Handoffs: each challenge outside your own third (one per player per second).
        const lastChal = new Map<string, number>();
        for (const x of touches) {
            if (x.team !== team || x.kickoff || !x.span || x.t - x.span[0] < T.kickoffSkip) continue;
            if (x.by * s < -THIRD) continue;
            if (x.t - (lastChal.get(x.key) ?? -Infinity) < 1) continue;
            lastChal.set(x.key, x.t);
            const i = tr.at(x.t);
            const me = mates.find((p) => p.key === x.key);
            if (!me) continue;
            for (const q of mates) {
                if (q.key === x.key) continue;
                const ps = pairOf(x.key, q.key)!;
                const sup = supportOf(tr, team, me.idx, q.idx, i);
                if (!sup) continue;
                ps.chal++;
                if (sup.inBand && sup.goalside && (sup.face == null || sup.face >= T.supportFace)) ps.backed++;
            }
        }
        for (const c of inp.clashes) if (c.team === team) pairOf(c.a, c.b)!.clashes++;
        for (const p of inp.passes) if (p.team === team) pairOf(p.from, p.to)!.passes++;
        for (const c of inp.chains) {
            if (c.team !== team) continue;
            // A chain between two players credits that pair; a three-player chain credits each pair by its own passes.
            const w = chainWeight(c);
            const links = new Map<string, number>();
            for (let i = 0; i + 1 < c.keys.length; i++) links.set(pairKey(c.keys[i], c.keys[i + 1]), (links.get(pairKey(c.keys[i], c.keys[i + 1])) ?? 0) + 1);
            for (const [k, n] of links) {
                const ps = pairs.get(k);
                if (!ps) continue;
                ps.chainW += (w * n) / c.len;
                ps.chainMax = Math.max(ps.chainMax, c.len);
            }
        }
        for (const u of inp.setups) {
            const ps = pairOf(u.key, u.w);
            if (ps && teamOfKey(tr, u.key) === team) ps.setupXg += u.xg;
        }
        for (const p of inp.pinches) {
            if (p.team !== team) continue;
            const ps = pairOf(p.a, p.b)!;
            if (p.good) ps.pinchGood++;
            else if (!p.intentional) ps.pinchMessy++;
        }
        for (const p of inp.preJumps) if (p.touch.team === team && p.fromTeam === team && p.from && p.from !== p.touch.key) pairOf(p.from, p.touch.key)!.prejump++;
        for (const bp of inp.bumps) {
            const ps = pairOf(bp.a, bp.b);
            if (ps && teamOfKey(tr, bp.a) === team) ps.bumps++;
        }
        // Big-pad contention: someone took a big pad with the teammate within padNear of it within padWindow s.
        for (const pk of inp.bigPads) {
            if (teamOfKey(tr, pk.key) !== team) continue;
            const pad = BIG_PADS.reduce((a, q) => (Math.hypot(q[0] - pk.x, q[1] - pk.y) < Math.hypot(a[0] - pk.x, a[1] - pk.y) ? q : a));
            for (const q of mates) {
                if (q.key === pk.key) continue;
                let near = false;
                for (let i = tr.at(pk.t - T.padWindow); i < tr.n && tr.t[i] <= pk.t + T.padWindow && !near; i++) {
                    const c = tr.car(q.idx, i);
                    near = c.present && Math.hypot(c.x - pad[0], c.y - pad[1]) < T.padNear;
                }
                if (near) pairOf(pk.key, q.key)!.pads++;
            }
        }
        // Example clips: good pinches, the longest chains, clashes, pre-jumps onto a teammate's pass.
        const clips: TeamClip[] = [
            ...inp.pinches.filter((p) => p.team === team).map((p) => ({ t: p.t, kind: 'pinch' as const, keys: [p.a, p.b], good: p.good })),
            ...inp.chains.filter((c) => c.team === team && c.len >= 2).map((c) => ({ t: c.t0, kind: 'chain' as const, keys: [...new Set(c.keys)], n: c.len, shot: c.shot })),
            ...inp.clashes.filter((c) => c.team === team).map((c) => ({ t: c.t, kind: 'clash' as const, keys: [c.a, c.b] })),
            ...inp.preJumps
                .filter((p) => p.touch.team === team && p.fromTeam === team && p.from)
                .map((p) => ({ t: p.jumpAt, kind: 'prejump' as const, keys: [p.from!, p.touch.key] }))
        ].sort((a, b) => a.t - b.t);
        out.push({
            team,
            seconds: Math.round(seconds * 10) / 10,
            pairs: [...pairs.values()].map((p) => {
                const out: PairStats & { ia?: number; ib?: number } = { ...p, setupXg: Math.round(p.setupXg * 1000) / 1000, chainW: Math.round(p.chainW * 100) / 100 };
                delete out.ia;
                delete out.ib;
                return out;
            }),
            trio,
            clips: clips.map((c) => ({ ...c, t: Math.round(c.t * 100) / 100 }))
        });
    }
    return out;
}

const teamOfKey = (tr: FrameTrack, k: string) => tr.players.find((p) => p.key === k)?.team ?? null;
