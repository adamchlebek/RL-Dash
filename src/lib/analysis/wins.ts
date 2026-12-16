/**
 * What wins games: for each stat, compare a player's games where it was above
 * their own median with the games where it wasn't. Using each player's own
 * median (not the group's) means "Ross wins more 50/50s than usual" rather than
 * "good players win more 50/50s".
 */
import type { Dataset } from './data';
import { FEATURES } from './features';
import { correlation, evidence, median, pForR, type Evidence } from './stats';

export interface Split {
    featureKey: string;
    label: string;
    more: string;
    above: { wins: number; games: number };
    below: { wins: number; games: number };
    /** Point-biserial correlation between the stat and winning. */
    r: number;
    p: number;
    n: number;
    evidence: Evidence;
}

export interface PlayerWins {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    splits: Split[];
}

export interface WinsWaiting {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    losses: number;
    /** What's still missing, e.g. "2 more games" or "1 more win". */
    needs: string;
}

export interface WinsResult {
    /** Fewest games a player needs for their own splits. */
    minGames: number;
    /** Every stat across everyone, each player measured against their own usual. */
    group: Split[];
    players: PlayerWins[];
    /** Players who don't have enough games (or wins and losses) for their own splits yet. */
    waiting: WinsWaiting[];
}

const winsOf = (xs: { won: boolean }[]) => xs.filter((x) => x.won).length;

function split(rows: { v: number; c: number; won: boolean }[], feat: (typeof FEATURES)[number], nEff = rows.length): Split | null {
    // `c` is the value relative to the player's usual (0 = their median).
    const above = rows.filter((r) => r.c > 0);
    const below = rows.filter((r) => r.c <= 0);
    if (above.length < 2 || below.length < 2) return null;
    const r = correlation(
        rows.map((x) => x.c),
        rows.map((x) => (x.won ? 1 : 0))
    );
    if (!Number.isFinite(r)) return null;
    // Pooled rows aren't independent (four lines per game), so test against the number of games.
    const p = pForR(r, nEff);
    return {
        featureKey: feat.key,
        label: feat.label,
        more: feat.more,
        above: { wins: winsOf(above), games: above.length },
        below: { wins: winsOf(below), games: below.length },
        r,
        p,
        n: rows.length,
        evidence: evidence(p, nEff)
    };
}

export function computeWins(ds: Dataset): WinsResult {
    // Median splits need a few games on each side to mean anything.
    const minGames = 6;
    const lines = ds.games.flatMap((g) => g.lines);
    const byPlayer = new Map<string, typeof lines>();
    for (const l of lines) (byPlayer.get(l.playerId) ?? byPlayer.set(l.playerId, []).get(l.playerId)!).push(l);

    const group: Split[] = [];
    const perPlayer = new Map<string, Split[]>();
    for (const feat of FEATURES) {
        if (feat.outcome) continue;
        const pooled: { v: number; c: number; won: boolean }[] = [];
        for (const [pid, ls] of byPlayer) {
            const rows = ls.filter((l) => l.f[feat.key] != null).map((l) => ({ v: l.f[feat.key]!, won: l.won }));
            if (rows.length < 3) continue;
            const m = median(rows.map((r) => r.v));
            const centred = rows.map((r) => ({ ...r, c: r.v - m }));
            pooled.push(...centred);
            const wins = winsOf(rows);
            if (rows.length >= minGames && wins >= 2 && rows.length - wins >= 2) {
                const s = split(centred, feat);
                if (s) (perPlayer.get(pid) ?? perPlayer.set(pid, []).get(pid)!).push(s);
            }
        }
        const s = split(pooled, feat, ds.games.length);
        if (s) group.push(s);
    }
    const rank = (a: Split, b: Split) => a.p - b.p || Math.abs(b.r) - Math.abs(a.r);
    group.sort(rank);

    const players: PlayerWins[] = [...ds.players.values()]
        .filter((p) => perPlayer.has(p.id))
        .map((p) => ({
            playerId: p.id,
            name: p.name,
            img: p.img,
            games: p.games,
            splits: perPlayer.get(p.id)!.sort(rank).slice(0, 4)
        }))
        .sort((a, b) => b.games - a.games);

    const plural = (n: number, w: string) => `${n} more ${w}${n === 1 ? '' : w.endsWith('s') ? 'es' : 's'}`;
    const waiting: WinsWaiting[] = [...ds.players.values()]
        .filter((p) => !perPlayer.has(p.id))
        .map((p) => {
            const ls = byPlayer.get(p.id) ?? [];
            const wins = winsOf(ls);
            const losses = ls.length - wins;
            const needs = [
                ls.length < minGames ? plural(minGames - ls.length, 'game') : null,
                wins < 2 ? plural(2 - wins, 'win') : null,
                losses < 2 ? plural(2 - losses, 'loss') : null
            ].filter(Boolean);
            return {
                playerId: p.id,
                name: p.name,
                img: p.img,
                games: ls.length,
                wins,
                losses,
                needs: needs.length ? needs.join(' and ') : 'a clearer pattern'
            };
        })
        .sort((a, b) => b.games - a.games);
    return { minGames, group, players, waiting };
}

/** Win rate of a side, 0–100. */
export const rate = (s: { wins: number; games: number }): number => (s.games ? (s.wins / s.games) * 100 : NaN);
