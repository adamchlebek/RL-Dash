/**
 * Ratings health check: does the match rating (and Power) measure something
 * real about players, or just restate the scoreline? Pure maths over every
 * rated game; the rating tune-up (ratingTuneup.ts) runs it by hand and stores
 * the result, and /stats/rating shows the stored copy. It never runs on a
 * page visit or an upload.
 *
 * What it checks, roughly from weakest to strongest evidence:
 *
 *  - Sanity (circular on purpose): does the winning team have the higher
 *    average rating, is the top-rated player the in-game MVP, how strongly a
 *    game's rating goes with winning. Goal, assist and result lines ARE the
 *    scoreline, so these should be high; low would mean something's broken.
 *  - Process vs result in the same game: a rating without the scoreline lines
 *    (PROCESS_DROP) against the game's goal difference.
 *  - Held out: each player's average from their OTHER games against the
 *    held-out game's goal and xG difference, and as a winner pick.
 *  - Stability: split-half reliability of player averages, and per line how
 *    much of its game-to-game spread is about who the player is (ICC).
 *  - Forward chaining: predict each game from the games before it, Power's
 *    model vs a coin flip, win rate, the rating prior alone and pure
 *    plus-minus (log loss, Brier score, accuracy, margin error).
 *
 * With a few dozen games most of the predictive checks can't beat a coin flip
 * by a margin chance couldn't explain; ~150+ games are needed. The panel says so.
 */
import {
    fitPower,
    gameMargin,
    normCdf,
    powerMinGames,
    powerPriors,
    predictGame,
    seededRandom,
    type PowerGame,
    type PowerLine,
    type PowerParams
} from './power';

/** Lines left out of the "process only" rating: the scoreline and the mistakes charged for goals against. */
export const PROCESS_DROP: readonly string[] = ['goal', 'decisive', 'assist', 'result', 'lastBack', 'caughtOut', 'error', 'bigMiss'];
/** Forward chaining starts predicting at this game (earlier ones have almost nothing to go on). */
export const FORWARD_START = 5;
/** Roughly how many games before the predictive checks can show anything. */
export const HEALTH_GAMES_NEEDED = 150;

export interface HealthLine extends PowerLine {
    team: number;
    won: boolean;
    mvp: boolean;
    /** Rating without PROCESS_DROP. */
    process: number;
    /** Points per rating line in this game. */
    parts: Record<string, number>;
}

export interface Hits {
    hits: number;
    n: number;
}

export interface ForwardModel {
    key: 'power' | 'prior' | 'apm' | 'winrate' | 'coin';
    label: string;
    logLoss: number;
    brier: number;
    acc: number;
    /** RMSE of the predicted (capped) goal margin; null for models that don't predict one. */
    rmse: number | null;
}

export interface LineHealth {
    key: string;
    /** Share of the line's game-to-game spread that is between players (ICC(1)); null with too few players. */
    icc: number | null;
    /** Mean points per game in wins and in losses. */
    win: number;
    loss: number;
}

export interface RatingHealth {
    games: number;
    lines: number;
    players: number;
    sanity: { winnerHigherAvg: Hits; topRatedIsMvp: Hits; ratingWinCorr: number | null };
    /** Team process-only rating difference vs the same game's goal difference. */
    processVsGoalDiff: { r: number | null; n: number };
    /** Average rating from other games vs the held-out game. */
    heldOut: { goalR: number | null; xgR: number | null; n: number; winner: Hits };
    /** Power fitted without the game picks its winner. */
    powerLoo: Hits;
    /** Spearman–Brown split-half reliability of player averages (mean over random splits). */
    splitHalf: { r: number | null; players: number };
    /** Overall ICC of the rating and of the process-only rating. */
    icc: { rating: number | null; process: number | null };
    forward: { n: number; start: number; models: ForwardModel[] };
    perLine: LineHealth[];
}

// ───────────────────────── small stats ─────────────────────────

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

