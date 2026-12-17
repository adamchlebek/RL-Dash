/**
 * Keeps the 10-point rating calibrated to the group. The calibration (base +
 * scale, fitted separately for play-by-play (v2) and legacy (v1) lines, and
 * per team size once a mode has enough games) lives in app_settings.
 *
 * It is deliberately stable: a game's rating shouldn't change because someone
 * else uploaded a replay. It is refitted, and every stored rating rewritten,
 * only when
 *  - the rating model changed (RATING_MODEL_VERSION differs from the fit's),
 *  - the group has grown a lot since the last fit (twice the rated lines and
 *    at least REFIT_MIN_LINES), or, while still on the defaults, once there
 *    are enough lines to fit at all,
 *  - or someone asks (settings → "Refit rating calibration", or
 *    `scripts/ingest.ts --refit`; a full re-analysis also refits).
 * Otherwise new games are simply rated with the stored calibration.
 *
 * It also carries the learned per-line weights in use (ratingRetrain.ts sets
 * them when a retrain is adopted, then refits through here). A refit keeps
 * them while the rating model is unchanged and drops them when it changes.
 */
import { cache } from 'react';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { RATING_LOCK, withLock } from './locks';
import {
    DEFAULT_CALIBRATION,
    RATING_MODEL_VERSION,
    fitCalibration,
    isV2,
    performanceRating,
    rawPoints,
    type RatingCalibration
} from './rating';

const KEY = 'rating_calibration_v2';
/** Lines needed before growth alone triggers a refit. */
const REFIT_MIN_LINES = 200;
/** Growth factor (rated lines now / at the last fit) that triggers a refit. */
const REFIT_GROWTH = 2;
/** Lines fitCalibration needs before it moves off the defaults. */
const FIT_MIN_LINES = 40;

const RATING_SELECT = {
    id: true,
    rating: true,
    won: true,
    goals: true,
    assists: true,
    saves: true,
    shots: true,
    xg: true,
    passes: true,
    fiftyWins: true,
    fiftyLosses: true,
    demos: true,
    demosTaken: true,
    winningGoals: true,
    equalizers: true,
    concededLastBack: true,
    caughtAhead: true,
    concededLowBoost: true,
    whiffs: true,
    ratingParts: true,
    game: { select: { duration: true, teamSize: true } }
} satisfies Prisma.GamePlayerSelect;

const valid = (v: Partial<RatingCalibration> | undefined): v is RatingCalibration => !!v && typeof v.start === 'number' && typeof v.scale === 'number';

export async function storedCalibration(): Promise<RatingCalibration | null> {
    const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
    const v = row?.value as Partial<RatingCalibration> | undefined;
    return valid(v) ? { ...v, n: v.n ?? 0, legacy: v.legacy ?? DEFAULT_CALIBRATION.legacy } : null;
}

/** The current calibration (cached per request). */
export { RATING_SELECT };

export const getRatingCalibration = cache(async (): Promise<RatingCalibration> => {
    try {
        return (await storedCalibration()) ?? DEFAULT_CALIBRATION;
    } catch {
        // Table missing (older DB): fall back.
        return DEFAULT_CALIBRATION;
    }
});

export type RefitReason = 'forced' | 'first fit' | 'model changed' | 'group grew' | 'enough games';

/** Why the stored calibration should be refitted now, or null to keep it. */
export function refitReason(current: RatingCalibration | null, lines: number): RefitReason | null {
    if (!current) return lines > 0 ? 'first fit' : null;
    if (current.model !== RATING_MODEL_VERSION) return 'model changed';
    const fittedOn = current.lines ?? current.n;
    // Still on the defaults (too few games last time) and there are enough now.
    if (current.n < FIT_MIN_LINES && lines >= FIT_MIN_LINES) return 'enough games';
    if (lines >= REFIT_MIN_LINES && lines >= REFIT_GROWTH * Math.max(1, fittedOn)) return 'group grew';
    return null;
}

