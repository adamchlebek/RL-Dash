/**
 * The analysis page's statistics, computed in one pass over the data.
 */
import { cache } from 'react';
import { prisma } from '@/lib/prisma';
import { loadDataset } from './data';
import { computeWins } from './wins';
import { chemistryDuos, computeDuos } from './duos';
import { getChemistry } from '../chemistryQueries';
import { computeForm } from './form';
import { computeArchetypes } from './archetypes';
import { computeNights } from './nights';
import { computeScoring } from './scoring';
import { mean, sampleLabel } from './stats';
import { FEATURES } from './features';
import type { Dataset } from './data';

export interface PlayerMeans {
    playerId: string;
    name: string;
    games: number;
    wins: number;
    rating: number | null;
    /** Feature key → average per-game value. */
    means: Record<string, number | null>;
}

/** Every player's average of every feature (per game, per 5 minutes or a share). */
function playerMeans(ds: Dataset): PlayerMeans[] {
    const acc = new Map<string, { wins: number; ratings: number[]; vals: Record<string, number[]> }>();
    for (const g of ds.games)
        for (const l of g.lines) {
            let a = acc.get(l.playerId);
            if (!a) acc.set(l.playerId, (a = { wins: 0, ratings: [], vals: {} }));
            if (l.won) a.wins++;
            if (l.rating != null) a.ratings.push(l.rating);
            for (const f of FEATURES) {
                const v = l.f[f.key];
                if (v != null) (a.vals[f.key] ??= []).push(v);
            }
        }
    return [...acc.entries()]
        .map(([id, a]) => {
            const p = ds.players.get(id)!;
            return {
                playerId: id,
                name: p.name,
                games: p.games,
                wins: a.wins,
                rating: a.ratings.length ? mean(a.ratings) : null,
                means: Object.fromEntries(FEATURES.map((f) => [f.key, a.vals[f.key]?.length ? mean(a.vals[f.key]) : null]))
            };
        })
        .sort((x, y) => y.games - x.games);
}

export async function computeAnalysis() {
    const [ds, chem] = await Promise.all([loadDataset(), getChemistry()]);
    const players = [...ds.players.values()].sort((a, b) => b.games - a.games);
    return {
        totals: {
            games: ds.games.length,
            players: players.length,
            nights: new Set(ds.games.map((g) => g.nightId)).size,
            first: ds.games[0]?.playedAt ?? null,
            last: ds.games.at(-1)?.playedAt ?? null,
            sample: sampleLabel(ds.games.length)
        },
        players,
        means: playerMeans(ds),
        wins: computeWins(ds),
        duos: { ...computeDuos(ds), duos: chemistryDuos(chem) },
        chemistry: chem,
        form: computeForm(ds),
        archetypes: computeArchetypes(ds),
        nights: computeNights(ds),
        scoring: computeScoring(ds)
    };
}

export type Analysis = Awaited<ReturnType<typeof computeAnalysis>>;

/** Per request (React cache), so the page and its notes share one computation. */
export const getAnalysis = cache(computeAnalysis);

/**
 * Changes whenever the data behind the analysis does: a game added, removed or
 * re-analysed. AI notes are stored with it and regenerated when it moves.
 */
export async function dataFingerprint(): Promise<string> {
    const agg = await prisma.game.aggregate({ _count: { _all: true }, _max: { processedAt: true, playedAt: true } });
    const last = await prisma.game.findFirst({ orderBy: { playedAt: 'desc' }, select: { id: true } });
    return [agg._count._all, last?.id.slice(0, 8) ?? 'none', agg._max.processedAt?.getTime() ?? 0].join(':');
}
