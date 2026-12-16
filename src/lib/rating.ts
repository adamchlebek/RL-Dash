/**
 * Match rating out of 10, like the player ratings in football apps, built play
 * by play.
 *
 * v2 (games parsed with the v3+ parser, which records a frame track): every
 * point a player gains or loses traces to a concrete, timestamped moment found
 * in the replay (src/lib/rating/plays.ts):
 *  - Every touch is valued by how much it changed
 *    P(your team scores in the next ~5 s) − P(they score), with a threat model
 *    trained on thousands of ranked replays (the VAEP / on-ball-value idea from
 *    football analytics). That's what "created danger", "cleared danger",
 *    "loose touches" and most of "gave the ball away" measure.
 *  - Goals, assists, saves and shots add their own credit.
 *  - Off the ball, mistakes the value model can't see are charged at the
 *    moment they happen: out of the play while the ball is in your end, double
 *    commits, over-committing as last back, caught upfield or beaten on goals
 *    against, empty tank as last back, whiffs, getting demoed before a goal.
 *
 * Points are measured in goal-equivalents, scaled to five minutes so overtime
 * doesn't inflate them, then mapped onto the 10-point scale by a calibration
 * fitted on every game in the group (ratingCalibration.ts), so an ordinary game
 * lands around 7.0 with about a point either way and stays there as players
 * and games are added.
 *
 * Games analysed before the frame track existed fall back to the v1 formula
 * (counted stats with fixed weights), with its own calibration.
 */
import { RATING_WEIGHTS as W, type MomentKind } from './rating/plays';

/** Target average rating and spread the calibration aims for. */
export const RATING_TARGET_MEAN = 7.0;
export const RATING_TARGET_SD = 1.0;

export interface RatingCalibration {
    /** Where every game starts. */
    start: number;
    /** Multiplier on every raw point. */
    scale: number;
    /** Player-games it was fitted on. */
    n: number;
    /** Separate fit for games without play-by-play data (v1 formula). */
    legacy?: { start: number; scale: number; n: number };
    /**
     * Per team size ("2", "3"), once a mode has enough games: per-player totals
     * differ between 2v2 and 3v3 (and 3v3 uses the fallback value model), so
     * each mode is centred on its own ordinary game.
     */
    bySize?: Record<string, { start: number; scale: number; n: number }>;
}

/** Used until there are enough games to calibrate (and as the fallback). */
export const DEFAULT_CALIBRATION: RatingCalibration = { start: 6.0, scale: 0.5, n: 0, legacy: { start: 6.0, scale: 1, n: 0 } };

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
    /** v2: raw points per category (null for games without play-by-play data). */
    ratingParts?: unknown;
}

/** A rating category: one line in every breakdown. */
export interface RatingEvent {
    key: MomentKind;
    label: string;
    /** One occurrence, e.g. "goal". */
    one: string;
    /** +1 for things that add, −1 for things that take away, 0 if either. */
    sign: 1 | -1 | 0;
    /** How the points are worked out, in raw goal-equivalents (×calibration scale on screen). */
    rule: (scale: number) => string;
    info: string;
    color: string;
}

