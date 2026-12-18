/**
 * Every stat you can search for (top-bar search → /stats/<slug>). Each maps to
 * a GamePlayer column, how to show it, words people might type for it, and
 * (when it exists) the game_events type so we can list every moment in 3D.
 */
import type { Prisma } from '@prisma/client';

export type StatColumn = keyof Prisma.GamePlayerSelect & string;

/** Expected goals, short (tooltips) and in full (behind "More"). */
export const XG_INFO = 'Expected goals: how many goals their shots were worth on average, from where and how they were taken. Only computed for 2v2 games.';
export const XG_MORE =
    'Every shot gets a chance of going in, from where it was taken, how fast the ball was going and how close the defenders were. Adding those up gives xG. Scoring more than your xG means clinical finishing (or luck); less means wasted chances (or great keeping).';

export type StatKind =
    /** A count per game (goals, demos…): ranked per game, totals shown. */
    | 'count'
    /** A per-game value to average (rating, xG). */
    | 'avg'
    /** Seconds per game. */
    | 'seconds'
    /** Average speed (uu/s → mph). */
    | 'speed'
    /** Best single value (hardest hit, uu/s → mph). */
    | 'max-speed'
    /** Distance (uu → miles). */
    | 'distance';

export interface StatDef {
    slug: string;
    label: string;
    column: StatColumn;
    kind: StatKind;
    /** Words people might type, besides the label. */
    keywords: string[];
    info: string;
    /** Lower is better (blame stats). */
    asc?: boolean;
    /** game_events.type for listing every moment. */
    event?: string;
    /** Overview section it lives in. */
    section?: string;
}

const s = (
    slug: string,
    label: string,
    column: StatColumn,
    kind: StatKind,
    keywords: string[],
    info: string,
    extra: Partial<StatDef> = {}
): StatDef => ({ slug, label, column, kind, keywords, info, ...extra });

