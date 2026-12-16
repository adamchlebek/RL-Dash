/**
 * How games unfold: first goals, leads, comebacks, when goals come, whether a
 * goal tends to bring another, plus finishing vs xG and a couple of oddities.
 */
import type { Dataset } from './data';
import { evidence, mean, pFromZ, wilson, type Evidence } from './stats';

export interface Rate {
    k: number;
    n: number;
    /** 0–100 */
    pct: number;
    lo: number;
    hi: number;
}

const rateOf = (k: number, n: number): Rate => {
    const w = wilson(k, n);
    return { k, n, pct: w.p * 100, lo: w.lo * 100, hi: w.hi * 100 };
};

export interface Finishing {
    playerId: string;
    name: string;
    img: string | null;
    games: number;
    goals: number;
    xg: number;
    /** Goals − xG per game. */
    diff: number;
    p: number;
    evidence: Evidence;
}

export interface ScoringResult {
    games: number;
    firstGoal: Rate;
    /** Winner trailed at some point. */
    comeback: Rate;
    /** Winner came back from 2+ down. */
    bigComeback: Rate;
    /** For each minute mark: of the games with a leader then, how many the leader won. */
    leads: { minute: number; rate: Rate }[];
    /** Goals per game in each minute of regulation, then overtime. */
    byMinute: { label: string; goals: number; perGame: number }[];
    /** After a goal, the same team scores the next one. */
    nextGoal: Rate;
    blueWins: Rate;
    oneGoal: Rate;
    overtime: Rate;
    goalsPerGame: number;
    finishing: Finishing[];
}

export function computeScoring(ds: Dataset): ScoringResult {
    const games = ds.games;
    let firstK = 0;
    let firstN = 0;
    let comebackK = 0;
    let nextK = 0;
    let nextN = 0;
    const leadAcc = [1, 2, 3, 4].map((m) => ({ minute: m, k: 0, n: 0 }));
    const minuteGoals = [0, 0, 0, 0, 0];
    let otGoals = 0;

    for (const g of games) {
        const goals = g.goals;
        if (goals.length) {
            firstN++;
            if (goals[0].team === g.winner) firstK++;
        }
        const score = [0, 0];
        let trailed = false;
        for (const goal of goals) {
            score[goal.team]++;
            if (score[1 - g.winner] > score[g.winner]) trailed = true;
            if (g.overtime && goal === goals.at(-1)) otGoals++;
            else minuteGoals[Math.min(4, Math.floor(goal.at / 60))]++;
        }
        if (trailed) comebackK++;
        for (let i = 1; i < goals.length; i++) {
            nextN++;
            if (goals[i].team === goals[i - 1].team) nextK++;
        }
        for (const acc of leadAcc) {
            const s = [0, 0];
            for (const goal of goals) if (goal.at < acc.minute * 60) s[goal.team]++;
            if (s[0] !== s[1]) {
                acc.n++;
                if ((s[0] > s[1] ? 0 : 1) === g.winner) acc.k++;
            }
        }
    }

    const otCount = games.filter((g) => g.overtime).length;
    const byMinute = [
        ...minuteGoals.map((n, i) => ({ label: `${i}–${i + 1} min`, goals: n, perGame: games.length ? n / games.length : 0 })),
        { label: 'Overtime', goals: otGoals, perGame: otCount ? otGoals / otCount : 0 }
    ];

    // Finishing: actual goals vs xG, over games that have xG.
    const fin = new Map<string, { games: number; goals: number; xg: number }>();
    for (const g of games)
        for (const l of g.lines) {
            if (l.raw.xg == null) continue;
            const f = fin.get(l.playerId) ?? { games: 0, goals: 0, xg: 0 };
            f.games++;
            f.goals += l.raw.goals;
            f.xg += l.raw.xg;
            fin.set(l.playerId, f);
        }
    const finishing: Finishing[] = [...fin.entries()]
        .filter(([, f]) => f.xg > 0)
        .map(([id, f]) => {
            const p = ds.players.get(id)!;
            // Goals are roughly Poisson around xG.
            const pv = pFromZ((f.goals - f.xg) / Math.sqrt(f.xg));
            return { playerId: id, name: p.name, img: p.img, games: f.games, goals: f.goals, xg: f.xg, diff: (f.goals - f.xg) / f.games, p: pv, evidence: evidence(pv, f.games) };
        })
        .sort((a, b) => b.diff - a.diff);

    return {
        games: games.length,
        firstGoal: rateOf(firstK, firstN),
        comeback: rateOf(comebackK, games.length),
        bigComeback: rateOf(games.filter((g) => g.comeback).length, games.length),
        leads: leadAcc.map((a) => ({ minute: a.minute, rate: rateOf(a.k, a.n) })),
        byMinute,
        nextGoal: rateOf(nextK, nextN),
        blueWins: rateOf(games.filter((g) => g.winner === 0).length, games.length),
        oneGoal: rateOf(games.filter((g) => Math.abs(g.blueScore - g.orangeScore) === 1).length, games.length),
        overtime: rateOf(otCount, games.length),
        goalsPerGame: mean(games.map((g) => g.blueScore + g.orangeScore)) || 0,
        finishing
    };
}
