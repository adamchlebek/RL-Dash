import { cache } from 'react';
import { minGamesFor } from './minGames';
import { prisma } from './prisma';
import { BOOST_PADS, nearestPad } from './field';
import type { GameRef, StatRecord, Who } from './aggregate';
import { RATING_TYPICAL, playerRatings, rateGame, type PlayerRating } from './rating';
import { getRatingCalibration } from './ratingCalibration';
import { cached } from './cache';

/**
 * Reads for /players and /players/[id]. Everything is computed in JS from a
 * single pass over player lines (≈6 rows per game), plus this player's own
 * heatmaps/pads and events.
 */

// ───────────────────────────── Index ─────────────────────────────

export interface PlayerCard {
    id: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    losses: number;
    mvps: number;
    goals: number;
    assists: number;
    saves: number;
    shots: number;
    score: number;
    demos: number;
    streak: number;
    form: boolean[]; // most recent first
    firstPlayed: string;
    lastPlayed: string;
    modes: number[]; // team sizes played
    /** Average rating, the same number as everywhere (playerRating). */
    rating: PlayerRating;
}

async function getPlayersIndexUncached(): Promise<PlayerCard[]> {
    const lines = await prisma.gamePlayer.findMany({
        select: {
            playerId: true,
            name: true,
            won: true,
            mvp: true,
            goals: true,
            assists: true,
            saves: true,
            shots: true,
            score: true,
            demos: true,
            rating: true,
            player: { select: { imageUrl: true } },
            game: { select: { playedAt: true, teamSize: true } }
        },
        orderBy: { game: { playedAt: 'asc' } }
    });
    const map = new Map<string, PlayerCard>();
    for (const l of lines) {
        let p = map.get(l.playerId);
        if (!p) {
            p = {
                id: l.playerId,
                name: l.name,
                img: l.player.imageUrl,
                games: 0,
                wins: 0,
                losses: 0,
                mvps: 0,
                goals: 0,
                assists: 0,
                saves: 0,
                shots: 0,
                score: 0,
                demos: 0,
                streak: 0,
                form: [],
                firstPlayed: l.game.playedAt.toISOString(),
                lastPlayed: l.game.playedAt.toISOString(),
                modes: [],
                rating: { avg: null, games: 0, se: 0, low: 0, high: 0, early: false }
            };
            map.set(l.playerId, p);
        }
        p.name = l.name;
        p.games++;
        if (l.won) p.wins++;
        else p.losses++;
        if (l.mvp) p.mvps++;
        p.goals += l.goals;
        p.assists += l.assists;
        p.saves += l.saves;
        p.shots += l.shots;
        p.score += l.score;
        p.demos += l.demos;
        p.streak = l.won ? Math.max(1, p.streak + 1) : Math.min(-1, p.streak - 1);
        p.form.unshift(l.won);
        if (p.form.length > 10) p.form.pop();
        p.lastPlayed = l.game.playedAt.toISOString();
        if (!p.modes.includes(l.game.teamSize)) p.modes.push(l.game.teamSize);
    }
    const ratings = playerRatings(lines);
    return [...map.values()].map((p) => ({ ...p, modes: p.modes.sort(), rating: ratings.get(p.id) ?? p.rating }));
}

// ───────────────────────────── Profile ─────────────────────────────

const GAME = {
    select: {
        id: true,
        playedAt: true,
        teamSize: true,
        mapName: true,
        duration: true,
        overtime: true,
        blueScore: true,
        orangeScore: true,
        winner: true
    }
} as const;

type Line = Awaited<ReturnType<typeof loadLines>>[number];

function loadLines() {
    return prisma.gamePlayer.findMany({
        omit: { heatmap: true, boostPads: true, raw: true },
        include: { game: GAME, player: { select: { imageUrl: true, platform: true, createdAt: true } } },
        orderBy: { game: { playedAt: 'asc' } }
    });
}

/** Numeric line columns we sum generically. */
type NumKey = {
    [K in keyof Line]: Line[K] extends number ? K : never;
}[keyof Line];

interface Agg {
    id: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    mvps: number;
    s: Record<string, number>;
    xg: number;
    xgGoals: number;
    xgShots: number;
    xgGames: number;
    speedW: number;
    boostW: number;
    bpmW: number;
    teamTracked: number; // tracked time in games with teammates (for rotation)
}

