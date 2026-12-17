/**
 * Power: a 1–99 group-relative overall (like a FIFA overall) answering "who's
 * the best player in our group right now".
 *
 * Under the number is one Bayesian regression (the xRAPM / EPM design): each
 * player has a value θ, in goals a game, for how much better their team does
 * with them on it.
 *
 *   - Results: every game is a row with +1 for every blue player and −1 for
 *     every orange player, observed twice: the goal difference (capped at
 *     ±POWER_MARGIN_CAP, noise σ_goals) and the xG difference (noise σ_xg,
 *     far less down to luck). Overtime is scaled back to five minutes, like
 *     the rating.
 *   - Prior: before any results, θ_i ~ N(β·z_i, τ_i²), where z_i is the
 *     player's average match rating as a group z-score, without the lines that
 *     are the result itself ('result', 'decisive'), pulled a little toward the
 *     group's average (POWER_RATING_PRIOR pseudo-games). τ_i² = τ² + β²·se(z_i)²,
 *     so a rating built on few games is trusted less.
 *
 * The posterior is closed form: Σ = (XᵀWX + D⁻¹)⁻¹, θ̂ = Σ(XᵀWy + D⁻¹μ). With
 * few games θ̂ is about the rating's prior; as games pile up the results take
 * over. Power is 65 + 20·(θ̂ − group mean) over the ranked players, clamped
 * 1–99: a fixed scale (20 points = one goal a game), so a tight group stays
 * tight instead of being stretched to fill the range, and "team impact" is θ̂ − group mean in goals a game.
 *
 * Uncertainty is closed form too: POWER_DRAWS draws from N(θ̂, Σ) (Cholesky,
 * fixed seed, so a page shows the same ranges visit after visit) give each
 * player an 80% range for Power and for rank, the chance of being #1, and
 * "too close to call" groups.
 *
 * β and τ start at POWER_DEFAULTS; the rating tune-up (ratingTuneup.ts) refits
 * them by marginal likelihood once there are POWER_FIT_MIN_GAMES games and
 * stores them; σ is re-estimated from the residuals once there are that many.
 *
 * Pure and client-safe; powerQueries.ts loads the data (getPower, cached).
 */
import { minGamesFor } from './minGames';
import { solve } from './ridge';
import { RATING_EARLY_GAMES } from './rating';

/** A game's goal margin counts at most this many goals (blowouts). */
export const POWER_MARGIN_CAP = 3;
/** Pseudo-games of the group average added to a player's rating average for the prior. */
export const POWER_RATING_PRIOR = 2;
/** Up to this many games a Power is tagged early (provisional). */
export const POWER_SHRINK_GAMES = RATING_EARLY_GAMES;
/** Where the group's middle sits and how many Power points one goal a game of team impact is worth (fixed, not per SD). */
export const POWER_MEAN = 65;
export const POWER_SCALE = 20;
/** Rating lines that are the scoreline itself: left out of the prior, or the results would count twice. */
export const POWER_RESULT_LINES: readonly string[] = ['result', 'decisive'];

/** The model's knobs. β: goals a game per SD of rating; τ: how far results can move you off it; σ: game-to-game noise. */
export interface PowerParams {
    beta: number;
    tau: number;
    sigmaGoals: number;
    sigmaXg: number;
}
export const POWER_DEFAULTS: PowerParams = { beta: 0.3, tau: 0.45, sigmaGoals: 2.1, sigmaXg: 1.2 };
/** Games before σ is estimated from the residuals (and the tune-up refits β, τ). */
export const POWER_FIT_MIN_GAMES = 30;
/** Draws from the posterior for the ranges (closed form: ~10–30 ms). */
export const POWER_DRAWS = 4000;
/** Fixed seed: the same games always give the same ranges. */
export const POWER_SEED = 0x5eed;
/** The range shown: the middle 80% of the draws. */
export const POWER_BAND_LEVEL = 0.8;
/** Neighbours are "too close to call" when the lower one comes out ahead in at least this share of draws. */
export const POWER_TIE_P = 0.3;

/** The short explainer (tooltips); POWER_MORE is the full version behind "More". */
export const POWER_INFO = `A 1–99 overall for this group, like FIFA: your value to your team in goals a game, starting from your match ratings and moving toward your actual results as games pile up. ${POWER_MEAN} is the group’s middle.`;

