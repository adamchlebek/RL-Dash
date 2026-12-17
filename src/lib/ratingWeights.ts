/**
 * Learned component weights: the rating self-tunes to the group's own games.
 *
 * A play-by-play rating is start + scale × Σ_k part_k (raw points per rating
 * line, in goal-equivalents). Here every learnable line k gets a multiplier
 * m_k (default 1.0, the hand-set weights), fitted so that the team's summed,
 * weighted points best predict the game's goal difference:
 *
 *     goal diff_g ≈ α · Σ_k m_k · (team A's points_k − team B's points_k)_g
 *
 * α is a free overall slope (the rating isn't exactly 1 point = 1 goal), so
 * the multipliers only change the *mix* of lines, never the overall scale (the
 * calibration fixes that afterwards).
 *
 * Safety, because a few dozen games are very little data:
 *  - Outcome-accounting lines (FIXED_KINDS: goals, assists, result, goals
 *    against) stay at 1.0. They'd "predict" the goal difference trivially and
 *    swallow every other weight.
 *  - Bayesian ridge toward 1.0: each multiplier has a prior N(1, PRIOR_SD²)
 *    (so ±0.5 is a two-sigma move), against the residual noise of the goal
 *    difference. A line's own data weight grows with games × its variance, so
 *    lines that move ratings a lot (created / cleared danger, giving the ball
 *    away) can learn within a season while tiny lines (recoveries, spacing)
 *    stay near 1.0 until there's real evidence. The pull toward the hand-set
 *    weights weakens as the group plays more.
 *  - Multipliers are clamped to [M_MIN, M_MAX] (never a sign flip).
 *  - A candidate is adopted only with ≥ MIN_GAMES games AND when it predicts
 *    held-out games better than the weights in use: leave-one-game-out MSE at
 *    least ADOPT_MARGIN lower (the fit is redone without the held-out game, so
 *    it's honest), and no worse on a time-ordered check (fit on earlier games,
 *    score each later one). Otherwise the current weights are kept.
 *
 * Pure functions only (no database): ratingRetrain.ts loads the data, decides
 * when to run, and persists. Cheap: a ~25×25 solve per fold.
 */
import { MOMENT_KINDS, type MomentKind } from './rating/plays';

/**
 * Lines held at 1.0: they count the outcome itself (or goals against), so they'd trivially predict
 * it; "afk" is information only (always 0 points). Every other line, the v7 ones included (clear
 * quality, first to the ball, bumps, wasted aerials), is learnable.
 */
export const FIXED_KINDS: readonly MomentKind[] = ['goal', 'decisive', 'assist', 'result', 'lastBack', 'caughtOut', 'error', 'afk'];
export const LEARNABLE_KINDS: readonly MomentKind[] = MOMENT_KINDS.filter((k) => !FIXED_KINDS.includes(k));

/** Games needed before a fit can be adopted (roughly where LOGO error stops being dominated by a few games). */
export const MIN_GAMES = 40;
/** Prior SD of each multiplier around 1.0. */
export const PRIOR_SD = 0.25;
export const M_MIN = 0.5;
export const M_MAX = 1.5;
/** Relative held-out MSE improvement a candidate must show over the weights in use. */
export const ADOPT_MARGIN = 0.03;
/** Smallest change worth re-rating every stored line for. */
export const MIN_CHANGE = 0.02;
/** Time-ordered check: start scoring once this share of games (at least 20) is behind. */
const FORWARD_START = 0.5;

export type Multipliers = Partial<Record<MomentKind, number>>;

/** One game as the fitter sees it: per-line point differences between the two teams (time-scaled raw points). */
export interface WeightGame {
    id: string;
    playedAt: number;
    /** Team 0 goals − team 1 goals. */
    gd: number;
    /** Team 0 total − team 1 total, per rating line. */
    x: Partial<Record<string, number>>;
}

export interface WeightFit {
    multipliers: Multipliers;
    /** Overall slope: goals of goal difference per raw point of team difference. */
    alpha: number;
}

