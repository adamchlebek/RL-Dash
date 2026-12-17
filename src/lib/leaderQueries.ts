import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { cache } from 'react';
import { cached } from './cache';
import { parseTeamSize, type Mode, type TeamSizeMode } from './modes';

/* ───────────────────────────── Games list ───────────────────────────── */

export const GAMES_PAGE_SIZE = 50;

export interface GameFilters {
    mode: TeamSizeMode | null;
    players: string[];
    map: string | null;
    result: 'win' | 'loss' | null;
    ot: boolean;
    page: number;
}

type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const all = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v]);

export function parseGameFilters(sp: Raw): GameFilters {
    const mode = first(sp.mode);
    const result = first(sp.result);
    const page = Number(first(sp.page));
    const players = [...new Set(all(sp.player).flatMap((p) => p.split(',')).filter(Boolean))];
    return {
        mode: parseTeamSize(mode),
        players,
        map: first(sp.map) || null,
        result: players.length && (result === 'win' || result === 'loss') ? result : null,
        ot: first(sp.ot) === '1',
        page: Number.isInteger(page) && page > 1 ? page : 1
    };
}

/** Back to a query string; `patch` overrides individual keys. */
export function gamesHref(f: GameFilters, patch: Partial<GameFilters> = {}): string {
    const n = { ...f, ...patch };
    const q = new URLSearchParams();
    if (n.mode) q.set('mode', n.mode);
    for (const p of n.players) q.append('player', p);
    if (n.map) q.set('map', n.map);
    if (n.result && n.players.length) q.set('result', n.result);
    if (n.ot) q.set('ot', '1');
    if (n.page > 1) q.set('page', String(n.page));
    const s = q.toString();
    return s ? `/games?${s}` : '/games';
}

function gameWhere(f: GameFilters, withResult: boolean): Prisma.GameWhereInput {
    const and: Prisma.GameWhereInput[] = [];
    if (f.mode) and.push({ teamSize: Number(f.mode) });
    if (f.map) and.push({ mapName: f.map });
    if (f.ot) and.push({ overtime: true });
    for (const id of f.players) {
        and.push({ players: { some: withResult && f.result ? { playerId: id, won: f.result === 'win' } : { playerId: id } } });
    }
    return and.length ? { AND: and } : {};
}

async function getGamesListUncached(f: GameFilters) {
    const where = gameWhere(f, true);
    const [total, sums, ots, games, wl, playerOpts, mapOpts] = await Promise.all([
        prisma.game.count({ where }),
        prisma.game.aggregate({ where, _sum: { blueScore: true, orangeScore: true }, _avg: { duration: true } }),
        prisma.game.count({ where: { AND: [where, { overtime: true }] } }),
        prisma.game.findMany({
            where,
            orderBy: { playedAt: 'desc' },
            skip: (f.page - 1) * GAMES_PAGE_SIZE,
            take: GAMES_PAGE_SIZE,
            select: {
                id: true,
                playedAt: true,
                mapName: true,
                teamSize: true,
                duration: true,
                overtime: true,
                forfeit: true,
                blueScore: true,
                orangeScore: true,
                winner: true,
                blueStats: true,
                orangeStats: true,
                players: {
                    select: { name: true, team: true, score: true, goals: true, assists: true, saves: true, xg: true, mvp: true, rating: true, won: true, playerId: true, player: { select: { imageUrl: true } } },
                    orderBy: [{ team: 'asc' }, { score: 'desc' }]
                }
            }
        }),
        f.players.length
            ? prisma.gamePlayer.groupBy({ by: ['playerId', 'won'], where: { playerId: { in: f.players }, game: gameWhere(f, false) }, _count: { _all: true } })
            : Promise.resolve([]),
        prisma.player.findMany({ select: { id: true, name: true, imageUrl: true, _count: { select: { games: true } } } }),
        prisma.game.groupBy({ by: ['mapName'], _count: { _all: true }, orderBy: { mapName: 'asc' } })
    ]);

    const record = f.players.map((id) => {
        const w = wl.find((r) => r.playerId === id && r.won)?._count._all ?? 0;
        const l = wl.find((r) => r.playerId === id && !r.won)?._count._all ?? 0;
        return { id, wins: w, losses: l };
    });

    return {
        total,
        pages: Math.max(1, Math.ceil(total / GAMES_PAGE_SIZE)),
        goalsPerGame: total ? ((sums._sum.blueScore ?? 0) + (sums._sum.orangeScore ?? 0)) / total : 0,
        avgDuration: sums._avg.duration ?? 0,
        overtimes: ots,
        record,
        games,
        players: playerOpts
            .map((p) => ({ id: p.id, name: p.name, img: p.imageUrl, games: p._count.games }))
            .filter((p) => p.games > 0)
            .sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
        maps: mapOpts.filter((m) => m.mapName).map((m) => ({ name: m.mapName as string, games: m._count._all }))
    };
}

