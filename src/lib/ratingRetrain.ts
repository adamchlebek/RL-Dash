/**
 * Retrains the rating's per-line weights on the group's games (the maths is in
 * ratingWeights.ts) and keeps the result in app_settings:
 *
 *  - `rating_weights_v1`: the last run's diagnostics (games, decision and why,
 *    held-out error of the weights in use / the defaults / the refit, the
 *    candidate and the multipliers in use, model version, time) plus a short
 *    history of decisions.
 *  - the weights actually applied live in the calibration
 *    (`rating_calibration_v2`.weights), so every page that rates a game picks
 *    them up with the calibration it already loads.
 *
 * When: by hand, with the rating tune-up (ratingTuneup.ts: the "Tune up
 * ratings" button on /upload or `scripts/rating-tuneup.ts`, every few weeks),
 * or settings → "Retrain now" / `scripts/ingest.ts --retrain`; those force a
 * run. Uploads no longer retrain. The unforced path is debounced: only once
 * RETRAIN_EVERY more rated games (or 10% more, whichever is smaller) exist
 * than at the last run. Two uploads landing together: a short-lived lock row makes the
 * second one skip, and the run is deterministic on the same data anyway.
 * Stored ratings are rewritten only when an adopted fit actually changes the
 * weights.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { RATING_MODEL_VERSION, scaledParts } from './rating';
import { RATING_SELECT, recalibrateRatingsLocked, storedCalibration } from './ratingCalibration';
import { RATING_LOCK, releaseLock, takeLock, waitForLock } from './locks';
import { retrain, weightsDiffer, type Multipliers, type RetrainDiagnostics, type WeightGame } from './ratingWeights';

const KEY = 'rating_weights_v1';
/** Debounce: retrain after this many new rated games (or 10% growth, if smaller). */
const RETRAIN_EVERY = 5;
const HISTORY = 20;

export interface WeightState {
    /** Rated games at the last run (for the debounce). */
    games: number;
    last: RetrainDiagnostics | null;
    history: { ranAt: string; games: number; decision: RetrainDiagnostics['decision']; reason: string }[];
}

export async function getWeightState(): Promise<WeightState | null> {
    try {
        const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
        const v = row?.value as Partial<WeightState> | undefined;
        return v && typeof v.games === 'number' ? { games: v.games, last: v.last ?? null, history: v.history ?? [] } : null;
    } catch {
        return null;
    }
}

/** Every play-by-play game as the fitter wants it: per-line team differences and goal difference. */
export async function loadWeightGames(): Promise<WeightGame[]> {
    const lines = await prisma.gamePlayer.findMany({
        select: { ...RATING_SELECT, gameId: true, team: true, game: { select: { duration: true, teamSize: true, playedAt: true, blueScore: true, orangeScore: true } } }
    });
    const games = new Map<string, WeightGame & { ok: boolean }>();
    for (const l of lines) {
        let g = games.get(l.gameId);
        if (!g) games.set(l.gameId, (g = { id: l.gameId, playedAt: l.game.playedAt.getTime(), gd: l.game.blueScore - l.game.orangeScore, x: {}, ok: true }));
        const parts = scaledParts(l, l.game.duration);
        // A game counts only if every line in it was rated play by play.
        if (!parts) {
            g.ok = false;
            continue;
        }
        // v7: a player confirmed away from the controls (the zero-point "afk" line) makes the game a
        // poor guide to what wins, so it's left out of the fit (the per-line totals can't be split by interval).
        if ('afk' in parts) {
            g.ok = false;
            continue;
        }
        const sign = l.team === 0 ? 1 : -1;
        for (const [k, v] of Object.entries(parts)) g.x[k] = (g.x[k] ?? 0) + sign * v;
    }
    return [...games.values()].filter((g) => g.ok).map((g) => ({ id: g.id, playedAt: g.playedAt, gd: g.gd, x: g.x }));
}

/** Whether enough new games have arrived since the last run. */
export function retrainDue(state: WeightState | null, games: number, model = RATING_MODEL_VERSION): boolean {
    if (!state || !state.last) return games > 0;
    if (state.last.model !== model) return true;
    const grown = games - state.games;
    return grown >= Math.min(RETRAIN_EVERY, Math.max(1, Math.ceil(state.games * 0.1)));
}

export type RetrainOutcome = { ran: false; why: string } | { ran: true; diagnostics: RetrainDiagnostics; updated: number };

/**
 * Retrain if due (or `force`), persist the diagnostics, and when the adopted
 * weights changed, refit the calibration with them and rewrite stored ratings.
 */
export async function maybeRetrainRatingWeights({ force = false } = {}): Promise<RetrainOutcome> {
    const state = await getWeightState();
    const count = await prisma.game.count();
    if (!force && !retrainDue(state, count)) return { ran: false, why: 'not due' };
    // A forced run (after a re-parse, or asked for) waits for a refit in progress; a debounced one just skips.
    if (!(force ? await waitForLock(RATING_LOCK) : await takeLock(RATING_LOCK))) return { ran: false, why: 'another retrain is running' };
    try {
        const games = await loadWeightGames();
        const cal = (await storedCalibration()) ?? { model: undefined, weights: undefined };
        // Weights in use only count if they were fitted on this rating model.
        const current: Multipliers = cal.model === RATING_MODEL_VERSION ? (cal.weights ?? {}) : {};
        const diagnostics = retrain(games, current, { model: RATING_MODEL_VERSION });
        const next: WeightState = {
            games: count,
            last: diagnostics,
            history: [{ ranAt: diagnostics.ranAt, games: diagnostics.games, decision: diagnostics.decision, reason: diagnostics.reason }, ...(state?.history ?? [])].slice(0, HISTORY)
        };
        await prisma.appSetting.upsert({
            where: { key: KEY },
            create: { key: KEY, value: next as unknown as Prisma.InputJsonValue },
            update: { value: next as unknown as Prisma.InputJsonValue }
        });
        let updated = 0;
        if (weightsDiffer(diagnostics.multipliers, cal.weights)) {
            const empty = Object.keys(diagnostics.multipliers).length === 0;
            updated = (await recalibrateRatingsLocked({ weights: empty ? null : (diagnostics.multipliers as Record<string, number>) })).updated;
        }
        return { ran: true, diagnostics, updated };
    } finally {
        await releaseLock(RATING_LOCK);
    }
}