export interface RecalibrateOptions {
    refit?: boolean;
    /** New learned weights to apply (null = back to the hand-set weights); omitted = keep the stored ones for this model. */
    weights?: Record<string, number> | null;
}
export interface RecalibrateResult {
    calibration: RatingCalibration;
    updated: number;
    refitted: RefitReason | null;
}

/**
 * Refit the calibration if it's due (see the file comment) or `refit` is set,
 * and rewrite every stored rating when it moved. Cheap otherwise (one count),
 * so it's safe to call after each ingest. A refit holds RATING_LOCK (shared
 * with the weight retrain) so two rewrites never interleave; throws
 * LockBusyError if it can't get it within ~20 s.
 */
export async function recalibrateRatings(opts: RecalibrateOptions = {}): Promise<RecalibrateResult> {
    const current = await storedCalibration();
    const forced = opts.refit || opts.weights !== undefined;
    if (!forced && !refitReason(current, await prisma.gamePlayer.count())) return { calibration: current ?? DEFAULT_CALIBRATION, updated: 0, refitted: null };
    return withLock(RATING_LOCK, () => recalibrateRatingsLocked(opts));
}

/** recalibrateRatings for a caller that already holds RATING_LOCK (the weight retrain). */
export async function recalibrateRatingsLocked({ refit = false, weights }: RecalibrateOptions = {}): Promise<RecalibrateResult> {
    const current = await storedCalibration();
    const reason: RefitReason | null = refit || weights !== undefined ? 'forced' : refitReason(current, await prisma.gamePlayer.count());
    if (!reason) return { calibration: current ?? DEFAULT_CALIBRATION, updated: 0, refitted: null };
    const w =
        weights !== undefined
            ? (weights ?? undefined)
            : current?.model === RATING_MODEL_VERSION && current.weights && Object.keys(current.weights).length
              ? current.weights
              : undefined;

    const lines = await prisma.gamePlayer.findMany({ select: RATING_SELECT });
    const v2 = lines.filter(isV2);
    const v1 = lines.filter((l) => !isV2(l));
    const main = fitCalibration(
        v2.map((l) => rawPoints(l, l.game.duration, w)),
        DEFAULT_CALIBRATION,
        FIT_MIN_LINES
    );
    const legacy = fitCalibration(
        v1.map((l) => rawPoints(l, l.game.duration)),
        { ...DEFAULT_CALIBRATION, ...DEFAULT_CALIBRATION.legacy },
        FIT_MIN_LINES
    );
    const bySize: NonNullable<RatingCalibration['bySize']> = {};
    for (const size of new Set(v2.map((l) => l.game.teamSize))) {
        const own = v2.filter((l) => l.game.teamSize === size);
        // Only once a mode has enough games of its own; until then it shares the overall fit.
        if (own.length >= FIT_MIN_LINES && own.length < v2.length) bySize[String(size)] = fitCalibration(own.map((l) => rawPoints(l, l.game.duration, w)));
    }
    const fresh: RatingCalibration = {
        ...main,
        legacy,
        ...(Object.keys(bySize).length ? { bySize } : {}),
        ...(w && Object.keys(w).length ? { weights: w } : {}),
        model: RATING_MODEL_VERSION,
        lines: lines.length,
        fittedAt: new Date().toISOString()
    };
    await prisma.appSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value: fresh as unknown as Prisma.InputJsonValue },
        update: { value: fresh as unknown as Prisma.InputJsonValue }
    });

    const changes = lines
        .map((l) => ({ id: l.id, rating: performanceRating(l, l.game.duration, fresh), old: l.rating }))
        .filter((c) => c.rating !== c.old);
    for (let i = 0; i < changes.length; i += 200) {
        await prisma.$transaction(changes.slice(i, i + 200).map((c) => prisma.gamePlayer.update({ where: { id: c.id }, data: { rating: c.rating } })));
    }
    return { calibration: fresh, updated: changes.length, refitted: reason };
}
