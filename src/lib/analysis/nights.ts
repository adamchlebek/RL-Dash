/**
 * Session effects: does anyone warm up or fade over a night? Ratings are
 * centred on each player's own average first, so a night where only the good
 * players stayed late doesn't look like "everyone got better".
 */
import type { Dataset } from './data';
import { evidence, mean, slope, type Evidence } from './stats';

export interface NightBucket {
    /** Game number within the night; the last bucket may be "n+". */
    index: number;
    label: string;
    games: number;
    nights: number;
    /** Group average rating in these games. */
    rating: number;
    /** Average vs each player's own usual (rating points). */
    vsUsual: number;
    goals: number;
    overtimes: number;
}

export interface NightPlayer {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    /** Rating change per extra game in a night. */
    slope: number;
    p: number;
    evidence: Evidence;
    /** Vs their usual in the first and second half of a night. */
    early: number;
    late: number;
}

export interface NightsResult {
    nights: number;
    avgLength: number;
    longest: number;
    buckets: NightBucket[];
    /** Pooled within-player trend per game in a night. */
    trend: { slope: number; p: number; evidence: Evidence; n: number };
    players: NightPlayer[];
    /** Players without enough games across enough game numbers yet. */
    waiting: { playerId: string; name: string; img: string | null; games: number; needs: string }[];
}

export function computeNights(ds: Dataset): NightsResult {
    const lengths = new Map<string, number>();
    for (const g of ds.games) lengths.set(g.nightId, Math.max(lengths.get(g.nightId) ?? 0, g.nightIndex));
    const nights = lengths.size;

    const usual = new Map<string, number>();
    {
        const acc = new Map<string, number[]>();
        for (const g of ds.games) for (const l of g.lines) if (l.rating != null) (acc.get(l.playerId) ?? acc.set(l.playerId, []).get(l.playerId)!).push(l.rating);
        for (const [id, rs] of acc) usual.set(id, mean(rs));
    }

    // Buckets: one per game number while at least two nights reach it; the rest merge into "n+".
    const reach = (i: number) => [...lengths.values()].filter((n) => n >= i).length;
    let cap = 1;
    while (reach(cap + 1) >= 2) cap++;
    const buckets: NightBucket[] = [];
    for (let i = 1; i <= cap; i++) {
        const gs = ds.games.filter((g) => (i < cap ? g.nightIndex === i : g.nightIndex >= i));
        if (!gs.length) continue;
        const ls = gs.flatMap((g) => g.lines).filter((l) => l.rating != null);
        buckets.push({
            index: i,
            label: i < cap || Math.max(...gs.map((g) => g.nightIndex)) === i ? `Game ${i}` : `Game ${i}+`,
            games: gs.length,
            nights: new Set(gs.map((g) => g.nightId)).size,
            rating: mean(ls.map((l) => l.rating!)),
            vsUsual: mean(ls.map((l) => l.rating! - usual.get(l.playerId)!)),
            goals: mean(gs.map((g) => g.blueScore + g.orangeScore)),
            overtimes: gs.filter((g) => g.overtime).length
        });
    }

    const xs: number[] = [];
    const ys: number[] = [];
    const per = new Map<string, { x: number[]; y: number[]; early: number[]; late: number[] }>();
    for (const g of ds.games) {
        const len = lengths.get(g.nightId)!;
        for (const l of g.lines) {
            if (l.rating == null) continue;
            const c = l.rating - usual.get(l.playerId)!;
            xs.push(g.nightIndex);
            ys.push(c);
            const p = per.get(l.playerId) ?? { x: [], y: [], early: [], late: [] };
            p.x.push(g.nightIndex);
            p.y.push(c);
            if (len > 1) ((g.nightIndex - 1) / (len - 1) < 0.5 ? p.early : p.late).push(c);
            per.set(l.playerId, p);
        }
    }
    const t = slope(xs, ys);
    const players: NightPlayer[] = [...per.entries()]
        .filter(([, v]) => v.x.length >= 6 && new Set(v.x).size >= 3)
        .map(([id, v]) => {
            const s = slope(v.x, v.y);
            const p = ds.players.get(id)!;
            return {
                playerId: id,
                name: p.name,
                img: p.img,
                games: v.x.length,
                slope: s.slope,
                p: s.p,
                evidence: evidence(s.p, v.x.length),
                early: mean(v.early),
                late: mean(v.late)
            };
        })
        .sort((a, b) => b.slope - a.slope);

    return {
        nights,
        avgLength: nights ? ds.games.length / nights : 0,
        longest: Math.max(0, ...lengths.values()),
        buckets,
        trend: { slope: t.slope, p: t.p, evidence: evidence(t.p, xs.length), n: xs.length },
        players,
        waiting: [...ds.players.values()]
            .filter((p) => !players.some((x) => x.playerId === p.id))
            .map((p) => {
                const v = per.get(p.id);
                const games = v?.x.length ?? 0;
                const spread = v ? new Set(v.x).size : 0;
                const needs = [
                    games < 6 ? `${6 - games} more game${6 - games === 1 ? '' : 's'}` : null,
                    spread < 3 ? 'games at more points in a night (early and late)' : null
                ].filter(Boolean);
                return { playerId: p.id, name: p.name, img: p.img, games, needs: needs.join(' and ') || 'more games' };
            })
    };
}
