/**
 * Keeps the 10-point rating calibrated to the whole group. The calibration
 * (base + scale) lives in app_settings; every stored GamePlayer.rating is
 * recomputed when it moves enough to matter, so adding players or games keeps
 * an ordinary game around 7.0.
 */
import { cache } from 'react';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { DEFAULT_CALIBRATION, fitCalibration, performanceRating, rawPoints, type RatingCalibration } from './rating';

const KEY = 'rating_calibration';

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
    game: { select: { duration: true } }
} satisfies Prisma.GamePlayerSelect;

/** The current calibration (cached per request). */
export const getRatingCalibration = cache(async (): Promise<RatingCalibration> => {
    try {
        const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
        const v = row?.value as Partial<RatingCalibration> | undefined;
        if (v && typeof v.start === 'number' && typeof v.scale === 'number') return { start: v.start, scale: v.scale, n: v.n ?? 0 };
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
    const fresh = fitCalibration(lines.map((l) => rawPoints(l, l.game.duration)));
    const current = await prisma.appSetting.findUnique({ where: { key: KEY } }).then((r) => r?.value as RatingCalibration | undefined);
    const moved = !current || Math.abs(current.start - fresh.start) >= 0.02 || Math.abs(current.scale - fresh.scale) >= 0.01;

    await prisma.appSetting.upsert({
        where: { key: KEY },
        create: { key: KEY, value: fresh as unknown as Prisma.InputJsonValue },
        update: { value: fresh as unknown as Prisma.InputJsonValue }
    });
    if (!moved && !force) return { calibration: fresh, updated: 0 };

    const changes = lines
        .map((l) => ({ id: l.id, rating: performanceRating(l, l.game.duration, fresh), old: l.rating }))
        .filter((c) => c.rating !== c.old);
    for (let i = 0; i < changes.length; i += 200) {
        await prisma.$transaction(changes.slice(i, i + 200).map((c) => prisma.gamePlayer.update({ where: { id: c.id }, data: { rating: c.rating } })));
    }
    return { calibration: fresh, updated: changes.length };
}
