/**
 * One-number performance rating per game, HLTV-style: 1.00 is an average game
 * for this group, 1.30+ is a great one, under 0.80 a rough night.
 *
 * Each component is the player's stat divided by the group's average per game
 * (fixed below so ratings don't drift as games are added), then weighted.
 * Games are scaled to 5 minutes so overtime doesn't inflate them.
 */
export const RATING_BASELINE = {
    goals: 1.95,
    xg: 1.77,
    assists: 1.13,
    saves: 1.73,
    shots: 4.3,
    passes: 3.09,
    fiftyWins: 6.03,
    demos: 1.31
} as const;

export const RATING_WEIGHTS: Record<keyof typeof RATING_BASELINE, number> = {
    goals: 0.25,
    xg: 0.1,
    assists: 0.15,
    saves: 0.2,
    shots: 0.07,
    passes: 0.08,
    fiftyWins: 0.1,
    demos: 0.05
};

export const RATING_INFO =
    'One number per game. 1.00 is an average game in this group. It mixes goals (25%), saves (20%), assists (15%), xG (10%), 50/50 wins (10%), passes (8%), shots (7%) and demos (5%), each compared with the group average and scaled to five minutes so overtime games are not inflated.';

type RatingInput = { [K in keyof typeof RATING_BASELINE]: number | null };

export function performanceRating(p: RatingInput, durationSeconds: number): number {
    const scale = 300 / Math.max(300, durationSeconds || 300);
    let r = 0;
    for (const k of Object.keys(RATING_BASELINE) as (keyof typeof RATING_BASELINE)[]) {
        const v = p[k] ?? (k === 'xg' ? p.goals : 0) ?? 0;
        r += RATING_WEIGHTS[k] * ((v * scale) / RATING_BASELINE[k]);
    }
    return Math.round(r * 100) / 100;
}
