/**
 * Power: a 1–99 group-relative overall (like a FIFA overall) answering "who's
 * the best player in our group right now". Match-rating averages bunch up
 * (most players sit within half a point of 7.0), so Power puts two things on
 * one spread-out scale:
 *
 *   1. How well you play (the rest): your average match rating, lightly pulled
 *      toward the group's average (as if you'd also played
 *      POWER_RATING_PRIOR ordinary games).
 *   2. How much you help your team win (team impact, up to 40%, see
 *      powerApmShare: it needs many lineup mixes to mean anything, so its
 *      share grows with the number of games): adjusted plus-minus. One ridge
 *      regression over every game of the mode: each game is a row with +1 for
 *      every blue player and −1 for every orange player, and the target is the
 *      margin (blue − orange) per game, overtime scaled back to five minutes
 *      like the rating. A player's coefficient is how many goals a game their
 *      team does better with them on it, after allowing for who they played
 *      with and against. It's the average of a goal-difference fit and an
 *      xG-difference fit (xG is far less noisy per game than goals; see
 *      POWER_XG_BLEND).
 *
 * Each part is z-scored over the players with enough games, combined by the share
 * and re-scaled to one SD, pulled toward the middle by n / (n + 5) for small
 * samples, and mapped to 65 + 14 × z, clamped 1–99. 65 is the group's
 * middle, so 80 means one of the best in this group, not good at Rocket
 * League. Players under the ranking's minimum games get no Power yet.
 *
 * Pure and client-safe; powerQueries.ts loads the data (getPower, cached).
 */
import { minGamesFor } from './minGames';
import { ridge } from './ridge';
import { RATING_EARLY_GAMES } from './rating';

/**
 * Team impact's share of Power: up to POWER_APM_MAX, growing with the games
 * in the fit (n / (n + POWER_APM_RAMP)). Checked Dec 2026 on 16 games: the
 * plus-minus picked the winner of held-out games no better than a coin flip
 * and one 9–2 game moved players by half a goal, so it starts small (~14%
 * there) and earns its 40% as lineups mix.
 */
export const POWER_APM_MAX = 0.4;
export const POWER_APM_RAMP = 30;
export const powerApmShare = (games: number): number => POWER_APM_MAX * (games / (games + POWER_APM_RAMP));
/** @deprecated the rating's share at full data; use 1 − powerApmShare(n) for the live mix. */
export const POWER_RATING_WEIGHT = 1 - POWER_APM_MAX;
/** A game's goal margin counts at most this many goals in the plus-minus fit (blowouts). */
export const POWER_MARGIN_CAP = 3;
/** Pseudo-games of the group average added to a player's rating average (light; the ranking's own is 5). */
export const POWER_RATING_PRIOR = 2;
/** Ridge penalty on the plus-minus fit (the chemistry results model uses the same). */
export const POWER_LAMBDA = 3;
/** Share of the plus-minus taken from xG difference (the rest from goal difference). */
export const POWER_XG_BLEND = 0.5;
/** Combined z is pulled toward the middle by n / (n + K); "early" while the pull outweighs their games (n ≤ K). */
export const POWER_SHRINK_GAMES = RATING_EARLY_GAMES;
/** Where the group's middle sits and how many points one SD is worth. */
export const POWER_MEAN = 65;
export const POWER_SCALE = 14;

/** The short explainer (tooltips); POWER_MORE is the full version behind "More". */
export const POWER_INFO = `A 1–99 overall for this group, like FIFA: mostly how well you play (match rating), plus how much your team wins with you (team impact, up to ${Math.round(POWER_APM_MAX * 100)}% as games pile up). ${POWER_MEAN} is the group’s middle.`;

export const POWER_MORE = `Power is a 1–99 overall for this group, like a FIFA overall: who's the best player here right now. It mixes how well you play (your average match rating) with how much you help your team win (team impact: adjusted plus-minus, your team's goal and xG difference per game when you play, allowing for who you played with and against). Team impact needs lots of different lineups to be trustworthy, so its share starts small and grows toward ${Math.round(POWER_APM_MAX * 100)}% as games are added (about ${Math.round(powerApmShare(30) * 100)}% at 30 games, ${Math.round(powerApmShare(100) * 100)}% at 100). Each part is compared with everyone else's, so ${POWER_MEAN} is the middle of the group and 80 means one of the best in this group, not good at Rocket League. Few games pull you toward the middle; under ${POWER_SHRINK_GAMES + 1} games it's tagged early.`;

