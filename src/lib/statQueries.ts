/**
 * Everything about one stat, for /stats/<slug>: per-player rates and totals,
 * the best single games, and every moment it happened (when it's an event).
 */
import { prisma } from './prisma';
import { STATS, type StatDef } from './statCatalog';
import { cached } from './cache';
import { miles, mph } from './format';
import { playerRatings, type PlayerRating } from './rating';

export interface StatPlayer {
    id: string;
    name: string;
    img: string | null;
    games: number;
    /** Per game (counts / seconds / distance), average (avg / speed) or best (max-speed). */
    value: number;
    total: number;
    /** Games where they recorded at least one (counts only). */
    gamesWith: number;
    best: { gameId: string; value: number } | null;
    /** For the match rating: the site-wide average (playerRating), with ± and early. */
    rating?: PlayerRating;
}

export interface StatGame {
    gameId: string;
    gpId: string;
    playerId: string;
    name: string;
    img: string | null;
    value: number;
    won: boolean;
    playedAt: Date;
    score: string;
}

export interface StatMoment {
    gameId: string;
    gpId: string | null;
    playerId: string | null;
    name: string | null;
    img: string | null;
    time: number;
    team: number | null;
    playedAt: Date;
    tags: string[];
    value: number | null;
}

export interface StatDetail {
    players: StatPlayer[];
    games: StatGame[];
    moments: StatMoment[];
    totals: { all: number; games: number; gamesWith: number };
}

/** Format a stat value the way the site shows it. `per` = shown per game. */
export function fmtStat(stat: StatDef, v: number, per = true): string {
    switch (stat.kind) {
        case 'count':
            return per ? v.toFixed(2) : Math.round(v).toLocaleString();
        case 'avg':
            return stat.column === 'rating' ? v.toFixed(1) : v.toFixed(stat.column === 'xg' ? 2 : 0);
        case 'seconds':
            return `${v.toFixed(1)}s`;
        case 'speed':
        case 'max-speed':
            return `${mph(v).toFixed(0)} mph`;
        case 'distance':
            return `${miles(v).toFixed(2)} mi`;
    }
}

async function getStatDetailUncached(stat: StatDef, teamSize?: number): Promise<StatDetail> {
    const where = teamSize ? { game: { teamSize } } : {};
    const base = {
        id: true,
        gameId: true,
        playerId: true,
        won: true,
        player: { select: { name: true, imageUrl: true } },
        game: { select: { playedAt: true, blueScore: true, orangeScore: true } }
    } as const;
    // The stat's own column is added on top; Prisma can't type a computed key.
    const lines = await prisma.gamePlayer.findMany({ where, select: { ...base, [stat.column]: true } as typeof base });
    type Line = (typeof lines)[number];
    const val = (l: Line) => {
        const v = (l as unknown as Record<string, unknown>)[stat.column];
        return typeof v === 'number' && Number.isFinite(v) ? v : null;
    };

    const map = new Map<string, StatPlayer & { n: number }>();
    for (const raw of lines) {
        const l = raw as Line;
        let p = map.get(l.playerId);
        if (!p) {
            p = { id: l.playerId, name: l.player.name, img: l.player.imageUrl, games: 0, value: 0, total: 0, gamesWith: 0, best: null, n: 0 };
            map.set(l.playerId, p);
        }
        p.games++;
        const v = val(l);
        if (v == null) continue;
        p.n++;
        p.total += v;
        if (v > 0) p.gamesWith++;
        const better = stat.asc ? v < (p.best?.value ?? Infinity) : v > (p.best?.value ?? -Infinity);
        if (better) p.best = { gameId: l.gameId, value: v };
    }
    // Match rating: the same average, ± and early as everywhere else (playerRating).
    const ratings = stat.column === 'rating' ? playerRatings((lines as Line[]).map((l) => ({ playerId: l.playerId, rating: val(l) }))) : null;
    const players = [...map.values()]
        .map(({ n, ...p }) => ({
            ...p,
            ...(ratings?.get(p.id) ? { rating: ratings.get(p.id) } : {}),
            value: ratings ? (ratings.get(p.id)?.avg ?? 0) : stat.kind === 'max-speed' ? (p.best?.value ?? 0) : n ? (stat.kind === 'count' || stat.kind === 'seconds' || stat.kind === 'distance' ? p.total / p.games : p.total / n) : 0
        }))
        .sort((a, b) => (stat.asc ? a.value - b.value : b.value - a.value));

    const games = (lines as Line[])
        .map((l) => ({ l, v: val(l) }))
        .filter((x): x is { l: Line; v: number } => x.v != null && (stat.asc || x.v > 0))
        .sort((a, b) => b.v - a.v)
        .slice(0, 12)
        .map(({ l, v }) => ({
            gameId: l.gameId,
            gpId: l.id,
            playerId: l.playerId,
            name: l.player.name,
            img: l.player.imageUrl,
            value: v,
            won: l.won,
            playedAt: l.game.playedAt,
            score: `${l.game.blueScore}–${l.game.orangeScore}`
        }));

    let moments: StatMoment[] = [];
    if (stat.event) {
        const events = await prisma.gameEvent.findMany({
            where: {
                type: stat.event,
                ...(stat.slug === 'musty-flicks' ? { tags: { has: 'musty' } } : {}),
                ...(teamSize ? { game: { teamSize } } : {})
            },
            orderBy: [{ game: { playedAt: 'desc' } }, { time: 'asc' }],
            take: 300,
            select: {
                gameId: true,
                time: true,
                team: true,
                tags: true,
                value: true,
                playerId: true,
                game: { select: { playedAt: true } },
                player: { select: { playerId: true, player: { select: { name: true, imageUrl: true } } } }
            }
        });
        moments = events.map((e) => ({
            gameId: e.gameId,
            gpId: e.playerId,
            playerId: e.player?.playerId ?? null,
            name: e.player?.player.name ?? null,
            img: e.player?.player.imageUrl ?? null,
            time: e.time,
            team: e.team,
            playedAt: e.game.playedAt,
            tags: e.tags,
            value: e.value
        }));
    }

    const gameCount = new Set(lines.map((l) => l.gameId)).size;
    const gamesWith = new Set((lines as Line[]).filter((l) => (val(l) ?? 0) > 0).map((l) => l.gameId)).size;
    return {
        players,
        games,
        moments,
        totals: { all: players.reduce((t, p) => t + p.total, 0), games: gameCount, gamesWith }
    };
}

/** Cached by slug until the data changes (src/lib/cache.ts). */
const statDetailBySlug = cached('getStatDetail', async (slug: string, teamSize?: number) =>
    getStatDetailUncached(STATS.find((s) => s.slug === slug)!, teamSize)
);

export function getStatDetail(stat: StatDef, teamSize?: number): Promise<StatDetail> {
    return STATS.some((s) => s.slug === stat.slug) ? statDetailBySlug(stat.slug, teamSize) : getStatDetailUncached(stat, teamSize);
}
