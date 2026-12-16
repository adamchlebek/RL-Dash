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
import { FrameTrack, THIRD, closingSpeed, dist3, sgn, zoneOf, type Zone, HALF_LENGTH } from './track';
import { teamValue } from './value';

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
    'save',
    'created',
    'cleared',
    'won',
    'fifty',
    'demo',
    'boost',
    'result',
    'turnover',
    'looseTouch',
    'error',
    'outOfPlay',
    'doubleCommit',
    'overcommit',
    'caughtOut',
    'lastBack',
    'whiff',
    'demoed',
    'emptyTank',
    'bigMiss'
] as const;
export type MomentKind = (typeof MOMENT_KINDS)[number];

/**
 * Raw points (goal-equivalents). Priors: football action-value practice
 * (VAEP/OBV value every touch by ΔP(score) − ΔP(concede); losing the ball
 * costs more near your own goal; "error leading to goal" is the heaviest
 * single negative, as in SofaScore), RL coaching (double commits and last-man
 * over-commits only hurt when the opponent capitalises) and the scale of the
 * threat model (a goal ≈ 1.0, V moves ≤ ~0.3 on an ordinary touch).
 */
export const RATING_WEIGHTS = {
    /** Finishing: every goal gets goalBase + goalDifficulty·(1 − chance quality before the strike). */
    goalBase: 0.5,
    goalDifficulty: 0.5,
    gameWinner: 0.15,
    equalizer: 0.1,
    assist: 0.35,
    shotBase: 0.03,
    saveBase: 0.1,
    /** Multiplies every touch's ΔD (value added). */
    touchValue: 1.0,
    turnover: { def: -0.12, mid: -0.05, off: -0.015 } as Record<Zone, number>,
    won: { def: 0.06, mid: 0.05, off: 0.04 } as Record<Zone, number>,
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
    /** Beaten as last defender: base + k·(1 − chance quality), so soft goals cost more. */
    lastBackBase: -0.05,
    lastBackSoft: -0.25,
    lowBoostGoal: -0.04,
    whiff: -0.04,
    whiffOwnThird: -0.08,
    whiffShot: -0.08,
    win: 0.1,
    loss: -0.1,
    /** A clear chance (open net or ≥ 0.6 post-strike xG) that didn't go in. */
    bigMiss: -0.12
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
                    ownGoals: 0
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

    /** A defender's last touch put it in: the ball wasn't already going in (scorers' V < 0.5 just before). */
    const isOwnGoal = (x: Touch, scoringTeam: 0 | 1) => {
        // Touched at the same moment as an attacker's strike: a deflection, not an own goal.
        if (touches.some((y) => y.team === scoringTeam && y.t <= x.t && y.t >= x.t - 0.3)) return false;
        const i = liveAt(x.t - 0.12);
        const v = i == null ? null : teamValue(tr, scoringTeam, i);
        return v == null || v < 0.5;
    };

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
        const q = touch?.pre ?? 0.5;
        // Own goals (a defender redirected it in) still count for the credited scorer, but only the base.
        const lastAny = [...touches].reverse().find((y) => y.t <= g.t + 0.1 && y.t >= g.t - 8);
        const og = !!lastAny && lastAny.team !== g.team && isOwnGoal(lastAny, g.team);
        if (!ownGoal) push({ t: touch?.t ?? g.t, k: 'goal', d: og ? W.goalBase : W.goalBase + W.goalDifficulty * (1 - q), p: g.key, v: r3(q) });
        if (winner != null && g.team === winner) {
            winnerGoals++;
            if (winnerGoals === loserFinal + 1 && !ownGoal) push({ t: g.t, k: 'decisive', d: W.gameWinner, p: g.key, why: 'winner' });
        }
        if (score[0] === score[1] && !ownGoal) push({ t: g.t, k: 'decisive', d: W.equalizer, p: g.key, why: 'equalizer' });
    }
    for (const a of assists) {
        const touch = lastTouchBefore(a.key, a.t, 8);
        push({ t: touch?.t ?? a.t, k: 'assist', d: W.assist, p: a.key });
    }

    // ── shots & saves (claim their touches) ──
    for (const s of shots) {
        const touch = lastTouchBefore(s.key, s.t, 2.5);
        if (!touch || touch.label) continue;
        touch.label = 'shot';
        const dv = touch.value?.d ?? 0;
        push({ t: touch.t, k: 'shot', d: W.shotBase + Math.max(0, dv) * W.touchValue, p: s.key, v: r3(dv) });
    }
    for (const s of saves) {
        const touch = lastTouchBefore(s.key, s.t, 2.5);
        if (touch && touch.label) continue;
        if (touch) touch.label = 'save';
        const dv = touch?.value?.d ?? 0;
        push({ t: touch?.t ?? s.t, k: 'save', d: W.saveBase + Math.max(0, dv) * W.touchValue, p: s.key, v: r3(dv) });
    }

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
            push({ t: next.t, k: 'won', d: W.won[wz], p: next.key, why: wz, w: x.key });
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
        if (Math.abs(dv) < 0.005) continue;
        if (dv > 0) push({ t: x.t, k: x.value.own >= -x.value.opp ? 'created' : 'cleared', d: dv, p: x.key, v: r3(x.value.d) });
        else push({ t: x.t, k: 'looseTouch', d: dv, p: x.key, v: r3(x.value.d) });
    }

    // ── 50/50s ──
    for (const e of list('fifty_fifty')) {
        if (e.is_kickoff) continue;
        const wt = e.winning_team_is_team_0 === true ? 0 : e.winning_team_is_team_0 === false ? 1 : null;
        if (wt == null) continue;
        const t = num(e.start_time);
        const mid = vec(e.midpoint);
        for (const [key, team] of [
            [keyOf(e.team_zero_player), 0],
            [keyOf(e.team_one_player), 1]
        ] as [string, 0 | 1][]) {
            const own = zoneOf(mid.y * sgn(team)) === 'def';
            if (team === wt) push({ t, k: 'fifty', d: W.fiftyWin * (own ? W.fiftyOwnThird : 1), p: key, why: own ? 'won-def' : 'won' });
            else {
                const shot = shotOrGoalBy(wt as 0 | 1, t, t + 4);
                push({ t, k: 'fifty', d: W.fiftyLoss * (own ? W.fiftyOwnThird : 1) + (shot ? W.fiftyLossShot : 0), p: key, why: (own ? 'lost-def' : 'lost') + (shot ? '-shot' : '') });
            }
        }
    }

    const notes: EventNote[] = [];
    const misses: MissNote[] = [];

    // ── whiffs ──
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
        const cost = (own ? W.whiffOwnThird : W.whiff) + (shot ? W.whiffShot : 0);
        push({ t, k: 'whiff', d: cost, p: key, why: (own ? 'def' : 'mid') + (shot ? '-shot' : '') });
        notes.push({
            type: 'whiff',
            t,
            key,
            data: { ledTo: goal ? 'goal' : shotOrGoalBy(opp, t, t + 5) ? 'shot' : null, xg: r3(maxV(opp, t, t + 5)), cost: r3(cost), ownThird: own },
            tags: goal ? ['led_to_goal'] : []
        });
    }

    // ── demos ──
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
        push({ t, k: 'demo', d: W.demo + (involved ? W.demoInvolved : 0) + (chance ? W.demoChance : 0), p: a, w: v, why: chance ? 'chance' : involved ? 'involved' : '' });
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
                push({ t: tank.t0, k: 'emptyTank', d: W.emptyTank * dur, p: p.key, dur: Math.round(dur * 10) / 10 });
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
    const lastDouble = [-Infinity, -Infinity];
    const bumps = list('bump').filter((e) => e.is_team_bump === true);
    for (let k = 0; k < touches.length; k++) {
        const x = touches[k];
        if (x.kickoff) continue;
        const i = tr.at(x.t - 0.05);
        const iEarly = tr.at(x.t - 1.2);
        const b = tr.ball(i);
        for (const team of [0, 1] as const) {
            if (x.t - lastDouble[team] < 2) continue;
            const mates = tr.players.filter((p) => p.team === team);
            const going = mates.filter((p) => {
                const c = tr.car(p.idx, i);
                if (!c.present) return false;
                const d = dist3(c, b);
                return d <= 250 || (d <= 900 && closingSpeed(c, b) >= 400);
            });
            const bumped = bumps.some(
                (e) => Math.abs(num(e.time) - x.t) < 0.8 && teamOfKey(keyOf(e.initiator)) === team && teamOfKey(keyOf(e.victim)) === team
            );
            if (going.length < 2 && !bumped) continue;
            if (going.length < 2) continue;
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
            if (x.team === team && going.some((p) => p.key !== x.key && touchedRecently(p.key))) blamed = going.find((p) => p.key === x.key) ?? blamed;
            if (x.team !== team) {
                blamed = [...going].sort((a, c) => dist3(tr.car(c.idx, iEarly), tr.ball(iEarly)) - dist3(tr.car(a.idx, iEarly), tr.ball(iEarly)))[0];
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
                why: (bumped ? 'bump' : '') + (goal ? '-goal' : shot ? '-shot' : '')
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
        push({ t: x.t, k: 'overcommit', d: W.overcommit + (goal ? W.overcommitGoal : 0), p: x.key, why: goal ? 'goal' : 'shot' });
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
        const iq = liveAt(ts - 0.12);
        const quality = iq != null ? teamValue(tr, g.team, iq) : null;
        const defenders = tr.players.filter((p) => p.team === conceding).map((p) => ({ p, c: tr.car(p.idx, i) }));
        const toGoal = (c: { x: number; y: number }) => Math.hypot(c.x, c.y * s + HALF_LENGTH);
        // Last back = the defender nearest their own goal when it was struck.
        const deepest = defenders.filter(({ c }) => c.present).sort((a, c) => toGoal(a.c) - toGoal(c.c))[0];
        for (const { p, c } of defenders) {
            if (!c.present) continue; // demoed: handled with the demo
            // Caught upfield: clearly ahead of the ball, far from your goal and not on the ball.
            const upfield = c.y * s > bny + 500 && toGoal(c) > 3000 && Math.hypot(c.x - b.x, c.y - b.y) > 1000;
            if (upfield) push({ t: ts, k: 'caughtOut', d: W.caughtOut, p: p.key, v: quality != null ? r3(quality) : undefined });
            else if (deepest && deepest.p === p) {
                // Soft goals (low chance quality before the strike) cost the last defender more.
                const q = quality ?? 0.5;
                push({ t: ts, k: 'lastBack', d: W.lastBackBase + W.lastBackSoft * (1 - q), p: p.key, v: r3(q) });
            }
            if (c.boost < 10 && c.y * s < bny) push({ t: ts, k: 'emptyTank', d: W.lowBoostGoal, p: p.key, why: 'goal' });
        }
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
    const postXg = (x: Touch): number | null => {
        const k = touches.indexOf(x);
        const next = nextOf(k);
        if (goals.some((g) => g.team === x.team && g.t > x.t && g.t <= x.t + 0.4 && (!next || next.t > g.t))) return 1;
        const j = Math.max(x.t + 0.05, Math.min(x.t + 0.3, next ? next.t - 0.05 : x.t + 0.3));
        const i = liveAt(j);
        return i == null ? null : teamValue(tr, x.team, i);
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
        return Math.hypot(bx, by - HALF_LENGTH) < 5000;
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
    const flagMiss = (x: Touch, xgOn: number | null, open: boolean) => {
        // Censored: play stopped (time ran out) before it could go in or wide.
        if (x.span && x.span[1] - x.t < 2.5 && !goals.some((g) => g.t > x.t && g.t <= x.span![1] + 1)) return false;
        if (x.t - (lastMiss.get(x.key) ?? -Infinity) < 1.5) return false;
        lastMiss.set(x.key, x.t);
        st(x.key).openNetMisses++;
        push({ t: x.t, k: 'bigMiss', d: W.bigMiss, p: x.key, why: open ? 'open' : 'big', v: xgOn != null ? r3(xgOn) : undefined });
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
            if (!scored && !stopped && untouched && !teamScored && ((xgOn ?? 0) >= 0.6 || (open && (xgOn ?? 0) >= 0.35)) && flagMiss(x, xgOn, open)) tags.push('open_net_miss');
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
        if (xgOn == null || xgOn < 0.25) continue;
        const open = openNet(x.team, tr.at(x.t + 0.15));
        if (!(xgOn >= 0.6 || (open && xgOn >= 0.35))) continue;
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
    return { moments, stats, model: tr.hasThreat ? 'trained' : 'fallback', notes, misses };
}