export function corr(a: number[], b: number[]): number | null {
    const n = a.length;
    if (n < 3) return null;
    const ma = mean(a);
    const mb = mean(b);
    let sab = 0;
    let sa = 0;
    let sb = 0;
    for (let i = 0; i < n; i++) {
        sab += (a[i] - ma) * (b[i] - mb);
        sa += (a[i] - ma) ** 2;
        sb += (b[i] - mb) ** 2;
    }
    return sa > 1e-12 && sb > 1e-12 ? sab / Math.sqrt(sa * sb) : null;
}

/** One-way ICC(1) with unequal group sizes; groups with under 2 values are skipped. */
export function icc1(groups: number[][]): number | null {
    const gs = groups.filter((g) => g.length >= 2);
    const k = gs.length;
    const N = gs.reduce((s, g) => s + g.length, 0);
    if (k < 3 || N - k < 1) return null;
    const grand = gs.flat().reduce((s, v) => s + v, 0) / N;
    let ssb = 0;
    let ssw = 0;
    for (const g of gs) {
        const m = mean(g);
        ssb += g.length * (m - grand) ** 2;
        for (const v of g) ssw += (v - m) ** 2;
    }
    const msb = ssb / (k - 1);
    const msw = ssw / (N - k);
    const n0 = (N - gs.reduce((s, g) => s + g.length ** 2, 0) / N) / (k - 1);
    const den = msb + (n0 - 1) * msw;
    return den > 1e-12 ? Math.max(-1, Math.min(1, (msb - msw) / den)) : null;
}

/** The range a coin flip lands in 95% of the time over n games (as shares). */
export const chanceRange = (n: number): [number, number] => {
    const h = n ? 1.96 * Math.sqrt(0.25 / n) : 0.5;
    return [Math.max(0, 0.5 - h), Math.min(1, 0.5 + h)];
};

// ───────────────────────── the check ─────────────────────────

