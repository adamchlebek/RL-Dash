/** Loads Power's inputs (every game's lineups, score and xG, plus the rating breakdown) and computes it. */
import { cache } from 'react';
import { prisma } from './prisma';
import { getRatingBreakdown, loadRatedLines } from './insights';
import { computePower, powerCells, POWER_RESULT_LINES, type PowerCell, type PowerGame, type PowerLine, type PowerResult } from './power';
import type { BoardRow } from './playerQueries';
import { cached } from './cache';

const xgOf = (stats: unknown): number | null => {
    const v = (stats as { xg?: unknown } | null)?.xg;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** Where the tune-up keeps the fitted β / τ (ratingTuneup.ts). */
export const POWER_PARAMS_KEY = 'power_params_v1';

export interface StoredPowerParams {
    beta: number;
    tau: number;
    games: number;
    fittedAt: string;
}

/** The tune-up's fitted β / τ, or null (defaults) before it has had enough games. */
export async function storedPowerParams(): Promise<StoredPowerParams | null> {
    try {
        const row = await prisma.appSetting.findUnique({ where: { key: POWER_PARAMS_KEY } });
        const v = row?.value as Partial<StoredPowerParams> | undefined;
        return v && typeof v.beta === 'number' && typeof v.tau === 'number' ? (v as StoredPowerParams) : null;
    } catch {
        return null;
    }
}

/** Every game of a mode in Power's shape, oldest first. */
export async function loadPowerGames(teamSize?: number): Promise<PowerGame[]> {
    const games = await prisma.game.findMany({
        where: teamSize ? { teamSize } : {},
        orderBy: [{ playedAt: 'asc' }, { id: 'asc' }],
        select: {
            id: true,
            duration: true,
            playedAt: true,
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
        playedAt: g.playedAt.getTime(),
        teams: [g.players.filter((p) => p.team === 0).map((p) => p.playerId), g.players.filter((p) => p.team === 1).map((p) => p.playerId)],
        score: [g.blueScore, g.orangeScore],
        xg: [xgOf(g.blueStats), xgOf(g.orangeStats)]
    }));
}

/** A rating without the lines that are the scoreline itself (Power's prior input). */
export const resultFreeRating = (res: { start: number; plus: { key: string; points: number }[]; minus: { key: string; points: number }[] }, drop: readonly string[] = POWER_RESULT_LINES): number =>
    res.start + [...res.plus, ...res.minus].reduce((s, x) => s + (drop.includes(x.key) ? 0 : x.points), 0);

/** Every rated player-game of a mode in Power's shape. */
export async function loadPowerLines(teamSize?: number): Promise<PowerLine[]> {
    const rated = await loadRatedLines(teamSize);
    return rated.map(({ line, res }) => ({ gameId: line.gameId, playerId: line.playerId, rating: res.rating, prior: resultFreeRating(res) }));
}

/**
 * Power for every player in a mode (undefined = every mode), cached per
 * request: the closed-form fit plus its ranges (POWER_DRAWS posterior draws),
 * a few tens of milliseconds, so it refills with the normal cache after an
 * upload. β / τ come from the last tune-up, when there was one.
 */
const getPowerUncached = cache(async (teamSize?: number): Promise<PowerResult> => {
    const [games, lines, stored] = await Promise.all([loadPowerGames(teamSize), loadPowerLines(teamSize), storedPowerParams()]);
    const t0 = performance.now();
    const res = computePower(games, lines, { params: stored ? { beta: stored.beta, tau: stored.tau } : undefined });
    if (process.env.NODE_ENV !== 'production') console.log(`power: fit + ranges ${(performance.now() - t0).toFixed(0)} ms (${games.length} games)`);
    return res;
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
