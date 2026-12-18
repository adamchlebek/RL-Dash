import { prisma } from './prisma';
import { playerRating, pooledSdFromSums, type PlayerRating } from './rating';
import { watchHref as sharedWatchHref, type MomentType } from '@/components/viewer/links';
import { cache } from 'react';
import { cached } from './cache';

/**
 * Everything the overview page shows, computed in one pass over every player
 * line (≈6 rows per game, so thousands of games stay cheap).
 */

export type { Mode } from './modes';
import type { Mode } from './modes';

/** A "nuke": a game with at least this many points. */
export const NUKE_POINTS = 1000;

const LINE = {
    id: true,
    gameId: true,
    playerId: true,
    team: true,
    name: true,
    won: true,
    mvp: true,
    score: true,
    goals: true,
    assists: true,
    saves: true,
    shots: true,
    xg: true,
    demos: true,
    demosTaken: true,
    touches: true,
    passes: true,
    hardHits: true,
    maxHitSpeed: true,
    fiftyWins: true,
    fiftyLosses: true,
    kickoffWins: true,
    kickoffLosses: true,
    bumps: true,
    whiffs: true,
    flicks: true,
    flipResets: true,
    airDribbles: true,
    wavedashes: true,
    avgSpeed: true,
    avgBoost: true,
    bpm: true,
    boostStolen: true,
    pointDrought: true,
    pointDroughtAt: true,
    postsMunched: true,
    postMunchTimes: true,
    boostUsed: true,
    distance: true,
    trackedTime: true,
    timeSupersonic: true,
    timeGround: true,
    timeLowAir: true,
    timeHighAir: true,
    timeBoost0to25: true,
    timeBoost25to50: true,
    timeBoost50to75: true,
    timeBoost75to100: true,
    timeDefThird: true,
    timeNeutralThird: true,
    timeOffThird: true,
    timeBehindBall: true,
    timeInFrontBall: true,
    timeFirstMan: true,
    timeSecondMan: true,
    timeThirdMan: true,
    // insights (parser v1.1+)
    rating: true,
    // play-by-play rating categories (parser v3+)
    ratingParts: true,
    concededLastBack: true,
    caughtAhead: true,
    concededLowBoost: true,
    timeDemolished: true,
    winningGoals: true,
    equalizers: true,
    clutchGoals: true,
    otGoals: true,
    kickoffGoals: true,
    kickoffFakes: true,
    kickoffCheats: true,
    speedFlipQuality: true,
    speedFlipsClean: true,
    carries: true,
    carryTime: true,
    longestCarry: true,
    controlTime: true,
    doubleTaps: true,
    halfVolleys: true,
    backboards: true,
    mustyFlicks: true,
    player: { select: { imageUrl: true } },
    game: {
        select: {
            playedAt: true,
            teamSize: true,
            duration: true,
            overtime: true,
            forfeit: true,
            blueScore: true,
            orangeScore: true,
            winner: true,
            comeback: true,
            maxDeficit: true
        }
    }
} as const;

export interface Who {
    id: string;
    name: string;
    img: string | null;
}

export interface GameRef {
    gameId: string;
    playedAt: Date;
    blue: Who[];
    orange: Who[];
    blueScore: number;
    orangeScore: number;
}

export interface StatRecord {
    value: number;
    display: string;
    who: Who[];
    game?: GameRef;
    sub?: string;
    /** Deep link into the 3D viewer for this moment / these moments. */
    watch?: string;
}

/** /games/:id/watch link — same helper the rest of the site uses. */
export function watchLink(
    gameId: string,
    opts: { t?: number; player?: string; moments?: string } = {}
): string {
    return sharedWatchHref(gameId, {
        t: opts.t,
        player: opts.player,
        moments: opts.moments as MomentType | undefined
    });
}

