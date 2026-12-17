/**
 * Chemistry v2 inputs: per team per game, the counts behind the seven pillars
 * (chemistry.ts turns them into rates, standardises and models them). Each
 * component is stored as [numerator, denominator] so it can be pooled over
 * games as a rate per opportunity; components measured frame by frame are
 * also kept per context bin (phase × ball third × score state) so chemistry
 * can compare a team with what an average team does in the same situations.
 *
 * Built at ingest from the frame track, the parser v5 event feed and ball
 * predictions, and time to ball (ttb.ts). Frames where a teammate is demoed
 * (until 1.5 s after the respawn) or confirmed away from the controls, and
 * the first 3 s of each kickoff, are left out of every frame-based share.
 *
 * In 2v2 the team is the pair. In 3v3 the frame-based shares are team-level
 * and credited to every pair in it; trios get two extra measures of their own
 * (triangle shape and challenge order).
 */
import type { BallTouch, DecodedGameEvents } from '../parser/events';
import { FrameTrack, HALF_LENGTH, THIRD, dist3, sgn } from './track';
import { pathFrom, timeToPoint } from './ttb';
import { approachOf, type CarEv, type Chain, type Clash, type PassEv, type Pinch, type PreJump, type TpTouch, type TtbAt, BIG_PADS } from './teamplay';
import { teamValue } from './value';

export const PILLAR_KEYS = ['structure', 'rotation', 'defending', 'linkup', 'transitions', 'resources', 'results'] as const;
export type PillarKey = (typeof PILLAR_KEYS)[number];

/** Every measured component, by pillar (results is the ridge residual, computed in chemistry.ts). */
export const COMPONENT_KEYS = [
    // A structure
    'lastMan',
    'dives',
    'openNet',
    'support',
    'beatBoth',
    'shape',
    // B rotation & challenge order
    'rightMan',
    'clashes',
    'hesitate',
    'ballSide',
    'backPost',
    'handover',
    'stale',
    // C defending together
    'stagger',
    'stall',
    'cover',
    'bothNet',
    'entryXg',
    // D link-up & pressure
    'passValue',
    'passSpace',
    'centres',
    'backboard',
    'clearMate',
    'balance',
    'pinch',
    'pressure',
    'secondBall',
    'turnTaking',
    // E transitions
    'restDepth',
    'recover',
    'dangerAfter',
    'counterTime',
    'counterNum',
    // F resources & set plays
    'bothLow',
    'lowCover',
    'padTheft',
    'detour',
    'starve',
    'kickoffGo',
    'kickoffValue',
    'teamBumps'
] as const;
export type ComponentKey = (typeof COMPONENT_KEYS)[number];

/** Frame-based components also kept per context bin. */
export const BINNED: readonly ComponentKey[] = ['lastMan', 'openNet', 'shape', 'stagger', 'bothNet', 'bothLow'];
/** 3 phases (ours / theirs / loose) × 3 ball thirds (own / middle / theirs) × 3 score states (behind / level / ahead). */
export const N_BINS = 27;

export interface PillarClip {
    t: number;
    pillar: PillarKey;
    comp: ComponentKey;
    good: boolean;
    /** Player keys involved (GamePlayer ids once stored). */
    keys: string[];
    /** How clear an example it is (bigger = better example). */
    s: number;
}

export interface PlayerRole {
    /** Live eligible frames, frames as the team's quickest to the ball, frames as the deepest. */
    frames: number;
    first: number;
    last: number;
    /** Kickoff roles from the first 2 s: went for the ball, cheated up, went for boost, stayed back. */
    ko: { go: number; cheat: number; boost: number; back: number };
}

export interface TeamPillars {
    v: 1;
    /** Component → [numerator, denominator] (per-5-minute rates use seconds / 300 as the denominator). */
    c: Partial<Record<ComponentKey, [number, number]>>;
    /** Binned components: [num₀, den₀, num₁, den₁, …] over N_BINS. */
    bins: Partial<Record<ComponentKey, number[]>>;
    roles: Record<string, PlayerRole>;
    clips: PillarClip[];
    /** In the 60 s after each goal against: seconds, last-man dives, same-ball clashes, open-net frames. */
    after: { secs: number; dives: number; clashes: number; open: number };
    /** The rest of the game, same measures (the baseline). */
    base: { secs: number; dives: number; clashes: number; open: number };
    /** 3v3: frames, frames in a triangle (≥ 1,500 deep and wide), challenge-order checks and violations. */
    trio?: { frames: number; triangle: number; order: number; orderBad: number };
}