export type GamesList = Awaited<ReturnType<typeof getGamesList>>;
export type GameListItem = GamesList['games'][number];
export type PlayerOption = GamesList['players'][number];

/* ───────────────────────────── Leaders ───────────────────────────── */

/** Every numeric column summed per player. Rates are derived from these. */
const SUM_KEYS = [
    'score',
    'goals',
    'assists',
    'saves',
    'shots',
    'passes',
    'passesReceived',
    'centers',
    'oneTimers',
    'touches',
    'aerialTouches',
    'hardHits',
    'fiftyWins',
    'fiftyLosses',
    'kickoffWins',
    'kickoffLosses',
    'bumps',
    'bumpsTaken',
    'demos',
    'demosTaken',
    'whiffs',
    'boostStolen',
    'boostOverfill',
    'boostCollected',
    'boostUsed',
    'bigPads',
    'smallPads',
    'timeZeroBoost',
    'trackedTime',
    'distance',
    'timeSupersonic',
    'timeGround',
    'timeLowAir',
    'timeHighAir',
    'powerslides',
    'timeDefThird',
    'timeNeutralThird',
    'timeOffThird',
    'timeBehindBall',
    'timeInFrontBall',
    'timeFirstMan',
    'timeSecondMan',
    'timeThirdMan',
    'timeHasPossession',
    'flicks',
    'flipResets',
    'airDribbles',
    'wallAerials',
    'speedFlips',
    'wavedashes',
    'halfFlips'
] as const;

export type SumKey = (typeof SUM_KEYS)[number];

export interface LeaderPlayer {
    id: string;
    name: string;
    img: string | null;
    games: number;
    wins: number;
    mvps: number;
    /** Sum of numeric columns. */
    s: Record<SumKey, number>;
    /** Tracked-time-weighted sums: avgSpeed·t, avgBoost·t, bpm·t. */
    speedT: number;
    boostT: number;
    bpmT: number;
    /** xG only exists for some games; goals over the same games for a fair diff. */
    xg: number;
    xgGames: number;
    xgGoals: number;
}

export interface Duo {
    a: string;
    b: string;
    games: number;
    wins: number;
}

export interface HeadToHead {
    /** key `${a}|${b}` → wins of a against b. */
    wins: Record<string, number>;
}

export type LeaderMode = Mode;

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export { WEEKDAYS };

function weekdayIndex(fmt: Intl.DateTimeFormat, d: Date): number {
    const w = fmt.format(d);
    const i = WEEKDAYS.findIndex((x) => w.startsWith(x));
    return i < 0 ? 0 : i;
}

export function safeTimeZone(tz: string | undefined): string {
    if (!tz) return 'UTC';
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return tz;
    } catch {
        return 'UTC';
    }
}

