/**
 * How many games a player needs before rate stats, rankings and awards count
 * them: 3 for a small group, rising with how much the group has played
 * (a quarter of the median player's games, at most 10), and never more than
 * the most anyone has played.
 */
export const MIN_GAMES_FLOOR = 3;
export const MIN_GAMES_CAP = 10;

export function minGamesFor(gamesByPlayer: number[]): number {
    const most = Math.max(1, ...gamesByPlayer);
    const sorted = gamesByPlayer.filter((g) => g > 0).sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : 0;
    const scaled = Math.min(Math.max(MIN_GAMES_FLOOR, Math.round(median * 0.25)), MIN_GAMES_CAP);
    return Math.min(scaled, most);
}
