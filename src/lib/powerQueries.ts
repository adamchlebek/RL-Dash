/** Loads Power's inputs (every game's lineups, score and xG, plus the rating breakdown) and computes it. */
import { cache } from 'react';
import { prisma } from './prisma';
import { getRatingBreakdown } from './insights';
import { computePower, powerCells, powerMinGames, type PowerCell, type PowerGame, type PowerResult } from './power';
import type { BoardRow } from './playerQueries';
import { cached } from './cache';

const xgOf = (stats: unknown): number | null => {
    const v = (stats as { xg?: unknown } | null)?.xg;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** Every game of a mode in Power's shape. */
export async function loadPowerGames(teamSize?: number): Promise<PowerGame[]> {
    const games = await prisma.game.findMany({
        where: teamSize ? { teamSize } : {},
        select: {
            id: true,
            duration: true,
            blueScore: true,
            orangeScore: true,
            blueStats: true,
            orangeStats: true,
            players: { select: { playerId: true, team: true } }
        }
    });
    return games.map((g) => ({
        id: g.id,
        duration: g.duration,
        teams: [g.players.filter((p) => p.team === 0).map((p) => p.playerId), g.players.filter((p) => p.team === 1).map((p) => p.playerId)],
        score: [g.blueScore, g.orangeScore],
        xg: [xgOf(g.blueStats), xgOf(g.orangeStats)]
    }));
}

/** Power for every player in a mode (undefined = every mode), cached per request. */
const getPowerUncached = cache(async (teamSize?: number): Promise<PowerResult> => {
    const [games, ratings] = await Promise.all([loadPowerGames(teamSize), getRatingBreakdown(teamSize)]);
    return computePower(
        games,
        ratings.map((r) => ({ playerId: r.playerId, games: r.games, rating: r.rating })),
        powerMinGames(ratings.map((r) => r.games))
    );
});

/** Power across every mode for one player's page: their cell and the full board for the #n badge. */
export async function getPowerFor(playerId: string): Promise<{ cell: PowerCell | null; board: BoardRow[] }> {
    const [res, ratings] = await Promise.all([getPower(), getRatingBreakdown()]);
    const who = new Map(ratings.map((r) => [r.playerId, { id: r.playerId, name: r.name, img: r.img }]));
    const board = res.rows
        .filter((r) => r.power != null && who.has(r.playerId))
        .map((r) => ({ who: who.get(r.playerId)!, value: r.power!, display: `${r.power}${r.early ? ' (early)' : ''}`, games: r.games }));
    return { cell: powerCells(res)[playerId] ?? null, board };
}

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getPower = cache(cached('getPower', getPowerUncached));