export interface PlayerAgg {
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
    demosTaken: number;
    touches: number;
    passes: number;
    xg: number;
    xgGames: number;
    fiftyWins: number;
    fiftyLosses: number;
    kickoffWins: number;
    kickoffLosses: number;
    bumps: number;
    whiffs: number;
    flicks: number;
    flipResets: number;
    airDribbles: number;
    wavedashes: number;
    distance: number;
    tracked: number;
    speedTime: number;
    boostTime: number;
    bpmTime: number;
    stolen: number;
    /** Sum (and sum of squares) of per-game ratings and how many games had one. */
    ratingSum: number;
    ratingSq: number;
    ratingGames: number;
    /** Their average rating as shown everywhere (playerRating: plain average, ±, early). */
    rating: PlayerRating;
    /** Their best and worst single-game rating (NaN until rated). */
    ratingMax: number;
    ratingMin: number;
    /** The games those came from (for the rating breakdown popover). */
    ratingMaxGame: string | null;
    ratingMinGame: string | null;
    /** Games with 1000+ points. */
    nukes: number;
    concededLastBack: number;
    caughtAhead: number;
    concededLowBoost: number;
    timeDemolished: number;
    winningGoals: number;
    equalizers: number;
    clutchGoals: number;
    otGoals: number;
    /** Games they played that went to overtime. */
    otGames: number;
    kickoffGoals: number;
    kickoffFakes: number;
    kickoffCheats: number;
    /** Sum of per-game speed-flip quality (0–1) over games that had one. */
    sfQualitySum: number;
    sfGames: number;
    speedFlipsClean: number;
    carries: number;
    carryTime: number;
    longestCarry: number;
    controlTime: number;
    doubleTaps: number;
    halfVolleys: number;
    backboards: number;
    mustyFlicks: number;
    t: {
        supersonic: number;
        ground: number;
        lowAir: number;
        highAir: number;
        b0: number;
        b25: number;
        b50: number;
        b75: number;
        def: number;
        mid: number;
        off: number;
        behind: number;
        ahead: number;
        first: number;
        second: number;
        third: number;
    };
    streak: number; // + wins, − losses
    bestWinStreak: number;
    worstLossStreak: number;
    lastPlayed: Date;
    form: boolean[]; // most recent first, up to 10
}

export interface TeamAgg {
    players: Who[];
    games: number;
    wins: number;
}

const emptyPlayer = (id: string, name: string, img: string | null): PlayerAgg => ({
    id,
    name,
    img,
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
    demosTaken: 0,
    touches: 0,
    passes: 0,
    xg: 0,
    xgGames: 0,
    fiftyWins: 0,
    fiftyLosses: 0,
    kickoffWins: 0,
    kickoffLosses: 0,
    bumps: 0,
    whiffs: 0,
    flicks: 0,
    flipResets: 0,
    airDribbles: 0,
    wavedashes: 0,
    distance: 0,
    tracked: 0,
    speedTime: 0,
    boostTime: 0,
    bpmTime: 0,
    stolen: 0,
    ratingSum: 0,
    ratingSq: 0,
    ratingGames: 0,
    rating: { avg: null, games: 0, se: 0, low: 0, high: 0, early: false },
    ratingMax: NaN,
    ratingMin: NaN,
    ratingMaxGame: null,
    ratingMinGame: null,
    nukes: 0,
    concededLastBack: 0,
    caughtAhead: 0,
    concededLowBoost: 0,
    timeDemolished: 0,
    winningGoals: 0,
    equalizers: 0,
    clutchGoals: 0,
    otGoals: 0,
    otGames: 0,
    kickoffGoals: 0,
    kickoffFakes: 0,
    kickoffCheats: 0,
    sfQualitySum: 0,
    sfGames: 0,
    speedFlipsClean: 0,
    carries: 0,
    carryTime: 0,
    longestCarry: 0,
    controlTime: 0,
    doubleTaps: 0,
    halfVolleys: 0,
    backboards: 0,
    mustyFlicks: 0,
    t: {
        supersonic: 0,
        ground: 0,
        lowAir: 0,
        highAir: 0,
        b0: 0,
        b25: 0,
        b50: 0,
        b75: 0,
        def: 0,
        mid: 0,
        off: 0,
        behind: 0,
        ahead: 0,
        first: 0,
        second: 0,
        third: 0
    },
    streak: 0,
    bestWinStreak: 0,
    worstLossStreak: 0,
    lastPlayed: new Date(0),
    form: []
});

