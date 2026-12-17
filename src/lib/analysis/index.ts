/**
 * The analysis page's statistics, computed in one pass over the data.
 */
import { cache } from 'react';
import { createHash } from 'node:crypto';
import { playerRatings, RATING_MODEL_VERSION } from '@/lib/rating';
import { prisma } from '@/lib/prisma';
import { storedCalibration } from '@/lib/ratingCalibration';
import { ANALYSIS_VERSION } from '@/lib/version';
import { snapshot, SNAPSHOT } from '@/lib/snapshots';
import { loadDataset } from './data';
import { computeWins } from './wins';
import { chemistryDuos, computeDuos } from './duos';
import { getChemistry } from '../chemistryQueries';
import { getPower } from '../powerQueries';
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
    /** Average rating (playerRating), its standard error and early flag. */
    rating: number | null;
    ratingSe: number | null;
    ratingEarly: boolean;
    /** Feature key → average per-game value. */
    means: Record<string, number | null>;
}

/** Every player's average of every feature (per game, per 5 minutes or a share). */
function playerMeans(ds: Dataset): PlayerMeans[] {
    const acc = new Map<string, { wins: number; vals: Record<string, number[]> }>();
    for (const g of ds.games)
        for (const l of g.lines) {
            let a = acc.get(l.playerId);
            if (!a) acc.set(l.playerId, (a = { wins: 0, vals: {} }));
            if (l.won) a.wins++;
            for (const f of FEATURES) {
                const v = l.f[f.key];
                if (v != null) (a.vals[f.key] ??= []).push(v);
            }
        }
    // The site-wide average rating (playerRating), so the analysis shows the same number as everywhere else.
    const avg = playerRatings(ds.games.flatMap((g) => g.lines));
    return [...acc.entries()]
        .map(([id, a]) => {
            const p = ds.players.get(id)!;
            const pr = avg.get(id);
            return {
                playerId: id,
                name: p.name,
                games: p.games,
                wins: a.wins,
                rating: pr?.avg ?? null,
                ratingSe: pr?.se ?? null,
                ratingEarly: pr?.early ?? false,
                means: Object.fromEntries(FEATURES.map((f) => [f.key, a.vals[f.key]?.length ? mean(a.vals[f.key]) : null]))
            };
        })
        .sort((x, y) => y.games - x.games);
}

export async function computeAnalysis() {
    const [ds, chem, power] = await Promise.all([loadDataset(), getChemistry(), getPower()]);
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
        /** Power (power.ts), every mode. */
        power,
        form: computeForm(ds),
        archetypes: computeArchetypes(ds),
        nights: computeNights(ds),
        scoring: computeScoring(ds)
    };
}

export type Analysis = Awaited<ReturnType<typeof computeAnalysis>>;

/**
 * The analysis, from its stored snapshot (rebuilt when the data fingerprint
 * moves; the last one is served meanwhile). Per request (React cache), so the
 * page and its notes share one copy.
 */
export const getAnalysis = cache((): Promise<Analysis> => snapshot(SNAPSHOT.analysis, computeAnalysis));

/**
 * Changes whenever the data behind the pages does: a game added, removed or
 * re-analysed, the rating calibration refitted or new weights adopted, or the
 * rating model / parser version bumped. AI notes and derived snapshots are
 * stored with it and rebuilt when it moves. Computed once per request.
 */
export const dataFingerprint = cache(async (): Promise<string> => {
    const [agg, last, cal] = await Promise.all([
        prisma.game.aggregate({ _count: { _all: true }, _max: { processedAt: true } }),
        prisma.game.findFirst({ orderBy: { playedAt: 'desc' }, select: { id: true } }),
        storedCalibration().catch(() => null)
    ]);
    const weights = cal?.weights ? createHash('sha1').update(JSON.stringify(cal.weights)).digest('hex').slice(0, 8) : 'w0';
    return [
        agg._count._all,
        last?.id.slice(0, 8) ?? 'none',
        agg._max.processedAt?.getTime() ?? 0,
        cal?.fittedAt ? Date.parse(cal.fittedAt) : 0,
        weights,
        `r${RATING_MODEL_VERSION}`,
        `a${ANALYSIS_VERSION}`
    ].join(':');
});