export const POWER_APM_INFO =
    `Team impact: how many goals a game your team does better (+) or worse (−) with you on it than the teammates and opponents alone would predict. +0.40 means about 0.4 goals a game better; 0 is the group’s middle. It counts for up to ${Math.round(POWER_APM_MAX * 100)}% of Power, less while there are few games.`;

/** The longer "More" behind the team-impact tip. */
export const POWER_APM_MORE = `How it’s worked out: every game is a line of “these players vs those players, and the goal difference was this”. One fit over every game at once (adjusted plus-minus, a ridge regression, λ = ${POWER_LAMBDA}) gives each player the share of that difference that follows them from lineup to lineup, so carrying a weaker teammate or beating stronger opponents counts for you and having a strong duo partner doesn’t inflate you. It runs twice, once on real goals and once on expected goals (xG, the quality of chances made minus allowed, which is less down to luck), and the two are averaged ${Math.round((1 - POWER_XG_BLEND) * 100)}/${Math.round(POWER_XG_BLEND * 100)}. A game’s margin counts at most ${POWER_MARGIN_CAP} goals, so one blowout can’t dominate, and overtime is scaled to five minutes. With few games it stays near 0 by design, and its share of Power starts small and grows toward ${Math.round(POWER_APM_MAX * 100)}% as more lineups are mixed. It never changes your match ratings; it only feeds Power.`;

/** Tiers for colouring a Power number. */
export const POWER_TIERS = [
    { min: 85, label: 'Elite', color: '#5b8cff' },
    { min: 75, label: 'Top', color: '#22c3a6' },
    { min: 68, label: 'Strong', color: '#34d399' },
    { min: 60, label: 'Mid-pack', color: '#a3c94a' },
    { min: 50, label: 'Chasing', color: '#ffb02e' },
    { min: -Infinity, label: 'Struggling', color: '#ff7a45' }
] as const;

/** What the overview and player page need per player (plain object, passes to client components). */
export interface PowerCell {
    power: number | null;
    rank: number | null;
    of: number;
    early: boolean;
    needs: number;
    apm: number;
    /** Team impact's share of Power right now (powerApmShare). */
    apmShare: number;
}

export const powerCells = (r: PowerResult): Record<string, PowerCell> =>
    Object.fromEntries(r.rows.map((x) => [x.playerId, { power: x.power, rank: x.rank, of: r.of, early: x.early, needs: x.needs, apm: x.apm, apmShare: r.apmShare }]));

export const powerTier = (p: number): (typeof POWER_TIERS)[number] => POWER_TIERS.find((t) => p >= t.min)!;

// ───────────────────────── inputs / outputs ─────────────────────────

export interface PowerGame {
    id: string;
    duration: number;
    /** Player ids, blue then orange. */
    teams: [string[], string[]];
    score: [number, number];
    xg: [number | null, number | null];
}

export interface PowerRatingIn {
    playerId: string;
    games: number;
    /** Plain average match rating. */
    rating: number;
}

export interface PowerRow {
    playerId: string;
    games: number;
    /** Plain average rating and the lightly shrunk one Power uses. */
    rating: number;
    ratingAdj: number;
    /** Adjusted plus-minus, goals a game (blend), and its goal-diff / xG-diff fits. */
    apm: number;
    apmGoals: number;
    apmXg: number | null;
    /** z of each part, the combined (re-scaled) z and the shrunk z Power is made from. */
    zRating: number | null;
    zApm: number | null;
    z: number | null;
    zShrunk: number | null;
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
    /** Qualifying players. */
    of: number;
    /** Team impact's share of Power for this many games (powerApmShare). */
    apmShare: number;
    games: number;
}

export interface PowerOptions {
    xgBlend?: number;
    lambda?: number;
    ratingPrior?: number;
    shrinkGames?: number;
}

// ───────────────────────── computation ─────────────────────────

const timeScale = (seconds: number) => 300 / Math.max(300, seconds || 300);
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sdOf = (a: number[]) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const zOf = (v: number, all: number[]) => {
    const s = sdOf(all);
    return s > 1e-9 ? (v - mean(all)) / s : 0;
};

