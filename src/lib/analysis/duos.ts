/**
 * Player strengths (a logistic team-strength model: every player gets a
 * strength θ from every result, P(win) = σ(Σθ_us − Σθ_them)) and the duos'
 * chemistry, which comes from the one shared chemistry function (chemistry.ts:
 * how they play together in the replays plus results vs expectation).
 */
import type { Dataset } from './data';
import type { ChemistryResult } from '../chemistry';
import { expit, fitStrengths, wilson } from './stats';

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

/** A teammate pair's chemistry (chemistry.ts), as the analysis page and Claude see it. */
export interface DuoChem {
    a: { playerId: string; name: string; img: string | null };
    b: { playerId: string; name: string; img: string | null };
    /** Team size the pair played in (2 = 2v2, 3 = a pair inside 3v3 teams). */
    mode: number;
    games: number;
    wins: number;
    /** Chemistry 0–100 (50 = an ordinary pairing here; what's about this pairing); null under the minimum games. */
    score: number | null;
    /** Team play 0–100 (raw level of the seven pillars), and the ± of both. */
    teamPlay: number | null;
    pm: number | null;
    teamPlayPm: number | null;
    /** Team-play pillars (shrunk z, 0 = the group's average pairing). */
    pillars: { key: string; label: string; z: number }[];
    early: boolean;
    /** Goals a game above (+) / below what their individual levels predict. */
    vsExpected: number | null;
    strength: string | null;
    friction: string | null;
    summary: string;
}

export interface DuoResult {
    /** Ridge strength: how hard strengths are pulled to average. */
    lambda: number;
    strengths: Strength[];
    duos: DuoChem[];
}

/** The chemistry function's duos in the analysis page's shape, best first. */
export function chemistryDuos(chem: ChemistryResult): DuoChem[] {
    return chem.duos.map((d) => ({
        a: d.players[0],
        b: d.players[1],
        mode: d.mode,
        games: d.games,
        wins: d.wins,
        score: d.score,
        teamPlay: d.teamPlay,
        pm: d.scorePm,
        teamPlayPm: d.teamPlayPm,
        pillars: d.pillars.map((p) => ({ key: p.key, label: p.label, z: Math.round(p.z * 100) / 100 })),
        early: d.early,
        vsExpected: d.vsExpected,
        strength: d.strength?.text ?? null,
        friction: d.friction?.text ?? null,
        summary: d.summary
    }));
}

export function computeDuos(ds: Dataset): Omit<DuoResult, 'duos'> {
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
    for (const g of ds.games)
        for (const l of g.lines) {
            const r = rec.get(l.playerId) ?? { games: 0, wins: 0 };
            r.games++;
            if (g.winner === l.team) r.wins++;
            rec.set(l.playerId, r);
        }

    const strengths: Strength[] = [...theta.entries()]
        .map(([id, t]) => {
            const r = rec.get(id) ?? { games: 0, wins: 0 };
            const w = wilson(r.wins, r.games);
            return { ...who(id), games: r.games, wins: r.wins, theta: t, impact: expit(t) * 100, winRate: w.p * 100, lo: w.lo * 100, hi: w.hi * 100 };
        })
        .sort((a, b) => b.theta - a.theta);

    return { lambda, strengths };
}
