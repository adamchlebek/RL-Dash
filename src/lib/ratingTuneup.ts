/**
 * The rating tune-up: the heavier rating upkeep, run by hand every few weeks
 * ("Tune up ratings" on /upload behind the upload password, or
 * `npx tsx scripts/rating-tuneup.ts`), never on an upload or a page visit.
 * In order:
 *
 *   1. Calibration: refit if it's due (recalibrateRatings: model changed, or
 *      the group has grown a lot since the last fit); rewrites stored ratings
 *      only when it moved.
 *   2. Learned weights: retrain (maybeRetrainRatingWeights, forced); adopted
 *      only if they predict held-out games better.
 *   3. Power's knobs: with POWER_FIT_MIN_GAMES+ games, fit β and τ by marginal
 *      likelihood and store them (powerQueries reads them); otherwise defaults.
 *   4. The health check (ratingHealth.ts) on the result.
 *
 * Then it stores what happened (TUNEUP_KEY in app_settings: run date, game
 * count, each step's outcome, the health metrics) and drops the page cache
 * once, so every page picks up the new ratings and /stats/rating shows the
 * new check.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { invalidateData } from './cache';
import { recalibrateRatings } from './ratingCalibration';
import { maybeRetrainRatingWeights } from './ratingRetrain';
import { releaseLock, takeLock } from './locks';
import { loadRatedLines } from './insights';
import { loadPowerGames, POWER_PARAMS_KEY, resultFreeRating, storedPowerParams, type StoredPowerParams } from './powerQueries';
import { fitPower, POWER_DEFAULTS, POWER_FIT_MIN_GAMES, powerLogLik, powerMinGames, powerPriors, type PowerGame, type PowerLine, type PowerParams } from './power';
import { computeRatingHealth, PROCESS_DROP, type HealthLine, type RatingHealth } from './ratingHealth';

export const TUNEUP_KEY = 'rating_tuneup_v1';
const LOCK = 'rating_tuneup_lock';

export interface TuneupResult {
    ranAt: string;
    games: number;
    ms: number;
    calibration: { refitted: string | null; updated: number; n: number };
    weights: { ran: boolean; decision: string | null; reason: string | null; updated: number };
    power: PowerParams & { fitted: boolean; note: string };
    health: RatingHealth;
}

/** The last tune-up's stored result (null before the first run). */
export async function getLastTuneup(): Promise<TuneupResult | null> {
    try {
        const row = await prisma.appSetting.findUnique({ where: { key: TUNEUP_KEY } });
        const v = row?.value as TuneupResult | undefined;
        return v && typeof v.ranAt === 'string' && v.health ? v : null;
    } catch {
        return null;
    }
}

/** β (0–0.8) and τ (0.1–1.0) on a grid, by marginal likelihood of every game's margins. */
export function fitPowerParams(games: PowerGame[], lines: PowerLine[], base: PowerParams = POWER_DEFAULTS): { beta: number; tau: number; logLik: number } {
    const counts = new Map<string, number>();
    for (const l of lines) counts.set(l.playerId, (counts.get(l.playerId) ?? 0) + 1);
    const mg = powerMinGames([...counts.values()]);
    const priors = powerPriors(lines, (n) => n >= mg);
    // σ as the model would estimate it at the defaults.
    const sig = fitPower(games, priors, base).params;
    let best = { beta: base.beta, tau: base.tau, logLik: -Infinity };
    for (let b = 0; b <= 0.8001; b += 0.05)
        for (let t = 0.1; t <= 1.0001; t += 0.05) {
            const ll = powerLogLik(games, priors, { ...sig, beta: b, tau: t });
            if (ll > best.logLik) best = { beta: Math.round(b * 100) / 100, tau: Math.round(t * 100) / 100, logLik: ll };
        }
    return best;
}

/** Everything the health check needs, with the live calibration. */
async function loadHealthInputs(): Promise<{ games: PowerGame[]; lines: HealthLine[] }> {
    const [games, rated] = await Promise.all([loadPowerGames(), loadRatedLines()]);
    const lines: HealthLine[] = rated.map(({ line, res }) => ({
        gameId: line.gameId,
        playerId: line.playerId,
        team: line.team,
        won: line.won,
        mvp: line.mvp,
        rating: res.rating,
        prior: resultFreeRating(res),
        process: resultFreeRating(res, PROCESS_DROP),
        parts: Object.fromEntries([...res.plus, ...res.minus].map((x) => [x.key, x.points]))
    }));
    return { games, lines };
}

export class TuneupBusyError extends Error {
    constructor() {
        super('A tune-up is already running');
    }
}

/** Run the whole tune-up (see the file comment). `save: false` computes and returns without writing anything. */
export async function runTuneup({ save = true }: { save?: boolean } = {}): Promise<TuneupResult> {
    if (save && !(await takeLock(LOCK, 5 * 60_000))) throw new TuneupBusyError();
    const t0 = Date.now();
    try {
        // 1–2. Calibration and weights (each writes only when it changes something).
        const cal = save ? await recalibrateRatings() : null;
        const w = save ? await maybeRetrainRatingWeights({ force: true }) : null;

        // 3. Power's β / τ.
        const { games, lines } = await loadHealthInputs();
        const stored = await storedPowerParams();
        let params: PowerParams = { ...POWER_DEFAULTS, ...(stored ? { beta: stored.beta, tau: stored.tau } : {}) };
        let fitted = !!stored;
        let note = stored ? `kept β ${stored.beta}, τ ${stored.tau} from ${stored.games} games` : `defaults until ${POWER_FIT_MIN_GAMES} games`;
        if (games.length >= POWER_FIT_MIN_GAMES) {
            const f = fitPowerParams(games, lines);
            params = { ...params, beta: f.beta, tau: f.tau };
            fitted = true;
            note = `fitted on ${games.length} games`;
            if (save) {
                const value: StoredPowerParams = { beta: f.beta, tau: f.tau, games: games.length, fittedAt: new Date().toISOString() };
                await prisma.appSetting.upsert({
                    where: { key: POWER_PARAMS_KEY },
                    create: { key: POWER_PARAMS_KEY, value: value as unknown as Prisma.InputJsonValue },
                    update: { value: value as unknown as Prisma.InputJsonValue }
                });
            }
        }
        // σ as the live model will use it.
        const counts = new Map<string, number>();
        for (const l of lines) counts.set(l.playerId, (counts.get(l.playerId) ?? 0) + 1);
        const mg = powerMinGames([...counts.values()]);
        params = fitPower(games, powerPriors(lines, (n) => n >= mg), params).params;

        // 4. Health.
        const health = computeRatingHealth(games, lines, params);
        const result: TuneupResult = {
            ranAt: new Date().toISOString(),
            games: games.length,
            ms: Date.now() - t0,
            calibration: { refitted: cal?.refitted ?? null, updated: cal?.updated ?? 0, n: cal?.calibration.n ?? 0 },
            weights: w
                ? w.ran
                    ? { ran: true, decision: w.diagnostics.decision, reason: w.diagnostics.reason, updated: w.updated }
                    : { ran: false, decision: null, reason: w.why, updated: 0 }
                : { ran: false, decision: null, reason: 'dry run', updated: 0 },
            power: { ...params, fitted, note },
            health
        };
        if (save) {
            await prisma.appSetting.upsert({
                where: { key: TUNEUP_KEY },
                create: { key: TUNEUP_KEY, value: result as unknown as Prisma.InputJsonValue },
                update: { value: result as unknown as Prisma.InputJsonValue }
            });
            invalidateData('rating tune-up');
        }
        return result;
    } finally {
        if (save) await releaseLock(LOCK);
    }
}
