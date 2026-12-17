/**
 * Rating breakdowns on demand, for every place a rating pill shows outside the
 * game page (games list, records, form pills, player page, sessions, stat
 * pages, leaderboards). Lists don't embed a breakdown per pill (that would add
 * ~100 KB to a 50-game page); the pill fetches its own from
 * /api/ratings/{game,player} the first time it's hovered or tapped. Same
 * scoring as the game page: rateGame on the stored categories with the live
 * calibration, minus the per-moment list (that stays on the game page).
 */
import { prisma } from './prisma';
import { RATING_EVENT, rateGame, type RatingLine, type RatingResult } from './rating';
import { getRatingCalibration, RATING_SELECT } from './ratingCalibration';

/** The fields rateGame reads, plus the stored rating (shared with the calibration refit). */
export const RATE_SELECT = RATING_SELECT;

/** One player's rating in one game, as a pill's popover shows it. */
export interface GameRatingInfo {
    /** The stored rating (what every pill shows). */
    rating: number | null;
    /** rateGame with today's calibration, without moments. */
    breakdown: RatingResult;
    duration: number;
    /** Calibration multiplier on raw points for this game's formula and mode. */
    scale: number;
}

export async function gameRatingInfo(gameId: string, playerId: string): Promise<GameRatingInfo | null> {
    const [line, cal] = await Promise.all([
        prisma.gamePlayer.findUnique({ where: { gameId_playerId: { gameId, playerId } }, select: { ...RATE_SELECT, ratingMoments: true } }),
        getRatingCalibration()
    ]);
    // Moments are loaded only to count each line's (×3); the list itself stays on the game page.
    if (!line || line.rating == null) return null;
    const breakdown: RatingResult = { ...rateGame(line, line.game.duration, cal, line.game.teamSize), moments: undefined };
    const c = breakdown.model === 'v2' ? (cal.bySize?.[String(line.game.teamSize)] ?? cal) : (cal.legacy ?? cal);
    return { rating: line.rating, breakdown, duration: line.game.duration, scale: c.scale };
}

/** What a player's average rating is made of: the average start and each category's average per game. */
export interface AvgRatingInfo {
    games: number;
    /** Average of the bases their games started from. */
    start: number;
    /** Per game, biggest first; `count` is moments per game (0 for counted-stat games). */
    plus: RatingLine[];
    minus: RatingLine[];
    /** Mean of the per-game ratings (what the average pill shows, before rounding). */
    avg: number;
}

export async function playerRatingInfo(playerId: string, teamSize?: number): Promise<AvgRatingInfo | null> {
    const [lines, cal] = await Promise.all([
        prisma.gamePlayer.findMany({
            where: { playerId, rating: { not: null }, ...(teamSize ? { game: { teamSize } } : {}) },
            select: RATE_SELECT
        }),
        getRatingCalibration()
    ]);
    if (!lines.length) return null;
    let start = 0;
    let sum = 0;
    const pts: Record<string, number> = {};
    for (const l of lines) {
        const r = rateGame(l, l.game.duration, cal, l.game.teamSize);
        start += r.start;
        // The stored rating is the number every average is built from (playerRating).
        sum += l.rating ?? r.rating;
        for (const x of [...r.plus, ...r.minus]) pts[x.key] = (pts[x.key] ?? 0) + x.points;
    }
    const n = lines.length;
    const all = Object.entries(pts)
        .map(([key, v]) => ({ key, label: RATING_EVENT.get(key)?.label ?? key, count: 0, points: v / n }))
        .filter((x) => Math.abs(x.points) >= 0.005);
    return {
        games: n,
        start: start / n,
        plus: all.filter((x) => x.points > 0).sort((a, b) => b.points - a.points),
        minus: all.filter((x) => x.points < 0).sort((a, b) => a.points - b.points),
        avg: sum / n
    };
}