export const POWER_MORE = `Power is a 1–99 overall for this group: who's the best player here right now. Under it is one number per player, your value to your team in goals a game ("team impact"). It starts from your match ratings (a better average rating means a higher starting guess) and moves toward your team's real goal and xG difference when you play, allowing for who you played with and against. With few games it's mostly your ratings; the more games and lineups, the more your results decide it. That value is then put on a fixed scale: ${POWER_MEAN} is the group's middle and every ${POWER_SCALE} points is one goal a game more (or less) for your team, so the gaps show how far apart players really are. 80 means one of the best in this group, not good at Rocket League. The range next to it is where your Power probably sits (80% likely); players whose ranges overlap a lot are too close to call. Up to ${POWER_SHRINK_GAMES} games it's tagged early.`;

export const POWER_APM_INFO = `Team impact: your value to your team in goals a game, compared with the group’s middle. +0.40 means your team does about 0.4 goals a game better with you on it. It starts from your match ratings and moves toward your results as games pile up. Power is this number on a 1–99 scale.`;

/** The longer "More" behind the team-impact tip. */
export const POWER_APM_MORE = `How it’s worked out: every game is a line of “these players vs those players, and the goal difference (and xG difference) was this”. One fit over every game at once gives each player the share of that difference that follows them from lineup to lineup, so carrying a weaker teammate or beating stronger opponents counts for you and a strong partner doesn’t inflate you. Before any results, everyone’s guess comes from their match rating (without the win and clutch-goal lines, so results don’t count twice); each game then nudges it, xG more than goals because it’s less down to luck. A blowout counts as at most ${POWER_MARGIN_CAP} goals and overtime is scaled to five minutes. It never changes your match ratings; it only feeds Power.`;

/** The likely-range explainer (the small range next to a Power). */
export const POWER_RANGE_INFO = `Where this Power probably sits (80% likely), given how few games there are and how noisy one game is. More games narrow it.`;

/** Why some players are grouped as "too close to call". */
export const POWER_TIE_INFO = `These players’ ranges overlap so much that the order between them isn’t settled yet: re-run the numbers with a little luck going the other way and the lower one comes out ahead at least ${Math.round(POWER_TIE_P * 100)}% of the time. The small #–# under each rank is where they’d probably finish. More games will separate them.`;

/** Tiers for colouring a Power number. */
export const POWER_TIERS = [
    { min: 85, label: 'Elite', color: '#5b8cff' },
    { min: 75, label: 'Top', color: '#22c3a6' },
    { min: 68, label: 'Strong', color: '#34d399' },
    { min: 60, label: 'Mid-pack', color: '#a3c94a' },
    { min: 50, label: 'Chasing', color: '#ffb02e' },
    { min: -Infinity, label: 'Struggling', color: '#ff7a45' }
] as const;

/** Likely range of one player's Power and rank (posterior draws). */
export interface PowerBand {
    /** Power and rank, 10th to 90th percentile of the draws (rank: 1 = best). */
    low: number;
    high: number;
    rankLow: number;
    rankHigh: number;
    /** Share of draws where they come out #1. */
    pTop: number;
    /** Share of draws where they come out ahead of the player ranked just above (null for #1). */
    pAbove: number | null;
    /** Players with the same tier are too close to call; tiers count from 1 in rank order. */
    tier: number;
    /** Size of their tier (1 = clearly apart from their neighbours). */
    tierSize: number;
}

/** What the overview and player page need per player (plain object, passes to client components). */
export interface PowerCell {
    power: number | null;
    rank: number | null;
    of: number;
    early: boolean;
    needs: number;
    /** Team impact: θ̂ − the group's middle, goals a game. */
    apm: number;
    /** Its posterior SD, goals a game. */
    apmSd: number;
    /** How sure the number and the rank are; null with no Power. */
    band: PowerBand | null;
}

export const powerCells = (r: PowerResult): Record<string, PowerCell> =>
    Object.fromEntries(
        r.rows.map((x) => [x.playerId, { power: x.power, rank: x.rank, of: r.of, early: x.early, needs: x.needs, apm: x.apm, apmSd: x.sd, band: r.bands[x.playerId] ?? null }])
    );

export const powerTier = (p: number): (typeof POWER_TIERS)[number] => POWER_TIERS.find((t) => p >= t.min)!;

// ───────────────────────── inputs / outputs ─────────────────────────

export interface PowerGame {
    id: string;
    duration: number;
    /** ms since epoch, for forward-chaining checks. */
    playedAt?: number;
    /** Player ids, blue then orange. */
    teams: [string[], string[]];
    score: [number, number];
    xg: [number | null, number | null];
}