export interface RetrainDiagnostics {
    games: number;
    decision: 'adopted' | 'kept' | 'not enough games';
    reason: string;
    /** Held-out mean squared error of the goal difference (leave-one-game-out). */
    cv: { current: number | null; defaults: number | null; candidate: number | null };
    /** Time-ordered check: MSE on later games from fits on earlier ones. */
    forward: { current: number | null; candidate: number | null; games: number };
    /** The candidate fitted on every game (whether or not adopted). */
    candidate: Multipliers;
    /** What's in use after this run. */
    multipliers: Multipliers;
    priorSd: number;
    minGames: number;
    model: number;
    ranAt: string;
}

const mult = (m: Multipliers, k: string) => (m as Record<string, number>)[k] ?? 1;

/** Σ_k m_k x_k for one game. */
export function scoreOf(g: WeightGame, m: Multipliers): number {
    let s = 0;
    for (const [k, v] of Object.entries(g.x)) s += mult(m, k) * (v ?? 0);
    return s;
}

/** Least-squares slope through the origin of goal difference on score. */
function slope(games: WeightGame[], m: Multipliers): number {
    let sxy = 0;
    let sxx = 0;
    for (const g of games) {
        const s = scoreOf(g, m);
        sxy += s * g.gd;
        sxx += s * s;
    }
    return sxx > 1e-9 ? sxy / sxx : 0;
}

/** Solve A·x = b (Gauss-Jordan with partial pivoting); A is small and well-conditioned by the ridge. */
function solve(A: number[][], b: number[]): number[] {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
        let p = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
        [M[c], M[p]] = [M[p], M[c]];
        const d = M[c][c];
        if (Math.abs(d) < 1e-12) continue;
        for (let r = 0; r < n; r++) {
            if (r === c) continue;
            const f = M[r][c] / d;
            if (f !== 0) for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j];
        }
    }
    return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

/**
 * Ridge fit of the learnable multipliers toward `prior` (default all 1.0):
 * α is taken from the prior weights, then y/α − (fixed lines) is regressed on
 * the learnable lines with penalty (σ² / priorSd²) × (m_k − prior_k)², σ² the
 * residual variance of y/α under the prior weights (the MAP estimate under a
 * N(prior_k, priorSd²) prior).
 */
export function fitMultipliers(games: WeightGame[], prior: Multipliers = {}, priorSd = PRIOR_SD): WeightFit {
    const kinds = LEARNABLE_KINDS.filter((k) => games.some((g) => Math.abs(g.x[k] ?? 0) > 1e-9));
    const a0 = slope(games, prior);
    if (games.length === 0 || kinds.length === 0 || a0 <= 1e-6) return { multipliers: { ...prior }, alpha: a0 };
    const K = kinds.length;
    const A = Array.from({ length: K }, () => new Array<number>(K).fill(0));
    const b = new Array<number>(K).fill(0);
    let rss = 0;
    for (const g of games) {
        let fixed = 0;
        for (const [k, v] of Object.entries(g.x)) if (!kinds.includes(k as MomentKind)) fixed += mult(prior, k) * (v ?? 0);
        const y = g.gd / a0 - fixed;
        const xs = kinds.map((k) => g.x[k] ?? 0);
        rss += (y - kinds.reduce((acc, k, i) => acc + mult(prior, k) * xs[i], 0)) ** 2;
        for (let i = 0; i < K; i++) {
            b[i] += xs[i] * y;
            for (let j = 0; j < K; j++) A[i][j] += xs[i] * xs[j];
        }
    }
    const lam = Math.max(1e-6, rss / games.length) / (priorSd * priorSd);
    for (let i = 0; i < K; i++) {
        A[i][i] += lam;
        b[i] += lam * mult(prior, kinds[i]);
    }
    const beta = solve(A, b);
    const out: Multipliers = { ...prior };
    kinds.forEach((k, i) => (out[k] = Math.round(Math.min(M_MAX, Math.max(M_MIN, beta[i])) * 1000) / 1000));
    return { multipliers: out, alpha: slope(games, out) };
}

/** Held-out squared error of fixed weights `m` on game `test`, with α refitted on `train`. */
function errFixed(train: WeightGame[], test: WeightGame, m: Multipliers): number {
    return (slope(train, m) * scoreOf(test, m) - test.gd) ** 2;
}

