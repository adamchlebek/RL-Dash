/**
 * Match rating out of 10, like the player ratings in football apps.
 *
 * Everyone starts a game on the same base (about 6.0). Good actions add to it (goals, assists,
 * saves, chances created, winning the ball, decisive goals, the result) and
 * mistakes take away from it (conceding as last back, getting caught up the
 * field, conceding on an empty tank, whiffs, lost 50/50s, getting demoed).
 * Counts are scaled to five minutes so overtime doesn't inflate them, and the
 * result is kept between 1.0 and 10.0.
 *
 * The event weights below set how much each thing matters relative to the
 * others. The base and an overall scale are calibrated from every game in the
 * database (see ratingCalibration.ts), so as players and games are added an
 * ordinary game keeps landing around 7.0 with about a point either way.
 */

/** Target average rating and spread the calibration aims for. */
export const RATING_TARGET_MEAN = 7.0;
export const RATING_TARGET_SD = 1.0;

export interface RatingCalibration {
    /** Where every game starts. */
    start: number;
    /** Multiplier on every event's points. */
    scale: number;
    /** Player-games it was fitted on. */
    n: number;
}

/** Used until there are enough games to calibrate (and as the fallback). */
export const DEFAULT_CALIBRATION: RatingCalibration = { start: 6.0, scale: 1, n: 0 };

/** @deprecated use the calibration's `start`; kept for components that show the default. */
export const RATING_BASE = DEFAULT_CALIBRATION.start;

export interface RatingInput {
    goals: number;
    assists: number;
    saves: number;
    shots: number;
    xg: number | null;
    passes: number;
    fiftyWins: number;
    fiftyLosses: number;
    demos: number;
    demosTaken: number;
    winningGoals: number;
    equalizers: number;
    concededLastBack: number;
    caughtAhead: number;
    concededLowBoost: number;
    whiffs: number;
    won: boolean;
}

export interface RatingEvent {
    key: string;
    /** Short label, e.g. "Goals". */
    label: string;
    /** One of them, e.g. "goal". */
    one: string;
    /** Points per occurrence (negative for mistakes). */
    points: number;
    count: (p: RatingInput) => number;
    info: string;
    color: string;
}

export const RATING_EVENTS: RatingEvent[] = [
    // ── positives ──
    { key: 'goals', label: 'Goals', one: 'goal', points: 0.32, count: (p) => p.goals, info: 'Goals scored.', color: '#ff7a2e' },
    { key: 'assists', label: 'Assists', one: 'assist', points: 0.22, count: (p) => p.assists, info: 'Passes that led straight to a goal.', color: '#34d399' },
    { key: 'saves', label: 'Saves', one: 'save', points: 0.2, count: (p) => p.saves, info: 'Shots on your goal you stopped.', color: '#22d3ee' },
    { key: 'winners', label: 'Game winners', one: 'game-winning goal', points: 0.2, count: (p) => p.winningGoals, info: 'Bonus for the goal that put your team ahead for good.', color: '#ffcf4a' },
    { key: 'result', label: 'Win', one: 'win', points: 0.2, count: (p) => (p.won ? 1 : 0), info: 'A small bonus for winning, like football ratings give.', color: '#34d399' },
    { key: 'xg', label: 'Chances', one: '1.0 xG', points: 0.12, count: (p) => p.xg ?? 0, info: 'Expected goals: the quality of the chances you created, scored or not.', color: '#ffcf4a' },
    { key: 'equalizers', label: 'Equalizers', one: 'equalizer', points: 0.1, count: (p) => p.equalizers, info: 'Bonus for goals that tied the game.', color: '#a99dff' },
    { key: 'demos', label: 'Demos', one: 'demo', points: 0.06, count: (p) => p.demos, info: 'Opponents demolished.', color: '#f472b6' },
    { key: 'shots', label: 'Shots', one: 'shot that didn’t score', points: 0.05, count: (p) => Math.max(0, p.shots - p.goals), info: 'Shots on target that were saved or missed.', color: '#fb7185' },
    { key: 'passes', label: 'Passes', one: 'pass', points: 0.03, count: (p) => p.passes, info: 'Completed passes to a teammate.', color: '#60a5fa' },
    { key: 'fiftyWins', label: '50/50s won', one: '50/50 won', points: 0.02, count: (p) => p.fiftyWins, info: '50/50 challenges you won.', color: '#a99dff' },
    // ── negatives ──
    { key: 'loss', label: 'Loss', one: 'loss', points: -0.2, count: (p) => (p.won ? 0 : 1), info: 'A small deduction for losing.', color: '#ff5d6c' },
    { key: 'lastBack', label: 'Beaten as last back', one: 'goal conceded as last back', points: -0.22, count: (p) => p.concededLastBack, info: 'Goals let in while you were the last defender.', color: '#ff5d6c' },
    { key: 'caughtAhead', label: 'Caught upfield', one: 'goal conceded while caught ahead', points: -0.18, count: (p) => p.caughtAhead, info: 'Goals let in while you were stranded ahead of the play.', color: '#ff8a5c' },
    { key: 'lowBoost', label: 'Empty tank', one: 'goal conceded on low boost', points: -0.08, count: (p) => p.concededLowBoost, info: 'Goals let in while you were defending with under 10 boost.', color: '#ff9f43' },
    { key: 'demoed', label: 'Demoed', one: 'time demoed', points: -0.05, count: (p) => p.demosTaken, info: 'Times you were demolished.', color: '#f472b6' },
    { key: 'whiffs', label: 'Whiffs', one: 'whiff', points: -0.04, count: (p) => p.whiffs, info: 'Going for the ball and missing it.', color: '#fb7185' },
    { key: 'fiftyLosses', label: '50/50s lost', one: '50/50 lost', points: -0.025, count: (p) => p.fiftyLosses, info: '50/50 challenges you lost.', color: '#a99dff' }
];