/** The ranking's minimum games: 3, or fewer while nobody has played that many. */
export const powerMinGames = (gamesByPlayer: number[]): number => minGamesFor(gamesByPlayer);

/** Adjusted plus-minus per player: ridge fit of the (time-scaled) margin on +1 / −1 lineups. */
export function adjustedPlusMinus(games: PowerGame[], pick: 'goals' | 'xg', lambda = POWER_LAMBDA): Map<string, number> {
    const ids = [...new Set(games.flatMap((g) => [...g.teams[0], ...g.teams[1]]))];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const rows: { x: Map<number, number>; y: number }[] = [];
    for (const g of games) {
        const y = pick === 'goals' ? Math.max(-POWER_MARGIN_CAP, Math.min(POWER_MARGIN_CAP, g.score[0] - g.score[1])) : g.xg[0] != null && g.xg[1] != null ? g.xg[0] - g.xg[1] : null;
        if (y == null || !g.teams[0].length || !g.teams[1].length) continue;
        const x = new Map<number, number>();
        for (const id of g.teams[0]) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) + 1);
        for (const id of g.teams[1]) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) - 1);
        rows.push({ x, y: y * timeScale(g.duration) });
    }
    const out = new Map<string, number>();
    if (!rows.length) return out;
    const { beta } = ridge(rows, ids.length, lambda, false);
    // Only players who appear in a fitted row get a value.
    const seen = new Set<number>();
    for (const r of rows) for (const i of r.x.keys()) seen.add(i);
    ids.forEach((id, i) => seen.has(i) && out.set(id, beta[i]));
    return out;
}

export function computePower(games: PowerGame[], ratings: PowerRatingIn[], minGames: number, opts: PowerOptions = {}): PowerResult {
    const { xgBlend = POWER_XG_BLEND, lambda = POWER_LAMBDA, ratingPrior = POWER_RATING_PRIOR, shrinkGames = POWER_SHRINK_GAMES } = opts;
    const gd = adjustedPlusMinus(games, 'goals', lambda);
    const xg = adjustedPlusMinus(games, 'xg', lambda);
    const totalGames = ratings.reduce((s, r) => s + r.games, 0);
    const groupMean = totalGames ? ratings.reduce((s, r) => s + r.rating * r.games, 0) / totalGames : 7;

    const base = ratings.map((r) => {
        const apmGoals = gd.get(r.playerId) ?? 0;
        const apmXg = xg.get(r.playerId) ?? null;
        const apm = apmXg == null ? apmGoals : (1 - xgBlend) * apmGoals + xgBlend * apmXg;
        const ratingAdj = (r.rating * r.games + ratingPrior * groupMean) / (r.games + ratingPrior);
        return { ...r, ratingAdj, apm, apmGoals, apmXg };
    });
    const q = base.filter((r) => r.games >= minGames);
    const rAll = q.map((r) => r.ratingAdj);
    const aAll = q.map((r) => r.apm);
    const apmShare = powerApmShare(games.length);
    const raw = new Map(q.map((r) => [r.playerId, (1 - apmShare) * zOf(r.ratingAdj, rAll) + apmShare * zOf(r.apm, aAll)]));
    // Re-scale the blend to one SD so the mix doesn't shrink the spread.
    const rawSd = sdOf([...raw.values()]);

    const rows: PowerRow[] = base.map((r) => {
        const ok = r.games >= minGames;
        const z = ok ? (rawSd > 1e-9 ? raw.get(r.playerId)! / rawSd : 0) : null;
        const zShrunk = z == null ? null : (z * r.games) / (r.games + shrinkGames);
        return {
            ...r,
            zRating: ok ? zOf(r.ratingAdj, rAll) : null,
            zApm: ok ? zOf(r.apm, aAll) : null,
            z,
            zShrunk,
            power: zShrunk == null ? null : Math.max(1, Math.min(99, Math.round(POWER_MEAN + POWER_SCALE * zShrunk))),
            rank: null,
            early: ok && r.games <= shrinkGames,
            needs: Math.max(0, minGames - r.games)
        };
    });
    rows.sort((a, b) => (b.zShrunk ?? -Infinity) - (a.zShrunk ?? -Infinity) || b.games - a.games);
    let rank = 0;
    for (const r of rows) if (r.power != null) r.rank = ++rank;
    return { rows, minGames, of: rank, apmShare, games: games.length };
}
