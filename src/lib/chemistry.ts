/**
 * Team chemistry, per duo and per trio: one score (0–100, 50 = an ordinary
 * pairing in this group) built from how two players actually play together,
 * plus how their results compare with what their individual levels predict.
 *
 * Inputs are the per-game, per-pair counts from rating/teamplay.ts (stored as
 * one `teamplay` GameEvent per team per game) and every game's score and xG.
 * Seven components (research: BoostRoom rotation / 50-50 guides, Dignitas,
 * Bransen & Van Haaren "Player Chemistry" (arXiv 2003.01712), lineup RAPM
 * shrinkage):
 *
 *   sameBall  20%  both going for the same ball (not a pinch or a pass), per 5 min, fewer is better
 *   clump     15%  close together (< 1,300 uu) or in the same third×third cell, away from your goal
 *   cover     15%  someone goal-side; minus both upfield while they have it
 *   handoff   10%  the other in the support band (1,200–5,000 uu, goal-side, facing it) at each challenge
 *   linkup    15%  passes and passing chains (1, 3, 6, 10… per 1–4-pass chain, ×1.5 into a shot), xG set
 *                  up for each other, pinches that worked, pre-jumps onto each other's pass, per 5 min
 *   way        5%  team bumps, loose balls in your half you both left, both at the same big pad
 *   results   20%  goal and xG difference vs what the players' individual strengths predict
 *                  (ridge team models fitted on every game of the mode, opponents included)
 *
 * (The proposal had link-up 10%, backing up 15%. On the 16 demo games
 * link-up, chains above all, went with winning (r 0.29 per team-game) and
 * backing up barely did (r 0.07), so 5 points moved across.)
 *
 * Each component is z-scored over every duo-game of the same mode (2v2 and 3v3
 * apart), a duo's mean z is shrunk toward 0 by n / (n + 8), and the score is
 * 50 + SCALE × the weighted sum, clamped to 0–100. Shown from 5 games, tagged
 * "early" under 10. Trios (3v3, 8+ games): their three pairs' process score,
 * the third-man check (last man 2,000+ uu goal-side) and the trio's results.
 *
 * Pure functions; chemistryQueries.ts loads the data.
 */

import type { PairStats, TeamClip } from './rating/teamplay';

export type ChemKey = 'sameBall' | 'clump' | 'cover' | 'handoff' | 'linkup' | 'way' | 'results';

export interface ChemComponentDef {
    key: ChemKey;
    label: string;
    weight: number;
    /** Plain-words strength / friction chips. */
    good: string;
    bad: string;
    info: string;
}

export const CHEM_COMPONENTS: ChemComponentDef[] = [
    {
        key: 'sameBall',
        label: 'Same ball',
        weight: 0.2,
        good: 'rarely go for the same ball',
        bad: 'often go for the same ball',
        info: 'How often both went for the same ball at once (each within 900 uu, closing on it and pointed at it, within 0.8 s of each other), whatever happened next. An intentional pinch or one passing to the other doesn’t count. Fewer is better.'
    },
    {
        key: 'clump',
        label: 'Spacing',
        weight: 0.15,
        good: 'keep their spacing',
        bad: 'often clump on one side',
        info: 'Share of live play spent within 1,300 uu of each other (and, at half weight, in the same ninth of the pitch), leaving out moments with the ball near your own goal where everyone collapses. Less is better.'
    },
    {
        key: 'cover',
        label: 'Cover',
        weight: 0.15,
        good: 'always leave someone back',
        bad: 'leave the net open together',
        info: 'Share of live play with at least one of them 300+ uu goal-side of the ball, minus the share of the opponents’ possession with both of them upfield of it.'
    },
    {
        key: 'handoff',
        label: 'Backing up',
        weight: 0.1,
        good: 'back each other up on challenges',
        bad: 'leave each other alone on challenges',
        info: 'When one challenged outside your own third, how often the other was in the support band: 1,200–5,000 uu from the ball, goal-side of it and facing it, ready for the next touch.'
    },
    {
        key: 'linkup',
        label: 'Link-up',
        weight: 0.15,
        good: 'great passing chains',
        bad: 'rarely pass to each other',
        info: 'Passes between them, weighted up for passing chains (a 2-pass give-and-go counts 3, a 3-pass move 6, 4 passes 10; half again if it ends in a shot), plus chances set up for each other (by xG), pinches that worked, and pre-jumps onto each other’s pass. Per 5 minutes.'
    },
    {
        key: 'way',
        label: 'Out of the way',
        weight: 0.05,
        good: 'stay out of each other’s way',
        bad: 'get in each other’s way',
        info: 'Bumping each other, both sitting off a loose ball in your half for a second while the opponents got to it, and both going for the same big boost pad. Fewer is better.'
    },
    {
        key: 'results',
        label: 'Results vs expected',
        weight: 0.2,
        good: 'win by more than their levels say',
        bad: 'do worse together than their levels say',
        info: 'Goal difference and xG difference together, compared with what each player’s individual strength predicts against the opponents they actually faced (ridge team models over every game, so a strong player carrying a weak one isn’t chemistry). Half goal difference, a quarter xG for, a quarter xG against.'
    }
];
export const CHEM_COMPONENT = new Map(CHEM_COMPONENTS.map((c) => [c.key, c]));