const pts = (v: number, scale: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * scale).toFixed(2)}`;

export const RATING_EVENTS: RatingEvent[] = [
    // ── adds ──
    {
        key: 'goal',
        label: 'Goals',
        one: 'goal',
        sign: 1,
        rule: (s) => `${pts(W.goalBase + W.goalDifficulty * 0.1, s)} (tap-in) to ${pts(W.goalBase + W.goalDifficulty * 0.95, s)} (long shot)`,
        info: 'Every goal is worth a fixed amount for finishing it, plus more the harder the chance was: a tap-in into an open net adds less than a long-range strike past a defender.',
        color: '#ff7a2e'
    },
    {
        key: 'decisive',
        label: 'Decisive goals',
        one: 'game winner / equalizer',
        sign: 1,
        rule: (s) => `${pts(W.gameWinner, s)} winner · ${pts(W.equalizer, s)} equalizer`,
        info: 'Bonus for the goal that put your team ahead for good, and for goals that tied the game.',
        color: '#ffcf4a'
    },
    {
        key: 'assist',
        label: 'Assists',
        one: 'assist',
        sign: 1,
        rule: (s) => `${pts(W.assist, s)} each, plus the pass’s own value`,
        info: 'The pass that set up a goal. The pass itself is also valued like any other touch.',
        color: '#34d399'
    },
    {
        key: 'shot',
        label: 'Chances',
        one: 'shot that didn’t score',
        sign: 1,
        rule: (s) => `${pts(W.shotBase, s)} + the danger it created`,
        info: 'Shots that were saved or missed, worth more the more dangerous they were (how much they raised the chance of a goal).',
        color: '#fb7185'
    },
    {
        key: 'save',
        label: 'Saves',
        one: 'save',
        sign: 1,
        rule: (s) => `${pts(W.saveBase, s)} + the danger it stopped`,
        info: 'Shots on your goal you stopped, worth more the likelier the shot was to go in.',
        color: '#22d3ee'
    },
    {
        key: 'created',
        label: 'Created danger',
        one: 'dangerous touch',
        sign: 1,
        rule: () => 'the rise in your team’s scoring chance',
        info: 'Touches that made a goal for your team more likely: passes into space, dribbles past a man, centres, pressure on their goal. Each touch is valued by how much it changed the chance of your team scoring (minus theirs) over the next second, using a threat model trained on thousands of ranked games.',
        color: '#ffcf4a'
    },
    {
        key: 'cleared',
        label: 'Cleared danger',
        one: 'defensive touch',
        sign: 1,
        rule: () => 'the drop in their scoring chance',
        info: 'Touches that took the danger away: clears, blocks, challenges that killed an attack. Valued by how much they cut the opponents’ chance of scoring.',
        color: '#22d3ee'
    },
    {
        key: 'won',
        label: 'Won the ball',
        one: 'ball won',
        sign: 1,
        rule: (s) => `${pts(W.won.off, s)}–${pts(W.won.def, s)}`,
        info: 'Took the ball off the opponents: an interception or tackle after which your team had it. Worth a little more in your own third.',
        color: '#60a5fa'
    },
    {
        key: 'demo',
        label: 'Demos',
        one: 'demo',
        sign: 1,
        rule: (s) => `${pts(W.demo, s)}, up to ${pts(W.demo + W.demoInvolved + W.demoChance, s)} if it led to a chance`,
        info: 'Opponents demolished. Worth more when you took out someone involved in the play (near the ball or their last defender) and most when your team got a shot from it.',
        color: '#f472b6'
    },
    {
        key: 'fifty',
        label: '50/50s',
        one: '50/50',
        sign: 0,
        rule: (s) => `${pts(W.fiftyWin, s)} won · ${pts(W.fiftyLoss, s)} lost (×${W.fiftyOwnThird} in your third)`,
        info: '50/50 challenges won and lost. Lost ones in your own third, or ones that led to a shot against you, cost more.',
        color: '#a99dff'
    },
    {
        key: 'boost',
        label: 'Boost',
        one: 'boost play',
        sign: 0,
        rule: (s) => `${pts(W.bigSteal, s)} per big pad stolen · wasted overfill costs`,
        info: 'Taking the opponents’ big boost pads starves them; grabbing a big pad when you already have plenty wastes it.',
        color: '#ff9f43'
    },
    {
        key: 'result',
        label: 'Result',
        one: 'result',
        sign: 0,
        rule: (s) => `${pts(W.win, s)} win · ${pts(W.loss, s)} loss`,
        info: 'A small bonus for winning and deduction for losing, like football ratings give.',
        color: '#34d399'
    },
    // ── takes away ──
    {
        key: 'turnover',
        label: 'Gave the ball away',
        one: 'ball given away',
        sign: -1,
        rule: (s) => `${pts(W.turnover.off, s)} upfield to ${pts(W.turnover.def, s)} in your own third, plus the danger it handed them`,
        info: 'Your touch after which the opponents won the ball and kept it (not a shot, a save, a 50/50, or a clear that got the ball out of your end). It costs more the closer to your own goal they won it, plus however much danger it handed them.',
        color: '#ff5d6c'
    },
    {
        key: 'error',
        label: 'Errors leading to a shot or goal',
        one: 'costly error',
        sign: -1,
        rule: (s) => `${pts(W.errorShot, s)} → shot · ${pts(W.errorGoal, s)} → goal`,
        info: 'Giving the ball away when the opponents then shot or scored before your team got it back, like the "error leading to goal" in football ratings.',
        color: '#ff3b4f'
    },
    {
        key: 'looseTouch',
        label: 'Loose touches',
        one: 'loose touch',
        sign: -1,
        rule: () => 'the drop in your team’s scoring chance',
        info: 'Touches that made things worse without handing the ball straight over: a heavy touch into space, a weak clear that stays in your end, hitting it toward your own goal.',
        color: '#fb7185'
    },
    {
        key: 'bigMiss',
        label: 'Big chances missed',
        one: 'big chance missed',
        sign: -1,
        rule: (s) => `${pts(W.bigMiss, s)} each`,
        info: 'A clear chance that didn’t go in: the ball was very likely to score straight off your touch (60%+), or the net was open (no defender near the goal or between the ball and the posts) and you put it wide.',
        color: '#ff7a2e'
    },
    {
        key: 'outOfPlay',
        label: 'Out of the play',
        one: 'second out of the play',
        sign: -1,
        rule: (s) => `${pts(W.outOfPlay * 10, s)} per 10 s, up to ×5 when they’re threatening`,
        info: 'Time spent upfield of the ball, over 2,000 uu away and not driving back, while the ball was in your defensive third (or your half with the opponents threatening). Rotating back at speed doesn’t count; being on the ball doesn’t count. Episodes under a second are ignored.',
        color: '#ff8a5c'
    },
    {
        key: 'doubleCommit',
        label: 'Double commits',
        one: 'double commit',
        sign: -1,
        rule: (s) => `${pts(W.doubleCommit, s)}, ${pts(W.doubleCommit + W.doubleCommitGoal, s)} if they scored`,
        info: 'You and a teammate both went for the same ball (both within 900 uu and closing on it, or bumping each other) and the opponents came away with it. Charged to whoever arrived second or came from further back to cut in, and only when it cost the ball.',
        color: '#ff8a5c'
    },
    {
        key: 'overcommit',
        label: 'Over-committed as last back',
        one: 'last-man over-commit',
        sign: -1,
        rule: (s) => `${pts(W.overcommit, s)}, ${pts(W.overcommit + W.overcommitGoal, s)} if they scored`,
        info: 'You were your team’s last defender, stepped up out of your third to challenge, lost it, nobody was back, and the opponents got a shot or a big chance.',
        color: '#ff5d6c'
    },
    {
        key: 'caughtOut',
        label: 'Caught upfield',
        one: 'goal conceded while caught upfield',
        sign: -1,
        rule: (s) => `${pts(W.caughtOut, s)} per goal`,
        info: 'Goals scored against you while you were stranded ahead of the ball, far from your goal and nowhere near the play.',
        color: '#ff8a5c'
    },
    {
        key: 'lastBack',
        label: 'Beaten as last back',
        one: 'goal conceded as last back',
        sign: -1,
        rule: (s) => `${pts(W.lastBackBase, s)} (unstoppable) to ${pts(W.lastBackBase + W.lastBackSoft, s)} (soft goal)`,
        info: 'Goals scored while you were the defender nearest your goal. A soft goal (a low-quality chance that still went in) costs far more than an unstoppable one.',
        color: '#ff5d6c'
    },
    {
        key: 'whiff',
        label: 'Whiffs',
        one: 'whiff',
        sign: -1,
        rule: (s) => `${pts(W.whiff, s)}, ${pts(W.whiffOwnThird, s)} in your third, more if it led to a shot`,
        info: 'Going for the ball and missing it completely.',
        color: '#fb7185'
    },
    {
        key: 'demoed',
        label: 'Demoed',
        one: 'time demoed',
        sign: -1,
        rule: (s) => `${pts(W.demoed, s)}, ${pts(W.demoed + W.demoedGoal, s)} if they scored while you respawned`,
        info: 'Getting demolished, which costs much more when the opponents score while you’re out of the game.',
        color: '#f472b6'
    },
    {
        key: 'emptyTank',
        label: 'Empty tank',
        one: 'second on empty',
        sign: -1,
        rule: (s) => `${pts(W.emptyTank * 10, s)} per 10 s as last back · ${pts(W.lowBoostGoal, s)} per goal against`,
        info: 'Defending as your team’s last player with (almost) no boost while the ball is in your half, and goals let in while you had under 10 boost.',
        color: '#ff9f43'
    }
];

export const RATING_EVENT = new Map(RATING_EVENTS.map((e) => [e.key as string, e]));

/** v1 formula: counted stats × fixed points, for games without a frame track. Keys map onto v2 categories. */
const LEGACY: { key: MomentKind; points: number; count: (p: RatingInput) => number }[] = [
    { key: 'goal', points: 0.32, count: (p) => p.goals },
    { key: 'assist', points: 0.22, count: (p) => p.assists },
    { key: 'save', points: 0.2, count: (p) => p.saves },
    { key: 'decisive', points: 0.2, count: (p) => p.winningGoals },
    { key: 'decisive', points: 0.1, count: (p) => p.equalizers },
    { key: 'result', points: 0.2, count: (p) => (p.won ? 1 : -1) },
    { key: 'shot', points: 0.12, count: (p) => p.xg ?? 0 },
    { key: 'shot', points: 0.05, count: (p) => Math.max(0, p.shots - p.goals) },
    { key: 'demo', points: 0.06, count: (p) => p.demos },
    { key: 'created', points: 0.03, count: (p) => p.passes },
    { key: 'fifty', points: 0.02, count: (p) => p.fiftyWins },
    { key: 'fifty', points: -0.025, count: (p) => p.fiftyLosses },
    { key: 'lastBack', points: -0.22, count: (p) => p.concededLastBack },
    { key: 'caughtOut', points: -0.18, count: (p) => p.caughtAhead },
    { key: 'emptyTank', points: -0.08, count: (p) => p.concededLowBoost },
    { key: 'demoed', points: -0.05, count: (p) => p.demosTaken },
    { key: 'whiff', points: -0.04, count: (p) => p.whiffs }
];

export interface RatingLine {
    key: string;
    label: string;
    /** How many moments made up this line. */
    count: number;
    /** Points this added (+) or cost (−) in the game. */
    points: number;
}

/** A single moment, scaled to on-screen points. */
export interface RatedMoment {
    t: number;
    key: MomentKind;
    points: number;
    why?: string;
    /** The other GamePlayer involved. */
    with?: string;
    v?: number;
    dur?: number;
    /** Elapsed match seconds (set by the game page from its clock). */
    clock?: number;
}

export interface RatingResult {
    rating: number;
    /** The base this game started from. */
    start: number;
    plus: RatingLine[];
    minus: RatingLine[];
    /** v2 only: every moment, in game order. */
    moments?: RatedMoment[];
    /** Which formula rated this game. */
    model: 'v2' | 'v1';
}

/** Stored moment (see Moment in rating/plays.ts, with `w` as a GamePlayer id). */
export interface StoredMoment {
    t: number;
    k: MomentKind;
    d: number;
    why?: string;
    w?: string;
    v?: number;
    dur?: number;
    x?: number;
    y?: number;
    bx?: number;
    by?: number;
}

export function partsOf(p: RatingInput): Record<string, number> | null {
    const v = p.ratingParts;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : null;
}

const timeScale = (durationSeconds: number) => 300 / Math.max(300, durationSeconds || 300);

function legacyParts(p: RatingInput): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of LEGACY) {
        const c = e.count(p);
        if (c) out[e.key] = (out[e.key] ?? 0) + e.points * c;
    }
    return out;
}

function legacyCounts(p: RatingInput): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of LEGACY) {
        const c = e.count(p);
        if (c && e.key !== 'shot') out[e.key] = (out[e.key] ?? 0) + Math.abs(c);
    }
    if (p.shots - p.goals > 0) out.shot = p.shots - p.goals;
    return out;
}

/** Sum of uncalibrated points for one game, time-scaled (what calibration is fitted on). */
export function rawPoints(p: RatingInput, durationSeconds: number): number {
    const parts = partsOf(p) ?? legacyParts(p);
    let raw = 0;
    for (const v of Object.values(parts)) raw += v;
    return raw * timeScale(durationSeconds);
}

/** Whether a line is rated by the play-by-play formula. */
export const isV2 = (p: RatingInput) => partsOf(p) != null;

/**
 * Fit the base and scale so this set of games averages RATING_TARGET_MEAN with
 * a spread of RATING_TARGET_SD. Falls back to `fallback` with too few games.
 */
export function fitCalibration(raws: number[], fallback = DEFAULT_CALIBRATION, minGames = 40): { start: number; scale: number; n: number } {
    if (raws.length < minGames) return { start: fallback.start, scale: fallback.scale, n: raws.length };
    const mean = raws.reduce((a, b) => a + b, 0) / raws.length;
    const sd = Math.sqrt(raws.reduce((a, b) => a + (b - mean) ** 2, 0) / raws.length) || 1;
    const scale = Math.min(3, Math.max(0.1, RATING_TARGET_SD / sd));
    const start = RATING_TARGET_MEAN - scale * mean;
    return { start: Math.round(start * 1000) / 1000, scale: Math.round(scale * 1000) / 1000, n: raws.length };
}

/**
 * The full breakdown: every category that moved the rating, plus (v2) every
 * moment. `moments` are the stored GamePlayer.ratingMoments, when loaded.
 */
export function rateGame(
    p: RatingInput & { ratingMoments?: unknown; game?: { teamSize?: number } },
    durationSeconds: number,
    cal: RatingCalibration = DEFAULT_CALIBRATION,
    teamSize?: number
): RatingResult {
    const v2parts = partsOf(p);
    const size = teamSize ?? p.game?.teamSize;
    const c = v2parts ? ((size != null ? cal.bySize?.[String(size)] : undefined) ?? cal) : (cal.legacy ?? DEFAULT_CALIBRATION.legacy!);
    const scale = timeScale(durationSeconds) * c.scale;
    const parts = v2parts ?? legacyParts(p);
    const stored = Array.isArray(p.ratingMoments) ? (p.ratingMoments as StoredMoment[]) : null;
    const counts: Record<string, number> = v2parts ? {} : legacyCounts(p);
    if (stored) for (const m of stored) counts[m.k] = (counts[m.k] ?? 0) + 1;
    const plus: RatingLine[] = [];
    const minus: RatingLine[] = [];
    let r = c.start;
    for (const [key, raw] of Object.entries(parts)) {
        const points = raw * scale;
        if (Math.abs(points) < 0.005) continue;
        r += points;
        const label = RATING_EVENT.get(key)?.label ?? key;
        (points >= 0 ? plus : minus).push({ key, label, count: counts[key] ?? 0, points });
    }
    plus.sort((a, b) => b.points - a.points);
    minus.sort((a, b) => a.points - b.points);
    const moments = stored?.map((m) => ({ t: m.t, key: m.k, points: m.d * scale, why: m.why, with: m.w, v: m.v, dur: m.dur }));
    return { rating: Math.round(Math.max(1, Math.min(10, r)) * 10) / 10, plus, minus, start: c.start, moments, model: v2parts ? 'v2' : 'v1' };
}

/** Just the number (stored on each player line at ingest). */
export function performanceRating(
    p: RatingInput & { game?: { teamSize?: number } },
    durationSeconds: number,
    cal: RatingCalibration = DEFAULT_CALIBRATION,
    teamSize?: number
): number {
    return rateGame(p, durationSeconds, cal, teamSize).rating;
}

/** Plain-English line for one moment, e.g. "Gave the ball away in your own third". */
export function momentText(m: Pick<RatedMoment, 'key' | 'why' | 'dur' | 'v'>, withName?: string | null): string {
    const w = withName ? ` (${withName})` : '';
    switch (m.key) {
        case 'goal':
            return m.v != null ? `Goal · ${Math.round(m.v * 100)}% chance before the strike` : 'Goal';
        case 'decisive':
            return m.why === 'winner' ? 'Game-winning goal' : 'Equalizer';
        case 'assist':
            return 'Assist';
        case 'shot':
            return 'Shot that didn’t go in';
        case 'save':
            return 'Save';
        case 'created':
            return 'Created danger';
        case 'cleared':
            return 'Cleared danger';
        case 'won':
            return `Won the ball${m.why === 'def' ? ' in your own third' : m.why === 'off' ? ' high up the pitch' : ''}${w}`;
        case 'fifty':
            return m.why?.startsWith('won')
                ? `Won a 50/50${m.why === 'won-def' ? ' in your third' : ''}`
                : `Lost a 50/50${m.why?.includes('def') ? ' in your third' : ''}${m.why?.endsWith('shot') ? ', led to a shot' : ''}`;
        case 'demo':
            return `Demo${w}${m.why === 'chance' ? ' that led to a chance' : m.why === 'involved' ? ' on a player in the play' : ''}`;
        case 'boost':
            return m.why === 'overfill' ? `Wasted ${m.v ?? ''} boost grabbing a big pad` : m.why === 'steal-big' ? 'Stole their big boost' : 'Stole a small pad';
        case 'result':
            return m.why === 'win' ? 'Win' : 'Loss';
        case 'turnover':
            return `Gave the ball away${m.why === 'def' ? ' in your own third' : m.why === 'mid' ? ' in midfield' : ' upfield'}${w}`;
        case 'error':
            return m.why === 'goal' ? 'Error leading to a goal' : 'Error leading to a shot';
        case 'looseTouch':
            return 'Loose touch';
        case 'outOfPlay':
            return `Out of the play for ${m.dur?.toFixed(1) ?? '?'}s with the ball in your end`;
        case 'doubleCommit':
            return `Double commit${w}${m.why?.includes('goal') ? ', they scored' : m.why?.includes('shot') ? ', they shot' : ''}`;
        case 'overcommit':
            return `Over-committed as last back${m.why === 'goal' ? ', they scored' : ', they got a chance'}`;
        case 'caughtOut':
            return 'Caught upfield when they scored';
        case 'lastBack':
            return m.v != null ? `Beaten as last back (${Math.round(m.v * 100)}% chance)` : 'Beaten as last back';
        case 'whiff':
            return `Whiffed${m.why?.startsWith('def') ? ' in your third' : ''}${m.why?.endsWith('shot') ? ', led to a shot' : ''}`;
        case 'demoed':
            return `Demoed${w}${m.why === 'goal' ? ', they scored while you respawned' : ''}`;
        case 'bigMiss':
            return m.why === 'open' ? 'Missed an open net' : `Missed a big chance${m.v != null ? ` (${Math.round(m.v * 100)}%)` : ''}`;
        case 'emptyTank':
            return m.why === 'goal' ? 'Under 10 boost when they scored' : `Last back on an empty tank for ${m.dur?.toFixed(1) ?? '?'}s`;
    }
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
    'Match rating out of 10, like football apps, built play by play from the replay. Every touch is valued by how much it changed the chance of your team scoring next versus theirs (a threat model trained on thousands of ranked games), goals, assists and saves add their own credit, and mistakes off the ball are charged when they happen: giving the ball away, being out of the play while the ball is in your end, double commits, over-committing as last back, being caught upfield or beaten on goals against, whiffs, and getting demoed before a goal. It calibrates itself on every game in the group, so an ordinary game stays about 7.0; 8+ is excellent, under 6 is a rough one. Overtime is scaled back to five minutes.';