export function computeRatingHealth(games: PowerGame[], lines: HealthLine[], params: PowerParams): RatingHealth {
    const byGame = new Map<string, HealthLine[]>();
    for (const l of lines) byGame.set(l.gameId, [...(byGame.get(l.gameId) ?? []), l]);
    const rated = games.filter((g) => byGame.has(g.id));
    const byPlayer = new Map<string, HealthLine[]>();
    for (const l of lines) byPlayer.set(l.playerId, [...(byPlayer.get(l.playerId) ?? []), l]);
    const blueWon = (g: PowerGame) => g.score[0] > g.score[1];

    // Sanity.
    const winnerHigherAvg: Hits = { hits: 0, n: 0 };
    const topRatedIsMvp: Hits = { hits: 0, n: 0 };
    const procDiff: number[] = [];
    const goalDiff: number[] = [];
    for (const g of rated) {
        const ls = byGame.get(g.id)!;
        const w = ls.filter((l) => l.won);
        const lo = ls.filter((l) => !l.won);
        if (w.length && lo.length) {
            const d = mean(w.map((l) => l.rating)) - mean(lo.map((l) => l.rating));
            winnerHigherAvg.n++;
            winnerHigherAvg.hits += d > 0 ? 1 : d === 0 ? 0.5 : 0;
        }
        if (ls.some((l) => l.mvp)) {
            const top = Math.max(...ls.map((l) => l.rating));
            const best = ls.filter((l) => l.rating === top);
            topRatedIsMvp.n++;
            topRatedIsMvp.hits += best.filter((l) => l.mvp).length / best.length;
        }
        const blue = ls.filter((l) => l.team === 0);
        const orange = ls.filter((l) => l.team === 1);
        if (blue.length && orange.length) {
            procDiff.push(mean(blue.map((l) => l.process)) - mean(orange.map((l) => l.process)));
            goalDiff.push(g.score[0] - g.score[1]);
        }
    }
    const ratingWinCorr = corr(
        lines.map((l) => l.rating),
        lines.map((l) => (l.won ? 1 : 0))
    );

    // Held out: averages from the other games.
    const totals = new Map([...byPlayer].map(([id, ls]) => [id, { sum: ls.reduce((s, l) => s + l.rating, 0), n: ls.length }]));
    const groupAvg = mean(lines.map((l) => l.rating));
    const hoDiff: number[] = [];
    const hoGoal: number[] = [];
    const hoXgDiff: number[] = [];
    const hoXg: number[] = [];
    const hoWinner: Hits = { hits: 0, n: 0 };
    for (const g of rated) {
        const ls = byGame.get(g.id)!;
        const other = (l: HealthLine) => {
            const t = totals.get(l.playerId)!;
            return t.n > 1 ? (t.sum - l.rating) / (t.n - 1) : groupAvg;
        };
        const blue = ls.filter((l) => l.team === 0).map(other);
        const orange = ls.filter((l) => l.team === 1).map(other);
        if (!blue.length || !orange.length) continue;
        const d = mean(blue) - mean(orange);
        hoDiff.push(d);
        hoGoal.push(g.score[0] - g.score[1]);
        if (g.xg[0] != null && g.xg[1] != null) {
            hoXgDiff.push(d);
            hoXg.push(g.xg[0] - g.xg[1]);
        }
        hoWinner.n++;
        hoWinner.hits += d === 0 ? 0.5 : d > 0 === blueWon(g) ? 1 : 0;
    }

    // Power without the game.
    const powerLoo: Hits = { hits: 0, n: 0 };
    for (const g of rated) {
        const train = rated.filter((x) => x.id !== g.id);
        const tl = lines.filter((l) => l.gameId !== g.id);
        const counts = new Map<string, number>();
        for (const l of tl) counts.set(l.playerId, (counts.get(l.playerId) ?? 0) + 1);
        const mg = powerMinGames([...counts.values()]);
        const fit = fitPower(train, powerPriors(tl, (n) => n >= mg), params, false);
        const p = predictGame(fit, g).p;
        powerLoo.n++;
        powerLoo.hits += Math.abs(p - 0.5) < 1e-9 ? 0.5 : p > 0.5 === blueWon(g) ? 1 : 0;
    }

    // Split-half reliability.
    const multi = [...byPlayer.values()].filter((ls) => ls.length >= 4);
    let splitR: number | null = null;
    if (multi.length >= 3) {
        const rand = seededRandom(11);
        const rs: number[] = [];
        for (let s = 0; s < 200; s++) {
            const a: number[] = [];
            const b: number[] = [];
            for (const ls of multi) {
                const sh = ls.map((l) => ({ l, k: rand() })).sort((x, y) => x.k - y.k);
                const h = Math.floor(sh.length / 2);
                a.push(mean(sh.slice(0, h).map((x) => x.l.rating)));
                b.push(mean(sh.slice(h).map((x) => x.l.rating)));
            }
            const r = corr(a, b);
            if (r != null) rs.push(r);
        }
        if (rs.length) {
            const r = mean(rs);
            splitR = r > -1 ? (2 * r) / (1 + r) : null;
        }
    }

    // Per line: ICC and wins vs losses.
    const keys = [...new Set(lines.flatMap((l) => Object.keys(l.parts)))];
    const players = [...byPlayer.values()];
    const perLine: LineHealth[] = keys
        .map((key) => {
            const pts = (l: HealthLine) => l.parts[key] ?? 0;
            const wins = lines.filter((l) => l.won).map(pts);
            const losses = lines.filter((l) => !l.won).map(pts);
            return { key, icc: icc1(players.map((ls) => ls.map(pts))), win: mean(wins), loss: mean(losses) };
        })
        .sort((a, b) => Math.abs(b.win - b.loss) - Math.abs(a.win - a.loss));

    return {
        games: rated.length,
        lines: lines.length,
        players: byPlayer.size,
        sanity: { winnerHigherAvg, topRatedIsMvp, ratingWinCorr },
        processVsGoalDiff: { r: corr(procDiff, goalDiff), n: procDiff.length },
        heldOut: { goalR: corr(hoDiff, hoGoal), xgR: corr(hoXgDiff, hoXg), n: hoDiff.length, winner: hoWinner },
        powerLoo,
        splitHalf: { r: splitR, players: multi.length },
        icc: { rating: icc1(players.map((ls) => ls.map((l) => l.rating))), process: icc1(players.map((ls) => ls.map((l) => l.process))) },
        forward: forwardChain(rated, lines, params),
        perLine
    };
}

