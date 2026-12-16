/**
 * Duo chemistry vs expectation. A logistic team-strength model gives every
 * player a strength θ from every result (P(win) = σ(Σθ_us − Σθ_them)); a duo's
 * expected wins are what their strengths predict against the opponents they
 * actually faced. Beating that is chemistry; matching it is just two good
 * players.
 */
import type { Dataset } from './data';
import { evidence, expit, fitStrengths, pFromZ, wilson, type Evidence } from './stats';

export interface Strength {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    theta: number;
    /** Win chance with an average teammate vs average opponents, 0–100. */
    impact: number;
    /** Raw win rate and its 95% interval, 0–100. */
    winRate: number;
    lo: number;
    hi: number;
}

export interface DuoChem {
    a: { playerId: string; name: string; img: string | null };
    b: { playerId: string; name: string; img: string | null };
    games: number;
    wins: number;
    /** Expected wins from the two players' strengths and the opponents faced. */
    expected: number;
    /** (wins − expected) per game, in win-percentage points. */
    chemistry: number;
    p: number;
    evidence: Evidence;
}

export interface DuoResult {
    /** Ridge strength: how hard strengths are pulled to average. */
    lambda: number;
    strengths: Strength[];
    duos: DuoChem[];
}

export function computeDuos(ds: Dataset): DuoResult {
    const lambda = 1;
    const fit = ds.games.map((g) => ({
        a: g.lines.filter((l) => l.team === 0).map((l) => l.playerId),
        b: g.lines.filter((l) => l.team === 1).map((l) => l.playerId),
        aWon: g.winner === 0
    }));
    const theta = fitStrengths(fit, { lambda });
    const who = (id: string) => {
        const p = ds.players.get(id)!;
        return { playerId: id, name: p.name, img: p.img };
    };

    const rec = new Map<string, { games: number; wins: number }>();
    const pairs = new Map<string, { a: string; b: string; games: number; wins: number; exp: number; varSum: number }>();
    for (const g of ds.games) {
        const sides = [0, 1].map((t) => g.lines.filter((l) => l.team === t).map((l) => l.playerId));
        const s = [0, 1].map((t) => sides[t].reduce((acc, id) => acc + (theta.get(id) ?? 0), 0));
        for (const team of [0, 1]) {
            const pWin = expit(s[team] - s[1 - team]);
            const won = g.winner === team;
            for (const id of sides[team]) {
                const r = rec.get(id) ?? { games: 0, wins: 0 };
                r.games++;
                if (won) r.wins++;
                rec.set(id, r);
            }
            const ids = [...sides[team]].sort();
            for (let i = 0; i < ids.length; i++)
                for (let j = i + 1; j < ids.length; j++) {
                    const k = `${ids[i]}|${ids[j]}`;
                    const acc = pairs.get(k) ?? { a: ids[i], b: ids[j], games: 0, wins: 0, exp: 0, varSum: 0 };
                    acc.games++;
                    if (won) acc.wins++;
                    acc.exp += pWin;
                    acc.varSum += pWin * (1 - pWin);
                    pairs.set(k, acc);
                }
        }
    }

    const strengths: Strength[] = [...theta.entries()]
        .map(([id, t]) => {
            const r = rec.get(id) ?? { games: 0, wins: 0 };
            const w = wilson(r.wins, r.games);
            return { ...who(id), games: r.games, wins: r.wins, theta: t, impact: expit(t) * 100, winRate: w.p * 100, lo: w.lo * 100, hi: w.hi * 100 };
        })
        .sort((a, b) => b.theta - a.theta);

    const duos: DuoChem[] = [...pairs.values()]
        .map((d) => {
            const z = d.varSum > 0 ? (d.wins - d.exp) / Math.sqrt(d.varSum) : 0;
            const p = pFromZ(z);
            return {
                a: who(d.a),
                b: who(d.b),
                games: d.games,
                wins: d.wins,
                expected: d.exp,
                chemistry: ((d.wins - d.exp) / d.games) * 100,
                p,
                evidence: evidence(p, d.games)
            };
        })
        .sort((x, y) => y.chemistry - x.chemistry || y.games - x.games);
    return { lambda, strengths, duos };
}