/** One player's rating in one game: the shown rating and the rating without the result lines (the prior's input). */
export interface PowerLine {
    gameId: string;
    playerId: string;
    rating: number;
    prior: number;
}

export interface PowerRow {
    playerId: string;
    games: number;
    /** Plain average rating (what's shown) and the shrunk result-free average the prior uses. */
    rating: number;
    priorRating: number;
    /** Prior: rating z-score in the group, its mean and SD in goals a game. */
    z: number;
    mu: number;
    priorSd: number;
    /** Team impact: posterior θ̂ minus the ranked players' mean, and its posterior SD (goals a game). */
    apm: number;
    sd: number;
    /** 1–99, null under the minimum games. */
    power: number | null;
    rank: number | null;
    early: boolean;
    /** Games still needed to get a Power (0 when they have one). */
    needs: number;
}

export interface PowerResult {
    rows: PowerRow[];
    minGames: number;
    /** Ranked players. */
    of: number;
    games: number;
    /** The knobs used (σ as estimated, when it was). */
    params: PowerParams;
    /** Per ranked player id. */
    bands: Record<string, PowerBand>;
}

export interface PowerOptions {
    params?: Partial<PowerParams>;
    /** Override the minimum games to rank (default powerMinGames). */
    minGames?: number;
    /** Re-estimate σ from the residuals (default: with POWER_FIT_MIN_GAMES+ games). */
    fitSigma?: boolean;
    /** Posterior draws for the ranges (0 = none). */
    draws?: number;
    seed?: number;
}

// ───────────────────────── maths ─────────────────────────

const timeScale = (seconds: number) => 300 / Math.max(300, seconds || 300);
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sdOf = (a: number[]) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};

/** The ranking's minimum games: 3, or fewer while nobody has played that many. */
export const powerMinGames = (gamesByPlayer: number[]): number => minGamesFor(gamesByPlayer);

/** Standard normal CDF (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
    const t = 1 / (1 + 0.3275911 * (Math.abs(x) / Math.SQRT2));
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
    return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Small deterministic PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Lower-triangular L with L·Lᵀ = A (A symmetric positive definite; tiny jitter on failure). */
export function cholesky(A: number[][]): number[][] {
    const n = A.length;
    const L = A.map(() => new Array<number>(n).fill(0));
    for (let i = 0; i < n; i++)
        for (let j = 0; j <= i; j++) {
            let s = A[i][j];
            for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
            L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
        }
    return L;
}

const invert = (A: number[][]): number[][] => {
    const n = A.length;
    const cols = A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0))));
    return A.map((_, i) => Array.from({ length: n }, (__, j) => cols[j][i]));
};

const quantile = (sorted: number[], q: number): number => {
    if (!sorted.length) return NaN;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

// ───────────────────────── the model ─────────────────────────

/** One observation: a lineup (+1 blue / −1 orange, by player index), a margin and its noise kind. */
export interface PowerObs {
    x: [number, number][];
    y: number;
    kind: 'goals' | 'xg';
    game: number;
}

/** A game's capped, time-scaled goal margin (blue − orange): what a prediction of the margin is checked against. */
export const gameMargin = (g: PowerGame): number =>
    Math.max(-POWER_MARGIN_CAP, Math.min(POWER_MARGIN_CAP, g.score[0] - g.score[1])) * timeScale(g.duration);

/** The observation rows for `games` (two per game: goal margin and xG margin). */
export function powerObs(games: PowerGame[], ix: Map<string, number>): PowerObs[] {
    const out: PowerObs[] = [];
    games.forEach((g, gi) => {
        if (!g.teams[0].length || !g.teams[1].length) return;
        const x = new Map<number, number>();
        for (const id of g.teams[0]) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) + 1);
        for (const id of g.teams[1]) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) - 1);
        const xs = [...x.entries()];
        out.push({ x: xs, y: gameMargin(g), kind: 'goals', game: gi });
        if (g.xg[0] != null && g.xg[1] != null) out.push({ x: xs, y: (g.xg[0] - g.xg[1]) * timeScale(g.duration), kind: 'xg', game: gi });
    });
    return out;
}

/** Each player's prior from their result-free ratings: z in the group, mean β·z and variance τ² + β²·se(z)². */
export interface PowerPrior {
    games: number;
    rating: number;
    priorRating: number;
    z: number;
    seZ: number;
}