const mph = (uu: number) => uu * 0.0223694;

async function getOverviewUncached(mode: Mode = 'all') {
    const lines = await prisma.gamePlayer.findMany({
        where: mode === 'all' ? {} : { game: { teamSize: Number(mode) } },
        select: LINE,
        orderBy: { game: { playedAt: 'asc' } }
    });
    const demoEvents = await prisma.gameEvent.findMany({
        where: { type: 'demo', ...(mode === 'all' ? {} : { game: { teamSize: Number(mode) } }) },
        select: { player: { select: { playerId: true } }, target: { select: { playerId: true } } }
    });

    type Line = (typeof lines)[number];
    const who = (l: Line): Who => ({ id: l.playerId, name: l.name, img: l.player.imageUrl });

    // Group lines by game.
    const games = new Map<string, Line[]>();
    for (const l of lines) {
        const g = games.get(l.gameId) ?? [];
        g.push(l);
        games.set(l.gameId, g);
    }
    const ref = (gameId: string): GameRef => {
        const ls = games.get(gameId)!;
        const g = ls[0].game;
        return {
            gameId,
            playedAt: g.playedAt,
            blue: ls.filter((l) => l.team === 0).map(who),
            orange: ls.filter((l) => l.team === 1).map(who),
            blueScore: g.blueScore,
            orangeScore: g.orangeScore
        };
    };

    // Players.
    const players = new Map<string, PlayerAgg>();
    for (const l of lines) {
        const p = players.get(l.playerId) ?? emptyPlayer(l.playerId, l.name, l.player.imageUrl);
        players.set(l.playerId, p);
        p.name = l.name; // latest name wins (ordered by date)
        p.img = l.player.imageUrl;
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
        p.demosTaken += l.demosTaken;
        p.touches += l.touches;
        p.passes += l.passes;
        if (l.xg != null) {
            p.xg += l.xg;
            p.xgGames++;
        }
        p.fiftyWins += l.fiftyWins;
        p.fiftyLosses += l.fiftyLosses;
        p.kickoffWins += l.kickoffWins;
        p.kickoffLosses += l.kickoffLosses;
        p.bumps += l.bumps;
        p.whiffs += l.whiffs;
        p.flicks += l.flicks;
        p.flipResets += l.flipResets;
        p.airDribbles += l.airDribbles;
        p.wavedashes += l.wavedashes;
        p.distance += l.distance;
        p.tracked += l.trackedTime;
        p.speedTime += l.avgSpeed * l.trackedTime;
        p.boostTime += l.avgBoost * l.trackedTime;
        p.bpmTime += l.bpm * l.trackedTime;
        p.stolen += l.boostStolen;
        if (l.score >= NUKE_POINTS) p.nukes++;
        if (l.rating != null) {
            p.ratingSum += l.rating;
            p.ratingSq += l.rating * l.rating;
            p.ratingGames++;
            if (Number.isNaN(p.ratingMax) || l.rating > p.ratingMax) {
                p.ratingMax = l.rating;
                p.ratingMaxGame = l.gameId;
            }
            if (Number.isNaN(p.ratingMin) || l.rating < p.ratingMin) {
                p.ratingMin = l.rating;
                p.ratingMinGame = l.gameId;
            }
        }
        p.concededLastBack += l.concededLastBack;
        p.caughtAhead += l.caughtAhead;
        p.concededLowBoost += l.concededLowBoost;
        p.timeDemolished += l.timeDemolished;
        p.winningGoals += l.winningGoals;
        p.equalizers += l.equalizers;
        p.clutchGoals += l.clutchGoals;
        p.otGoals += l.otGoals;
        if (l.game.overtime) p.otGames++;
        p.kickoffGoals += l.kickoffGoals;
        p.kickoffFakes += l.kickoffFakes;
        p.kickoffCheats += l.kickoffCheats;
        if (l.speedFlipQuality != null) {
            p.sfQualitySum += l.speedFlipQuality;
            p.sfGames++;
        }
        p.speedFlipsClean += l.speedFlipsClean;
        p.carries += l.carries;
        p.carryTime += l.carryTime;
        p.longestCarry = Math.max(p.longestCarry, l.longestCarry);
        p.controlTime += l.controlTime;
        p.doubleTaps += l.doubleTaps;
        p.halfVolleys += l.halfVolleys;
        p.backboards += l.backboards;
        p.mustyFlicks += l.mustyFlicks;
        p.t.supersonic += l.timeSupersonic;
        p.t.ground += l.timeGround;
        p.t.lowAir += l.timeLowAir;
        p.t.highAir += l.timeHighAir;
        p.t.b0 += l.timeBoost0to25;
        p.t.b25 += l.timeBoost25to50;
        p.t.b50 += l.timeBoost50to75;
        p.t.b75 += l.timeBoost75to100;
        p.t.def += l.timeDefThird;
        p.t.mid += l.timeNeutralThird;
        p.t.off += l.timeOffThird;
        p.t.behind += l.timeBehindBall;
        p.t.ahead += l.timeInFrontBall;
        p.t.first += l.timeFirstMan;
        p.t.second += l.timeSecondMan;
        p.t.third += l.timeThirdMan;
        // streaks (lines are in date order)
        p.streak = l.won ? Math.max(1, p.streak + 1) : Math.min(-1, p.streak - 1);
        p.bestWinStreak = Math.max(p.bestWinStreak, p.streak);
        p.worstLossStreak = Math.min(p.worstLossStreak, p.streak);
        p.lastPlayed = l.game.playedAt;
        p.form.unshift(l.won);
        if (p.form.length > 10) p.form.pop();
    }

    // Teams (same exact lineup, by mode).
    const teams = new Map<string, TeamAgg & { size: number }>();
    for (const ls of games.values()) {
        for (const side of [0, 1]) {
            const members = ls
                .filter((l) => l.team === side)
                .sort((a, b) => a.playerId.localeCompare(b.playerId));
            if (members.length < 2) continue;
            const key = members.map((m) => m.playerId).join('|');
            const t = teams.get(key) ?? {
                players: members.map(who),
                games: 0,
                wins: 0,
                size: members.length
            };
            t.games++;
            if (members[0].won) t.wins++;
            teams.set(key, t);
        }
    }
    const rankTeams = (size: number) => {
        const list = [...teams.values()].filter((t) => t.size === size);
        const minGames = Math.max(1, Math.min(5, Math.max(0, ...list.map((t) => t.games))));
        const eligible = list.filter((t) => t.games >= minGames);
        const rate = (t: TeamAgg) => t.wins / t.games;
        const sorted = [...eligible].sort((a, b) => rate(b) - rate(a) || b.games - a.games);
        return {
            best: sorted[0] ?? null,
            worst: sorted.length > 1 ? sorted.at(-1)! : null,
            minGames,
            all: sorted
        };
    };

    // Single-line records.
    const lineRecord = (
        pick: (l: Line) => number | null,
        fmt: (v: number) => string,
        lowest = false,
        moments?: string,
        at?: (l: Line) => number | null
    ): (StatRecord & { lineId: string }) | null => {
        let best: Line | null = null;
        let bestV = lowest ? Infinity : -Infinity;
        for (const l of lines) {
            const v = pick(l);
            if (v == null || !Number.isFinite(v)) continue;
            if (lowest ? v < bestV : v > bestV) {
                best = l;
                bestV = v;
            }
        }
        if (!best || (!lowest && bestV <= 0)) return null;
        return {
            value: bestV,
            display: fmt(bestV),
            who: [who(best)],
            game: ref(best.gameId),
            lineId: best.id,
            watch: watchLink(best.gameId, { player: best.id, moments, t: at?.(best) ?? undefined })
        };
    };

    // Whole-game records.
    const gameRecord = (
        pick: (ls: Line[]) => number | null,
        fmt: (v: number) => string,
        lowest = false,
        /** Link every one of these in the game, as a montage. */
        moments?: string
    ): StatRecord | null => {
        let bestId: string | null = null;
        let bestV = lowest ? Infinity : -Infinity;
        for (const [id, ls] of games) {
            const v = pick(ls);
            if (v == null || !Number.isFinite(v)) continue;
            if (lowest ? v < bestV : v > bestV) {
                bestV = v;
                bestId = id;
            }
        }
        if (!bestId || (!lowest && bestV <= 0)) return null;
        const r = ref(bestId);
        return {
            value: bestV,
            display: fmt(bestV),
            who: [...r.blue, ...r.orange],
            game: r,
            watch: watchLink(bestId, { moments })
        };
    };
    const sum = (ls: Line[], k: keyof Line) => ls.reduce((s, l) => s + (Number(l[k]) || 0), 0);
    const int = (v: number) => Math.round(v).toLocaleString();
    /** Mean rating of everyone in the game (null until every line has one). */
    const avgRating = (ls: Line[]) =>
        ls.every((l) => l.rating != null) ? ls.reduce((s, l) => s + (l.rating ?? 0), 0) / ls.length : null;
    const clock = (s: number) =>
        `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

    const playerList = [...players.values()];
    const ratingSd = pooledSdFromSums(playerList.map((p) => ({ sum: p.ratingSum, sq: p.ratingSq, games: p.ratingGames })));
    for (const p of playerList) p.rating = playerRating({ sum: p.ratingSum, sq: p.ratingSq, games: p.ratingGames }, ratingSd);
    const best = <T>(list: T[], v: (x: T) => number) => [...list].sort((a, b) => v(b) - v(a))[0];
    const streakRecord = (key: 'bestWinStreak' | 'worstLossStreak'): StatRecord | null => {
        const p =
            key === 'bestWinStreak'
                ? best(playerList, (x) => x.bestWinStreak)
                : best(playerList, (x) => -x.worstLossStreak);
        if (!p) return null;
        const v = Math.abs(p[key]);
        return v
            ? { value: v, display: `${v} games`, who: [{ id: p.id, name: p.name, img: p.img }] }
            : null;
    };

    // Who demos whom.
    const demoPairs = new Map<string, number>();
    for (const e of demoEvents) {
        const a = e.player?.playerId;
        const b = e.target?.playerId;
        if (!a || !b) continue;
        demoPairs.set(`${a}>${b}`, (demoPairs.get(`${a}>${b}`) ?? 0) + 1);
    }

    const gameList = [...games.values()].map((ls) => ls[0].game);
    const totals = {
        games: games.size,
        players: players.size,
        goals: gameList.reduce((s, g) => s + g.blueScore + g.orangeScore, 0),
        seconds: gameList.reduce((s, g) => s + g.duration, 0),
        overtimes: gameList.filter((g) => g.overtime).length,
        demos: lines.reduce((s, l) => s + l.demos, 0),
        distance: lines.reduce((s, l) => s + l.distance, 0),
        touches: lines.reduce((s, l) => s + l.touches, 0),
        lastPlayed: gameList.at(-1)?.playedAt ?? null
    };

    const lineRecords = {
        goals: lineRecord((l) => l.goals, int, false, 'goal'),
        assists: lineRecord((l) => l.assists, int),
        saves: lineRecord((l) => l.saves, int, false, 'save'),
        shots: lineRecord((l) => l.shots, int, false, 'shot'),
        score: lineRecord((l) => l.score, int),
        lowScore: lineRecord((l) => l.score, int, true),
        demos: lineRecord((l) => l.demos, int, false, 'demo'),
        touches: lineRecord((l) => l.touches, int, false, 'touch-hard'),
        passes: lineRecord((l) => l.passes, int),
        xg: lineRecord(
            (l) => l.xg,
            (v) => v.toFixed(2),
            false,
            'shot'
        ),
        hardestHit: lineRecord(
            (l) => l.maxHitSpeed,
            (v) => `${mph(v).toFixed(0)} mph`
        ),
        fastest: lineRecord(
            (l) => l.avgSpeed,
            (v) => `${mph(v).toFixed(0)} mph`
        ),
        stolen: lineRecord((l) => l.boostStolen, int),
        fifties: lineRecord((l) => l.fiftyWins, int),
        lowTouches: lineRecord((l) => l.touches, int, true, 'touch-hard'),
        lowXg: lineRecord(
            (l) => l.xg,
            (v) => v.toFixed(2),
            true,
            'shot'
        ),
        slowest: lineRecord(
            (l) => (l.avgSpeed > 0 ? l.avgSpeed : null),
            (v) => `${mph(v).toFixed(0)} mph`,
            true
        ),
        rating: lineRecord(
            (l) => l.rating,
            (v) => v.toFixed(1)
        ),
        lowRating: lineRecord(
            (l) => l.rating,
            (v) => v.toFixed(1),
            true
        ),
        boostUsed: lineRecord((l) => l.boostUsed, int),
        lowBoostUsed: lineRecord((l) => (l.trackedTime > 0 ? l.boostUsed : null), int, true),
        pointDrought: lineRecord(
            (l) => l.pointDrought,
            (v) => `${Math.floor(Math.round(v) / 60)}:${String(Math.round(v) % 60).padStart(2, '0')}`,
            false,
            undefined,
            (l) => l.pointDroughtAt
        ),
        postsMunched: lineRecord(
            (l) => l.postsMunched,
            int,
            false,
            undefined,
            (l) => l.postMunchTimes[0] ?? null
        )
    };

    // Goals: hardest/softest by ball speed, and quickest after a kickoff
    // (from the first touch of that kickoff to the ball crossing the line).
    const goalRecords = await (async () => {
        const evs = await prisma.gameEvent.findMany({
            where: {
                type: { in: ['goal', 'kickoff', 'touch'] },
                gameId: { in: [...games.keys()] }
            },
            select: { type: true, time: true, value: true, gameId: true, playerId: true },
            orderBy: [{ gameId: 'asc' }, { time: 'asc' }]
        });
        const lineById = new Map(lines.map((l) => [l.id, l]));
        type Goal = { line: Line; time: number; speed: number | null; sinceKickoff: number | null };
        const goals: Goal[] = [];
        let gameId = '';
        let kickoffTouch: number | null = null;
        let awaitingTouch = false;
        for (const e of evs) {
            if (e.gameId !== gameId) {
                gameId = e.gameId;
                kickoffTouch = null;
                awaitingTouch = true;
            }
            if (e.type === 'kickoff') awaitingTouch = true;
            else if (e.type === 'touch' && awaitingTouch) {
                kickoffTouch = e.time;
                awaitingTouch = false;
            } else if (e.type === 'goal') {
                const line = e.playerId ? lineById.get(e.playerId) : undefined;
                if (line)
                    goals.push({
                        line,
                        time: e.time,
                        speed: e.value,
                        sinceKickoff: kickoffTouch != null ? e.time - kickoffTouch : null
                    });
                awaitingTouch = true;
            }
        }
        const pick = (
            v: (g: Goal) => number | null,
            fmt: (x: number) => string,
            lowest = false
        ): StatRecord | null => {
            let best: Goal | null = null;
            let bv = lowest ? Infinity : -Infinity;
            for (const g of goals) {
                const x = v(g);
                if (x == null || !Number.isFinite(x)) continue;
                if (lowest ? x < bv : x > bv) {
                    best = g;
                    bv = x;
                }
            }
            if (!best) return null;
            return {
                value: bv,
                display: fmt(bv),
                who: [who(best.line)],
                game: ref(best.line.gameId),
                watch: watchLink(best.line.gameId, { t: best.time, player: best.line.id })
            };
        };
        const secs = (x: number) => `${x.toFixed(1)}s`;
        return {
            fastestShot: pick(
                (g) => g.speed,
                (x) => `${mph(x).toFixed(0)} mph`
            ),
            slowestShot: pick(
                (g) => g.speed,
                (x) => `${mph(x).toFixed(0)} mph`,
                true
            ),
            quickest: pick((g) => g.sinceKickoff, secs, true),
            longest: pick(
                (g) => g.sinceKickoff,
                (x) => clock(x)
            )
        };
    })();

    // Hardest hit: jump straight to that touch.
    const hardest = lineRecords.hardestHit;
    if (hardest?.game) {
        const touch = await prisma.gameEvent.findFirst({
            where: { playerId: hardest.lineId, type: 'touch' },
            orderBy: { value: 'desc' },
            select: { time: true }
        });
        if (touch)
            hardest.watch = watchLink(hardest.game.gameId, {
                t: touch.time,
                player: hardest.lineId
            });
    }

    return {
        mode,
        totals,
        players: playerList,
        teams: { duo: rankTeams(2), trio: rankTeams(3) },
        gameRecords: {
            biggestWin: gameRecord(
                (ls) => Math.abs(ls[0].game.blueScore - ls[0].game.orangeScore),
                (v) => `+${v}`
            ),
            longest: gameRecord((ls) => ls[0].game.duration, clock),
            highestScoring: gameRecord(
                (ls) => ls[0].game.blueScore + ls[0].game.orangeScore,
                (v) => `${v} goals`,
                false,
                'goal'
            ),
            mostShots: gameRecord((ls) => sum(ls, 'shots'), int, false, 'shot'),
            mostSaves: gameRecord((ls) => sum(ls, 'saves'), int, false, 'save'),
            mostDemos: gameRecord((ls) => sum(ls, 'demos'), int, false, 'demo'),
            mostTouches: gameRecord((ls) => sum(ls, 'touches'), int),
            mostPasses: gameRecord((ls) => sum(ls, 'passes'), int, false, 'pass'),
            bestPlayed: gameRecord(avgRating, (v) => v.toFixed(1)),
            worstPlayed: gameRecord(avgRating, (v) => v.toFixed(1), true),
            mostEqualizers: gameRecord((ls) => sum(ls, 'equalizers'), (v) => `${v} equalizer${v === 1 ? '' : 's'}`),
            biggestComeback: (() => {
                const r = gameRecord(
                    (ls) => ls[0].game.maxDeficit,
                    (v) => `${v} down`
                );
                if (!r?.game) return r;
                const g = games.get(r.game.gameId)![0].game;
                const side = g.winner === 0 ? 'Blue' : 'Orange';
                return { ...r, sub: `${side} won ${Math.max(g.blueScore, g.orangeScore)}–${Math.min(g.blueScore, g.orangeScore)}` };
            })()
        },
        lineRecords,
        goalRecords,
        achievements: {
            winStreak: streakRecord('bestWinStreak'),
            lossStreak: streakRecord('worstLossStreak'),
            mostMvps: (() => {
                const p = best(playerList, (x) => x.mvps);
                return p?.mvps
                    ? {
                          value: p.mvps,
                          display: `${p.mvps} MVPs`,
                          who: [{ id: p.id, name: p.name, img: p.img }]
                      }
                    : null;
            })(),
            mostDemoed: (() => {
                const p = best(playerList, (x) => x.demosTaken);
                return p?.demosTaken
                    ? {
                          value: p.demosTaken,
                          display: `${p.demosTaken} times`,
                          who: [{ id: p.id, name: p.name, img: p.img }]
                      }
                    : null;
            })()
        } as { [k: string]: StatRecord | null },
        demoPairs: [...demoPairs.entries()].map(([k, n]) => {
            const [a, b] = k.split('>');
            return { attacker: a, victim: b, count: n };
        })
    };
}

export type Overview = Awaited<ReturnType<typeof getOverview>>;

/* ───────────── per-player sums of the insight columns (career leaders) ───────────── */

const INSIGHT_SUMS = [
    'concededLastBack',
    'caughtAhead',
    'concededLowBoost',
    'timeDemolished',
    'timeShadowDefense',
    'kickoffGoals',
    'counterGoals',
    'pressureGoals',
    'winningGoals',
    'equalizers',
    'clutchGoals',
    'otGoals',
    'kickoffFakes',
    'kickoffCheats',
    'kickoffGoBoost',
    'speedFlipsClean',
    'carries',
    'carryTime',
    'controlTime',
    'doubleTaps',
    'halfVolleys',
    'backboards',
    'mustyFlicks',
    'firstManStints',
    'clutchSaves',
    'xgFaced',
    'goalsFaced',
    'savesXg'
] as const;
export type InsightSumKey = (typeof INSIGHT_SUMS)[number];

export interface InsightSums {
    /** Summed columns. */
    s: Record<InsightSumKey, number>;
    /** Nullable per-game values: summed over the games that have one. */
    ratingSum: number;
    ratingGames: number;
    sfQualitySum: number;
    sfGames: number;
    boostAfterSum: number;
    boostAfterGames: number;
    /** Career bests (single-game maxima). */
    longestCarry: number;
    longestFirstMan: number;
}

export const emptyInsightSums = (): InsightSums => ({
    s: Object.fromEntries(INSIGHT_SUMS.map((k) => [k, 0])) as Record<InsightSumKey, number>,
    ratingSum: 0,
    ratingGames: 0,
    sfQualitySum: 0,
    sfGames: 0,
    boostAfterSum: 0,
    boostAfterGames: 0,
    longestCarry: 0,
    longestFirstMan: 0
});

/** playerId → sums of the defense / clutch / kickoff / ball-control columns. */
async function getInsightSumsUncached(mode: Mode = 'all'): Promise<Map<string, InsightSums>> {
    const select = Object.fromEntries(INSIGHT_SUMS.map((k) => [k, true])) as Record<InsightSumKey, true>;
    const lines = await prisma.gamePlayer.findMany({
        where: mode === 'all' ? {} : { game: { teamSize: Number(mode) } },
        select: {
            ...select,
            playerId: true,
            rating: true,
            speedFlipQuality: true,
            kickoffBoostAfter: true,
            longestCarry: true,
            longestFirstMan: true
        }
    });
    const out = new Map<string, InsightSums>();
    for (const l of lines) {
        let p = out.get(l.playerId);
        if (!p) out.set(l.playerId, (p = emptyInsightSums()));
        for (const k of INSIGHT_SUMS) p.s[k] += l[k] ?? 0;
        if (l.rating != null) {
            p.ratingSum += l.rating;
            p.ratingGames++;
        }
        if (l.speedFlipQuality != null) {
            p.sfQualitySum += l.speedFlipQuality;
            p.sfGames++;
        }
        if (l.kickoffBoostAfter != null) {
            p.boostAfterSum += l.kickoffBoostAfter;
            p.boostAfterGames++;
        }
        p.longestCarry = Math.max(p.longestCarry, l.longestCarry);
        p.longestFirstMan = Math.max(p.longestFirstMan, l.longestFirstMan);
    }
    return out;
}

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getOverview = cache(cached('getOverview', getOverviewUncached));
export const getInsightSums = cache(cached('getInsightSums', getInsightSumsUncached));