/** Games before a score is shown, before it loses the "early" tag, and for trios. */
export const CHEM_MIN_GAMES = 5;
export const CHEM_SOLID_GAMES = 10;
export const CHEM_TRIO_MIN_GAMES = 8;
/** Shrinkage pseudo-games: a duo's mean z × n / (n + CHEM_SHRINK). */
export const CHEM_SHRINK = 8;
/** Points per unit of the weighted, shrunk z composite. */
export const CHEM_SCALE = 15;

export const CHEMISTRY_INFO = `Chemistry out of 100: 50 is an ordinary pairing in this group. Built from how they actually play together in the replays (${CHEM_COMPONENTS.filter((c) => c.key !== 'results')
    .map((c) => `${c.label.toLowerCase()} ${Math.round(c.weight * 100)}%`)
    .join(', ')}) and their results compared with what their individual levels predict (${Math.round(CHEM_COMPONENT.get('results')!.weight * 100)}%). Each part is compared with every other pairing’s games in the same mode, and pulled toward 50 until they’ve played plenty together (${CHEM_SHRINK} games’ worth of doubt), so a few games can’t make anyone look perfect. Shown from ${CHEM_MIN_GAMES} games together; "early" under ${CHEM_SOLID_GAMES}.`;

// ───────────────────────── inputs ─────────────────────────

export interface ChemWho {
    playerId: string;
    name: string;
    img: string | null;
}

/** One team in one game. */
export interface ChemTeamGame {
    gameId: string;
    playedAt: number;
    mode: number;
    team: 0 | 1;
    won: boolean;
    /** Player ids on this team and the other. */
    us: string[];
    them: string[];
    gf: number;
    ga: number;
    xgf: number | null;
    xga: number | null;
    /** Seconds of play the minutes-based rates use (0 without team-play data). */
    seconds: number;
    /** Per-pair counts with player ids; null for games without team-play data (older parses). */
    pairs: (PairStats & { a: string; b: string })[] | null;
    trio: { frames: number; lastMan: number } | null;
    clips: (TeamClip & { keys: string[] })[];
}

// ───────────────────────── outputs ─────────────────────────

export interface ChemPart {
    key: ChemKey;
    /** Shrunk mean z (what the score uses). */
    z: number;
    /** Plain-unit value for this pairing and the mode's average (see CHEM_UNITS). */
    value: number | null;
    group: number | null;
    /** Games that had data for this part. */
    n: number;
}

export interface ChemClip {
    gameId: string;
    t: number;
    kind: TeamClip['kind'];
    /** Chain length, for chains. */
    n?: number;
    good?: boolean;
    shot?: boolean;
    label: string;
}

export interface Lineup {
    mode: number;
    players: ChemWho[];
    games: number;
    wins: number;
    gf: number;
    ga: number;
    /** Games with team-play data (the process components). */
    tracked: number;
    /** 0–100, null under the minimum games. */
    score: number | null;
    early: boolean;
    /** Results vs expected: goals per game above (+) or below what their levels predict. */
    vsExpected: number | null;
    parts: ChemPart[];
    strength: { key: ChemKey; text: string } | null;
    friction: { key: ChemKey; text: string } | null;
    /** Deterministic plain-English write-up. */
    summary: string;
    clips: ChemClip[];
    /** Totals over their games: pinches that worked, passing chains (2+ passes), same-ball clashes. */
    counts: { pinches: number; chains: number; clashes: number };
    /** Trios only: share of frames with the last man 2,000+ uu goal-side. */
    thirdMan?: number | null;
}

