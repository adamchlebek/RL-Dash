import { prisma } from './prisma';
import { getRatingCalibration, recalibrateRatings } from './ratingCalibration';
import { RATING_MODEL_VERSION } from './rating';
import { getWeightState, maybeRetrainRatingWeights } from './ratingRetrain';
import { MIN_GAMES } from './ratingWeights';
import { refreshSteamAvatars, type AvatarRefreshResult } from './avatars';
import { analyzeReplay } from './parser/analyze';
import { guidOf, ingestAnalysis } from './ingest';
import { analysisKeyFor, deleteObject, getObject, putJsonGz, rawKeyFor, storageBackend } from './storage';

/** Admin operations behind the upload password: avatars, re-analysis, deletes, status. */

export function refreshAvatars(opts: { all?: boolean } = {}): Promise<AvatarRefreshResult> {
    return refreshSteamAvatars(opts);
}

/**
 * Best effort, call after a successful ingest: fetch Steam pictures for this
 * game's players that don't have one yet. Never throws.
 */
export async function afterIngest(gameId: string): Promise<void> {
    try {
        const lines = await prisma.gamePlayer.findMany({
            where: { gameId, player: { platform: 'steam', imageUrl: null } },
            select: { playerId: true }
        });
        if (lines.length > 0) await refreshSteamAvatars({ playerIds: lines.map((l) => l.playerId) });
    } catch (error) {
        console.warn(`afterIngest ${gameId}: avatar refresh failed`, error);
    }
    // Rate against the stored calibration; refits only when it's due (model change, group doubled).
    try {
        await recalibrateRatings();
    } catch (error) {
        console.warn(`afterIngest ${gameId}: rating recalibration failed`, error);
    }
    // Self-tuning weights: debounced (every ~5 new games), cheap, and only re-rates when the weights change.
    try {
        const r = await maybeRetrainRatingWeights();
        if (r.ran) console.log(`afterIngest ${gameId}: rating weights ${r.diagnostics.decision} (${r.diagnostics.reason}) · ${r.updated} ratings updated`);
    } catch (error) {
        console.warn(`afterIngest ${gameId}: rating weight retrain failed`, error);
    }
}

export type ReanalyzeOutcome = { id: string; name: string; status: 'replaced' | 'skipped' | 'failed'; message?: string };

/** Re-run the analyzer on one stored game's original replay and rewrite its stats in place. */
export async function reanalyzeGame(id: string): Promise<ReanalyzeOutcome> {
    const game = await prisma.game.findUnique({
        where: { id },
        select: { id: true, guid: true, fileName: true, rawKey: true, analysisKey: true }
    });
    if (!game) return { id, name: id, status: 'skipped', message: 'not found' };
    const name = game.fileName ?? game.guid;
    try {
        const bytes = game.rawKey ? await getObject(game.rawKey) : null;
        if (!bytes) return { id, name, status: 'skipped', message: 'original replay missing' };
        const { analysis, json } = await analyzeReplay(bytes);
        const guid = guidOf(analysis);
        const analysisKey = analysisKeyFor(guid, analysis.version);
        await putJsonGz(analysisKey, json);
        await ingestAnalysis({
            analysis,
            fileName: game.fileName,
            rawKey: game.rawKey ?? rawKeyFor(guid),
            analysisKey,
            rawSize: bytes.length,
            replace: true
        });
        if (game.analysisKey && game.analysisKey !== analysisKey) await deleteObject(game.analysisKey).catch(() => {});
        return { id, name, status: 'replaced' };
    } catch (error) {
        console.error(`reanalyze ${id}:`, error);
        return { id, name, status: 'failed', message: error instanceof Error ? error.message : 'failed' };
    }
}

/** Delete a game (stats and events cascade) and its stored objects. Players stay. */
export async function deleteGame(id: string): Promise<boolean> {
    const game = await prisma.game.findUnique({ where: { id }, select: { rawKey: true, analysisKey: true } });
    if (!game) return false;
    await prisma.game.delete({ where: { id } });
    const keys = [game.rawKey, game.analysisKey].filter((k): k is string => !!k);
    await Promise.all(keys.map((k) => deleteObject(k).catch((e) => console.warn(`delete ${k}:`, e))));
    return true;
}

export async function adminStatus() {
    const [games, players, events, withoutPicture, versions, recent, cal, weights] = await Promise.all([
        prisma.game.count(),
        prisma.player.count(),
        prisma.gameEvent.count(),
        prisma.player.count({ where: { platform: 'steam', imageUrl: null } }),
        prisma.game.groupBy({ by: ['parser', 'analysisVersion'], _count: { _all: true }, orderBy: { analysisVersion: 'desc' } }),
        prisma.game.findMany({
            orderBy: { playedAt: 'desc' },
            take: 200,
            select: {
                id: true,
                playedAt: true,
                teamSize: true,
                mapName: true,
                blueScore: true,
                orangeScore: true,
                players: { select: { name: true, team: true }, orderBy: [{ team: 'asc' }, { score: 'desc' }] }
            }
        }),
        getRatingCalibration(),
        getWeightState()
    ]);
    return {
        storage: storageBackend,
        steamApiKey: !!process.env.STEAM_API_KEY,
        counts: { games, players, events, withoutPicture },
        versions: versions.map((v) => ({ parser: v.parser, analysisVersion: v.analysisVersion, games: v._count._all })),
        games: recent,
        rating: { start: cal.start, scale: cal.scale, n: cal.n, model: cal.model ?? null, currentModel: RATING_MODEL_VERSION, fittedAt: cal.fittedAt ?? null },
        weights: {
            minGames: MIN_GAMES,
            inUse: cal.model === RATING_MODEL_VERSION ? (cal.weights ?? {}) : {},
            last: weights?.last ?? null,
            history: weights?.history ?? []
        }
    };
}

export type AdminStatus = Awaited<ReturnType<typeof adminStatus>>;