const NUM_KEYS = (l: Line) => Object.keys(l).filter((k) => typeof (l as Record<string, unknown>)[k] === 'number' && !['team', 'xg', 'threatAdded'].includes(k)) as NumKey[];

function newAgg(l: Line): Agg {
    return { id: l.playerId, name: l.name, img: l.player.imageUrl, games: 0, wins: 0, mvps: 0, s: {}, xg: 0, xgGoals: 0, xgShots: 0, xgGames: 0, speedW: 0, boostW: 0, bpmW: 0, teamTracked: 0 };
}

function addLine(a: Agg, l: Line, keys: NumKey[]) {
    a.name = l.name;
    a.games++;
    if (l.won) a.wins++;
    if (l.mvp) a.mvps++;
    for (const k of keys) a.s[k] = (a.s[k] ?? 0) + (l[k] as number);
    if (l.xg != null) {
        a.xg += l.xg;
        a.xgGoals += l.goals;
        a.xgShots += l.shots;
        a.xgGames++;
    }
    a.speedW += l.avgSpeed * l.trackedTime;
    a.boostW += l.avgBoost * l.trackedTime;
    a.bpmW += l.bpm * l.trackedTime;
    if (l.game.teamSize > 1) a.teamTracked += l.trackedTime;
}

const g = (a: Agg, k: NumKey) => a.s[k] ?? 0;
const perGame = (a: Agg, k: NumKey) => (a.games ? g(a, k) / a.games : 0);
const share = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);

/** One player's line in a stat's full ranking (opened from the #n/m badge). */
export interface BoardRow {
    who: { id: string; name: string; img: string | null };
    value: number;
    display: string;
    games: number;
}

const boardOf = (
    sorted: { id: string; v: number }[],
    byId: Map<string, Agg>,
    fmt: (v: number) => string
): BoardRow[] =>
    sorted.map((x) => {
        const a = byId.get(x.id)!;
        return { who: { id: a.id, name: a.name, img: a.img }, value: x.v, display: fmt(x.v), games: a.games };
    });

export interface CompareStat {
    key: string;
    board: BoardRow[];
    lowerBetter?: boolean;
    label: string;
    value: number;
    avg: number;
    rank: number;
    of: number;
    display: string;
    avgDisplay: string;
    max: number;
}