export interface ChemistryResult {
    modes: number[];
    duos: Lineup[];
    trios: Lineup[];
    /** Per mode, the average plain-unit value of each component over all duo-games. */
    group: Record<string, Partial<Record<ChemKey, number>>>;
}

/** Units and formatting of each component's plain value (for tables and text). */
export const CHEM_UNITS: Record<ChemKey, { fmt: (v: number) => string; unit: string }> = {
    sameBall: { fmt: (v) => v.toFixed(1), unit: 'clashes / 5 min' },
    clump: { fmt: (v) => `${Math.round(v * 100)}%`, unit: 'of the time bunched up' },
    cover: { fmt: (v) => `${Math.round(v * 100)}%`, unit: 'of the time someone back' },
    handoff: { fmt: (v) => `${Math.round(v * 100)}%`, unit: 'of challenges backed up' },
    linkup: { fmt: (v) => v.toFixed(1), unit: 'link-up points / 5 min' },
    way: { fmt: (v) => v.toFixed(2), unit: 'collisions / 5 min' },
    results: { fmt: (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`, unit: 'goals a game vs expected' }
};

// ───────────────────────── maths ─────────────────────────

const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const sd = (a: number[]) => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
};
const per5 = (n: number, seconds: number) => (seconds > 0 ? (n * 300) / seconds : 0);
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Solve A·x = b (Gauss-Jordan, partial pivoting). */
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
 * Ridge least squares: y ≈ x·β (+ intercept when `intercept`), penalty λ on β
 * (not the intercept). Rows are sparse { index: coefficient } maps.
 */
function ridge(rows: { x: Map<number, number>; y: number }[], k: number, lambda: number, intercept: boolean): { beta: number[]; c: number } {
    const K = k + (intercept ? 1 : 0);
    const A = Array.from({ length: K }, () => new Array<number>(K).fill(0));
    const b = new Array<number>(K).fill(0);
    for (const r of rows) {
        const xs: [number, number][] = [...r.x.entries()];
        if (intercept) xs.push([k, 1]);
        for (const [i, vi] of xs) {
            b[i] += vi * r.y;
            for (const [j, vj] of xs) A[i][j] += vi * vj;
        }
    }
    for (let i = 0; i < k; i++) A[i][i] += lambda;
    if (intercept) A[k][k] += 1e-6;
    const sol = solve(A, b);
    return { beta: sol.slice(0, k), c: intercept ? sol[k] : 0 };
}

/**
 * Per team-game: actual minus predicted, from player strengths fitted on every
 * game of the mode. Goal difference: gd = Σθ_us − Σθ_them. xG: xgf = μ +
 * Σatt_us − Σdef_them. Residual = ½ goal-diff residual + ¼ xG-for residual +
 * ¼ (predicted − actual) xG against.
 */
function resultResiduals(games: ChemTeamGame[]): Map<ChemTeamGame, number> {
    const ids = [...new Set(games.flatMap((g) => [...g.us, ...g.them]))];
    const ix = new Map(ids.map((id, i) => [id, i]));
    const P = ids.length;
    // One goal-difference row per game (team 0's side; the other side is its mirror).
    const seen = new Set<string>();
    const gdRows: { x: Map<number, number>; y: number }[] = [];
    const xgRows: { x: Map<number, number>; y: number }[] = [];
    for (const g of games) {
        if (!seen.has(g.gameId)) {
            seen.add(g.gameId);
            const x = new Map<number, number>();
            for (const id of g.us) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) + 1);
            for (const id of g.them) x.set(ix.get(id)!, (x.get(ix.get(id)!) ?? 0) - 1);
            gdRows.push({ x, y: g.gf - g.ga });
        }
        if (g.xgf != null) {
            const x = new Map<number, number>();
            for (const id of g.us) x.set(ix.get(id)!, 1);
            for (const id of g.them) x.set(P + ix.get(id)!, -1);
            xgRows.push({ x, y: g.xgf });
        }
    }
    const gd = ridge(gdRows, P, 3, false).beta;
    const xg = xgRows.length >= 4 ? ridge(xgRows, 2 * P, 3, true) : null;
    const sum = (list: string[], f: (i: number) => number) => list.reduce((s, id) => s + f(ix.get(id)!), 0);
    const out = new Map<ChemTeamGame, number>();
    for (const g of games) {
        const rGd = g.gf - g.ga - (sum(g.us, (i) => gd[i]) - sum(g.them, (i) => gd[i]));
        if (xg && g.xgf != null && g.xga != null) {
            const pf = xg.c + sum(g.us, (i) => xg.beta[i]) - sum(g.them, (i) => xg.beta[P + i]);
            const pa = xg.c + sum(g.them, (i) => xg.beta[i]) - sum(g.us, (i) => xg.beta[P + i]);
            out.set(g, 0.5 * rGd + 0.25 * (g.xgf - pf) + 0.25 * (pa - g.xga));
        } else out.set(g, rGd);
    }
    return out;
}

/** Plain-unit value of each process component for one pair in one game (null = not enough of it). */
function pairValues(p: PairStats, seconds: number): Record<Exclude<ChemKey, 'results'>, number | null> {
    const enough = seconds >= 60;
    return {
        sameBall: enough ? per5(p.clashes, seconds) : null,
        clump: p.clumpFrames >= 150 ? (p.close + 0.5 * p.cell) / p.clumpFrames : null,
        cover: p.frames >= 150 ? p.cover / p.frames - (p.oppPoss >= 30 ? p.bothAhead / p.oppPoss : 0) : null,
        handoff: p.chal >= 3 ? p.backed / p.chal : null,
        linkup: enough ? per5(p.chainW + 3 * p.setupXg + 1.5 * p.pinchGood + 0.5 * p.prejump, seconds) : null,
        way: enough ? per5(p.bumps + p.leaves + 0.5 * p.pads, seconds) : null
    };
}
/** Components where a higher plain value is worse. */
const LOWER_IS_BETTER = new Set<ChemKey>(['sameBall', 'clump', 'way']);

interface DuoGame {
    g: ChemTeamGame;
    a: string;
    b: string;
    values: Partial<Record<ChemKey, number | null>>;
    z: Partial<Record<ChemKey, number>>;
    stats: (PairStats & { a: string; b: string }) | null;
}

const KIND_LABEL: Record<TeamClip['kind'], string> = { pinch: 'Pinch', chain: 'Passing chain', clash: 'Same ball', prejump: 'Pre-jump onto a pass' };

export function computeChemistry(teamGames: ChemTeamGame[], who: Map<string, ChemWho>): ChemistryResult {
    const modes = [...new Set(teamGames.filter((g) => g.us.length >= 2).map((g) => g.mode))].sort();
    const duos: Lineup[] = [];
    const trios: Lineup[] = [];
    const group: ChemistryResult['group'] = {};
    for (const mode of modes) {
        const games = teamGames.filter((g) => g.mode === mode);
        const resid = resultResiduals(games);
        // Every pair on every team-game.
        const dgs: DuoGame[] = [];
        for (const g of games) {
            for (let i = 0; i < g.us.length; i++)
                for (let j = i + 1; j < g.us.length; j++) {
                    const [a, b] = g.us[i] < g.us[j] ? [g.us[i], g.us[j]] : [g.us[j], g.us[i]];
                    const st = g.pairs?.find((p) => pairKey(p.a, p.b) === pairKey(a, b)) ?? null;
                    const values: DuoGame['values'] = st ? pairValues(st, g.seconds) : {};
                    values.results = resid.get(g) ?? null;
                    dgs.push({ g, a, b, values, z: {}, stats: st });
                }
        }
        // z over all duo-games of the mode, signed so + is good.
        const grp: Partial<Record<ChemKey, number>> = {};
        for (const c of CHEM_COMPONENTS) {
            const vals = dgs.map((d) => d.values[c.key]).filter((v): v is number => v != null && Number.isFinite(v));
            if (!vals.length) continue;
            const m = mean(vals);
            const s = sd(vals) || 1;
            grp[c.key] = m;
            for (const d of dgs) {
                const v = d.values[c.key];
                if (v == null || !Number.isFinite(v)) continue;
                d.z[c.key] = ((v - m) / s) * (LOWER_IS_BETTER.has(c.key) ? -1 : 1);
            }
        }
        group[String(mode)] = grp;

        // Each player's mean z per component with everyone (to judge a pair against each player's usual).
        const byPair = new Map<string, DuoGame[]>();
        for (const d of dgs) {
            const k = pairKey(d.a, d.b);
            (byPair.get(k) ?? byPair.set(k, []).get(k)!).push(d);
        }
        const withOthers = (player: string, other: string, key: ChemKey): number => {
            const zs = dgs.filter((d) => (d.a === player || d.b === player) && d.a !== other && d.b !== other).map((d) => d.z[key]).filter((v): v is number => v != null);
            return zs.length ? mean(zs) : 0;
        };

        for (const list of byPair.values()) {
            const [a, b] = [list[0].a, list[0].b];
            if (!who.has(a) || !who.has(b)) continue;
            duos.push(buildLineup(mode, [a, b], list.map((d) => d.g), list, grp, who, (key) => (withOthers(a, b, key) + withOthers(b, a, key)) / 2));
        }

        // Trios (3v3 and up): their three pairs' process, the third-man check, the trio's results.
        if (mode >= 3) {
            const byTeam = new Map<string, ChemTeamGame[]>();
            for (const g of games) {
                if (g.us.length !== 3) continue;
                const k = [...g.us].sort().join('|');
                (byTeam.get(k) ?? byTeam.set(k, []).get(k)!).push(g);
            }
            const thirdAll = games.filter((g) => g.trio && g.trio.frames >= 150).map((g) => g.trio!.lastMan / g.trio!.frames);
            const tm = mean(thirdAll);
            const ts = sd(thirdAll) || 1;
            for (const [k, tg] of byTeam) {
                const ids = k.split('|');
                if (!ids.every((id) => who.has(id))) continue;
                const mine = dgs.filter((d) => tg.includes(d.g));
                const lu = buildLineup(mode, ids, tg, mine, grp, who, () => 0, CHEM_TRIO_MIN_GAMES);
                const third = tg.filter((g) => g.trio && g.trio.frames >= 150).map((g) => g.trio!.lastMan / g.trio!.frames);
                lu.thirdMan = third.length ? mean(third) : null;
                if (lu.score != null && third.length) {
                    // Pairs' process (half), third man (quarter), results (quarter).
                    const n = tg.length;
                    const shrink = n / (n + CHEM_SHRINK);
                    const process = processComposite(mine);
                    const thirdZ = (mean(third) - tm) / ts;
                    const resZ = mean(mine.map((d) => d.z.results ?? 0));
                    lu.score = Math.round(clamp(50 + CHEM_SCALE * shrink * (0.5 * process + 0.25 * thirdZ + 0.25 * resZ) * COMPOSITE_GAIN, 0, 100));
                }
                trios.push(lu);
            }
        }
    }
    const order = (x: Lineup, y: Lineup) => (y.score ?? -1) - (x.score ?? -1) || y.games - x.games;
    return { modes, duos: duos.sort(order), trios: trios.sort(order), group };
}

/**
 * The weighted sum of z's has a smaller spread than one z (the parts are only
 * loosely related): scale it back to unit spread over duo-games, so SCALE
 * means "points per standard deviation of the whole composite". Set from the
 * demo data (16 games, 2v2): the weighted sum's SD over duo-games was ~0.45.
 */
const COMPOSITE_GAIN = 2;

/** Mean over duo-games of the weighted process z (results left out), renormalised to the process weights. */
function processComposite(list: DuoGame[]): number {
    const parts = CHEM_COMPONENTS.filter((c) => c.key !== 'results');
    const wsum = parts.reduce((s, c) => s + c.weight, 0);
    return mean(list.map((d) => parts.reduce((s, c) => s + c.weight * (d.z[c.key] ?? 0), 0) / wsum));
}

function buildLineup(
    mode: number,
    ids: string[],
    games: ChemTeamGame[],
    list: DuoGame[],
    grp: Partial<Record<ChemKey, number>>,
    who: Map<string, ChemWho>,
    usual: (key: ChemKey) => number,
    minGames = CHEM_MIN_GAMES
): Lineup {
    const uniq = [...new Map(games.map((g) => [g.gameId + g.team, g])).values()];
    const n = uniq.length;
    const parts: ChemPart[] = CHEM_COMPONENTS.map((c) => {
        const zs = list.map((d) => d.z[c.key]).filter((v): v is number => v != null);
        const vs = list.map((d) => d.values[c.key]).filter((v): v is number => v != null && Number.isFinite(v));
        return { key: c.key, z: zs.length ? mean(zs) * (zs.length / (zs.length + CHEM_SHRINK)) : 0, value: vs.length ? mean(vs) : null, group: grp[c.key] ?? null, n: zs.length };
    });
    const composite = parts.reduce((s, p) => s + CHEM_COMPONENT.get(p.key)!.weight * p.z, 0);
    const score = n >= minGames ? Math.round(clamp(50 + CHEM_SCALE * COMPOSITE_GAIN * composite, 0, 100)) : null;
    // Strength / friction: this pairing's part against each player's usual with others.
    const rel = parts
        .filter((p) => p.n >= 2)
        .map((p) => ({ p, d: p.z - usual(p.key) * (p.n / (p.n + CHEM_SHRINK)) }))
        .sort((x, y) => y.d - x.d);
    const top = rel.find((r) => r.p.z > 0.05 && r.d > 0.05);
    const low = [...rel].reverse().find((r) => r.p.z < -0.05 && r.d < -0.05);
    const linkText = (good: boolean) => {
        const chains = list.reduce((s, d) => s + ((d.stats?.chainMax ?? 0) >= 2 ? 1 : 0), 0);
        const setup = list.reduce((s, d) => s + (d.stats?.setupXg ?? 0), 0);
        if (!good) return CHEM_COMPONENT.get('linkup')!.bad;
        return chains === 0 && setup > 0.3 ? 'set each other up' : CHEM_COMPONENT.get('linkup')!.good;
    };
    const chip = (r: { p: ChemPart } | undefined, good: boolean) =>
        r ? { key: r.p.key, text: r.p.key === 'linkup' ? linkText(good) : good ? CHEM_COMPONENT.get(r.p.key)!.good : CHEM_COMPONENT.get(r.p.key)!.bad } : null;
    const wins = uniq.filter((g) => g.won).length;
    const players = ids.map((id) => who.get(id)!);
    const lu: Lineup = {
        mode,
        players,
        games: n,
        wins,
        gf: uniq.reduce((s, g) => s + g.gf, 0),
        ga: uniq.reduce((s, g) => s + g.ga, 0),
        tracked: uniq.filter((g) => g.pairs).length,
        score,
        early: score != null && n < CHEM_SOLID_GAMES,
        vsExpected: parts.find((p) => p.key === 'results')?.value ?? null,
        parts,
        // Chips only once the pairing is rated: a few games say little about any one habit.
        strength: score != null ? chip(top, true) : null,
        friction: score != null ? chip(low, false) : null,
        summary: '',
        clips: clipsOf(uniq, ids),
        counts: countsOf(uniq, ids)
    };
    lu.summary = summaryOf(lu, list);
    return lu;
}

function countsOf(games: ChemTeamGame[], ids: string[]): Lineup['counts'] {
    const mine = games.flatMap((g) => g.clips.filter((c) => c.keys.every((k) => ids.includes(k))));
    return {
        pinches: mine.filter((c) => c.kind === 'pinch' && c.good).length,
        chains: mine.filter((c) => c.kind === 'chain').length,
        clashes: mine.filter((c) => c.kind === 'clash').length
    };
}

/** A few example clips for a lineup: pinches that worked first, then the longest chains, then clashes. */
function clipsOf(games: ChemTeamGame[], ids: string[]): ChemClip[] {
    const all: ChemClip[] = [];
    for (const g of games)
        for (const c of g.clips) {
            if (c.kind === 'prejump') continue;
            // Clip keys are GamePlayer ids mapped to player ids by the loader.
            if (!c.keys.every((k) => ids.includes(k))) continue;
            const label =
                c.kind === 'chain'
                    ? `${c.n}-pass chain${c.shot ? ' into a shot' : ''}`
                    : c.kind === 'pinch'
                      ? c.good
                          ? 'Pinch that worked'
                          : 'Messy pinch'
                      : KIND_LABEL[c.kind];
            all.push({ gameId: g.gameId, t: c.t, kind: c.kind, n: c.n, good: c.good, shot: c.shot, label });
        }
    const pinches = all.filter((c) => c.kind === 'pinch' && c.good);
    const chains = all.filter((c) => c.kind === 'chain').sort((a, b) => (b.n ?? 0) - (a.n ?? 0) || Number(b.shot) - Number(a.shot));
    const clashes = all.filter((c) => c.kind === 'clash');
    return [...pinches.slice(0, 2), ...chains.slice(0, 3), ...clashes.slice(-2)];
}

const names = (ps: ChemWho[]) => (ps.length === 2 ? `${ps[0].name} and ${ps[1].name}` : `${ps.slice(0, -1).map((p) => p.name).join(', ')} and ${ps.at(-1)!.name}`);

/** Deterministic plain-English write-up from the components. */
function summaryOf(lu: Lineup, list: DuoGame[]): string {
    const who = names(lu.players);
    const rec = `${lu.wins}–${lu.games - lu.wins}`;
    if (lu.score == null) return `${who} have played ${lu.games} game${lu.games === 1 ? '' : 's'} together (${rec}): not enough to judge their chemistry yet.`;
    const out: string[] = [];
    const ve = lu.vsExpected;
    out.push(
        `${who} are ${rec} together${ve != null && Math.abs(ve) >= 0.15 ? `, ${Math.abs(ve).toFixed(1)} goals a game ${ve > 0 ? 'better' : 'worse'} than their individual levels predict` : ', about what their individual levels predict'}.`
    );
    const phrase = (p: ChemPart, good: boolean): string | null => {
        const v = p.value;
        const g = p.group;
        if (v == null || g == null) return null;
        const u = CHEM_UNITS[p.key];
        switch (p.key) {
            case 'sameBall':
                return good ? `they rarely go for the same ball (${u.fmt(v)} times per 5 minutes; the group averages ${u.fmt(g)})` : `they go for the same ball a lot (${u.fmt(v)} times per 5 minutes vs ${u.fmt(g)})`;
            case 'clump':
                return good ? `they keep their spacing (bunched up ${u.fmt(v)} of the time vs ${u.fmt(g)})` : `they clump together (bunched up ${u.fmt(v)} of the time vs ${u.fmt(g)})`;
            case 'cover':
                return good ? `someone is nearly always back (${u.fmt(v)} net cover)` : `they leave the net open together more than most (${u.fmt(v)} net cover vs ${u.fmt(g)})`;
            case 'handoff':
                return good ? `they back each other up on challenges (${u.fmt(v)} of the time, group ${u.fmt(g)})` : `they leave each other alone on challenges (backed up ${u.fmt(v)} of the time vs ${u.fmt(g)})`;
            case 'linkup': {
                const longest = Math.max(0, ...list.map((d) => d.stats?.chainMax ?? 0));
                const pinches = list.reduce((s, d) => s + (d.stats?.pinchGood ?? 0), 0);
                const extra = [longest >= 2 ? `chains up to ${longest} passes` : null, pinches ? `${pinches} pinch${pinches === 1 ? '' : 'es'} that worked` : null].filter(Boolean).join(', ');
                return good ? `they link up well${extra ? ` (${extra})` : ''}` : `they rarely pass to each other${longest >= 2 ? '' : ' (no passing chains yet)'}`;
            }
            case 'way':
                return good ? 'they stay out of each other’s way' : 'they get in each other’s way (bumps, loose balls both left, the same boost pad)';
            default:
                return null;
        }
    };
    const proc = lu.parts.filter((p) => p.key !== 'results' && p.n > 0).sort((a, b) => b.z - a.z);
    const best = proc.filter((p) => p.z > 0.1).slice(0, 2).map((p) => phrase(p, true)).filter(Boolean);
    const worst = proc.filter((p) => p.z < -0.1).reverse().slice(0, 1).map((p) => phrase(p, false)).filter(Boolean);
    if (best.length) out.push(`${cap(best.join(', and '))}.`);
    if (worst.length) out.push(`Weak spot: ${worst[0]}.`);
    if (lu.thirdMan != null) out.push(`Their last man is 2,000+ uu back ${Math.round(lu.thirdMan * 100)}% of the time.`);
    if (lu.early) out.push(`Early days: only ${lu.games} games.`);
    return out.join(' ');
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