export interface PillarInputs {
    tr: FrameTrack;
    touches: (TpTouch & { pre?: number })[];
    passes: PassEv[];
    chains: Chain[];
    clashes: Clash[];
    pinches: Pinch[];
    preJumps: PreJump[];
    ce: (CarEv | null)[];
    ttbAt: TtbAt;
    gev: DecodedGameEvents | null;
    btOf: Map<TpTouch, BallTouch>;
    isAway: (key: string, t0: number, t1?: number) => boolean;
    /** Shot / goal events (the game's timeline), by team. */
    shots: { t: number; key: string; team: 0 | 1 }[];
    goals: { t: number; key: string; team: 0 | 1 }[];
    /** Big-pad pickups: who, when, where, and whether it was in the opponents' half (a steal). */
    bigPads: { t: number; key: string; x: number; y: number; steal: boolean }[];
    /** Kickoffs: first touch time, and when cars were released. */
    kickoffs: { tf: number; go: number }[];
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const NEVER = 4.5;

export function pillarCounts(inp: PillarInputs): Map<0 | 1, TeamPillars> {
    const { tr, touches, ttbAt, gev, btOf } = inp;
    const out = new Map<0 | 1, TeamPillars>();
    const pIdx = new Map(tr.players.map((p) => [p.key, p]));
    const is3 = tr.players.filter((p) => p.team === 0).length >= 3;
    const sameSpan = (a: TpTouch, b: TpTouch | undefined) => !!b && a.span === b.span;

    for (const team of [0, 1] as const) {
        const s = sgn(team);
        const o = (1 - team) as 0 | 1;
        const mates = tr.players.filter((p) => p.team === team);
        if (mates.length < 2) continue;
        const opps = tr.players.filter((p) => p.team === o);
        const c: TeamPillars['c'] = {};
        const add = (k: ComponentKey, n: number, d: number) => {
            const v = c[k] ?? [0, 0];
            v[0] += n;
            v[1] += d;
            c[k] = v;
        };
        const bins: TeamPillars['bins'] = {};
        const addBin = (k: ComponentKey, b: number, n: number) => {
            const arr = bins[k] ?? (bins[k] = new Array<number>(2 * N_BINS).fill(0));
            arr[2 * b] += n;
            arr[2 * b + 1] += 1;
        };
        const roles: Record<string, PlayerRole> = {};
        for (const p of mates) roles[p.key] = { frames: 0, first: 0, last: 0, ko: { go: 0, cheat: 0, boost: 0, back: 0 } };
        const clips: PillarClip[] = [];
        const clip = (t: number, pillar: PillarKey, comp: ComponentKey, good: boolean, keys: string[], sc: number) => clips.push({ t: Math.round(t * 100) / 100, pillar, comp, good, keys, s: r3(sc) });
        const after = { secs: 0, dives: 0, clashes: 0, open: 0 };
        const base = { secs: 0, dives: 0, clashes: 0, open: 0 };
        const goalsAgainst = inp.goals.filter((g) => g.team === o).map((g) => g.t);
        const inAfter = (t: number) => goalsAgainst.some((g) => t > g && t <= g + 60);
        const trio = is3 ? { frames: 0, triangle: 0, order: 0, orderBad: 0 } : undefined;
        const goal = { x: 0, y: -s * (HALF_LENGTH - 200), z: 17 };
        const toGoal = (pt: { x: number; y: number }) => Math.hypot(pt.x, pt.y * s + HALF_LENGTH);
        /** Seconds for the ball to reach your goal: distance over its speed toward it, at least attacker pace (1,400). */
        const ballToGoal = (i: number) => {
            const b = tr.ball(i);
            const d = toGoal(b);
            const ux = -b.x / Math.max(1, d);
            const uy = (-s * HALF_LENGTH - b.y) / Math.max(1, d);
            return d / Math.max(1400, b.vx * ux + b.vy * uy);
        };
        const deepestAt = (i: number) => {
            let best: (typeof mates)[number] | null = null;
            for (const p of mates) {
                const car = tr.car(p.idx, i);
                if (car.present && (!best || car.y * s < tr.car(best.idx, i).y * s)) best = p;
            }
            return best;
        };

        // ── frames ──
        let seconds = 0;
        const respawnUntil = new Map<number, number>();
        const wasPresent = new Map<number, boolean>();
        let ti = 0;
        let press: { t0: number; t1: number } | null = null;
        let pressSecs = 0;
        const closePress = () => {
            if (press && press.t1 - press.t0 >= 3) {
                pressSecs += press.t1 - press.t0;
                clip(press.t0, 'linkup', 'pressure', true, mates.map((m) => m.key), press.t1 - press.t0);
            }
            press = null;
        };
        let staggerRun: { t0: number; t1: number } | null = null;
        let netRun: { t0: number; t1: number } | null = null;
        let openRun: { t0: number; t1: number } | null = null;
        const runClose = (run: { t0: number; t1: number } | null, pillar: PillarKey, comp: ComponentKey, good: boolean, min: number) => {
            if (run && run.t1 - run.t0 >= min) clip(run.t0, pillar, comp, good, mates.map((m) => m.key), run.t1 - run.t0);
        };
        for (let i = 0; i < tr.n; i++) {
            const t = tr.t[i];
            for (const p of mates) {
                const present = tr.car(p.idx, i).present;
                if (present && wasPresent.get(p.idx) === false) respawnUntil.set(p.idx, t + 1.5);
                wasPresent.set(p.idx, present);
            }
            while (ti < touches.length && touches[ti].t <= t) ti++;
            const span = tr.isLive(i) ? tr.spanOf(t) : null;
            const skip =
                !span ||
                t - span[0] < 3 ||
                mates.some((p) => !tr.car(p.idx, i).present || t < (respawnUntil.get(p.idx) ?? -Infinity) || inp.isAway(p.key, t));
            if (skip) {
                closePress();
                runClose(staggerRun, 'defending', 'stagger', true, 0.8);
                runClose(netRun, 'defending', 'bothNet', false, 2);
                runClose(openRun, 'structure', 'openNet', false, 1);
                staggerRun = netRun = openRun = null;
                continue;
            }
            const dt = 1 / tr.hz;
            seconds += dt;
            const b = tr.ball(i);
            const bny = b.y * s;
            const last = ti > 0 ? touches[ti - 1] : undefined;
            const fresh = !!last && last.span === span && t - last.t <= 2.5;
            const phase = fresh ? (last!.team === team ? 0 : 1) : 2;
            const third = bny < -THIRD ? 0 : bny > THIRD ? 2 : 1;
            let gf = 0;
            let ga = 0;
            for (const g of inp.goals) {
                if (g.t >= t) continue;
                if (g.team === team) gf++;
                else ga++;
            }
            const score = gf < ga ? 0 : gf === ga ? 1 : 2;
            const bin = phase * 9 + third * 3 + score;
            const cars = mates.map((p) => ({ p, car: tr.car(p.idx, i) }));
            const deep = cars.reduce((a, x) => (x.car.y * s < a.car.y * s ? x : a));
            const row = ttbAt(i);
            const first = cars.reduce((a, x) => ((row[x.p.idx] ?? NEVER) < (row[a.p.idx] ?? NEVER) ? x : a));
            for (const x of cars) {
                const r = roles[x.p.key];
                r.frames++;
                if (x === first) r.first++;
                if (x === deep) r.last++;
            }
            const window = inAfter(t) ? after : base;
            window.secs += dt;
            // A: last-man security (whenever you don't have it).
            if (phase !== 0) {
                const ahead = bny - deep.car.y * s >= (is3 ? 2000 : 1500);
                const back = ahead ? timeToPoint(deep.car, goal) : null;
                const ok = ahead && back != null && back < ballToGoal(i);
                addBin('lastMan', bin, ok ? 1 : 0);
            }
            // A: open net: everyone upfield of the ball while they have it.
            const open = phase === 1 && cars.every((x) => x.car.y * s > bny);
            addBin('openNet', bin, open ? 1 : 0);
            if (open) {
                window.open++;
                if (openRun && t - openRun.t1 <= 0.2) openRun.t1 = t;
                else {
                    runClose(openRun, 'structure', 'openNet', false, 1);
                    openRun = { t0: t, t1: t };
                }
            } else if (openRun && t - openRun.t1 > 0.2) {
                runClose(openRun, 'structure', 'openNet', false, 1);
                openRun = null;
            }
            // A: shape for the phase: spread out (not stretched) with it, compact and goal-side without it.
            let spread = 0;
            let np = 0;
            for (let a = 0; a < cars.length; a++)
                for (let k = a + 1; k < cars.length; k++) {
                    spread += Math.hypot(cars[a].car.x - cars[k].car.x, cars[a].car.y - cars[k].car.y);
                    np++;
                }
            spread /= Math.max(1, np);
            const shapeOk =
                phase === 0 ? spread >= 1500 && spread <= 4500 : phase === 1 ? spread >= 800 && spread <= 3500 && deep.car.y * s < bny : spread >= 1000 && spread <= 4000;
            addBin('shape', bin, shapeOk ? 1 : 0);
            // C: stagger, both in net (their ball in your half).
            if (phase === 1 && bny < 0) {
                const near = cars.find((x) => (row[x.p.idx] ?? NEVER) < 1);
                const farPost = cars.find(
                    (x) =>
                        x !== near &&
                        x.car.y * s < bny &&
                        Math.hypot(x.car.x - b.x, x.car.y - b.y) >= 1500 &&
                        (Math.sign(x.car.x) !== Math.sign(b.x) || Math.abs(x.car.x) < 900)
                );
                const stag = !!near && !!farPost;
                addBin('stagger', bin, stag ? 1 : 0);
                if (stag) {
                    if (staggerRun && t - staggerRun.t1 <= 0.2) staggerRun.t1 = t;
                    else {
                        runClose(staggerRun, 'defending', 'stagger', true, 0.8);
                        staggerRun = { t0: t, t1: t };
                    }
                } else if (staggerRun && t - staggerRun.t1 > 0.2) {
                    runClose(staggerRun, 'defending', 'stagger', true, 0.8);
                    staggerRun = null;
                }
            }
            if (phase === 1) {
                const net = cars.every((x) => Math.abs(x.car.x) < 1300 && x.car.y * s < -(HALF_LENGTH - 820));
                addBin('bothNet', bin, net ? 1 : 0);
                if (net) {
                    if (netRun && t - netRun.t1 <= 0.2) netRun.t1 = t;
                    else {
                        runClose(netRun, 'defending', 'bothNet', false, 2);
                        netRun = { t0: t, t1: t };
                    }
                } else if (netRun && t - netRun.t1 > 0.2) {
                    runClose(netRun, 'defending', 'bothNet', false, 2);
                    netRun = null;
                }
                // F: everyone low on boost while they have it.
                addBin('bothLow', bin, cars.every((x) => x.car.boost < 25) ? 1 : 0);
            }
            // F: low-boost cover: one of you near empty, another with boost and goal-side.
            const low = cars.find((x) => x.car.boost < 20);
            if (low) add('lowCover', cars.some((x) => x !== low && x.car.boost >= 40 && x.car.y * s < bny) ? 1 : 0, 1);
            // D: pressure spells: the ball in their half and yours (or loose off your touch) for 3+ s.
            const ours = !!last && last.team === team && last.span === span;
            if (bny > 0 && ours) {
                if (press && t - press.t1 <= 0.2) press.t1 = t;
                else {
                    closePress();
                    press = { t0: t, t1: t };
                }
            } else closePress();
            // 3v3: triangle shape.
            if (trio) {
                trio.frames++;
                const ys = cars.map((x) => x.car.y);
                const xs = cars.map((x) => x.car.x);
                if (Math.max(...ys) - Math.min(...ys) >= 1500 && Math.max(...xs) - Math.min(...xs) >= 1500) trio.triangle++;
            }
        }
        closePress();
        runClose(staggerRun, 'defending', 'stagger', true, 0.8);
        runClose(netRun, 'defending', 'bothNet', false, 2);
        runClose(openRun, 'structure', 'openNet', false, 1);
        const per5 = seconds / 300;
        add('pressure', pressSecs, per5);

        // ── challenges (team touches outside kickoffs, one per player per second) ──
        const mine = touches.filter((x) => x.team === team && !x.kickoff && x.span && x.t - x.span[0] >= 3);
        const lastChal = new Map<string, number>();
        let prevChal: TpTouch | null = null;
        let dives = 0;
        let stale = 0;
        for (const x of mine) {
            if (x.t - (lastChal.get(x.key) ?? -Infinity) < 1) continue;
            lastChal.set(x.key, x.t);
            const me = pIdx.get(x.key)!;
            const others = mates.filter((p) => p.key !== x.key);
            const i5 = tr.at(x.t - 0.5);
            const row = ttbAt(i5);
            const deep = deepestAt(i5);
            const myT = row[me.idx] ?? NEVER;
            const bestOther = others.reduce<{ p: (typeof others)[number]; t: number } | null>((a, p) => {
                const v = row[p.idx] ?? NEVER;
                return !a || v < a.t ? { p, t: v } : a;
            }, null);
            if (!bestOther) continue;
            // B: right man: the quickest went, or a non-last man about as quick as the quickest.
            const lowest = Math.min(myT, bestOther.t);
            const right = myT <= lowest + 1e-6 || (deep?.key !== x.key && myT - lowest <= 0.3);
            add('rightMan', right ? 1 : 0, 1);
            if (trio) {
                trio.order++;
                if (deep?.key === x.key && bestOther.t + 0.3 < myT) trio.orderBad++;
            }
            if (!right && myT - lowest > 0.6) clip(x.t, 'rotation', 'rightMan', false, [x.key, bestOther.p.key], myT - lowest);
            // B: stale first man: the same player challenging again while a teammate was quicker.
            if (prevChal && prevChal.key === x.key && x.t - prevChal.t <= 3 && bestOther.t + 0.2 < myT) {
                stale++;
                clip(x.t, 'rotation', 'stale', false, [x.key, bestOther.p.key], myT - bestOther.t);
            }
            prevChal = x;
            // A: last-man dive: the deepest player commits while the teammate is too far from goal to cover.
            const i3 = tr.at(x.t - 0.3);
            if (deep?.key === x.key && x.by * s > -THIRD) {
                const a = approachOf(tr, inp.ce[me.idx], me.idx, x.t - 0.8, x.t + 0.1);
                if (a?.committed) {
                    const cover = Math.min(...others.map((p) => timeToPoint(tr.car(p.idx, i3), goal) ?? NEVER));
                    if (cover - ballToGoal(i3) > 0.5) {
                        dives++;
                        (inAfter(x.t) ? after : base).dives++;
                        clip(x.t, 'structure', 'dives', false, [x.key], cover - ballToGoal(i3));
                    }
                }
            }
            // A: support in time: the teammate 0.8–2.0 s from where the ball is going, and off to the side.
            const bt = btOf.get(x);
            const spot = bt && bt.after.kind !== 'goal' ? bt.after.at : tr.ball(tr.at(x.t + 0.5));
            const iX = tr.at(x.t);
            const supT = Math.min(...others.map((p) => timeToPoint(tr.car(p.idx, iX), spot) ?? NEVER));
            const lateral = Math.max(...others.map((p) => Math.abs(tr.car(p.idx, iX).x - spot.x)));
            const goodSup = supT >= 0.8 && supT <= 2.0 && lateral >= 600;
            add('support', goodSup ? 1 : 0, 1);
            // Lost it: the opponents touch next, within 1.5 s.
            const k = touches.indexOf(x);
            const next = sameSpan(x, touches[k + 1]) ? touches[k + 1] : undefined;
            if (next && next.team === o && next.t - x.t <= 1.5) {
                // A: one touch beats both: 0.6 s after their touch, all of you upfield of the ball.
                const j = tr.at(next.t + 0.6);
                const bj = tr.ball(j).y * s;
                const beaten = mates.every((p) => tr.car(p.idx, j).present && tr.car(p.idx, j).y * s > bj);
                add('beatBoth', beaten ? 1 : 0, 1);
                if (beaten) clip(next.t, 'structure', 'beatBoth', false, mates.map((m) => m.key), 1);
                // C: cover after a lost challenge in your half: a teammate touches within 2 s.
                if (x.by * s < 0) {
                    const covered = touches.some((y) => y.team === team && y.key !== x.key && y.t > next.t && y.t <= x.t + 2);
                    add('cover', covered ? 1 : 0, 1);
                    if (covered) clip(x.t, 'defending', 'cover', true, mates.map((m) => m.key), 1);
                }
            }
            // B: rotating out after the challenge: ball-side (across the teammate's path) or to the back post.
            const j0 = tr.at(x.t + 0.3);
            const j1 = tr.at(x.t + 2);
            const c0 = tr.car(me.idx, j0);
            const c1 = tr.car(me.idx, j1);
            if (c0.present && c1.present && c0.y * s - c1.y * s >= 500) {
                // Ball-side: from 0.8 s on, your path back cuts through the corridor between the ball and
                // your teammate (the half of it nearer the teammate), i.e. across their line to the ball.
                let ballSide = false;
                for (const p of others) {
                    for (let j = tr.at(x.t + 0.8); j <= j1 && !ballSide; j++) {
                        const m = tr.car(p.idx, j);
                        const cc = tr.car(me.idx, j);
                        const bj = tr.ball(j);
                        if (!m.present || !cc.present) continue;
                        const { d, u } = segDistU(cc.x, cc.y, bj.x, bj.y, m.x, m.y);
                        if (d < 800 && u > 0.5 && u < 0.95 && Math.hypot(m.x - bj.x, m.y - bj.y) > 1200) ballSide = true;
                    }
                }
                add('ballSide', ballSide ? 1 : 0, 1);
                if (ballSide) clip(x.t, 'rotation', 'ballSide', false, [x.key], 1);
                // Back post: first sample back in your third, on the far side of the ball (or the middle of the goal).
                for (let j = j0; j < tr.n && tr.t[j] <= x.t + 4; j++) {
                    const cc = tr.car(me.idx, j);
                    if (!cc.present || cc.y * s >= -THIRD) continue;
                    const bx = tr.ball(j).x;
                    const far = Math.abs(bx) < 500 || Math.sign(cc.x) !== Math.sign(bx) || Math.abs(cc.x) < 300;
                    add('backPost', far ? 1 : 0, 1);
                    if (far) clip(x.t, 'rotation', 'backPost', true, [x.key], 1);
                    break;
                }
            }
        }
        add('dives', dives, per5);
        add('stale', stale, per5);
        const clashes = inp.clashes.filter((x) => x.team === team);
        for (const x of clashes) {
            (inAfter(x.t) ? after : base).clashes++;
            clip(x.t, 'rotation', 'clashes', false, [x.a, x.b], 1);
        }
        add('clashes', clashes.length, per5);

        // B: handover: your challenge, they touch it, then a teammate's challenge: the gap.
        for (let k = 0; k + 2 < touches.length; k++) {
            const a = touches[k];
            if (a.team !== team || a.kickoff) continue;
            const between = touches[k + 1];
            if (!sameSpan(a, between) || between.team !== o) continue;
            const nxt = touches.slice(k + 2).find((y) => y.team === team && y.span === a.span);
            if (!nxt || nxt.key === a.key || nxt.t - a.t > 5) continue;
            add('handover', nxt.t - a.t, 1);
        }

        // B: hesitations: a loose ball both of you could reach within 1.2 s, nobody of yours went, they got there first.
        let hes = 0;
        for (let k = 1; k < touches.length; k++) {
            const y = touches[k];
            const prev = touches[k - 1];
            if (!sameSpan(prev, y) || y.kickoff || y.t - prev.t < 1 || y.team !== o) continue;
            const iS = tr.at(Math.max(prev.t + 0.25, y.t - 1.2));
            const row = ttbAt(iS);
            const quick = mates.filter((p) => (row[p.idx] ?? NEVER) < 1.2);
            if (quick.length < 2) continue;
            const pre = row[pIdx.get(y.key)!.idx] ?? NEVER;
            if (Math.min(...quick.map((p) => row[p.idx]!)) > pre) continue; // they were quicker anyway
            // Neither committed: no jump or flip at it, not already in the air going for it.
            const tS = tr.t[iS];
            if (quick.some((p) => !tr.car(p.idx, iS).grounded || approachOf(tr, inp.ce[p.idx], p.idx, tS, y.t)?.takeoff)) continue;
            hes++;
            clip(y.t, 'rotation', 'hesitate', false, quick.map((p) => p.key), 1.2 - Math.min(...quick.map((p) => row[p.idx]!)));
        }
        add('hesitate', hes, per5);

        // C: outnumbered: their ball in your half with one of you goal-side and at least two of them in your half.
        let outRun: number | null = null;
        for (let i = 0; i < tr.n; i++) {
            const t = tr.t[i];
            if (!tr.isLive(i)) {
                outRun = null;
                continue;
            }
            const b = tr.ball(i);
            const bny = b.y * s;
            const ahead = mates.filter((p) => tr.car(p.idx, i).present && tr.car(p.idx, i).y * s < bny).length;
            const them = opps.filter((p) => tr.car(p.idx, i).present && tr.car(p.idx, i).y * s < 0).length;
            const out = bny < 0 && ahead === 1 && them >= 2;
            if (out && outRun == null) {
                outRun = t;
                const shot = [...inp.shots, ...inp.goals].some((e) => e.team === o && e.t > t && e.t <= t + 3);
                add('stall', shot ? 0 : 1, 1);
                if (!shot) clip(t, 'defending', 'stall', true, mates.map((m) => m.key), 1);
            } else if (!out) outRun = null;
        }

        // C: their entries into your third: how much the danger grew from the entry over 6 s.
        // F: last man detouring for a big pad during their entry into your half.
        {
            let wasIn = false;
            let wasHalf = false;
            let ti2 = 0;
            for (let i = 0; i < tr.n; i++) {
                const t = tr.t[i];
                while (ti2 < touches.length && touches[ti2].t <= t) ti2++;
                const last = ti2 > 0 ? touches[ti2 - 1] : undefined;
                const theirs = !!last && last.team === o && t - last.t <= 2.5 && tr.isLive(i);
                const bny = tr.ball(i).y * s;
                const inThird = theirs && bny < -THIRD;
                const inHalf = theirs && bny < 0;
                if (inThird && !wasIn) {
                    const v0 = teamValue(tr, o, i);
                    let peak = v0 ?? 0;
                    for (let j = i; j < tr.n && tr.t[j] <= t + 6 && tr.isLive(j); j++) peak = Math.max(peak, teamValue(tr, o, j) ?? 0);
                    if (v0 != null) add('entryXg', peak - v0, 1);
                }
                if (inHalf && !wasHalf) {
                    const deep = deepestAt(i);
                    const detour = !!deep && inp.bigPads.some((pk) => pk.key === deep.key && pk.t >= t && pk.t <= t + 3);
                    add('detour', detour ? 1 : 0, 1);
                    if (detour) clip(t, 'resources', 'detour', false, [deep!.key], 1);
                }
                wasIn = inThird;
                wasHalf = inHalf;
            }
        }

        // ── D: link-up ──
        const myPasses = inp.passes.filter((p) => p.team === team);
        let passVal = 0;
        let space = 0;
        for (const p of myPasses) {
            const x = touches.find((y) => y.key === p.from && Math.abs(y.t - p.t0) < 0.1);
            passVal += x?.value?.d ?? 0;
            const rcv = pIdx.get(p.to);
            if (!rcv) continue;
            const rc = tr.car(rcv.idx, tr.at(p.t1));
            const row = ttbAt(tr.at(p.t0 + 0.1));
            const oppBest = Math.min(...opps.map((q) => row[q.idx] ?? NEVER));
            if (rc.present && Math.hypot(rc.vx, rc.vy) > 1400 && (row[rcv.idx] ?? NEVER) < oppBest) {
                space++;
                clip(p.t0, 'linkup', 'passSpace', true, [p.from, p.to], oppBest - (row[rcv.idx] ?? NEVER));
            }
        }
        const longChains = inp.chains.filter((ch) => ch.team === team && ch.len >= 3).length;
        for (const ch of inp.chains) if (ch.team === team && ch.len >= 2) clip(ch.t0, 'linkup', 'passValue', true, [...new Set(ch.keys)], ch.len + (ch.shot ? 1 : 0));
        add('passValue', passVal + 0.05 * longChains, per5);
        add('passSpace', space, per5);
        // Pass balance: the less frequent direction over the more frequent, per pair.
        for (let a = 0; a < mates.length; a++)
            for (let k = a + 1; k < mates.length; k++) {
                const ab = myPasses.filter((p) => p.from === mates[a].key && p.to === mates[k].key).length;
                const ba = myPasses.filter((p) => p.from === mates[k].key && p.to === mates[a].key).length;
                if (ab + ba) add('balance', Math.min(ab, ba), Math.max(ab, ba));
            }
        const pinches = inp.pinches.filter((p) => p.team === team && p.good).length;
        const pre = inp.preJumps.filter((p) => p.touch.team === team && p.fromTeam === team).length;
        for (const p of inp.pinches) if (p.team === team && p.good) clip(p.t, 'linkup', 'pinch', true, [p.a, p.b], 2);
        add('pinch', pinches + 0.5 * pre, per5);
        // Centres (the game's counter, up to 3.5 s late): a teammate touches or shoots within 2 s of the centring touch.
        for (const cn of gev?.counters ?? []) {
            if (cn.kind !== 'centers' || cn.player == null) continue;
            const key = tr.players[cn.player]?.key;
            if (!key || pIdx.get(key)?.team !== team) continue;
            const x = [...touches].reverse().find((y) => y.key === key && y.t <= cn.t + 0.05 && y.t >= cn.t - 3.5);
            if (!x) continue;
            const conv = touches.some((y) => y.team === team && y.key !== key && y.t > x.t && y.t <= x.t + 2);
            add('centres', conv ? 1 : 0, 1);
            if (conv) clip(x.t, 'linkup', 'centres', true, [key], 1);
        }
        // Backboard follow-ups: a touch that hits their back wall above the goal, then a teammate's touch within 3 s.
        let bb = 0;
        for (const x of mine) {
            const b = btOf.get(x);
            if (!b || b.at.y * s < 0) continue;
            const hit = pathFrom(b.at, b.velOut, 2).some((pt) => pt.y * s >= HALF_LENGTH - 120 && (pt.z >= 700 || Math.abs(pt.x) > 1000));
            if (!hit) continue;
            if (touches.some((y) => y.team === team && y.key !== x.key && y.t > x.t + 0.2 && y.t <= x.t + 3)) {
                bb++;
                clip(x.t, 'linkup', 'backboard', true, [x.key], 1);
            }
        }
        add('backboard', bb, per5);
        // Clears to a teammate: a hard hit out of your third whose next touch is your teammate's.
        for (const x of mine) {
            const b = btOf.get(x);
            if (!b || b.at.y * s >= -THIRD || Math.hypot(b.velOut.x, b.velOut.y, b.velOut.z) < 1000) continue;
            const k = touches.indexOf(x);
            const next = sameSpan(x, touches[k + 1]) ? touches[k + 1] : undefined;
            if (!next || next.key === x.key) continue;
            add('clearMate', next.team === team ? 1 : 0, 1);
        }
        // Second balls after your shots: after their touch (save / block), your team gets it within 3 s.
        for (const sh of inp.shots.filter((e) => e.team === team)) {
            const strike = [...touches].reverse().find((y) => y.key === sh.key && y.t <= sh.t + 0.05 && y.t >= sh.t - 3.5);
            if (!strike) continue;
            const k = touches.indexOf(strike);
            const after2 = touches.slice(k + 1).filter((y) => y.span === strike.span && y.t <= strike.t + 3);
            const firstThem = after2.findIndex((y) => y.team === o);
            if (firstThem < 0) continue;
            const won = after2.slice(firstThem + 1).some((y) => y.team === team);
            add('secondBall', won ? 1 : 0, 1);
        }
        // Turn-taking: consecutive touches of yours (nobody of theirs between, ≤ 3 s apart) that switch player.
        for (let k = 0; k + 1 < touches.length; k++) {
            const a = touches[k];
            const b = touches[k + 1];
            if (a.team !== team || b.team !== team || !sameSpan(a, b) || b.t - a.t > 3 || a.kickoff) continue;
            add('turnTaking', a.key !== b.key ? 1 : 0, 1);
        }

        // ── E: transitions (possession flips from the game's own feed) ──
        const flips = (gev?.possession ?? []).filter((f) => !f.kickoff);
        for (let k = 0; k < flips.length; k++) {
            const f = flips[k];
            const i = tr.at(f.t);
            if (!tr.isLive(i) || mates.some((p) => !tr.car(p.idx, i).present)) continue;
            const bny = tr.ball(i).y * s;
            if (f.team === o) {
                // Rest defence: how far goal-side your deepest was, and how long until someone was 500+ goal-side.
                const deep = deepestAt(i)!;
                const depth = bny - tr.car(deep.idx, i).y * s;
                add('restDepth', Math.max(-3000, Math.min(5000, depth)), 1);
                let rec = 0;
                if (depth < 500) {
                    rec = 4;
                    for (let j = i; j < tr.n && tr.t[j] <= f.t + 4; j++) {
                        const bj = tr.ball(j).y * s;
                        if (mates.some((p) => tr.car(p.idx, j).present && tr.car(p.idx, j).y * s < bj - 500)) {
                            rec = tr.t[j] - f.t;
                            break;
                        }
                    }
                }
                add('recover', rec, 1);
                let peak = 0;
                for (let j = i; j < tr.n && tr.t[j] <= f.t + 5 && tr.isLive(j); j++) peak = Math.max(peak, teamValue(tr, o, j) ?? 0);
                add('dangerAfter', peak, 1);
                if (rec >= 2.5 && peak >= 0.3) clip(f.t, 'transitions', 'recover', false, mates.map((m) => m.key), rec);
            } else if (bny < 0) {
                // Counters: from winning it in your half to the ball in their third, and the numbers then.
                const lost = flips.slice(k + 1).find((g) => g.team === o);
                const until = Math.min(f.t + 8, lost ? lost.t : Infinity);
                let entry: number | null = null;
                for (let j = i; j < tr.n && tr.t[j] <= until; j++) {
                    if (!tr.isLive(j)) break;
                    if (tr.ball(j).y * s > THIRD) {
                        entry = j;
                        break;
                    }
                }
                add('counterTime', entry != null ? tr.t[entry] - f.t : 8, 1);
                if (entry != null) {
                    const b = tr.ball(entry);
                    const us = mates.filter((p) => tr.car(p.idx, entry!).present && dist3(tr.car(p.idx, entry!), b) < 3000).length;
                    const them = opps.filter((p) => tr.car(p.idx, entry!).present && tr.car(p.idx, entry!).y * s > b.y * s).length;
                    add('counterNum', us >= them ? 1 : 0, 1);
                    if (tr.t[entry] - f.t < 4 && us >= them) clip(f.t, 'transitions', 'counterTime', true, mates.map((m) => m.key), 4 - (tr.t[entry] - f.t));
                }
            }
        }

        // ── F: resources & set plays ──
        let theft = 0;
        for (const pk of inp.bigPads) {
            const p = pIdx.get(pk.key);
            if (!p || p.team !== team) continue;
            const iB = tr.at(pk.t - 0.2);
            if (tr.car(p.idx, iB).boost <= 60) continue;
            const pad = BIG_PADS.reduce((a, q) => (Math.hypot(q[0] - pk.x, q[1] - pk.y) < Math.hypot(a[0] - pk.x, a[1] - pk.y) ? q : a));
            const victim = mates.find((q) => {
                if (q.key === pk.key) return false;
                for (let j = tr.at(pk.t - 2); j < tr.n && tr.t[j] <= pk.t; j++) {
                    const m = tr.car(q.idx, j);
                    if (m.present && m.boost < 30 && Math.hypot(m.x - pad[0], m.y - pad[1]) < 1500) return true;
                }
                return false;
            });
            if (victim) {
                theft++;
                clip(pk.t, 'resources', 'padTheft', false, [pk.key, victim.key], 1);
            }
        }
        add('padTheft', theft, per5);
        add('starve', inp.bigPads.filter((pk) => pk.steal && pIdx.get(pk.key)?.team === team).length, per5);
        const teamBumps = (gev?.bumps ?? []).filter((bp) => bp.sameTeam && tr.players[bp.a]?.team === team);
        for (const bp of teamBumps) clip(bp.t, 'resources', 'teamBumps', false, [tr.players[bp.a].key, tr.players[bp.b].key], 1);
        add('teamBumps', teamBumps.length, per5);
        // Kickoffs: who went (within 1,000 uu of the ball just before the first touch: from the deep
        // spawns the taker needs ~2.8 s, so a fixed time after release misses them), roles, and where it left you.
        for (const ko of inp.kickoffs) {
            const iG = tr.at(ko.tf - 0.15);
            const b = tr.ball(iG);
            const goers = mates.filter((p) => tr.car(p.idx, iG).present && dist3(tr.car(p.idx, iG), b) < 1000);
            add('kickoffGo', goers.length === 1 ? 1 : 0, 1);
            if (goers.length !== 1) clip(ko.go, 'resources', 'kickoffGo', false, mates.map((m) => m.key), 1);
            for (const p of mates) {
                const r = roles[p.key].ko;
                if (goers.includes(p)) {
                    r.go++;
                    continue;
                }
                let pad = Infinity;
                let up = -Infinity;
                for (let j = tr.at(ko.go); j < tr.n && tr.t[j] <= ko.go + 2; j++) {
                    const m = tr.car(p.idx, j);
                    if (!m.present) continue;
                    for (const [px, py] of BIG_PADS) if (py * s < -3000) pad = Math.min(pad, Math.hypot(m.x - px, m.y - py));
                    up = Math.max(up, m.y * s);
                }
                if (pad < 700) r.boost++;
                else if (up > -2500) r.cheat++;
                else r.back++;
            }
            let sum = 0;
            let n = 0;
            for (let j = tr.at(ko.tf + 2); j < tr.n && tr.t[j] <= ko.tf + 3; j++) {
                if (!tr.isLive(j)) continue;
                const own = teamValue(tr, team, j);
                const th = teamValue(tr, o, j);
                if (own != null && th != null) {
                    sum += own - th;
                    n++;
                }
            }
            if (n) {
                add('kickoffValue', sum / n, 1);
                if (Math.abs(sum / n) >= 0.15) clip(ko.tf, 'resources', 'kickoffValue', sum > 0, mates.map((m) => m.key), Math.abs(sum / n));
            }
        }

        // Round everything for storage.
        for (const k of Object.keys(c) as ComponentKey[]) c[k] = [r3(c[k]![0]), r3(c[k]![1])];
        // Keep the clearest few examples per component and direction.
        const kept: PillarClip[] = [];
        const groups = new Map<string, PillarClip[]>();
        for (const cl of clips) (groups.get(`${cl.comp}${cl.good}`) ?? groups.set(`${cl.comp}${cl.good}`, []).get(`${cl.comp}${cl.good}`)!).push(cl);
        for (const list of groups.values()) kept.push(...list.sort((a, b) => b.s - a.s).slice(0, 3));
        out.set(team, {
            v: 1,
            c,
            bins,
            roles,
            clips: kept.sort((a, b) => a.t - b.t),
            after: { secs: Math.round(after.secs), dives: after.dives, clashes: after.clashes, open: after.open },
            base: { secs: Math.round(base.secs), dives: base.dives, clashes: base.clashes, open: base.open },
            trio
        });
    }
    return out;
}

/** Distance from point (px, py) to the segment (ax, ay)–(bx, by), and where along it (0 = a, 1 = b) the nearest point is. */
function segDistU(px: number, py: number, ax: number, ay: number, bx: number, by: number): { d: number; u: number } {
    const dx = bx - ax;
    const dy = by - ay;
    const L = dx * dx + dy * dy;
    const u = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
    return { d: Math.hypot(px - (ax + u * dx), py - (ay + u * dy)), u };
}
