/**
 * Form (recent games vs everything before them) and consistency (how much a
 * player's rating swings from game to game).
 */
import type { Dataset } from './data';
import { clamp, evidence, mean, quantile, sd, sdInterval, welch, type Evidence } from './stats';

export interface FormRow {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    /** Recent window size for this player. */
    window: number;
    recent: { rating: number; wins: number; games: number };
    before: { rating: number; wins: number; games: number } | null;
    /** Recent minus before, rating points. */
    delta: number;
    p: number;
    evidence: Evidence;
    status: 'hot' | 'cold' | 'steady' | 'new';
    /** + wins, − losses, most recent run. */
    streak: number;
    /** Every rating, oldest first. */
    ratings: number[];
}

export interface ConsistencyRow {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    mean: number;
    sd: number;
    lo: number;
    hi: number;
    floor: number;
    ceiling: number;
    min: number;
    max: number;
    ratings: number[];
}

/** Recent window: about a quarter of a player's games, between 3 and 20. */
export const formWindow = (n: number): number => clamp(Math.round(n / 4), 3, 20);

export function computeForm(ds: Dataset): { rows: FormRow[]; consistency: ConsistencyRow[]; groupSd: number } {
    const byPlayer = new Map<string, { rating: number | null; won: boolean }[]>();
    for (const g of ds.games)
        for (const l of g.lines) (byPlayer.get(l.playerId) ?? byPlayer.set(l.playerId, []).get(l.playerId)!).push({ rating: l.rating, won: l.won });

    const rows: FormRow[] = [];
    const consistency: ConsistencyRow[] = [];
    for (const [pid, ls] of byPlayer) {
        const p = ds.players.get(pid)!;
        const ratings = ls.map((l) => l.rating).filter((r): r is number => r != null);
        let streak = 0;
        for (let i = ls.length - 1; i >= 0; i--) {
            const w = ls[i].won;
            if (streak === 0) streak = w ? 1 : -1;
            else if (w === streak > 0) streak += w ? 1 : -1;
            else break;
        }
        const window = formWindow(ls.length);
        const rated = ls.filter((l) => l.rating != null) as { rating: number; won: boolean }[];
        const recentL = rated.slice(-window);
        const beforeL = rated.slice(0, -window);
        const recent = { rating: mean(recentL.map((l) => l.rating)), wins: recentL.filter((l) => l.won).length, games: recentL.length };
        // Need at least three earlier games for a baseline.
        const before = beforeL.length >= 3 ? { rating: mean(beforeL.map((l) => l.rating)), wins: beforeL.filter((l) => l.won).length, games: beforeL.length } : null;
        const t = before ? welch(recentL.map((l) => l.rating), beforeL.map((l) => l.rating)) : { diff: NaN, p: NaN };
        const spread = sd(ratings);
        const ev = before ? evidence(t.p, rated.length) : 'noise';
        // Hot / cold: a move of at least half the player's usual swing that isn't obviously noise.
        const big = before && Number.isFinite(spread) && Math.abs(t.diff) >= 0.5 * spread;
        const status: FormRow['status'] = !before ? 'new' : big && ev !== 'noise' ? (t.diff > 0 ? 'hot' : 'cold') : 'steady';
        rows.push({ playerId: pid, name: p.name, img: p.img, games: ls.length, window, recent, before, delta: t.diff, p: t.p, evidence: ev, status, streak, ratings });

        if (ratings.length >= 3) {
            const s = sd(ratings);
            const ci = sdInterval(s, ratings.length);
            consistency.push({
                playerId: pid,
                name: p.name,
                img: p.img,
                games: ratings.length,
                mean: mean(ratings),
                sd: s,
                lo: ci.lo,
                hi: ci.hi,
                floor: quantile(ratings, 0.1),
                ceiling: quantile(ratings, 0.9),
                min: Math.min(...ratings),
                max: Math.max(...ratings),
                ratings
            });
        }
    }
    const order = { hot: 0, cold: 1, steady: 2, new: 3 };
    rows.sort((a, b) => order[a.status] - order[b.status] || Math.abs(b.delta || 0) - Math.abs(a.delta || 0) || b.games - a.games);
    consistency.sort((a, b) => a.sd - b.sd);
    const all = ds.games.flatMap((g) => g.lines.map((l) => l.rating)).filter((r): r is number => r != null);
    return { rows, consistency, groupSd: sd(all) };
}
