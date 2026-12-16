/**
 * Keeps the 10-point rating calibrated to the whole group. The calibration
 * (base + scale, fitted separately for play-by-play (v2) and legacy (v1) lines)
 * lives in app_settings; every stored GamePlayer.rating is recomputed when it
 * moves enough to matter, so adding players or games keeps an ordinary game
 * around 7.0.
 */
import { cache } from 'react';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { DEFAULT_CALIBRATION, fitCalibration, isV2, performanceRating, rawPoints, type RatingCalibration } from './rating';

const KEY = 'rating_calibration_v2';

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

/** The current calibration (cached per request). */
export const getRatingCalibration = cache(async (): Promise<RatingCalibration> => {
    try {
        const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
        const v = row?.value as Partial<RatingCalibration> | undefined;
        if (valid(v)) return { start: v.start, scale: v.scale, n: v.n ?? 0, legacy: v.legacy ?? DEFAULT_CALIBRATION.legacy, bySize: v.bySize };
    } catch {
        // Table missing (older DB): fall back.
    }
    return DEFAULT_CALIBRATION;
});

/**
 * Refit on every game and, if the calibration moved (or `force`), rewrite every
 * stored rating. Cheap when nothing changed; called after each ingest.
 */
export async function recalibrateRatings({ force = false } = {}): Promise<{ calibration: RatingCalibration; updated: number }> {
    const lines = await prisma.gamePlayer.findMany({ select: RATING_SELECT });
    const v2 = lines.filter(isV2);
    const v1 = lines.filter((l) => !isV2(l));
    const main = fitCalibration(v2.map((l) => rawPoints(l, l.game.duration)));
    const legacy = fitCalibration(
        v1.map((l) => rawPoints(l, l.game.duration)),
        { ...DEFAULT_CALIBRATION, ...DEFAULT_CALIBRATION.legacy }
    );
    const bySize: NonNullable<RatingCalibration['bySize']> = {};
    for (const size of new Set(v2.map((l) => l.game.teamSize))) {
        const own = v2.filter((l) => l.game.teamSize === size);
        // Only once a mode has enough games of its own; until then it shares the overall fit.
        if (own.length >= 40 && own.length < v2.length) bySize[String(size)] = fitCalibration(own.map((l) => rawPoints(l, l.game.duration)));
    }
    const fresh: RatingCalibration = { ...main, legacy, ...(Object.keys(bySize).length ? { bySize } : {}) };
    const current = await prisma.appSetting.findUnique({ where: { key: KEY } }).then((r) => r?.value as RatingCalibration | undefined);
    const moved = (a: { start: number; scale: number } | undefined, b: { start: number; scale: number }) =>
        !a || Math.abs(a.start - b.start) >= 0.02 || Math.abs(a.scale - b.scale) >= 0.01;
    const changed =
        !valid(current) ||
        moved(current, fresh) ||
        moved(current.legacy, legacy) ||
        Object.entries(bySize).some(([k, v]) => moved(current.bySize?.[k], v)) ||
        Object.keys(current.bySize ?? {}).some((k) => !bySize[k]);

    await prisma.appSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value: fresh as unknown as Prisma.InputJsonValue },
        update: { value: fresh as unknown as Prisma.InputJsonValue }
    });
    if (!changed && !force) return { calibration: fresh, updated: 0 };

    const changes = lines
        .map((l) => ({ id: l.id, rating: performanceRating(l, l.game.duration, fresh), old: l.rating }))
        .filter((c) => c.rating !== c.old);
    for (let i = 0; i < changes.length; i += 200) {
        await prisma.$transaction(changes.slice(i, i + 200).map((c) => prisma.gamePlayer.update({ where: { id: c.id }, data: { rating: c.rating } })));
    }
    return { calibration: fresh, updated: changes.length };
}
