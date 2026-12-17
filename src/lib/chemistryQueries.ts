/**
 * Loads what chemistry.ts needs: every team in every game (players, score,
 * xG) and the `teamplay` rows written at ingest (rating/ingestPlays.ts).
 */
import { cache } from 'react';
import { prisma } from './prisma';
import { computeChemistry, type ChemTeamGame, type ChemWho, type ChemistryResult } from './chemistry';
import type { TeamPlayRow } from './rating/ingestPlays';
import type { TeamPillars } from './rating/pillars';
import { cached } from './cache';

const xgOf = (stats: unknown): number | null => {
    const v = (stats as { xg?: unknown } | null)?.xg;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** Swap GamePlayer ids for player ids in a stored pillar row. */
function pillarsToPlayers(pl: TeamPillars, mapId: (id: string) => string | null): TeamPillars {
    return {
        ...pl,
        roles: Object.fromEntries(Object.entries(pl.roles).flatMap(([k, r]) => (mapId(k) ? [[mapId(k)!, r]] : []))),
        clips: pl.clips.map((c) => ({ ...c, keys: c.keys.map(mapId).filter((k): k is string => !!k) }))
    };
}

export async function loadChemistryGames(): Promise<{ games: ChemTeamGame[]; who: Map<string, ChemWho> }> {
    const [games, rows] = await Promise.all([
        prisma.game.findMany({
            select: {
                id: true,
                playedAt: true,
                teamSize: true,
                winner: true,
                blueScore: true,
                orangeScore: true,
                blueStats: true,
                orangeStats: true,
                players: { select: { id: true, playerId: true, team: true, player: { select: { name: true, imageUrl: true } } } }
            }
        }),
        prisma.gameEvent.findMany({ where: { type: 'teamplay' }, select: { gameId: true, team: true, data: true } })
    ]);
    const tp = new Map(rows.map((r) => [`${r.gameId}:${r.team}`, r.data as unknown as TeamPlayRow]));
    const who = new Map<string, ChemWho>();
    const out: ChemTeamGame[] = [];
    for (const g of games) {
        const gpToPlayer = new Map(g.players.map((p) => [p.id, p.playerId]));
        for (const p of g.players) if (!who.has(p.playerId)) who.set(p.playerId, { playerId: p.playerId, name: p.player.name, img: p.player.imageUrl });
        const score = [g.blueScore, g.orangeScore];
        const xg = [xgOf(g.blueStats), xgOf(g.orangeStats)];
        for (const team of [0, 1] as const) {
            const us = g.players.filter((p) => p.team === team).map((p) => p.playerId);
            const them = g.players.filter((p) => p.team !== team).map((p) => p.playerId);
            if (us.length < 2 || !them.length) continue;
            const row = tp.get(`${g.id}:${team}`);
            const ok = row && Array.isArray(row.pairs);
            const mapId = (id: string) => gpToPlayer.get(id) ?? null;
            out.push({
                gameId: g.id,
                playedAt: g.playedAt.getTime(),
                mode: g.teamSize,
                team,
                won: g.winner === team,
                us,
                them,
                gf: score[team],
                ga: score[1 - team],
                xgf: xg[team],
                xga: xg[1 - team],
                seconds: ok ? row.seconds : 0,
                pairs: ok
                    ? row.pairs
                          .map((p) => ({ ...p, a: mapId(p.a)!, b: mapId(p.b)! }))
                          .filter((p) => p.a && p.b)
                    : null,
                trio: ok ? row.trio : null,
                clips: ok ? row.clips.map((c) => ({ ...c, keys: c.keys.map((k) => mapId(k)).filter((k): k is string => !!k) })) : [],
                pillars: ok && row.pillars ? pillarsToPlayers(row.pillars, mapId) : null
            });
        }
    }
    return { games: out, who };
}

/** Chemistry for every duo and trio (cached per request). */
const getChemistryUncached = cache(async (): Promise<ChemistryResult> => {
    const { games, who } = await loadChemistryGames();
    return computeChemistry(games, who);
});

/** Cached until the data changes (src/lib/cache.ts); React cache() dedupes within a request. */
export const getChemistry = cache(cached('getChemistry', getChemistryUncached));