/** Held-out squared error of the fitting procedure: fit on `train`, score `test`. */
function errFitted(train: WeightGame[], test: WeightGame, priorSd: number): number {
    const f = fitMultipliers(train, {}, priorSd);
    return (f.alpha * scoreOf(test, f.multipliers) - test.gd) ** 2;
}

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Leave-one-game-out MSE of fixed weights and of the fit-from-scratch procedure. */
export function crossValidate(games: WeightGame[], current: Multipliers, priorSd = PRIOR_SD) {
    const cur: number[] = [];
    const def: number[] = [];
    const cand: number[] = [];
    for (let i = 0; i < games.length; i++) {
        const train = games.filter((_, j) => j !== i);
        cur.push(errFixed(train, games[i], current));
        def.push(errFixed(train, games[i], {}));
        cand.push(errFitted(train, games[i], priorSd));
    }
    const sorted = [...games].sort((a, b) => a.playedAt - b.playedAt);
    const start = Math.max(20, Math.floor(sorted.length * FORWARD_START));
    const fc: number[] = [];
    const fn: number[] = [];
    for (let i = start; i < sorted.length; i++) {
        const train = sorted.slice(0, i);
        fc.push(errFixed(train, sorted[i], current));
        fn.push(errFitted(train, sorted[i], priorSd));
    }
    return {
        cv: { current: r4(mean(cur)), defaults: r4(mean(def)), candidate: r4(mean(cand)) },
        forward: { current: fc.length ? r4(mean(fc)) : null, candidate: fn.length ? r4(mean(fn)) : null, games: fc.length }
    };
}

/**
 * Fit a candidate on every game and decide whether to adopt it over `current`
 * (see the file comment for the rules). Pure; `model` and `now` are recorded.
 */
export function retrain(
    games: WeightGame[],
    current: Multipliers,
    opts: { model: number; now?: Date; minGames?: number; priorSd?: number; margin?: number } = { model: 0 }
): RetrainDiagnostics {
    const minGames = opts.minGames ?? MIN_GAMES;
    const priorSd = opts.priorSd ?? PRIOR_SD;
    const margin = opts.margin ?? ADOPT_MARGIN;
    const base = {
        games: games.length,
        priorSd,
        minGames,
        model: opts.model,
        ranAt: (opts.now ?? new Date()).toISOString()
    };
    const candidate = games.length >= 3 ? fitMultipliers(games, {}, priorSd).multipliers : {};
    if (games.length < minGames) {
        // Still report how a fit would do, for the settings panel.
        const cv = games.length >= 5 ? crossValidate(games, current, priorSd) : { cv: { current: null, defaults: null, candidate: null }, forward: { current: null, candidate: null, games: 0 } };
        return {
            ...base,
            ...cv,
            decision: 'not enough games',
            reason: `${games.length} of ${minGames} games needed before the weights can change; using ${Object.keys(current).length ? 'the last adopted' : 'the default'} weights.`,
            candidate,
            multipliers: current
        };
    }
    const { cv, forward } = crossValidate(games, current, priorSd);
    const keep = (reason: string): RetrainDiagnostics => ({ ...base, cv, forward, decision: 'kept', reason, candidate, multipliers: current });
    const gain = cv.current! > 0 ? 1 - cv.candidate! / cv.current! : 0;
    if (!(gain >= margin)) return keep(`The refit predicts held-out games ${gain >= 0 ? `only ${(gain * 100).toFixed(1)}% better` : `${(-gain * 100).toFixed(1)}% worse`} (needs ${(margin * 100).toFixed(0)}%).`);
    if (cv.candidate! > cv.defaults!) return keep('The refit does worse than the hand-set weights on held-out games.');
    if (forward.candidate != null && forward.current != null && forward.candidate > forward.current) return keep('The refit does worse on later games when trained on earlier ones.');
    const change = Math.max(0, ...LEARNABLE_KINDS.map((k) => Math.abs(mult(candidate, k) - mult(current, k))));
    if (change < MIN_CHANGE) return keep('The refit is essentially the weights already in use.');
    return {
        ...base,
        cv,
        forward,
        decision: 'adopted',
        reason: `Predicts held-out games ${(gain * 100).toFixed(1)}% better than the weights in use.`,
        candidate,
        multipliers: candidate
    };
}

/** Whether two multiplier sets differ enough to re-rate stored lines. */
export function weightsDiffer(a: Multipliers | undefined, b: Multipliers | undefined): boolean {
    return MOMENT_KINDS.some((k) => Math.abs(mult(a ?? {}, k) - mult(b ?? {}, k)) >= 0.0005);
}