const COMPARE: { key: string; label: string; v: (a: Agg) => number; fmt: (v: number) => string; lowerBetter?: boolean }[] = [
    { key: 'win', label: 'Win rate', v: (a) => share(a.wins, a.games), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'score', label: 'Score', v: (a) => perGame(a, 'score'), fmt: (v) => v.toFixed(0) },
    { key: 'goals', label: 'Goals', v: (a) => perGame(a, 'goals'), fmt: (v) => v.toFixed(2) },
    { key: 'assists', label: 'Assists', v: (a) => perGame(a, 'assists'), fmt: (v) => v.toFixed(2) },
    { key: 'saves', label: 'Saves', v: (a) => perGame(a, 'saves'), fmt: (v) => v.toFixed(2) },
    { key: 'shots', label: 'Shots', v: (a) => perGame(a, 'shots'), fmt: (v) => v.toFixed(2) },
    { key: 'shooting', label: 'Shooting %', v: (a) => share(g(a, 'goals'), g(a, 'shots')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'mvp', label: 'MVP rate', v: (a) => share(a.mvps, a.games), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'touches', label: 'Touches', v: (a) => perGame(a, 'touches'), fmt: (v) => v.toFixed(1) },
    { key: 'passes', label: 'Passes', v: (a) => perGame(a, 'passes'), fmt: (v) => v.toFixed(2) },
    { key: 'demos', label: 'Demos', v: (a) => perGame(a, 'demos'), fmt: (v) => v.toFixed(2) },
    { key: 'fifty', label: '50/50 win %', v: (a) => share(g(a, 'fiftyWins'), g(a, 'fiftyWins') + g(a, 'fiftyLosses')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'kickoff', label: 'Kickoff win %', v: (a) => share(g(a, 'kickoffWins'), g(a, 'kickoffWins') + g(a, 'kickoffLosses')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'speed', label: 'Avg speed', v: (a) => (g(a, 'trackedTime') ? (a.speedW / g(a, 'trackedTime')) * 0.0223694 : 0), fmt: (v) => `${v.toFixed(0)} mph` },
    { key: 'boost', label: 'Avg boost', v: (a) => (g(a, 'trackedTime') ? a.boostW / g(a, 'trackedTime') : 0), fmt: (v) => v.toFixed(0) },
    { key: 'bpm', label: 'Boost / min', v: (a) => (g(a, 'trackedTime') ? a.bpmW / g(a, 'trackedTime') : 0), fmt: (v) => v.toFixed(0) },
    { key: 'supersonic', label: 'Supersonic', v: (a) => share(g(a, 'timeSupersonic'), g(a, 'trackedTime')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'air', label: 'Time in air', v: (a) => share(g(a, 'timeLowAir') + g(a, 'timeHighAir'), g(a, 'trackedTime')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'offThird', label: 'Attacking third', v: (a) => share(g(a, 'timeOffThird'), g(a, 'trackedTime')), fmt: (v) => `${v.toFixed(0)}%` },
    { key: 'stolen', label: 'Boost stolen', v: (a) => perGame(a, 'boostStolen'), fmt: (v) => v.toFixed(0) }
];

export interface SplitRow {
    key: string;
    label: string;
    games: number;
    wins: number;
    goals: number;
    assists: number;
    saves: number;
    score: number;
}

export interface Mate {
    who: Who;
    games: number;
    wins: number;
}

export interface GameLogRow {
    gameId: string;
    gp: string;
    playedAt: string;
    won: boolean;
    mvp: boolean;
    team: number;
    teamSize: number;
    mapName: string | null;
    overtime: boolean;
    forScore: number;
    againstScore: number;
    goals: number;
    assists: number;
    saves: number;
    shots: number;
    score: number;
    touches: number;
    demos: number;
    xg: number | null;
    mates: Who[];
    opponents: Who[];
}

export interface FieldPoint {
    x: number;
    y: number;
    kind: string;
    value?: number | null;
    gameId?: string;
    gp?: string;
    time?: number;
}

export type CareerHigh = StatRecord & { gp: string };

/** A per-game figure for this player next to the group average. */
export interface VsGroup {
    key: string;
    /** Everyone ranked, best first. */
    board: BoardRow[];
    label: string;
    value: number | null;
    avg: number | null;
    /** 1 = best in the group (fewest, for lower-is-better stats). */
    rank: number | null;
    of: number;
    max: number;
    display: string;
    avgDisplay: string;
    sub?: string;
    /** true = lower is better, null = neither is better. */
    lowerBetter: boolean | null;
}

export interface RatedGame {
    gameId: string;
    gp: string;
    at: string;
    rating: number;
    won: boolean;
    score: number;
    goals: number;
    assists: number;
    saves: number;
}

export interface GearInfo {
    gameId: string;
    playedAt: string;
    loadout: unknown;
    camera: unknown;
    ping: number | null;
    avgPing: number | null;
}

const getPlayerProfileUncached = cache(async (id: string) => {
    const [lines, mine, comebackGames, cal] = await Promise.all([
        loadLines(),
        prisma.gamePlayer.findMany({
            where: { playerId: id },
            select: { id: true, gameId: true, team: true, heatmap: true, boostPads: true, game: { select: { playedAt: true } } },
            orderBy: { game: { playedAt: 'desc' } }
        }),
        // Comeback wins. Kept apart (and fail-soft) so a client generated before the
        // comeback column existed doesn't take the whole profile down.
        prisma.game
            .findMany({
                where: { comeback: true, players: { some: { playerId: id, won: true } } },
                select: { id: true, maxDeficit: true },
                orderBy: { playedAt: 'desc' }
            })
            .catch(() => [] as { id: string; maxDeficit: number }[]),
        getRatingCalibration()
    ]);
    if (!mine.length) {
        const player = await prisma.player.findUnique({ where: { id }, select: { id: true, name: true, imageUrl: true } });
        return player ? { empty: true as const, player } : null;
    }

    const recentGameIds = mine.slice(0, 40).map((m) => m.gameId);
    const events = await prisma.gameEvent.findMany({
        where: {
            OR: [
                { type: { in: ['shot', 'goal', 'pass', 'demo', 'save'] }, player: { playerId: id } },
                { type: { in: ['pass', 'demo'] }, target: { playerId: id } },
                { type: 'touch', player: { playerId: id }, gameId: { in: recentGameIds } }
            ]
        },
        select: { type: true, time: true, gameId: true, playerId: true, targetId: true, x: true, y: true, value: true, tags: true }
    });

    const keys = NUM_KEYS(lines[0]);
    const byGame = new Map<string, Line[]>();
    const gpOwner = new Map<string, Line>();
    for (const l of lines) {
        const arr = byGame.get(l.gameId) ?? [];
        arr.push(l);
        byGame.set(l.gameId, arr);
        gpOwner.set(l.id, l);
    }
    const who = (l: Line): Who => ({ id: l.playerId, name: l.name, img: l.player.imageUrl });
    const latestWho = new Map<string, Who>();
    for (const l of lines) latestWho.set(l.playerId, who(l));
    const ref = (gameId: string): GameRef => {
        const ls = byGame.get(gameId)!;
        const gm = ls[0].game;
        return {
            gameId,
            playedAt: gm.playedAt,
            blue: ls.filter((x) => x.team === 0).map(who),
            orange: ls.filter((x) => x.team === 1).map(who),
            blueScore: gm.blueScore,
            orangeScore: gm.orangeScore
        };
    };

    // Everyone's career aggregates (for group comparison).
    const aggs = new Map<string, Agg>();
    for (const l of lines) {
        const a = aggs.get(l.playerId) ?? newAgg(l);
        aggs.set(l.playerId, a);
        addLine(a, l, keys);
        a.img = l.player.imageUrl;
    }
    const me = aggs.get(id)!;
    const myLines = lines.filter((l) => l.playerId === id);
    const everyone = [...aggs.values()];

    const compare: CompareStat[] = COMPARE.map((c) => {
        const vals = everyone.map((a) => ({ id: a.id, v: c.v(a) }));
        const value = c.v(me);
        const sorted = [...vals].sort((x, y) => (c.lowerBetter ? x.v - y.v : y.v - x.v));
        const rank = sorted.findIndex((x) => x.v === value) + 1;
        const avg = vals.reduce((s, x) => s + x.v, 0) / vals.length;
        return {
            key: c.key,
            label: c.label,
            value,
            avg,
            rank,
            of: vals.length,
            display: c.fmt(value),
            avgDisplay: c.fmt(avg),
            max: Math.max(...vals.map((x) => x.v), 0),
            board: boardOf(sorted, aggs, c.fmt),
            lowerBetter: !!c.lowerBetter
        };
    });

    // Streaks & form.
    let streak = 0;
    let bestWin = 0;
    let worstLoss = 0;
    for (const l of myLines) {
        streak = l.won ? Math.max(1, streak + 1) : Math.min(-1, streak - 1);
        bestWin = Math.max(bestWin, streak);
        worstLoss = Math.min(worstLoss, streak);
    }
    const form = myLines
        .slice(-10)
        .reverse()
        .map((l) => ({ gameId: l.gameId, won: l.won, score: `${l.team === 0 ? l.game.blueScore : l.game.orangeScore}–${l.team === 0 ? l.game.orangeScore : l.game.blueScore}` }));

    // Splits.
    const split = (keyOf: (l: Line) => string | null, labelOf: (k: string) => string): SplitRow[] => {
        const m = new Map<string, SplitRow>();
        for (const l of myLines) {
            const k = keyOf(l);
            if (k == null) continue;
            const r = m.get(k) ?? { key: k, label: labelOf(k), games: 0, wins: 0, goals: 0, assists: 0, saves: 0, score: 0 };
            r.games++;
            if (l.won) r.wins++;
            r.goals += l.goals;
            r.assists += l.assists;
            r.saves += l.saves;
            r.score += l.score;
            m.set(k, r);
        }
        return [...m.values()];
    };
    const margin = (l: Line) => Math.abs(l.game.blueScore - l.game.orangeScore);
    const splits = {
        mode: split((l) => (l.game.teamSize > 1 ? String(l.game.teamSize) : null), (k) => `${k}v${k}`).sort((a, b) => +a.key - +b.key),
        color: split((l) => String(l.team), (k) => (k === '0' ? 'Blue' : 'Orange')).sort((a, b) => +a.key - +b.key),
        type: [
            ...split((l) => (l.game.overtime ? 'ot' : 'reg'), (k) => (k === 'ot' ? 'Overtime' : 'Regulation')),
            ...split((l) => (margin(l) === 1 ? 'close' : margin(l) >= 3 ? 'blowout' : null), (k) => (k === 'close' ? 'One-goal games' : 'Won or lost by 3+'))
        ],
        map: split((l) => l.game.mapName ?? 'Unknown', (k) => k).sort((a, b) => b.games - a.games),
        days: myLines.map((l) => ({ at: l.game.playedAt.toISOString(), won: l.won, goals: l.goals, score: l.score }))
    };

    // Teammates & opponents.
    const mates = new Map<string, Mate>();
    const opps = new Map<string, Mate>();
    for (const l of myLines) {
        for (const o of byGame.get(l.gameId) ?? []) {
            if (o.playerId === id) continue;
            const target = o.team === l.team ? mates : opps;
            const r = target.get(o.playerId) ?? { who: latestWho.get(o.playerId)!, games: 0, wins: 0 };
            r.games++;
            if (l.won) r.wins++;
            target.set(o.playerId, r);
        }
    }

    // Career highs.
    const high = (pick: (l: Line) => number | null, fmt: (v: number) => string): CareerHigh | null => {
        let best: Line | null = null;
        let bv = -Infinity;
        for (const l of myLines) {
            const v = pick(l);
            if (v == null || !Number.isFinite(v)) continue;
            if (v > bv) {
                bv = v;
                best = l;
            }
        }
        if (!best || bv <= 0) return null;
        return { value: bv, display: fmt(bv), who: [who(best)], game: ref(best.gameId), gp: best.id };
    };
    const int = (v: number) => v.toLocaleString();
    const mphFmt = (v: number) => `${(v * 0.0223694).toFixed(0)} mph`;
    const highs = {
        score: high((l) => l.score, int),
        goals: high((l) => l.goals, int),
        assists: high((l) => l.assists, int),
        saves: high((l) => l.saves, int),
        shots: high((l) => l.shots, int),
        touches: high((l) => l.touches, int),
        passes: high((l) => l.passes, int),
        demos: high((l) => l.demos, int),
        fifties: high((l) => l.fiftyWins, int),
        xg: high((l) => l.xg, (v) => v.toFixed(2)),
        hardestHit: high((l) => l.maxHitSpeed, mphFmt),
        fastest: high((l) => l.avgSpeed, mphFmt),
        stolen: high((l) => l.boostStolen, (v) => v.toFixed(0)),
        aerials: high((l) => l.aerialTouches, int)
    };

    // Trend (most recent 30, oldest → newest).
    const trend = myLines.slice(-30).map((l) => ({ gameId: l.gameId, at: l.game.playedAt.toISOString(), score: l.score, goals: l.goals, assists: l.assists, saves: l.saves, won: l.won }));

    // Field data, normalised so the player always attacks → (orange goal side).
    const teamOfGame = new Map(mine.map((m) => [m.gameId, m.team]));
    const myGp = new Set(mine.map((m) => m.id));
    const heat: number[] = [];
    for (const m of mine) {
        const grid = (m.heatmap ?? []) as number[];
        if (!Array.isArray(grid) || !grid.length) continue;
        const n = grid.length;
        for (let i = 0; i < n; i++) {
            const j = m.team === 1 ? n - 1 - i : i;
            heat[j] = (heat[j] ?? 0) + (grid[i] || 0);
        }
    }
    const mirrorPad = BOOST_PADS.map((p) => nearestPad(-p.x, -p.y, p.big));
    const pads = BOOST_PADS.map(() => 0);
    for (const m of mine) {
        for (const [pad, count] of Object.entries((m.boostPads ?? {}) as Record<string, number>)) {
            const i = +pad;
            if (!(i in pads)) continue;
            pads[m.team === 1 ? mirrorPad[i] : i] += count;
        }
    }

    const norm = (gameId: string, x: number, y: number) => (teamOfGame.get(gameId) === 1 ? { x: -x, y: -y } : { x, y });
    const shots: FieldPoint[] = [];
    const touches: FieldPoint[] = [];
    const passTo = new Map<string, number>();
    const passFrom = new Map<string, number>();
    const victims = new Map<string, number>();
    const nemeses = new Map<string, number>();
    const bump = (m: Map<string, number>, k: string | undefined) => k && m.set(k, (m.get(k) ?? 0) + 1);
    for (const e of events) {
        const mineActs = e.playerId != null && myGp.has(e.playerId);
        if ((e.type === 'shot' || e.type === 'goal' || e.type === 'save') && mineActs && e.x != null && e.y != null) {
            shots.push({ ...norm(e.gameId, e.x, e.y), kind: e.type, value: e.value, gameId: e.gameId, gp: e.playerId!, time: e.time });
        } else if (e.type === 'touch' && mineActs && e.x != null && e.y != null) {
            const kind = e.tags.includes('hard_hit') ? 'hard' : e.tags.includes('control') ? 'control' : 'other';
            touches.push({ ...norm(e.gameId, e.x, e.y), kind });
        } else if (e.type === 'pass') {
            if (mineActs) bump(passTo, e.targetId ? gpOwner.get(e.targetId)?.playerId : undefined);
            else if (e.targetId && myGp.has(e.targetId)) bump(passFrom, e.playerId ? gpOwner.get(e.playerId)?.playerId : undefined);
        } else if (e.type === 'demo') {
            if (mineActs) bump(victims, e.targetId ? gpOwner.get(e.targetId)?.playerId : undefined);
            else if (e.targetId && myGp.has(e.targetId)) bump(nemeses, e.playerId ? gpOwner.get(e.playerId)?.playerId : undefined);
        }
    }
    const ranked = (m: Map<string, number>) =>
        [...m.entries()]
            .map(([pid, count]) => ({ who: latestWho.get(pid)!, count }))
            .filter((r) => r.who)
            .sort((a, b) => b.count - a.count);

    const log: GameLogRow[] = [...myLines].reverse().map((l) => {
        const ls = byGame.get(l.gameId) ?? [];
        return {
            gameId: l.gameId,
            gp: l.id,
            playedAt: l.game.playedAt.toISOString(),
            won: l.won,
            mvp: l.mvp,
            team: l.team,
            teamSize: l.game.teamSize,
            mapName: l.game.mapName,
            overtime: l.game.overtime,
            forScore: l.team === 0 ? l.game.blueScore : l.game.orangeScore,
            againstScore: l.team === 0 ? l.game.orangeScore : l.game.blueScore,
            goals: l.goals,
            assists: l.assists,
            saves: l.saves,
            shots: l.shots,
            score: l.score,
            touches: l.touches,
            demos: l.demos,
            xg: l.xg,
            mates: ls.filter((o) => o.team === l.team && o.playerId !== id).map(who),
            opponents: ls.filter((o) => o.team !== l.team).map(who)
        };
    });

    // ── Insights: defense, kickoffs, ball control, rating (vs the group) ──
    const rateMin = minGamesFor(everyone.map((a) => a.games));
    const pool = everyone.filter((a) => a.games >= rateMin || a.id === id);
    /** Mean of a nullable column per player (only games where it was recorded). */
    const meanOf = (pick: (l: Line) => number | null | undefined) => {
        const m = new Map<string, { s: number; n: number }>();
        for (const l of lines) {
            const v = pick(l);
            if (v == null || !Number.isFinite(v)) continue;
            const x = m.get(l.playerId) ?? { s: 0, n: 0 };
            x.s += v;
            x.n++;
            m.set(l.playerId, x);
        }
        return (pid: string) => {
            const x = m.get(pid);
            return x?.n ? x.s / x.n : null;
        };
    };
    const maxOf = (pick: (l: Line) => number) => {
        const m = new Map<string, number>();
        for (const l of lines) m.set(l.playerId, Math.max(m.get(l.playerId) ?? 0, pick(l)));
        return (pid: string) => m.get(pid) ?? 0;
    };
    const vs = (
        key: string,
        label: string,
        v: (a: Agg) => number | null,
        fmt: (v: number) => string,
        lowerBetter: boolean | null = false,
        sub?: string
    ): VsGroup => {
        const vals = pool.map((a) => ({ id: a.id, v: v(a) })).filter((x): x is { id: string; v: number } => x.v != null && Number.isFinite(x.v));
        const value = v(me);
        const sorted = [...vals].sort((x, y) => (lowerBetter ? x.v - y.v : y.v - x.v));
        const rank = value == null ? null : sorted.findIndex((x) => x.v === value) + 1 || null;
        const avg = vals.length ? vals.reduce((t, x) => t + x.v, 0) / vals.length : null;
        return {
            key,
            label,
            value,
            avg,
            rank,
            of: vals.length,
            max: Math.max(0, ...vals.map((x) => x.v)),
            display: value == null ? '–' : fmt(value),
            avgDisplay: avg == null ? '–' : fmt(avg),
            sub,
            lowerBetter,
            board: boardOf(sorted, aggs, fmt)
        };
    };
    const pg = (k: NumKey) => (a: Agg) => perGame(a, k);
    const n2 = (v: number) => v.toFixed(2);
    const secs = (v: number) => `${v.toFixed(1)}s`;

    const defense = [
        vs('lastBack', 'Last back', pg('concededLastBack'), n2, true),
        vs('caughtAhead', 'Caught ahead', pg('caughtAhead'), n2, true),
        vs('lowBoost', 'Low boost', pg('concededLowBoost'), n2, true),
        vs('demolished', 'Demolished', pg('timeDemolished'), secs, true),
        vs('shadow', 'Shadow defense', pg('timeShadowDefense'), secs, null)
    ];

    const boostAfter = meanOf((l) => l.kickoffBoostAfter);
    const kickoffs = {
        total: g(me, 'kickoffs'),
        wins: g(me, 'kickoffWins'),
        losses: g(me, 'kickoffLosses'),
        cheats: g(me, 'kickoffCheats'),
        goBoost: g(me, 'kickoffGoBoost'),
        fakes: g(me, 'kickoffFakes'),
        speedFlips: g(me, 'speedFlips'),
        clean: g(me, 'speedFlipsClean'),
        stats: [
            vs('kickoffWin', 'Kickoff win %', (a) => (g(a, 'kickoffWins') + g(a, 'kickoffLosses') ? share(g(a, 'kickoffWins'), g(a, 'kickoffWins') + g(a, 'kickoffLosses')) : null), (v) => `${v.toFixed(0)}%`),
            vs('boostAfter', 'Boost after', (a) => boostAfter(a.id), (v) => v.toFixed(0))
        ]
    };

    const longest = maxOf((l) => l.longestCarry);
    const longestLine = myLines.reduce<Line | null>((b, l) => (l.longestCarry > (b?.longestCarry ?? 0) ? l : b), null);
    const control = {
        stats: [
            vs('carries', 'Carries', pg('carries'), n2),
            vs('carryTime', 'Carry time', pg('carryTime'), secs),
            vs('longestCarry', 'Longest carry', (a) => longest(a.id), secs, false, 'best'),
            vs('controlTime', 'Control time', pg('controlTime'), secs),
            vs('doubleTaps', 'Double taps', pg('doubleTaps'), n2),
            vs('halfVolleys', 'Half volleys', pg('halfVolleys'), n2),
            vs('backboards', 'Backboards', pg('backboards'), n2),
            vs('musty', 'Musty flicks', pg('mustyFlicks'), n2)
        ],
        totals: {
            carries: g(me, 'carries'),
            carryTime: g(me, 'carryTime'),
            controlTime: g(me, 'controlTime'),
            doubleTaps: g(me, 'doubleTaps'),
            halfVolleys: g(me, 'halfVolleys'),
            backboards: g(me, 'backboards'),
            musty: g(me, 'mustyFlicks')
        },
        longest: longestLine && longestLine.longestCarry > 0 ? { value: longestLine.longestCarry, gameId: longestLine.gameId, gp: longestLine.id } : null
    };

    // The site-wide average rating (playerRating): plain average, ± and early.
    const avgRatings = playerRatings(lines);
    const noRating = { avg: null, games: 0, se: 0, low: 0, high: 0, early: false };
    const ratedGames: RatedGame[] = myLines
        .filter((l) => l.rating != null)
        .map((l) => ({ gameId: l.gameId, gp: l.id, at: l.game.playedAt.toISOString(), rating: l.rating!, won: l.won, score: l.score, goals: l.goals, assists: l.assists, saves: l.saves }));
    const byRating = [...ratedGames].sort((a, b) => b.rating - a.rating);
    // What adds to and takes away from the rating, per game: theirs and the group's
    // (the group figure is the mean of each qualifying player's own average).
    const eventSums = new Map<string, { n: number; ev: Record<string, number> }>();
    for (const l of lines) {
        const res = rateGame(l, l.game.duration, cal);
        const x = eventSums.get(l.playerId) ?? { n: 0, ev: {} };
        x.n++;
        for (const e of [...res.plus, ...res.minus]) x.ev[e.key] = (x.ev[e.key] ?? 0) + e.points;
        eventSums.set(l.playerId, x);
    }
    const avgEvents = (pid: string): Record<string, number> => {
        const x = eventSums.get(pid);
        return x ? Object.fromEntries(Object.entries(x.ev).map(([k, v]) => [k, v / x.n])) : {};
    };
    const myEvents = avgEvents(id);
    const groupEvents: Record<string, number> = {};
    for (const a of pool) for (const [k, v] of Object.entries(avgEvents(a.id))) groupEvents[k] = (groupEvents[k] ?? 0) + v / pool.length;
    const totalOf = (ev: Record<string, number>, sign: 1 | -1) => Object.values(ev).reduce((t, v) => (Math.sign(v) === sign ? t + v : t), 0);
    const rating = {
        /** Ranked by average rating (the plain average, playerRating). */
        stat: vs('rating', 'Average rating', (a) => avgRatings.get(a.id)?.avg ?? null, (v) => v.toFixed(1)),
        /** Their average rating with its ± and early flag (playerRating). */
        avg: avgRatings.get(id) ?? noRating,
        games: ratedGames,
        best: byRating[0] ? { ...byRating[0], game: ref(byRating[0].gameId) } : null,
        worst: byRating.length > 1 ? { ...byRating.at(-1)!, game: ref(byRating.at(-1)!.gameId) } : null,
        /** Games rated at or above an ordinary game (RATING_TYPICAL). */
        above: ratedGames.filter((r) => Math.round(r.rating * 10) / 10 >= RATING_TYPICAL).length,
        /** The calibrated starting base every game begins on. */
        start: cal.start,
        /** Average points per game each RATING_EVENTS key added (+) or cost (−). */
        events: myEvents,
        groupEvents,
        plus: totalOf(myEvents, 1),
        minus: totalOf(myEvents, -1)
    };

    const myGpByGame = new Map(myLines.map((l) => [l.gameId, l.id]));
    const comebacks = comebackGames
        .filter((c) => byGame.has(c.id))
        .map((c) => ({ gameId: c.id, gp: myGpByGame.get(c.id)!, deficit: c.maxDeficit, game: ref(c.id) }));

    const gearLine = [...myLines].reverse().find((l) => l.loadout != null || l.camera != null || l.ping != null);
    const pingMean = meanOf((l) => l.ping);
    const gear: GearInfo | null = gearLine
        ? { gameId: gearLine.gameId, playedAt: gearLine.game.playedAt.toISOString(), loadout: gearLine.loadout, camera: gearLine.camera, ping: gearLine.ping, avgPing: pingMean(id) }
        : null;

    const last = myLines.at(-1)!;
    return {
        empty: false as const,
        player: { id, name: last.name, img: last.player.imageUrl, platform: last.player.platform },
        hero: {
            games: me.games,
            wins: me.wins,
            losses: me.games - me.wins,
            mvps: me.mvps,
            streak,
            bestWin,
            worstLoss: -worstLoss,
            firstPlayed: myLines[0].game.playedAt.toISOString(),
            lastPlayed: last.game.playedAt.toISOString(),
            hours: myLines.reduce((s, l) => s + l.game.duration, 0) / 3600,
            goals: g(me, 'goals'),
            assists: g(me, 'assists'),
            saves: g(me, 'saves'),
            shots: g(me, 'shots'),
            score: g(me, 'score')
        },
        form,
        totals: me.s as Record<NumKey, number>,
        xg: { xg: me.xg, goals: me.xgGoals, shots: me.xgShots, games: me.xgGames },
        teamTracked: me.teamTracked,
        teamLines: myLines.filter((l) => l.game.teamSize > 1).reduce(
            (s, l) => ({ first: s.first + l.timeFirstMan, second: s.second + l.timeSecondMan, third: s.third + l.timeThirdMan, three: s.three || l.game.teamSize >= 3 }),
            { first: 0, second: 0, third: 0, three: false }
        ),
        compare,
        playerCount: everyone.length,
        splits,
        mates: [...mates.values()],
        opponents: [...opps.values()],
        highs,
        trend,
        field: { heat, pads, shots, touches, touchGames: recentGameIds.length },
        passing: { to: ranked(passTo), from: ranked(passFrom) },
        demos: { victims: ranked(victims), nemeses: ranked(nemeses) },
        log,
        rateMin,
        defense,
        kickoffs,
        control,
        rating,
        comebacks,
        gear
    };
});

export type PlayerProfile = Extract<NonNullable<Awaited<ReturnType<typeof getPlayerProfile>>>, { empty: false }>;

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getPlayersIndex = cache(cached('getPlayersIndex', getPlayersIndexUncached));
export const getPlayerProfile = cache(cached('getPlayerProfile', getPlayerProfileUncached));