export const STATS: StatDef[] = [
    // scoring
    s('goals', 'Goals', 'goals', 'count', ['goal', 'scored', 'scoring'], 'Goals scored.', { event: 'goal', section: 'leaders-scoring' }),
    s('assists', 'Assists', 'assists', 'count', ['assist', 'setup'], 'Passes that led straight to a goal.', { section: 'leaders-playmaking' }),
    s('saves', 'Saves', 'saves', 'count', ['save', 'block', 'keeper'], 'Shots on goal they stopped.', { event: 'save', section: 'leaders-defense' }),
    s('shots', 'Shots', 'shots', 'count', ['shot', 'on target'], 'Shots on target.', { event: 'shot', section: 'leaders-scoring' }),
    s('score', 'Points', 'score', 'count', ['score', 'points', 'pts'], 'In-game score.', { section: 'leaders-overall' }),
    s('xg', 'Expected goals (xG)', 'xg', 'avg', ['xg', 'expected goals', 'chances'], 'The quality of the chances they created, scored or not.', { section: 'leaders-scoring' }),
    s('rating', 'Match rating', 'rating', 'avg', ['rating', 'rated', 'performance', 'out of 10'], 'Match rating out of 10.', { section: 'ranking' }),
    // clutch & goal types
    s('game-winners', 'Game-winning goals', 'winningGoals', 'count', ['game winner', 'gwg', 'winner', 'clutch'], 'Goals that put their team ahead for good.', { section: 'leaders-clutch' }),
    s('equalizers', 'Equalizers', 'equalizers', 'count', ['equalizer', 'tying goal', 'tie'], 'Goals that tied the game.', { section: 'leaders-clutch' }),
    s('clutch-goals', 'Clutch goals', 'clutchGoals', 'count', ['clutch', 'last minute', 'late goal'], 'Goals in the last minute of a close game or in overtime.', { section: 'leaders-clutch' }),
    s('overtime-goals', 'Overtime winners', 'otGoals', 'count', ['overtime', 'ot', 'golden goal'], 'Golden goals in overtime.', { section: 'leaders-clutch' }),
    s('kickoff-goals', 'Kickoff goals', 'kickoffGoals', 'count', ['kickoff goal'], 'Goals scored straight off a kickoff.', { section: 'leaders-clutch' }),
    s('counter-goals', 'Counter-attack goals', 'counterGoals', 'count', ['counter', 'counter attack', 'break'], 'Goals on a quick break.', { section: 'goal-styles' }),
    s('pressure-goals', 'Pressure goals', 'pressureGoals', 'count', ['pressure', 'sustained'], 'Goals after a long spell in the attacking half.', { section: 'goal-styles' }),
    // mechanics
    s('flip-resets', 'Flip resets', 'flipResets', 'count', ['flip reset', 'reset', 'resets'], 'Flip resets: touching the ball with all four wheels in the air to get the flip back.', { event: 'flip_reset', section: 'leaders-mechanics' }),
    s('air-dribbles', 'Air dribbles', 'airDribbles', 'count', ['air dribble', 'air roll dribble', 'aerial dribble'], 'Carrying the ball through the air with repeated touches.', { event: 'air_dribble', section: 'leaders-mechanics' }),
    s('flicks', 'Flicks', 'flicks', 'count', ['flick', 'dribble flick'], 'Flicks off a dribble.', { event: 'flick', section: 'leaders-mechanics' }),
    s('musty-flicks', 'Musty flicks', 'mustyFlicks', 'count', ['musty'], 'Backwards flicks with the nose up.', { event: 'flick', section: 'leaders-mechanics' }),
    s('double-taps', 'Double taps', 'doubleTaps', 'count', ['double tap', 'backboard double'], 'Shot off the backboard, then finished in the air.', { section: 'leaders-mechanics' }),
    s('half-volleys', 'Half volleys', 'halfVolleys', 'count', ['half volley', 'volley'], 'Hitting the ball just after it bounces.', { section: 'leaders-mechanics' }),
    s('wall-aerials', 'Wall aerials', 'wallAerials', 'count', ['wall aerial', 'wall shot', 'wall'], 'Aerials taken off the wall.', { event: 'wall_shot', section: 'leaders-mechanics' }),
    s('wavedashes', 'Wavedashes', 'wavedashes', 'count', ['wavedash', 'wave dash'], 'Wavedashes.', { section: 'leaders-mechanics' }),
    s('speed-flips', 'Speed flips', 'speedFlips', 'count', ['speed flip', 'speedflip'], 'Speed flips.', { section: 'leaders-mechanics' }),
    s('half-flips', 'Half flips', 'halfFlips', 'count', ['half flip'], 'Half flips.', { section: 'leaders-mechanics' }),
    s('aerial-touches', 'Aerial touches', 'aerialTouches', 'count', ['aerial', 'air touch'], 'Touches with the ball in the air.', { section: 'leaders-mechanics' }),
    s('hard-hits', 'Hard hits', 'hardHits', 'count', ['hard hit', 'power hit', 'strong touch'], 'Powerful touches.', { section: 'leaders-mechanics' }),
    s('hardest-hit', 'Hardest hit', 'maxHitSpeed', 'max-speed', ['hardest hit', 'shot speed', 'fastest shot', 'power'], 'Their hardest single touch, ball speed in mph.', { section: 'single-game-records' }),
    // ball control
    s('carries', 'Ball carries', 'carries', 'count', ['carry', 'dribble', 'dribbles', 'carries'], 'Times they carried the ball on the car.', { section: 'leaders-kickoffs' }),
    s('carry-time', 'Carry time', 'carryTime', 'seconds', ['carry time', 'dribble time'], 'Seconds per game carrying the ball.', { section: 'leaders-kickoffs' }),
    s('control-time', 'Time on the ball', 'controlTime', 'seconds', ['control', 'possession', 'on the ball'], 'Seconds per game with the ball under control.', { section: 'leaders-kickoffs' }),
    s('backboards', 'Backboard reads', 'backboards', 'count', ['backboard', 'off the wall read'], 'Getting the next touch off the opponent backboard.', { section: 'leaders-kickoffs' }),
    // playmaking & duels
    s('passes', 'Passes', 'passes', 'count', ['pass', 'passing'], 'Completed passes to a teammate.', { event: 'pass', section: 'leaders-playmaking' }),
    s('passes-received', 'Passes received', 'passesReceived', 'count', ['received pass'], 'Passes they received.', { section: 'leaders-playmaking' }),
    s('centers', 'Centers', 'centers', 'count', ['center', 'centre', 'cross'], 'Balls played into the middle.', { event: 'center', section: 'leaders-playmaking' }),
    s('one-timers', 'One-timers', 'oneTimers', 'count', ['one timer', 'one-timer', 'first time'], 'First-touch shots off a pass.', { event: 'one_timer', section: 'leaders-playmaking' }),
    s('touches', 'Touches', 'touches', 'count', ['touch', 'ball touches'], 'Every time they touched the ball.', { section: 'leaders-playmaking' }),
    s('fifty-wins', '50/50s won', 'fiftyWins', 'count', ['50/50', '50 50', 'fifty', 'challenge'], '50/50 challenges won.', { event: 'fifty', section: 'leaders-playmaking' }),
    s('fifty-losses', '50/50s lost', 'fiftyLosses', 'count', ['50/50 lost', 'fifty lost'], '50/50 challenges lost.', { asc: true, section: 'leaders-playmaking' }),
    s('kickoff-wins', 'Kickoffs won', 'kickoffWins', 'count', ['kickoff', 'kick off'], 'Kickoffs their team came away with.', { event: 'kickoff', section: 'leaders-kickoffs' }),
    s('demos', 'Demos', 'demos', 'count', ['demo', 'demolition', 'demolish', 'explode'], 'Opponents demolished.', { event: 'demo', section: 'leaders-playmaking' }),
    s('demoed', 'Times demoed', 'demosTaken', 'count', ['demoed', 'demolished', 'died'], 'Times they were demolished.', { asc: true, section: 'leaders-playmaking' }),
    s('bumps', 'Bumps', 'bumps', 'count', ['bump', 'hit'], 'Bumps on other cars.', { event: 'bump', section: 'leaders-playmaking' }),
    // defense & blame
    s('last-back', 'Beaten as last back', 'concededLastBack', 'count', ['last back', 'last man', 'blame', 'conceded'], 'Goals let in while they were the last defender.', { asc: true, section: 'leaders-defense' }),
    s('caught-ahead', 'Caught upfield', 'caughtAhead', 'count', ['caught ahead', 'out of position', 'caught upfield'], 'Goals let in while they were stranded ahead of play.', { asc: true, section: 'leaders-defense' }),
    s('low-boost-concedes', 'Empty-tank concedes', 'concededLowBoost', 'count', ['low boost', 'no boost', 'empty tank'], 'Goals let in while they defended with under 10 boost.', { asc: true, section: 'leaders-defense' }),
    s('whiffs', 'Whiffs', 'whiffs', 'count', ['whiff', 'miss', 'missed'], 'Going for the ball and missing it.', { event: 'whiff', asc: true, section: 'leaders-defense' }),
    s('posts-munched', 'Posts munched', 'postsMunched', 'count', ['post', 'munch', 'munched', 'crossbar', 'crash', 'ate the post'], 'Solo crashes into a goal post or the crossbar at speed that left the car dead.', { asc: true, section: 'hall-of-shame' }),
    s('point-drought', 'Point drought', 'pointDrought', 'seconds', ['drought', 'no points', '0 points', 'zero points', 'invisible'], 'Longest live-play stretch in a game without earning a single scoreboard point.', { asc: true, section: 'single-game-records' }),
    s('time-demolished', 'Time demolished', 'timeDemolished', 'seconds', ['dead', 'respawn'], 'Seconds per game spent waiting to respawn.', { asc: true, section: 'leaders-defense' }),
    // boost & movement
    s('boost-stolen', 'Boost stolen', 'boostStolen', 'avg', ['steal', 'stolen', 'boost steal'], "Boost taken from pads in the opponent's half per game.", { section: 'leaders-boost' }),
    s('boost-used', 'Boost used', 'boostUsed', 'avg', ['boost used', 'boost'], 'Boost used per game.', { section: 'leaders-boost' }),
    s('big-pads', 'Big boost pads', 'bigPads', 'count', ['big pad', '100 boost', 'big boost'], 'Big (100) boost pads grabbed.', { section: 'leaders-boost' }),
    s('small-pads', 'Small boost pads', 'smallPads', 'count', ['small pad', 'pennies'], 'Small (12) boost pads grabbed.', { section: 'leaders-boost' }),
    s('supersonic', 'Time supersonic', 'timeSupersonic', 'seconds', ['supersonic', 'top speed'], 'Seconds per game at supersonic speed.', { section: 'leaders-boost' }),
    s('powerslides', 'Powerslides', 'powerslides', 'count', ['powerslide', 'drift', 'handbrake'], 'Powerslide presses.', { section: 'leaders-boost' }),
    s('average-speed', 'Average speed', 'avgSpeed', 'speed', ['speed', 'fast', 'mph'], 'Average driving speed during live play.', { section: 'single-game-records' }),
    s('distance', 'Distance driven', 'distance', 'distance', ['distance', 'miles', 'driven'], 'Miles driven per game.', { section: 'leaders-boost' })
];

const norm = (t: string) =>
    t
        .toLowerCase()
        .replace(/[^a-z0-9/ ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

/** Stats matching a typed query, best first (exact / prefix / word / substring). */
export function searchStats(query: string, limit = 8): StatDef[] {
    const q = norm(query);
    if (q.length < 2) return [];
    const scored = STATS.map((stat) => {
        const words = [stat.label, ...stat.keywords].map(norm);
        let best = 0;
        for (const w of words) {
            if (w === q) best = Math.max(best, 100);
            else if (w.startsWith(q)) best = Math.max(best, 80);
            else if (w.split(' ').some((part) => part.startsWith(q))) best = Math.max(best, 60);
            else if (w.includes(q)) best = Math.max(best, 40);
            else if (q.includes(w) && w.length >= 3) best = Math.max(best, 30);
        }
        return { stat, best };
    }).filter((x) => x.best > 0);
    return scored.sort((a, b) => b.best - a.best).slice(0, limit).map((x) => x.stat);
}

export const statBySlug = (slug: string): StatDef | undefined => STATS.find((s) => s.slug === slug);