/** Prior inputs per player id; `ranked` decides who sets the group's mean and spread (default: everyone). */
export function powerPriors(lines: PowerLine[], ranked?: (games: number) => boolean): Map<string, PowerPrior> {
    const by = new Map<string, { n: number; r: number; p: number; p2: number }>();
    for (const l of lines) {
        const s = by.get(l.playerId) ?? { n: 0, r: 0, p: 0, p2: 0 };
        s.n++;
        s.r += l.rating;
        s.p += l.prior;
        s.p2 += l.prior * l.prior;
        by.set(l.playerId, s);
    }
    const all = [...by.values()];
    const total = all.reduce((t, s) => t + s.n, 0);
    const groupMean = total ? all.reduce((t, s) => t + s.p, 0) / total : 0;
    // Pooled game-to-game SD of the result-free rating.
    let ss = 0;
    let df = 0;
    for (const s of all) {
        if (s.n < 2) continue;
        ss += s.p2 - (s.p * s.p) / s.n;
        df += s.n - 1;
    }
    const sdWithin = df > 0 ? Math.sqrt(Math.max(0, ss / df)) : 1;
    const adj = new Map([...by].map(([id, s]) => [id, (s.p + POWER_RATING_PRIOR * groupMean) / (s.n + POWER_RATING_PRIOR)]));
    const ref = [...by].filter(([, s]) => !ranked || ranked(s.n)).map(([id]) => adj.get(id)!);
    const m = mean(ref);
    const sd = sdOf(ref);
    return new Map(
        [...by].map(([id, s]) => {
            const a = adj.get(id)!;
            const se = (sdWithin * Math.sqrt(s.n)) / (s.n + POWER_RATING_PRIOR);
            return [id, { games: s.n, rating: s.r / s.n, priorRating: a, z: sd > 1e-9 ? (a - m) / sd : 0, seZ: sd > 1e-9 ? se / sd : 0 }];
        })
    );
}

export interface PowerFit {
    ids: string[];
    theta: number[];
    cov: number[][];
    mu: number[];
    priorVar: number[];
    params: PowerParams;
}

/**
 * The posterior for every player in `games` (and every player with a prior).
 * Players with no prior (no rated games) start at 0 ± τ.
 */
export function fitPower(games: PowerGame[], priors: Map<string, PowerPrior>, params: PowerParams, fitSigma = games.length >= POWER_FIT_MIN_GAMES): PowerFit {
    const ids = [...new Set([...priors.keys(), ...games.flatMap((g) => [...g.teams[0], ...g.teams[1]])])];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const k = ids.length;
    const obs = powerObs(games, ix);
    const mu = ids.map((id) => params.beta * (priors.get(id)?.z ?? 0));
    const priorVar = ids.map((id) => params.tau ** 2 + params.beta ** 2 * (priors.get(id)?.seZ ?? 0) ** 2);
    const solveWith = (sg: number, sx: number) => {
        const w = { goals: 1 / sg ** 2, xg: 1 / sx ** 2 };
        const A = ids.map((_, i) => ids.map((__, j) => (i === j ? 1 / priorVar[i] : 0)));
        const b = mu.map((m, i) => m / priorVar[i]);
        for (const o of obs) {
            const wt = w[o.kind];
            for (const [i, vi] of o.x) {
                b[i] += wt * vi * o.y;
                for (const [j, vj] of o.x) A[i][j] += wt * vi * vj;
            }
        }
        const cov = invert(A);
        const theta = cov.map((row) => row.reduce((s, v, j) => s + v * b[j], 0));
        return { cov, theta, A };
    };
    let p = { ...params };
    let fit = solveWith(p.sigmaGoals, p.sigmaXg);
    if (fitSigma && k) {
        // σ from the residuals, with the fit's effective parameters taken off the degrees of freedom.
        const pred = (o: PowerObs) => o.x.reduce((s, [i, v]) => s + v * fit.theta[i], 0);
        const shrinkDf = k - fit.cov.reduce((s, row, i) => s + row[i] / priorVar[i], 0);
        const est = (kind: PowerObs['kind'], fallback: number) => {
            const rs = obs.filter((o) => o.kind === kind);
            if (rs.length < POWER_FIT_MIN_GAMES) return fallback;
            const ss = rs.reduce((s, o) => s + (o.y - pred(o)) ** 2, 0);
            const s = Math.sqrt(ss / Math.max(rs.length / 2, rs.length - shrinkDf * (rs.length / obs.length)));
            return Math.min(2 * fallback, Math.max(0.5 * fallback, s));
        };
        p = { ...p, sigmaGoals: est('goals', p.sigmaGoals), sigmaXg: est('xg', p.sigmaXg) };
        fit = solveWith(p.sigmaGoals, p.sigmaXg);
    }
    return { ids, theta: fit.theta, cov: fit.cov, mu, priorVar, params: p };
}

