import { cache } from 'react';
import { prisma } from './prisma';
import { cached } from './cache';

/** Server-side reads used by pages. Everything returns plain serialisable data. */

export const getGame = cache(async (id: string) => {
    const game = await prisma.game.findUnique({
        where: { id },
        include: {
            players: {
                include: { player: { select: { id: true, imageUrl: true, platform: true } } },
                orderBy: [{ team: 'asc' }, { score: 'desc' }]
            },
            events: {
                where: { type: { in: ['goal', 'shot', 'save', 'touch', 'demo', 'kickoff', 'fifty', 'pass', 'flick', 'flip_reset', 'air_dribble', 'one_timer', 'center', 'wall_shot', 'bump'] } },
                orderBy: { time: 'asc' }
            }
        }
    });
    if (!game) return null;
    const { events, ...rest } = game;
    return { ...rest, events: events.map((e) => ({ ...e, id: e.id.toString() })) };
});

export type GameDetail = NonNullable<Awaited<ReturnType<typeof getGame>>>;
export type GameLine = GameDetail['players'][number];
export type GameEventRow = GameDetail['events'][number];

async function getRecentGamesUncached(limit = 30) {
    return prisma.game.findMany({
        orderBy: { playedAt: 'desc' },
        take: limit,
        select: {
            id: true,
            playedAt: true,
            mapName: true,
            teamSize: true,
            matchType: true,
            duration: true,
            overtime: true,
            blueScore: true,
            orangeScore: true,
            winner: true,
            blueStats: true,
            orangeStats: true,
            players: {
                select: { name: true, team: true, score: true, goals: true, mvp: true, playerId: true, player: { select: { imageUrl: true } } },
                orderBy: [{ team: 'asc' }, { score: 'desc' }]
            }
        }
    });
}

export type GameSummary = Awaited<ReturnType<typeof getRecentGames>>[number];

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getRecentGames = cache(cached('getRecentGames', getRecentGamesUncached));