/** Predict each game from the games before it, five ways. */
export function forwardChain(games: PowerGame[], lines: HealthLine[], params: PowerParams, start = FORWARD_START): RatingHealth['forward'] {
    const order = [...games].sort((a, b) => (a.playedAt ?? 0) - (b.playedAt ?? 0));
    type Pred = { p: number; margin: number | null };
    const preds: Record<ForwardModel['key'], { pred: Pred; won: boolean; actual: number }[]> = { power: [], prior: [], apm: [], winrate: [], coin: [] };
    const seen = new Set<string>();
    order.slice(0, start).forEach((g) => seen.add(g.id));
    for (let i = start; i < order.length; i++) {
        const g = order[i];
        const train = order.slice(0, i);
        const tl = lines.filter((l) => seen.has(l.gameId));
        const counts = new Map<string, number>();
        const wins = new Map<string, number>();
        for (const l of tl) {
            counts.set(l.playerId, (counts.get(l.playerId) ?? 0) + 1);
            wins.set(l.playerId, (wins.get(l.playerId) ?? 0) + (l.won ? 1 : 0));
        }
        const mg = powerMinGames([...counts.values()]);
        const priors = powerPriors(tl, (n) => n >= mg);
        const won = g.score[0] > g.score[1];
        const actual = gameMargin(g);
        const push = (k: ForwardModel['key'], pred: Pred) => preds[k].push({ pred, won, actual });

        const full = predictGame(fitPower(train, priors, params, false), g);
        push('power', { p: full.p, margin: full.margin });
        const apm = predictGame(fitPower(train, priors, { ...params, beta: 0 }, false), g);
        push('apm', { p: apm.p, margin: apm.margin });
        // Prior only: θ = β·z, no results.
        let m = 0;
        let v = 0;
        for (const [team, sign] of [
            [g.teams[0], 1],
            [g.teams[1], -1]
        ] as const)
            for (const id of team) {
                const pr = priors.get(id);
                m += sign * params.beta * (pr?.z ?? 0);
                v += params.beta ** 2 * (pr?.seZ ?? 1) ** 2;
            }
        push('prior', { p: normCdf(m / Math.sqrt(params.sigmaGoals ** 2 + v)), margin: m });
        const wr = (ids: string[]) => mean(ids.map((id) => ((wins.get(id) ?? 0) + 1) / ((counts.get(id) ?? 0) + 2)));
        const b = wr(g.teams[0]);
        const o = wr(g.teams[1]);
        push('winrate', { p: b + o > 0 ? b / (b + o) : 0.5, margin: null });
        push('coin', { p: 0.5, margin: 0 });
        seen.add(g.id);
    }
    const LABELS: Record<ForwardModel['key'], string> = {
        power: 'Power (ratings + results)',
        prior: 'Match ratings only',
        apm: 'Results only (plus-minus)',
        winrate: 'Win rate',
        coin: 'Coin flip'
    };
    const models = (Object.keys(preds) as ForwardModel['key'][]).map((key) => {
        const xs = preds[key];
        const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
        const ms = xs.filter((x) => x.pred.margin != null);
        return {
            key,
            label: LABELS[key],
            logLoss: mean(xs.map((x) => -(x.won ? Math.log(clampP(x.pred.p)) : Math.log(1 - clampP(x.pred.p))))),
            brier: mean(xs.map((x) => (x.pred.p - (x.won ? 1 : 0)) ** 2)),
            acc: mean(xs.map((x) => (Math.abs(x.pred.p - 0.5) < 1e-9 ? 0.5 : x.pred.p > 0.5 === x.won ? 1 : 0))),
            rmse: ms.length ? Math.sqrt(mean(ms.map((x) => (x.pred.margin! - x.actual) ** 2))) : null
        } satisfies ForwardModel;
    });
    return { n: preds.power.length, start, models };
}