/** P(blue wins) and the expected margin for a lineup, from a fit (unknown players count as 0 ± τ). */
export function predictGame(fit: PowerFit, g: PowerGame): { p: number; margin: number; sd: number } {
    const at = new Map(fit.ids.map((id, i) => [id, i]));
    const c = new Map<number, number>();
    let unknown = 0;
    for (const [team, sign] of [
        [g.teams[0], 1],
        [g.teams[1], -1]
    ] as const)
        for (const id of team) {
            const i = at.get(id);
            if (i == null) unknown++;
            else c.set(i, (c.get(i) ?? 0) + sign);
        }
    let margin = 0;
    let v = unknown * fit.params.tau ** 2;
    for (const [i, ci] of c) {
        margin += ci * fit.theta[i];
        for (const [j, cj] of c) v += ci * cj * fit.cov[i][j];
    }
    const sd = Math.sqrt(fit.params.sigmaGoals ** 2 + v);
    return { p: normCdf(margin / sd), margin, sd };
}

/**
 * Marginal log likelihood of the game margins under (β, τ) (σ fixed), via
 * Woodbury so it stays k×k: used by the tune-up to fit β and τ.
 */
export function powerLogLik(games: PowerGame[], priors: Map<string, PowerPrior>, params: PowerParams): number {
    const ids = [...new Set([...priors.keys(), ...games.flatMap((g) => [...g.teams[0], ...g.teams[1]])])];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const obs = powerObs(games, ix);
    const mu = ids.map((id) => params.beta * (priors.get(id)?.z ?? 0));
    const D = ids.map((id) => params.tau ** 2 + params.beta ** 2 * (priors.get(id)?.seZ ?? 0) ** 2);
    const M = ids.map((_, i) => ids.map((__, j) => (i === j ? 1 / D[i] : 0)));
    const u = new Array<number>(ids.length).fill(0);
    let quad = 0;
    let logdet = D.reduce((s, d) => s + Math.log(d), 0);
    for (const o of obs) {
        const r2 = (o.kind === 'goals' ? params.sigmaGoals : params.sigmaXg) ** 2;
        const r = o.y - o.x.reduce((s, [i, v]) => s + v * mu[i], 0);
        quad += (r * r) / r2;
        logdet += Math.log(r2);
        for (const [i, vi] of o.x) {
            u[i] += (vi * r) / r2;
            for (const [j, vj] of o.x) M[i][j] += (vi * vj) / r2;
        }
    }
    const L = cholesky(M);
    logdet += 2 * L.reduce((s, row, i) => s + Math.log(row[i]), 0);
    const Mu = solve(M, u);
    quad -= u.reduce((s, v, i) => s + v * Mu[i], 0);
    return -0.5 * (quad + logdet + obs.length * Math.log(2 * Math.PI));
}