export interface RatingLine {
    key: string;
    label: string;
    count: number;
    /** Points this added (+) or cost (−) in the game. */
    points: number;
}

export interface RatingResult {
    rating: number;
    /** The base this game started from. */
    start: number;
    plus: RatingLine[];
    minus: RatingLine[];
}

/** Sum of the uncalibrated event points for one game (what calibration is fitted on). */
export function rawPoints(p: RatingInput, durationSeconds: number): number {
    const time = 300 / Math.max(300, durationSeconds || 300);
    let raw = 0;
    for (const e of RATING_EVENTS) raw += e.points * e.count(p) * time;
    return raw;
}

/**
 * Fit the base and scale so this set of games averages RATING_TARGET_MEAN with
 * a spread of RATING_TARGET_SD. Falls back to the default with too few games.
 */
export function fitCalibration(raws: number[], minGames = 40): RatingCalibration {
    if (raws.length < minGames) return { ...DEFAULT_CALIBRATION, n: raws.length };
    const mean = raws.reduce((a, b) => a + b, 0) / raws.length;
    const sd = Math.sqrt(raws.reduce((a, b) => a + (b - mean) ** 2, 0) / raws.length) || 1;
    const scale = Math.min(2, Math.max(0.5, RATING_TARGET_SD / sd));
    const start = RATING_TARGET_MEAN - scale * mean;
    return { start: Math.round(start * 1000) / 1000, scale: Math.round(scale * 1000) / 1000, n: raws.length };
}

/** The full breakdown: every positive and negative that moved the rating. */
export function rateGame(p: RatingInput, durationSeconds: number, cal: RatingCalibration = DEFAULT_CALIBRATION): RatingResult {
    const scale = (300 / Math.max(300, durationSeconds || 300)) * cal.scale;
    const plus: RatingLine[] = [];
    const minus: RatingLine[] = [];
    let r = cal.start;
    for (const e of RATING_EVENTS) {
        const count = e.count(p);
        if (!count) continue;
        const points = e.points * count * scale;
        r += points;
        (points >= 0 ? plus : minus).push({ key: e.key, label: e.label, count, points });
    }
    plus.sort((a, b) => b.points - a.points);
    minus.sort((a, b) => a.points - b.points);
    return { rating: Math.round(Math.max(1, Math.min(10, r)) * 10) / 10, plus, minus, start: cal.start };
}

/** Just the number (stored on each player line at ingest). */
export function performanceRating(p: RatingInput, durationSeconds: number, cal: RatingCalibration = DEFAULT_CALIBRATION): number {
    return rateGame(p, durationSeconds, cal).rating;
}

/** Bands for reading and colouring a rating. */
export const RATING_SCALE = [
    { min: 9, label: 'World class', color: '#5b8cff' },
    { min: 8, label: 'Excellent', color: '#22c3a6' },
    { min: 7, label: 'Good', color: '#34d399' },
    { min: 6, label: 'Average', color: '#ffb02e' },
    { min: 5, label: 'Poor', color: '#ff7a45' },
    { min: -Infinity, label: 'Awful', color: '#ff5d6c' }
] as const;

export function ratingBand(r: number): (typeof RATING_SCALE)[number] {
    const shown = Math.round(r * 10) / 10;
    return RATING_SCALE.find((b) => shown >= b.min)!;
}

/** The colour for a rating (football-app style: red → orange → green → blue). */
export const ratingColor = (r: number | null | undefined): string => (r == null ? 'var(--fg-3)' : ratingBand(r).color);

/** What "average" is for this group, for comparisons. */
export const RATING_TYPICAL = RATING_TARGET_MEAN;

export const RATING_INFO =
    'Match rating out of 10, like football apps. Everyone starts on the same base (about 6). Goals, assists, saves, chances created, decisive goals and winning add to it; conceding as the last man back, getting caught upfield, conceding on an empty tank, whiffs, lost 50/50s and getting demoed take away. It calibrates itself from every game in the group, so an ordinary game stays about 7.0 as players and games are added; 8+ is excellent, under 6 is a rough one. Overtime is scaled back to five minutes.';