async function getLeaderDataUncached(mode: LeaderMode, tz: string) {
    const select = Object.fromEntries(SUM_KEYS.map((k) => [k, true])) as Record<SumKey, true>;
    const lines = await prisma.gamePlayer.findMany({
        where: mode === 'all' ? {} : { game: { teamSize: Number(mode) } },
        select: {
            ...select,
            gameId: true,
            playerId: true,
            team: true,
            won: true,
            mvp: true,
            xg: true,
            avgSpeed: true,
            avgBoost: true,
            bpm: true,
            name: true,
            player: { select: { name: true, imageUrl: true } },
            game: { select: { playedAt: true } }
        },
        orderBy: { game: { playedAt: 'asc' } }
    });

    const players = new Map<string, LeaderPlayer>();
    const byGame = new Map<string, typeof lines>();
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' });
    /** playerId → [weekday] → {games, wins} */
    const weekdays = new Map<string, { games: number; wins: number }[]>();

    for (const l of lines) {
        let p = players.get(l.playerId);
        if (!p) {
            p = {
                id: l.playerId,
                name: l.player.name || l.name,
                img: l.player.imageUrl,
                games: 0,
                wins: 0,
                mvps: 0,
                s: Object.fromEntries(SUM_KEYS.map((k) => [k, 0])) as Record<SumKey, number>,
                speedT: 0,
                boostT: 0,
                bpmT: 0,
                xg: 0,
                xgGames: 0,
                xgGoals: 0
            };
            players.set(l.playerId, p);
        }
        p.games++;
        if (l.won) p.wins++;
        if (l.mvp) p.mvps++;
        for (const k of SUM_KEYS) p.s[k] += l[k] ?? 0;
        p.speedT += l.avgSpeed * l.trackedTime;
        p.boostT += l.avgBoost * l.trackedTime;
        p.bpmT += l.bpm * l.trackedTime;
        if (l.xg != null) {
            p.xg += l.xg;
            p.xgGames++;
            p.xgGoals += l.goals;
        }

        const g = byGame.get(l.gameId) ?? [];
        g.push(l);
        byGame.set(l.gameId, g);

        const wd = weekdays.get(l.playerId) ?? WEEKDAYS.map(() => ({ games: 0, wins: 0 }));
        const cell = wd[weekdayIndex(fmt, l.game.playedAt)];
        cell.games++;
        if (l.won) cell.wins++;
        weekdays.set(l.playerId, wd);
    }

    const duos = new Map<string, Duo>();
    const h2hWins: Record<string, number> = {};
    for (const g of byGame.values()) {
        for (let i = 0; i < g.length; i++) {
            for (let j = i + 1; j < g.length; j++) {
                const x = g[i];
                const y = g[j];
                if (x.team === y.team) {
                    const [a, b] = x.playerId < y.playerId ? [x.playerId, y.playerId] : [y.playerId, x.playerId];
                    const key = `${a}|${b}`;
                    const d = duos.get(key) ?? { a, b, games: 0, wins: 0 };
                    d.games++;
                    if (x.won) d.wins++;
                    duos.set(key, d);
                } else {
                    const winner = x.won ? x : y.won ? y : null;
                    const loser = winner === x ? y : x;
                    const wk = winner ? `${winner.playerId}|${loser.playerId}` : null;
                    if (wk) h2hWins[wk] = (h2hWins[wk] ?? 0) + 1;
                    // make sure the pairing exists even with zero wins one way
                    const rk = winner ? `${loser.playerId}|${winner.playerId}` : null;
                    if (rk) h2hWins[rk] = h2hWins[rk] ?? 0;
                }
            }
        }
    }

    return {
        games: byGame.size,
        players: [...players.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name)),
        duos: [...duos.values()],
        h2h: h2hWins,
        weekdays: Object.fromEntries(weekdays) as Record<string, { games: number; wins: number }[]>
    };
}

export type LeaderData = Awaited<ReturnType<typeof getLeaderData>>;

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getGamesList = cache(cached('getGamesList', getGamesListUncached));
export const getLeaderData = cache(cached('getLeaderData', getLeaderDataUncached));