/** Power for every player: the fit, the 1–99 mapping, and the ranges from posterior draws. */
export function computePower(games: PowerGame[], lines: PowerLine[], opts: PowerOptions = {}): PowerResult {
    const params: PowerParams = { ...POWER_DEFAULTS, ...opts.params };
    const counts = new Map<string, number>();
    for (const l of lines) counts.set(l.playerId, (counts.get(l.playerId) ?? 0) + 1);
    const minGames = opts.minGames ?? powerMinGames([...counts.values()]);
    const priors = powerPriors(lines, (n) => n >= minGames);
    const fit = fitPower(games, priors, params, opts.fitSigma);
    const at = new Map(fit.ids.map((id, i) => [id, i]));
    const players = [...priors.keys()];
    const q = players.filter((id) => priors.get(id)!.games >= minGames);
    const qTheta = q.map((id) => fit.theta[at.get(id)!]);
    const center = mean(qTheta);
    // Fixed scale (Dec 2026): stretching by the group's SD pushed whoever was last far down even when
    // the real gap was modest; the ranges below use the same mapping.
    const toPower = (t: number) => POWER_MEAN + POWER_SCALE * (t - center);
    const clamp = (v: number) => Math.max(1, Math.min(99, Math.round(v)));

    const rows: PowerRow[] = players.map((id) => {
        const pr = priors.get(id)!;
        const i = at.get(id)!;
        const ok = pr.games >= minGames;
        return {
            playerId: id,
            games: pr.games,
            rating: pr.rating,
            priorRating: pr.priorRating,
            z: pr.z,
            mu: fit.mu[i] - mean(q.map((x) => fit.mu[at.get(x)!])),
            priorSd: Math.sqrt(fit.priorVar[i]),
            apm: fit.theta[i] - center,
            sd: Math.sqrt(Math.max(0, fit.cov[i][i])),
            power: ok ? clamp(toPower(fit.theta[i])) : null,
            rank: null,
            early: ok && pr.games <= POWER_SHRINK_GAMES,
            needs: Math.max(0, minGames - pr.games)
        };
    });
    rows.sort((a, b) => (b.power == null ? -Infinity : b.apm) - (a.power == null ? -Infinity : a.apm) || b.games - a.games);
    let rank = 0;
    for (const r of rows) if (r.power != null) r.rank = ++rank;

    const ranked = rows.filter((r) => r.rank != null).map((r) => r.playerId);
    const bands = opts.draws === 0 ? {} : powerBands(fit, ranked, toPower, opts.draws ?? POWER_DRAWS, opts.seed ?? POWER_SEED);
    return { rows, minGames, of: rank, games: games.length, params: fit.params, bands };
}

/**
 * Ranges from draws of θ ~ N(θ̂, Σ) over the ranked players (`ranked`, best
 * first): each player's 80% Power and rank range, P(#1), and tiers of
 * neighbours who swap places often (POWER_TIE_P).
 */
function powerBands(fit: PowerFit, ranked: string[], toPower: (t: number) => number, draws: number, seed: number): Record<string, PowerBand> {
    const k = ranked.length;
    if (k < 2) return {};
    const at = new Map(fit.ids.map((id, i) => [id, i]));
    const idx = ranked.map((id) => at.get(id)!);
    const L = cholesky(idx.map((i) => idx.map((j) => fit.cov[i][j])));
    const base = idx.map((i) => fit.theta[i]);
    const rand = seededRandom(seed);
    const gauss = () => {
        const u = 1 - rand();
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
    };
    const powers = ranked.map(() => new Float64Array(draws));
    const ranks = ranked.map(() => new Float64Array(draws));
    const top = new Array<number>(k).fill(0);
    const ahead = ranked.map(() => new Array<number>(k).fill(0));
    const u = new Array<number>(k);
    const t = new Array<number>(k);
    const order = Array.from({ length: k }, (_, i) => i);
    for (let d = 0; d < draws; d++) {
        for (let i = 0; i < k; i++) u[i] = gauss();
        for (let i = 0; i < k; i++) {
            let s = base[i];
            for (let j = 0; j <= i; j++) s += L[i][j] * u[j];
            t[i] = s;
            powers[i][d] = toPower(s);
        }
        order.sort((a, b) => t[b] - t[a]);
        for (let r = 0; r < k; r++) {
            ranks[order[r]][d] = r + 1;
            for (let s = r + 1; s < k; s++) ahead[order[r]][order[s]]++;
        }
        top[order[0]]++;
    }
    const lo = (1 - POWER_BAND_LEVEL) / 2;
    const tierOf = new Array<number>(k).fill(0);
    let tier = 0;
    for (let i = 0; i < k; i++) {
        if (i === 0 || ahead[i][i - 1] / draws < POWER_TIE_P) tier++;
        tierOf[i] = tier;
    }
    const clamp = (v: number) => Math.max(1, Math.min(99, Math.round(v)));
    return Object.fromEntries(
        ranked.map((id, i) => {
            const p = Array.from(powers[i]).sort((a, b) => a - b);
            const r = Array.from(ranks[i]).sort((a, b) => a - b);
            const own = clamp(toPower(base[i]));
            return [
                id,
                {
                    low: Math.min(own, clamp(quantile(p, lo))),
                    high: Math.max(own, clamp(quantile(p, 1 - lo))),
                    rankLow: Math.min(i + 1, Math.round(quantile(r, lo))),
                    rankHigh: Math.max(i + 1, Math.round(quantile(r, 1 - lo))),
                    pTop: top[i] / draws,
                    pAbove: i === 0 ? null : ahead[i][i - 1] / draws,
                    tier: tierOf[i],
                    tierSize: tierOf.filter((x) => x === tierOf[i]).length
                } satisfies PowerBand
            ];
        })
    );
}
