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
 * fitted on the group's games (ratingCalibration.ts), so an ordinary game
 * lands around 7.0 with about a point either way. The fit is kept fixed (a
 * rating doesn't move when other people upload games) and only redone when
 * the model changes (RATING_MODEL_VERSION) or the group has doubled in size.
 *
 * Games analysed before the frame track existed fall back to the v1 formula
 * (counted stats with fixed weights), with its own calibration.
 */
import { LEGACY_KINDS, RATING_WEIGHTS as W, type LegacyKind, type MomentKind } from './rating/plays';
import { TEAMPLAY } from './rating/teamplay';

/** Target average rating and spread the calibration aims for. */
export const RATING_TARGET_MEAN = 7.0;
export const RATING_TARGET_SD = 1.0;

/**
 * Version of the play-by-play rating model (weights and rules in
 * rating/plays.ts). Bump it whenever a change moves raw points: the stored
 * calibration remembers the version it was fitted on, and a new version
 * triggers one refit (ratingCalibration.ts). Games keep the parts they were
 * analysed with until they're re-analysed.
 *  3: loose-touch cap & dead band, goal credit = chance + finishing, softness
 *     from post-strike xG, one capped bill per goal against, trimmed "won the
 *     ball", 50/50s and empty tank folded into "Won the ball" and "Boost".
 *  4: pressure-aware loose touches (and a per-game limit on them), on the
 *     ball under pressure, holding attacks up without the ball, setting up
 *     chances, kickoffs, support spacing, recoveries.
 *  5: v4+ parser tracks (real orientation, wheel contact, jump/dodge state):
 *     shadows need the nose toward the ball, recoveries use real wheel contact
 *     and nose direction, double commits need the car actually going for it,
 *     a tiny charge for boosting at top speed (where it adds nothing). Learned component
 *     weights (ratingWeights.ts) are tied to this version.
 *  6: v4 car events (jumps, dodges): double commits need one car to have
 *     actually committed (jumped or flipped in) and never count an intentional
 *     pinch (teamplay.ts); a bump-only double commit now fires (it was dead
 *     code); over-commits and lost 50/50s as last back weigh more flipped, less
 *     grounded and low; fakes (closing down without jumping in, after which
 *     the attacker's touch went wrong) count as holding the attack up; whiffs
 *     without a jump or flip are fakes and not charged; blame for a whiff or a
 *     goal against is waived when you were bumped in the second before;
 *     pre-jumps that read a pass or shot earn a little ("Read the play");
 *     kickoff moments carry the technique and time to the ball; a goal-side
 *     boost-grab is no longer blamed for a kickoff goal; the Boost line's
 *     charges are capped per game; shadows and recoveries need real
 *     orientation (v4+ tracks).
 *  7: parser v5 (ball prediction per touch, the game's own event feed, time to
 *     ball): true saves (on target without the touch) + PSxG; the finish of
 *     goals and shots by PSxG, off-frame shots lose the on-target bonus; clear
 *     quality (where it lands, who's first) replaces wide/central clears;
 *     last-back softness from the real crossing point and the defender's
 *     reach; deflections into danger count as errors; near misses halve a big
 *     chance missed; build-up credit; controlled first touches; first to the
 *     ball (charges only); 50/50 winners by who collected it, halved when the
 *     time-to-ball favourite lost; bumps that mattered; demos × victim boost;
 *     double commits blamed on the later arrival (within 0.3 s, else not a
 *     double commit); support spacing by time to the loose ball; landing
 *     signal for recoveries; wasted aerials; kickoff support race and reaction
 *     time; away-from-controls spells suspend positional charges.
 *  8: audit on the group's games (scripts/rating-audit.ts): loose touches booked at their own
 *     value like created / cleared danger (no one-sided pressure scaling or per-touch / per-game
 *     caps); a goal's fixed part 0.55 → 0.3 and the assist scaled by the chance it set up
 *     (assisting passes no longer also earn "set up"); "held attacks up" only for attacks in
 *     your half; no "beaten to the ball" for a defender giving ground goal-side; getting there
 *     first from behind earns again.
 *  9: stolen goals: touching in a teammate's shot that was already going in (no defender
 *     able to reach it before the line) keeps 40% of the goal base; the shooter gets the full
 *     goal credit and any game-winner/equalizer bonus.
 * 10: v9 only checked for a defender in the ball's path; now a defender able to reach it before
 *     the line (time to ball) also makes it a normal goal (redirecting it past them is useful).
 * 11: big chances / open nets missed judged on the chance before the strike (≥ 50%, or ≥ 30%
 *     with nobody able to get back to the goal mouth within 1 s and the ball within 3,000 uu),
 *     not the danger right after it; a ball predicted to go in isn't a miss.
 *     Own goals: a touch on a ball the prediction already had going into that net is a deflection.
 * 12: no rating change; adds each player's point drought (longest live stretch without a
 *     scoreboard point) for the records.
 */
export const RATING_MODEL_VERSION = 12;

/**
 * A player's average rating, the one number shown everywhere (overview
 * ranking, leaderboard, career leaders, player page, players list, stat page,
 * analysis, Claude): the plain average over their games, with one standard
 * error (sdWithin / √games, sdWithin = how much one player's ratings swing
 * game to game, pooled over the group) and "early" up to RATING_EARLY_GAMES
 * games. No shrinkage here: fair small-sample ranking is Power's job
 * (power.ts), which pulls its own copy toward the group average.
 */
export const RATING_EARLY_GAMES = 5;

export interface PlayerRating {
    /** Plain average (null with no rated games). */
    avg: number | null;
    games: number;
    /** One standard error and the 95% range (avg ± 1.96 SE). */
    se: number;
    low: number;
    high: number;
    early: boolean;
}

/** Running sums for one player's ratings (what playerRating and pooledSdFromSums read). */
export interface RatingSums {
    sum: number;
    /** Sum of squares, for the pooled game-to-game SD. */
    sq: number;
    games: number;
}

export const emptyRatingSums = (): RatingSums => ({ sum: 0, sq: 0, games: 0 });
export const addRating = (s: RatingSums, r: number): void => {
    s.sum += r;
    s.sq += r * r;
    s.games++;
};

/** The one place a player's displayed average rating is worked out. */
export function playerRating(s: RatingSums, sdWithin: number): PlayerRating {
    if (!s.games) return { avg: null, games: 0, se: 0, low: 0, high: 0, early: false };
    const avg = s.sum / s.games;
    const se = sdWithin / Math.sqrt(s.games);
    return { avg, games: s.games, se, low: avg - 1.96 * se, high: avg + 1.96 * se, early: s.games <= RATING_EARLY_GAMES };
}

/** Pooled within-player SD of game ratings (each player's ratings around their own mean), from running sums. */
export function pooledSdFromSums(players: Iterable<RatingSums>, fallback = RATING_TARGET_SD): number {
    let ss = 0;
    let df = 0;
    for (const p of players) {
        if (p.games < 2) continue;
        ss += Math.max(0, p.sq - (p.sum * p.sum) / p.games);
        df += p.games - 1;
    }
    return df >= 5 ? Math.sqrt(ss / df) : fallback;
}

/** Every player's average rating from rated lines, with the group's pooled SD (one call, one consistent number). */
export function playerRatings(lines: Iterable<{ playerId: string; rating: number | null | undefined }>): Map<string, PlayerRating> {
    const sums = new Map<string, RatingSums>();
    for (const l of lines) {
        if (l.rating == null || !Number.isFinite(l.rating)) continue;
        const s = sums.get(l.playerId) ?? emptyRatingSums();
        addRating(s, l.rating);
        sums.set(l.playerId, s);
    }
    const sd = pooledSdFromSums(sums.values());
    return new Map([...sums].map(([id, s]) => [id, playerRating(s, sd)]));
}

/** "7.3 ± 0.2" (plus " · early"), the way an average rating reads in text. */
export const ratingText = (r: PlayerRating, withEarly = true): string =>
    r.avg == null ? '–' : `${r.avg.toFixed(1)} ± ${r.se.toFixed(1)}${withEarly && r.early ? ' · early' : ''}`;

export const RATING_UNCERTAINTY_INFO =
    'The ± is how far this average could be from their true level. It shrinks as games are added; if two players’ ranges overlap, the gap is probably noise.';

export const RATING_AVG_INFO = `The plain average of every game’s match rating out of 10 (about ${RATING_TARGET_MEAN.toFixed(1)} is an ordinary game). The ± is how sure we are; tagged early up to ${RATING_EARLY_GAMES} games.`;

export interface RatingCalibration {
    /** Where every game starts. */
    start: number;
    /** Multiplier on every raw point. */
    scale: number;
    /** Player-games it was fitted on. */
    n: number;
    /** RATING_MODEL_VERSION it was fitted on (missing = before versioning). */
    model?: number;
    /** All rated lines (both formulas) when it was fitted, to tell when the group has grown enough to refit. */
    lines?: number;
    /** When it was fitted (ISO). */
    fittedAt?: string;
    /** Separate fit for games without play-by-play data (v1 formula). */
    legacy?: { start: number; scale: number; n: number };
    /**
     * Per team size ("2", "3"), once a mode has enough games: per-player totals
     * differ between 2v2 and 3v3 (and 3v3 uses the fallback value model), so
     * each mode is centred on its own ordinary game.
     */
    bySize?: Record<string, { start: number; scale: number; n: number }>;
    /**
     * Learned per-line multipliers (ratingWeights.ts) in use for play-by-play
     * lines, fitted on this RATING_MODEL_VERSION; missing lines are 1.0. The
     * start/scale above were fitted on points with these applied.
     */
    weights?: Record<string, number>;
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

/** The groups the explainer lists rating lines under, in order. */
export const RATING_CATEGORIES = ['Attacking', 'Defending', 'Possession', 'Duels', 'Positioning', 'Movement & recovery', 'Kickoffs', 'Discipline', 'Result'] as const;
export type RatingCategory = (typeof RATING_CATEGORIES)[number];

/** A rating category: one line in every breakdown. */
export interface RatingEvent {
    key: MomentKind;
    label: string;
    /** One occurrence, e.g. "goal". */
    one: string;
    /** +1 for things that add, −1 for things that take away, 0 if either. */
    sign: 1 | -1 | 0;
    /** Explainer group. */
    category: RatingCategory;
    /** New and still being checked against results: true for the whole line, or which part of it. */
    experimental?: true | string;
    /** How the points are worked out, in raw goal-equivalents (×calibration scale on screen). */
    rule: (scale: number) => string;
    /** Short plain-language explanation (the tooltip). */
    info: string;
    /** The full detail, behind "More" in the tooltip. */
    more?: string;
    color: string;
}

const pts = (v: number, scale: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * scale).toFixed(2)}`;

/**
 * Every line a rating breaks down into, in display order. To add a component:
 * add its kind to MOMENT_KINDS and emit moments for it in rating/plays.ts, add
 * an entry here and a case in momentText, and bump RATING_MODEL_VERSION.
 */
export const RATING_EVENTS: RatingEvent[] = [
    // ── adds ──
    {
        key: 'goal',
        label: 'Goals',
        one: 'goal',
        sign: 1,
        category: 'Attacking',
        rule: (s) => `${pts(W.goalBase, s)} + up to ${pts(W.goalChance, s)} for the chance + up to ${pts(W.goalFinish, s)} for the finish`,
        info: 'Every goal earns a fixed amount, plus credit for how good the chance was and how good the finish was. Touching in a teammate’s shot that was already going in earns little; the shooter gets the credit.',
        more: 'Every goal earns a fixed amount for scoring it, plus credit for the chance you got (how likely a goal was before you hit it, like football xG) and for the finish: how much your strike itself raised it. The finish is judged on post-shot xG (PSxG): where the ball was headed in the frame, how fast, and how far the nearest defender was from being able to reach it before it crossed the line. What’s left over (a keeper misjudging it, a lucky bounce) earns nothing extra, so lucky goals and great goals differ by less than a goal and a miss. If the ball was already going in (no defender in its path or able to reach it in time) and a teammate touched it over the line, the toucher keeps only a small part of the fixed amount and the player whose shot it was gets the full goal credit (and any game-winner or equalizer bonus), as if they’d scored it; a ball that wasn’t going in and gets touched in is a normal goal.',
        color: '#ff7a2e'
    },
    {
        key: 'decisive',
        label: 'Decisive goals',
        one: 'game winner / equalizer',
        sign: 1,
        category: 'Attacking',
        rule: (s) => `${pts(W.gameWinner, s)} winner · ${pts(W.equalizer, s)} equalizer`,
        info: 'Bonus for the goal that put your team ahead for good, and for goals that tied the game.',
        color: '#ffcf4a'
    },
    {
        key: 'assist',
        label: 'Assists',
        one: 'assist',
        sign: 1,
        category: 'Attacking',
        rule: (s) => `${pts(W.assist, s)} + up to ${pts(W.assistChance, s)} for the chance it set up, plus the pass’s own value`,
        info: 'The pass that set up a goal, worth more the better the chance it made. The pass itself is also valued like any other touch.',
        more: 'The pass that set up a goal earns a small fixed amount plus a share of the chance it created (how likely a goal was just before the strike, like xG), so a square ball into an open net counts for more than a hopeful touch the scorer did all the work from. The pass itself is also valued like any other touch, and it isn’t credited again under “Set up chances”.',
        color: '#34d399'
    },
    {
        key: 'shot',
        label: 'Chances',
        one: 'shot that didn’t score',
        sign: 1,
        category: 'Attacking',
        rule: (s) => `${pts(W.shotBase, s)} if on target + the chance and the finish, up to ${pts(W.shotCap, s)}`,
        info: 'Saved or missed shots earn credit for the chance and the strike, like a goal but without the bonus for scoring. Shots heading wide get the chance only.',
        more: 'Shots that were saved or missed, credited exactly like a goal’s chance and finish (how good the chance was, and how much the strike raised it, by post-shot xG) but without the fixed bonus for scoring, so the same strike always earns more when it goes in. A strike the ball prediction says was going wide of the frame earns the chance only: no on-target bonus and no finish.',
        color: '#fb7185'
    },
    {
        key: 'setup',
        label: 'Set up chances',
        one: 'chance set up for a teammate',
        sign: 1,
        category: 'Attacking',
        experimental: 'build-up credit',
        rule: (s) => `${pts(W.setup, s)} × the chance’s xG · build-up ${W.buildup}× that · at most ${pts(W.setupCap, s)} a game`,
        info: 'Credit for the touch that set up a teammate’s shot or goal, scored or not: making chances is a repeatable skill. The touch before it gets some too.',
        more: `The touch that set up a teammate’s shot or goal (the last touch before it, within 3 seconds) shares in how good the chance was, whether or not it went in. Making chances is a repeatable skill; whether they go in is mostly the finisher and luck, so the creator gets credit for the chance itself, on top of any assist. Build-up: the touch before that, in the same possession (the ball never went to the opponents in between, per the game’s own possession feed), gets ${W.buildup}× as much, so the move that started it is seen too.`,
        color: '#34d399'
    },
    {
        key: 'read',
        label: 'Read the play',
        one: 'pre-jump',
        sign: 1,
        category: 'Attacking',
        rule: (s) => `${pts(W.read, s)} each, at most ${pts(W.readCap, s)} a game`,
        info: 'Jumping early because you read the pass, shot or clear coming, then doing something useful with the touch. Jumping early and missing earns nothing.',
        more: 'Leaving the ground before the ball arrived because you read the pass, shot or clear coming (a pre-jump), then meeting it within a second with a shot, a pass, or a touch that clearly raised your team’s chances. Only counted when the touch came off; just jumping early earns nothing.',
        color: '#a99dff'
    },
    {
        key: 'created',
        label: 'Created danger',
        one: 'dangerous touch',
        sign: 1,
        category: 'Attacking',
        rule: () => 'the rise in your team’s scoring chance',
        info: 'Touches that made your team more likely to score: passes into space, dribbles, centres, pressure. Valued by how much each raised your chances.',
        more: `Touches that made a goal for your team more likely: passes into space, dribbles past a man, centres, pressure on their goal. Each touch is valued by how much it changed the chance of your team scoring (minus theirs) over the next second, using a threat model trained on thousands of ranked games. Touches that moved it by less than ${Math.round(W.touchDeadband * 100)}% are ignored as noise. Touches that made things worse are charged the same way, under “Loose touches”.`,
        color: '#ffcf4a'
    },
    {
        key: 'save',
        label: 'Saves',
        one: 'save',
        sign: 1,
        category: 'Defending',
        rule: (s) => `${pts(W.saveBase, s)} + ${pts(W.savePsxg, s)} × the shot’s PSxG (at most ${pts(W.saveCap, s)}) + the danger it stopped`,
        info: 'Only true saves: the ball was going in without you. Harder shots to stop earn more. Blocking a ball going wide counts like any touch.',
        more: 'Only true saves count here: the ball was going in without your touch (the parser’s ball prediction crosses your goal frame within 4 seconds, with no teammate in its path). On top of the danger the touch stopped, a save earns more the harder the shot was to stop: its post-shot xG, from where it was headed, how fast, and how far your team was from reaching it in time. Blocking a ball that was going wide is valued like any other touch.',
        color: '#22d3ee'
    },
    {
        key: 'cleared',
        label: 'Cleared danger',
        one: 'defensive touch',
        sign: 1,
        category: 'Defending',
        rule: () => 'the drop in their scoring chance',
        info: 'Touches that took the danger away: clears, blocks, challenges that killed an attack. Valued by how much they cut the opponents’ chance of scoring.',
        color: '#22d3ee'
    },
    {
        key: 'clear',
        label: 'Clear quality',
        one: 'clear',
        sign: 0,
        category: 'Defending',
        rule: (s) => `${pts(W.clearGood, s)} safe · ${pts(W.clearBad, s)} through the middle · ${pts(W.clearMouth, s)} across your goal mouth · half after a wall bounce · ${pts(W.clearCap, s)} either way a game`,
        info: 'Where your clears went: long or wide to safety is good, down the middle to them is bad, across your own goal is worst.',
        more: `Where your clears went, not just that the ball left your end. For a hit out of your own third with the opponents threatening, the parser predicts where it comes down and works out how fast every car could get there. Long (past halfway) or out wide with your team there first, or none of them within ${W.clearFree} seconds of it, is a good clear; down the middle of your half with them there first just hands it back; across the front of your own goal is the most dangerous. Touches you follow up yourself are control, not clears. Predictions off a wall bounce are rough, so they count half.`,
        color: '#22d3ee'
    },
    {
        key: 'defence',
        label: 'Held attacks up',
        one: 'attack held up',
        sign: 1,
        category: 'Defending',
        rule: (s) =>
            `${pts(W.stallBase, s)}–${pts(W.stallBase + 2 * W.stallPerSec, s)} per shadow · up to ${pts(W.heldMax, s)} per chance kept from becoming a shot · ${pts(W.fake, s)} per fake that forced a mistake · at most ${pts(W.defenceCap, s)} a game`,
        info: 'Defending without the ball in your half: faking, shadowing as last back to buy time, and holding up attacks that never became a shot.',
        more: `Defending without the ball. Faking: closing the attacker down in your half without jumping or flipping in, after which their touch made things worse for them. Shadowing: as your team’s last player, an opponent brings the ball at you in your half and you stay goal-side, on the line to your goal and moving with them for ${W.stallMin}+ seconds, buying time instead of diving in, and it only counts if your teammate got back and no real chance followed. Holding: with the ball in your half, their chance of scoring climbed past ${Math.round(W.heldDanger * 100)}% and fizzled out without a real shot while you were the goal-side defender nearest goal, and nobody needed to clear it. Good defending often means the shot never happens, which touch-based numbers can’t see.`,
        color: '#22d3ee'
    },
    {
        key: 'won',
        label: 'Won the ball',
        one: 'ball won or 50/50',
        sign: 0,
        category: 'Duels',
        rule: (s) => `${pts(W.won.off, s)}–${pts(W.won.def, s)} per ball won · 50/50s ${pts(W.fiftyWin, s)} won, ${pts(W.fiftyLoss, s)} lost, halved when it was a toss-up`,
        info: 'Taking the ball off them when it swung the chances your way, plus winning or losing 50/50s, which count more in your own third.',
        more: `Taking the ball off the opponents (an interception or tackle after which your team had it), counted only when it swung the scoring chances your way by at least ${Math.round(W.wonMinSwing * 100)}%, so picking up a ball nobody wanted doesn’t count. Also 50/50 challenges: won ones add a little, lost ones cost a little, more in your own third (×${W.fiftyOwnThird}) or when they led to a shot. A 50/50 is won by the team that collects the loose ball afterwards; when the other team was the one favoured to get there (by time to the ball) the call was close, and both sides’ points are halved.`,
        color: '#60a5fa'
    },
    {
        key: 'possession',
        label: 'On the ball under pressure',
        one: 'possession play',
        sign: 0,
        category: 'Possession',
        experimental: 'controlled first touch',
        rule: (s) =>
            `up to ${pts(W.passBase + W.keepPressed, s)} per pass under pressure · ${pts(W.firstTouch, s)} per controlled first touch (at most ${pts(W.firstTouchCap, s)}) · ${pts(W.freeGiveaway, s)} giving it away with nobody on you · ${pts(W.possessionCap, s)} either way a game`,
        info: 'What you did with the ball under pressure: passes and first touches with an opponent closing earn a little; giving it away when free costs.',
        more: `What you did with the ball depending on how much time you had. Pressure is how soon an opponent could be on the ball. Completing a pass with an opponent arriving is a skill and earns a little; so is killing a fast ball (${W.firstTouchSpeed.toLocaleString('en')}+ uu/s) with an opponent able to get to it within ${W.firstTouchPress} second, when your team kept it and its chances didn’t drop. Giving the ball away when nobody was near you is a choice and costs a little on top of the usual charge.`,
        color: '#60a5fa'
    },
    {
        key: 'firstToBall',
        label: 'First to the ball',
        one: 'loose-ball race',
        sign: 0,
        category: 'Duels',
        experimental: true,
        rule: (s) =>
            `${pts(W.beaten, s)} beaten to it from ${W.beatenLead}s ahead, ×${W.beatenOwnThird} in your third · ${pts(W.stole, s)} first to it from ${W.stoleTrail}s behind · ${pts(W.firstCap, s)} either way a game`,
        info: 'Loose balls are races. Getting there first when they were clearly quicker earns a little; being clearly quickest and still beaten, when it hurt you, costs a little.',
        more: `Loose balls (nobody touched it for a second or more) are races. The moment it came loose we work out how fast every car could reach it, from speed, boost, facing and height. If you were your team’s quickest and ahead of the nearest opponent by ${W.beatenLead}+ seconds (on our games the quicker side gets there first 84–93% of the time from that lead), but they got there first and it raised their chances, you’re charged a little: hesitating or taking a bad line. Waived after a bump, while away from the controls, when you were faking or shadowing on purpose, or when you were goal-side and backing off toward your goal (giving ground, not losing a race). Getting there first from ${W.stoleTrail}+ seconds behind, when it helped your team and it kept the ball, earns a little.`,
        color: '#60a5fa'
    },
    {
        key: 'bump',
        label: 'Bumps that mattered',
        one: 'useful bump',
        sign: 1,
        category: 'Duels',
        rule: (s) => `${pts(W.bump, s)} each, at most ${pts(W.bumpCap, s)} a game`,
        info: 'Bumping their last defender or nearest challenger just before a teammate’s shot, clearing the way. Bumps that lead to nothing earn nothing.',
        more: `Bumping their last defender or the player nearest the ball (from the game’s own car-contact feed) when a teammate struck a shot within ${W.bumpWindow} seconds: clearing the way for a chance. Bumps that led to nothing earn nothing.`,
        color: '#f472b6'
    },
    {
        key: 'kickoff',
        label: 'Kickoffs',
        one: 'kickoff',
        sign: 0,
        category: 'Kickoffs',
        experimental: 'kickoff support',
        rule: (s) => `up to ${pts(W.kickoffMax, s)} either way for the taker · ${pts(W.kickoffSupport, s)} either way for the support race · ${pts(W.kickoffGoal, s)} for a goal straight off a kickoff`,
        info: 'The taker is judged on where the kickoff left your team, the other player on the race for the ball after. Goals straight off a kickoff are charged.',
        more: `The kickoff taker is judged on where the kickoff left their team two to three seconds after the first touch (the change in both teams’ chances of scoring). The other player is judged on the race to the ball once the kickoff contact is over: getting it first earns a little, losing a race you were in costs a little. A goal conceded within ${W.kickoffGoalWindow} seconds of a kickoff is charged to whoever lost it: the taker when they were beaten clearly, otherwise a teammate who wasn’t back in position. Each kickoff also shows the taker’s reaction time (from “go” to moving), for information only.`,
        color: '#ffcf4a'
    },
    {
        key: 'recovery',
        label: 'Recoveries',
        one: 'recovery',
        sign: 0,
        category: 'Movement & recovery',
        rule: (s) =>
            `${pts(W.recoveryFast, s)} back within ${W.recoveryFastS}s · ${pts(W.recoverySlow, s)} to ${pts(2 * W.recoverySlow, s)} for ${W.recoverySlowS}s+ · ${pts(W.recoveryCap, s)} either way a game`,
        info: 'How quickly you got back into the play after an aerial, flip or challenge, only counted when they had a chance meanwhile.',
        more: `How quickly you were back in the play after an aerial, a flip or a challenge: on your wheels, moving at speed or goal-side, and heading toward the ball or your goal. After a flight, the game’s own landing signal is used: a clean landing (on your wheels, keeping ${Math.round(W.landKeep * 100)}% of your speed half a second later) counts as recovered. Only counted when it mattered (the opponents had a chance while you were recovering), and never for driving fast in itself.`,
        color: '#a3c94a'
    },
    {
        key: 'demo',
        label: 'Demos',
        one: 'demo',
        sign: 1,
        category: 'Duels',
        rule: (s) => `${pts(W.demo, s)}, up to ${pts(W.demo + W.demoInvolved + W.demoChance, s)} if it led to a chance, ×0.5–1.5 by their boost`,
        info: 'Demoing opponents. Worth more when they were in the play, when it led to a shot, and the more boost they lost.',
        more: 'Opponents demolished. Worth more when you took out someone involved in the play (near the ball or their last defender), most when your team got a shot from it, and more the fuller their boost tank was (they respawn with a third of a tank).',
        color: '#f472b6'
    },
    {
        key: 'boost',
        label: 'Boost',
        one: 'boost play',
        sign: 0,
        category: 'Discipline',
        rule: (s) =>
            `${pts(W.bigSteal, s)} per big pad stolen · ${pts(W.emptyTank * 10, s)} per 10 s last back on empty · ${pts(W.lowBoostGoal, s)} per goal let in on empty · ${pts(W.supersonicBoost, s)} per second boosting at top speed · charges at most ${pts(W.boostCap, s)} a game`,
        info: 'Boost habits in one line: stealing their big pads earns a little; wasting boost or defending on empty costs. Capped so boost can’t sink a game.',
        more: 'Boost management, all in one line. Taking the opponents’ big pads starves them. Charges: grabbing a big pad when you already have plenty (wasted boost), defending as your team’s last player with (almost) no boost while the ball is in your half (per second), a goal let in while you had under 10 boost, and holding boost on the ground at top speed where it can’t make you faster. The charges together are capped per game, so boost habits can’t sink a rating on their own.',
        color: '#ff9f43'
    },
    {
        key: 'result',
        label: 'Result',
        one: 'result',
        sign: 0,
        category: 'Result',
        rule: (s) => `${pts(W.win, s)} win · ${pts(W.loss, s)} loss`,
        info: 'A small bonus for winning and deduction for losing, like football ratings give.',
        color: '#34d399'
    },
    {
        key: 'afk',
        label: 'Away from the controls',
        one: 'spell away',
        sign: 0,
        category: 'Discipline',
        rule: () => 'no points: shown for information',
        info: 'Time flagged away from the controls with no inputs. Costs nothing itself, but positional charges are paused for it.',
        more: `Time the game flagged you as away (in a menu or tabbed out) while play was live and your car had no inputs at all, in spells of ${W.awayMin}+ seconds. It earns and costs nothing itself, but positional charges (out of the play, support spacing, caught upfield) are suspended for those seconds, and the game is left out when the rating’s weights are re-tuned. The game’s flag alone isn’t trusted: on our games it sometimes stayed on for minutes while the player was driving.`,
        color: '#9ca3af'
    },
    // ── takes away ──
    {
        key: 'turnover',
        label: 'Gave the ball away',
        one: 'ball given away',
        sign: -1,
        category: 'Possession',
        rule: (s) => `${pts(W.turnover.off, s)} upfield to ${pts(W.turnover.def, s)} in your own third, plus the danger it handed them`,
        info: 'Your touch after which they won the ball and kept it. Costs more the closer to your own goal, and the more danger it handed them.',
        more: 'Your touch after which the opponents won the ball and kept it (not a shot, a save, a 50/50, or a clear that got the ball out of your end). It costs more the closer to your own goal they won it, plus however much danger it handed them.',
        color: '#ff5d6c'
    },
    {
        key: 'error',
        label: 'Errors leading to a shot or goal',
        one: 'costly error',
        sign: -1,
        category: 'Possession',
        rule: (s) => `${pts(W.errorShot, s)} → shot · ${pts(W.errorGoal, s)} → goal`,
        info: 'Giving the ball away and they shot or scored before you got it back, or deflecting a ball toward your own goal.',
        more: `Giving the ball away when the opponents then shot or scored before your team got it back, like the "error leading to goal" in football ratings. Also deflections into danger: a ball that wasn’t going in until your touch sent it at your own goal (crossing within ${W.deflectSoon} seconds, or they shot or scored from it). An error that led to a goal replaces the "beaten as last back" or "caught upfield" charge for that goal rather than adding to it.`,
        color: '#ff3b4f'
    },
    {
        key: 'looseTouch',
        label: 'Loose touches',
        one: 'loose touch',
        sign: -1,
        category: 'Possession',
        rule: () => 'the drop in your team’s scoring chance',
        info: 'Touches that made things worse without giving it straight away, like heavy touches or weak clears. Valued the same way good touches are credited.',
        more: `Touches that made things worse without handing the ball straight over: a heavy touch into space, a weak clear that stays in your end, hitting it toward your own goal. Each is charged by how much it lowered your team’s chance of scoring (minus theirs) over the next second, the mirror image of “Created danger” and “Cleared danger”, so good and bad touches weigh the same. Drops under ${Math.round(W.touchDeadband * 100)}% are ignored as noise, and a shot attempt the game didn’t count as a shot is never charged. The moment says whether an opponent was on you or you had time.`,
        color: '#fb7185'
    },
    {
        key: 'bigMiss',
        label: 'Big chances missed',
        one: 'big chance missed',
        sign: -1,
        category: 'Attacking',
        experimental: 'near-miss halving',
        rule: (s) => `${pts(W.bigMiss, s)} each, ${pts(W.bigMiss / 2, s)} off the woodwork or within a ball’s width`,
        info: 'Missing a clear chance: 50%+ before you hit it, or an open net nobody could get back to. Hitting the post or only just missing costs half.',
        more: 'A clear chance that didn’t go in, judged on the chance you had before you hit it: 50%+ (a big chance), or 30%+ with an open net (the ball close to goal, no defender between it and the posts, and none able to get back to the goal mouth within a second). A shot that was going in until something stopped it isn’t a miss. Hitting the post or crossbar, or missing the frame by less than a ball’s width (from the ball prediction), costs half: a near miss is closer to a good finish than a skied one.',
        color: '#ff7a2e'
    },
    {
        key: 'outOfPlay',
        label: 'Out of the play',
        one: 'second out of the play',
        sign: -1,
        category: 'Positioning',
        rule: (s) => `${pts(W.outOfPlay * 10, s)} per 10 s, up to ×5 when they’re threatening`,
        info: 'Time spent far upfield and not coming back while the ball was in your end. Rotating back at speed doesn’t count.',
        more: 'Time spent upfield of the ball, over 2,000 uu away and not driving back, while the ball was in your defensive third (or your half with the opponents threatening). Rotating back at speed doesn’t count; being on the ball doesn’t count; time away from the controls doesn’t count. Episodes under a second are ignored.',
        color: '#ff8a5c'
    },
    {
        key: 'doubleCommit',
        label: 'Double commits',
        one: 'double commit',
        sign: -1,
        category: 'Positioning',
        rule: (s) => `${pts(W.doubleCommit, s)}, ${pts(W.doubleCommit + W.doubleCommitGoal, s)} if they scored`,
        info: 'You and a teammate both went for the same ball and they came away with it. Charged to whoever was later. Pinches don’t count.',
        more: `You and a teammate both went for the same ball (both within ${TEAMPLAY.goingDist} uu, closing on it and pointed at it, or bumping into each other right at it), at least one of you actually committed (jumped or flipped into it), you’d both have got there within ${W.arriveTie} seconds of each other (by time to the ball), and the opponents came away with it. Charged to whoever touched it second or, if not both did, whoever would have arrived later. Two teammates hitting it together on purpose (a pinch: from different angles, the ball flying off faster and somewhere useful) is a team play, never a double commit.`,
        color: '#ff8a5c'
    },
    {
        key: 'spacing',
        label: 'Support spacing',
        one: 'unrecoverable support position',
        sign: -1,
        category: 'Positioning',
        rule: (s) => `${pts(W.spacingShot, s)} → shot · ${pts(W.spacingGoal, s)} → goal, at most ${pts(W.spacingCap, s)} a game`,
        info: 'Your teammate lost a challenge, they shot or scored, and you were too far off to pick up the loose ball. Sitting back as cover isn’t charged.',
        more: `Your teammate challenged and lost it, the opponents shot or scored before your team touched it again, and you were too slow to the loose ball: your time to reach it was over ${W.supportLagMax} second behind the nearest opponent’s. Sitting goal-side near your own goal is cover, not a failure, and isn’t charged. The moment says why it was slow: right on top of the challenge, miles away, or upfield of the ball.`,
        color: '#ff8a5c'
    },
    {
        key: 'overcommit',
        label: 'Over-committed as last back',
        one: 'last-man over-commit',
        sign: -1,
        category: 'Positioning',
        rule: (s) => `${pts(W.overcommit, s)}, ${pts(W.overcommit + W.overcommitGoal, s)} if they scored`,
        info: 'As last back you stepped up, lost the challenge with nobody behind you, and they got a shot or big chance. Flipping in costs more.',
        more: `You were your team’s last defender, stepped up out of your third to challenge, lost it, nobody was back, and the opponents got a shot or a big chance. Flipping into it as last back is the bigger gamble (×${W.commitFlip}); a grounded, low challenge costs less (×${W.commitLow}). Lost 50/50s as last back are weighed the same way.`,
        color: '#ff5d6c'
    },
    {
        key: 'caughtOut',
        label: 'Caught upfield',
        one: 'goal conceded while caught upfield',
        sign: -1,
        category: 'Defending',
        rule: (s) => `${pts(W.caughtOut, s)} per goal`,
        info: 'A goal against while you were stranded way ahead of the ball and not getting back. Rotating back hard doesn’t count.',
        more: 'A goal scored against you while you were stranded well ahead of the ball (1,200+ uu), far from your goal and the play, and not getting back: driving away from your goal or barely retreating, or so far upfield it didn’t matter. Rotating back hard doesn’t count, nor does being away from the controls.',
        color: '#ff8a5c'
    },
    {
        key: 'lastBack',
        label: 'Beaten as last back',
        one: 'goal conceded as last back',
        sign: -1,
        category: 'Defending',
        rule: (s) => `${pts(W.lastBackBase, s)} (out of reach) to ${pts(W.lastBackBase + W.lastBackSoft, s)} (you could have got there first)`,
        info: 'Goals against while you were nearest your goal, judged on how reachable the shot was. Soft goals cost the most, unstoppable ones almost nothing.',
        more: 'Goals scored while you were the defender nearest your goal, judged on the strike itself: from where it actually crossed the line (the game’s own goal feed) and how soon you could have reached the ball’s path. If you could have got there half a second or more before the ball, it was a soft goal and costs the most; if it was half a second or more out of your reach it costs almost nothing. Without that data, it’s judged on how likely the shot was to go in once struck.',
        color: '#ff5d6c'
    },
    {
        key: 'whiff',
        label: 'Whiffs',
        one: 'whiff',
        sign: -1,
        category: 'Duels',
        rule: (s) => `${pts(W.whiff, s)}, ${pts(W.whiffOwnThird, s)} in your third, more if it led to a shot`,
        info: 'Jumping or flipping at the ball and missing it completely. Faking without leaving the ground, or missing right after a bump, isn’t charged.',
        more: 'Going for the ball and missing it completely: a committed attempt (you jumped or flipped at it). Closing down without leaving the ground is a fake, not a whiff, and isn’t charged; neither is a miss right after you were bumped (from the game’s own bump feed).',
        color: '#fb7185'
    },
    {
        key: 'aerial',
        label: 'Wasted aerials',
        one: 'wasted aerial',
        sign: -1,
        category: 'Movement & recovery',
        experimental: true,
        rule: (s) => `${pts(W.aerial, s)} each, at most ${pts(W.aerialCap, s)} a game`,
        info: 'Going up for the ball, never touching it, and their chances rising while you came down: a speculative aerial that took you out of the play.',
        more: `Going up for the ball (${W.aerialHeight}+ uu off the ground, heading at it) and never touching it, while the opponents’ chance of scoring rose by ${Math.round(W.aerialRise * 100)}%+ before you were back down: a speculative aerial that took you out of the play. A whiff already charged for the same flight isn’t charged twice; a teammate getting there instead isn’t a waste.`,
        color: '#fb7185'
    },
    {
        key: 'demoed',
        label: 'Demoed',
        one: 'time demoed',
        sign: -1,
        category: 'Duels',
        rule: (s) => `${pts(W.demoed, s)}, ${pts(W.demoed + W.demoedGoal, s)} if they scored while you respawned`,
        info: 'Getting demolished, which costs much more when the opponents score while you’re out of the game.',
        color: '#f472b6'
    }
];

/** One goal against costs any one player at most this much, everything in its build-up together (shown on screen with the calibration scale). */
export const GOAL_BLAME_CAP = W.goalBlameCap;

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
    { key: 'won', points: 0.02, count: (p) => p.fiftyWins },
    { key: 'won', points: -0.025, count: (p) => p.fiftyLosses },
    { key: 'lastBack', points: -0.22, count: (p) => p.concededLastBack },
    { key: 'caughtOut', points: -0.18, count: (p) => p.caughtAhead },
    { key: 'boost', points: -0.08, count: (p) => p.concededLowBoost },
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

/** Stored moment (see Moment in rating/plays.ts, with `w` as a GamePlayer id). Older games may carry legacy kinds. */
export interface StoredMoment {
    t: number;
    k: MomentKind | LegacyKind;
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
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    // Games analysed before 50/50s and empty tank were folded in: merge their lines.
    const raw = v as Record<string, number>;
    if (!Object.keys(raw).some((k) => k in LEGACY_KINDS)) return raw;
    const out: Record<string, number> = {};
    for (const [k, x] of Object.entries(raw)) {
        const key = LEGACY_KINDS[k as LegacyKind] ?? k;
        out[key] = (out[key] ?? 0) + x;
    }
    return out;
}

/** A stored moment in today's categories (legacy 50/50 and empty-tank moments keep their detail in `why`). */
function canonicalMoment(m: StoredMoment): { k: MomentKind; why?: string } {
    if (m.k === 'fifty') return { k: 'won', why: `fifty-${m.why ?? ''}` };
    if (m.k === 'emptyTank') return { k: 'boost', why: m.why === 'goal' ? 'empty-goal' : 'empty' };
    return { k: m.k, why: m.why };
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

/** Multiplier for one line: learned weights apply to play-by-play lines only. */
const weightOf = (weights: Record<string, number> | undefined, key: string, v2: boolean) => (v2 ? (weights?.[key] ?? 1) : 1);

/** Sum of uncalibrated points for one game, time-scaled, with learned `weights` applied (what calibration is fitted on). */
export function rawPoints(p: RatingInput, durationSeconds: number, weights?: Record<string, number>): number {
    const v2 = partsOf(p);
    const parts = v2 ?? legacyParts(p);
    let raw = 0;
    for (const [k, v] of Object.entries(parts)) raw += v * weightOf(weights, k, !!v2);
    return raw * timeScale(durationSeconds);
}

/** Time-scaled raw points per line (unweighted): what the weight learner works on. */
export function scaledParts(p: RatingInput, durationSeconds: number): Record<string, number> | null {
    const parts = partsOf(p);
    if (!parts) return null;
    const ts = timeScale(durationSeconds);
    return Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v * ts]));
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
    const canon = stored?.map((m) => ({ ...m, ...canonicalMoment(m) }));
    if (canon) for (const m of canon) counts[m.k] = (counts[m.k] ?? 0) + 1;
    const plus: RatingLine[] = [];
    const minus: RatingLine[] = [];
    let r = c.start;
    for (const [key, raw] of Object.entries(parts)) {
        const points = raw * scale * weightOf(cal.weights, key, !!v2parts);
        if (Math.abs(points) < 0.005) continue;
        r += points;
        const label = RATING_EVENT.get(key)?.label ?? key;
        (points >= 0 ? plus : minus).push({ key, label, count: counts[key] ?? 0, points });
    }
    plus.sort((a, b) => b.points - a.points);
    minus.sort((a, b) => a.points - b.points);
    const moments = canon?.map((m) => ({ t: m.t, key: m.k, points: m.d * scale * weightOf(cal.weights, m.k, !!v2parts), why: m.why, with: m.w, v: m.v, dur: m.dur }));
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

const KICKOFF_TECH: Record<string, string> = { speedflip: 'speed flip', frontflip: 'front flip', plain: 'no early flip' };

/** Plain-English line for one moment, e.g. "Gave the ball away in your own third". */
export function momentText(m: Pick<RatedMoment, 'key' | 'why' | 'dur' | 'v'>, withName?: string | null): string {
    const w = withName ? ` (${withName})` : '';
    switch (m.key) {
        case 'goal': {
            if (m.why === 'og') return 'Goal (put in by a defender)';
            if (m.why === 'tapin') return 'Goal · touched in a ball that was already going in';
            if (m.why?.startsWith('stolen')) {
                const ps = Number.parseInt(m.why.slice(6), 10);
                return `Goal credit · your shot was going in before a teammate touched it in${m.v != null ? ` (${Math.round(m.v * 100)}% chance${Number.isFinite(ps) ? `, ${ps}% once struck` : ''})` : ''}`;
            }
            const post = m.why?.startsWith('post') ? Number.parseInt(m.why.slice(4), 10) : null;
            if (m.v == null) return 'Goal';
            return `Goal · ${Math.round(m.v * 100)}% chance${post != null && Number.isFinite(post) ? `, ${post}% once struck` : ' before the strike'}`;
        }
        case 'decisive':
            return m.why === 'winner' ? 'Game-winning goal' : 'Equalizer';
        case 'assist':
            return m.v != null ? `Assist · set up a ${Math.round(m.v * 100)}% chance` : 'Assist';
        case 'shot': {
            const post = m.why?.startsWith('post') ? Number.parseInt(m.why.slice(4), 10) : null;
            if (m.why?.endsWith('-off')) return `Shot that didn’t go in · ${m.v != null ? `${Math.round(m.v * 100)}% chance, ` : ''}heading wide of the frame`;
            return m.v != null && post != null && Number.isFinite(post)
                ? `Shot that didn’t go in · ${Math.round(m.v * 100)}% chance, ${post}% once struck`
                : 'Shot that didn’t go in';
        }
        case 'save':
            return m.why === 'psxg' && m.v != null ? `Save · the shot was ${Math.round(m.v * 100)}% to go in (PSxG)` : 'Save';
        case 'created':
            return 'Created danger';
        case 'cleared':
            return 'Cleared danger';
        case 'won': {
            if (m.why?.startsWith('fifty-')) {
                const f = m.why.slice(6);
                return f.startsWith('won')
                    ? `Won a 50/50${f === 'won-def' ? ' in your third' : ''}`
                    : `Lost a 50/50${f.includes('def') ? ' in your third' : ''}${f.endsWith('shot') ? ', led to a shot' : ''}`;
            }
            return `Won the ball${m.why === 'def' ? ' in your own third' : m.why === 'off' ? ' high up the pitch' : ''}${w}`;
        }
        case 'demo':
            return `Demo${w}${m.why === 'chance' ? ' that led to a chance' : m.why === 'involved' ? ' on a player in the play' : ''}${m.v != null ? ` · they had ${m.v} boost` : ''}`;
        case 'boost':
            if (m.why === 'empty-goal') return 'Under 10 boost when they scored';
            if (m.why === 'empty') return `Last back on an empty tank for ${m.dur?.toFixed(1) ?? '?'}s`;
            if (m.why === 'supersonic') return `Boosted at top speed for ${m.dur?.toFixed(1) ?? '?'}s`;
            return m.why === 'overfill' ? `Wasted ${m.v ?? ''} boost grabbing a big pad` : m.why === 'steal-big' ? 'Stole their big boost' : 'Stole a small pad';
        case 'result':
            return m.why === 'win' ? 'Win' : 'Loss';
        case 'turnover':
            return `Gave the ball away${m.why === 'def' ? ' in your own third' : m.why === 'mid' ? ' in midfield' : ' upfield'}${w}`;
        case 'error':
            if (m.why?.startsWith('deflect')) return `Deflected it toward your own goal${m.why === 'deflect-goal' ? ', it went in' : ''}`;
            return m.why === 'goal' ? 'Error leading to a goal' : 'Error leading to a shot';
        case 'looseTouch':
            return `Loose touch${m.why === 'pressed' ? ' under pressure' : m.why === 'free' ? ' with time on the ball' : ''}`;
        case 'read':
            return `Read the play${w}: jumped early${m.dur != null ? ` (${m.dur.toFixed(1)}s before contact)` : ''} into a ${m.why === 'shot' ? 'shot' : m.why === 'pass' ? 'pass' : 'dangerous touch'}`;
        case 'setup':
            if (m.why === 'buildup') return `Started the move for a shot${w}${m.v != null ? ` · ${Math.round(m.v * 100)}% chance` : ''}`;
            return `Set up a ${m.why === 'goal' ? 'goal' : 'shot'}${w}${m.v != null ? ` · ${Math.round(m.v * 100)}% chance` : ''}`;
        case 'defence':
            if (m.why === 'fake') return `Faked the challenge and forced a bad touch${w}`;
            return m.why === 'stall' ? `Shadowed their attack for ${m.dur?.toFixed(1) ?? '?'}s${w}` : `Held up a dangerous attack${m.v != null ? ` (${Math.round(m.v * 100)}% chance)` : ''}`;
        case 'possession':
            if (m.why === 'pass') return `Pass under pressure${w}`;
            if (m.why === 'first-touch') return `Controlled a fast ball under pressure${m.v != null ? ` (an opponent ${m.v.toFixed(1)}s away)` : ''}`;
            if (m.why === 'free-giveaway') return `Gave it away with nobody on you${w}`;
            if (m.why === 'clear-wide') return 'Cleared it wide';
            return `Cleared it through the middle${w}`;
        case 'kickoff': {
            if (m.why === 'goal-taker') return 'Lost the kickoff, they scored';
            if (m.why === 'goal-support') return 'Out of position on the kickoff, they scored';
            if (m.why === 'support-won') return 'Won the race to the ball after the kickoff';
            if (m.why === 'support-lost') return `Lost the race to the ball after the kickoff${w}`;
            const [res, tech, react] = (m.why ?? '').split(':');
            const ms = react?.startsWith('r') ? Number(react.slice(1)) : null;
            const how = [
                tech && KICKOFF_TECH[tech],
                ms != null && Number.isFinite(ms) ? `reacted in ${(ms / 1000).toFixed(2)}s` : null,
                m.dur != null ? `first touch ${m.dur.toFixed(1)}s` : null
            ]
                .filter(Boolean)
                .join(', ');
            return `${res === 'won' ? 'Won the kickoff' : 'Lost the kickoff'}${how ? ` · ${how}` : ''}`;
        }
        case 'spacing': {
            const how = m.why?.startsWith('close')
                ? 'too close behind'
                : m.why?.startsWith('far')
                  ? 'too far away'
                  : m.why?.startsWith('ahead')
                    ? 'upfield of the ball'
                    : 'too slow to the loose ball';
            const lag = m.v != null ? ` (${m.v.toFixed(1)}s behind them)` : '';
            return `Support ${how}${lag} when your teammate lost it${w}${m.why?.endsWith('goal') ? ', they scored' : ', they shot'}`;
        }
        case 'recovery':
            return m.why === 'fast' ? `Back in the play in ${m.dur?.toFixed(1) ?? '?'}s` : `Slow to recover (${m.dur?.toFixed(1) ?? '?'}s)`;
        case 'outOfPlay':
            return `Out of the play for ${m.dur?.toFixed(1) ?? '?'}s with the ball in your end`;
        case 'clear': {
            const rough = m.why?.endsWith('-rough') ? ' (rough: off a wall)' : '';
            if (m.why?.startsWith('clear-mouth')) return `Cleared it across your own goal mouth${rough}`;
            if (m.why?.startsWith('clear-central')) return `Cleared it down the middle, they got there first${rough}`;
            return `${m.why?.startsWith('clear-long') ? 'Long clear' : 'Cleared it wide'}, ${m.v != null && m.v > 0 ? `your team there ${m.v.toFixed(1)}s first` : 'safe'}${rough}`;
        }
        case 'firstToBall':
            if (m.why === 'stole') return `First to a loose ball${w}${m.v != null ? ` from ${m.v.toFixed(1)}s behind` : ''}`;
            return `Beaten to a loose ball${w}${m.v != null ? ` you were ${m.v.toFixed(1)}s closer to` : ''}${m.why === 'beaten-def' ? ', in your third' : ''}`;
        case 'bump':
            return `Bumped ${m.why === 'last' ? 'their last defender' : 'the player on the ball'}${w}, a teammate shot`;
        case 'aerial':
            return `Wasted aerial${m.dur != null ? ` (${m.dur.toFixed(1)}s in the air)` : ''}, their chance rose ${m.v != null ? `${Math.round(m.v * 100)}%` : ''}`;
        case 'afk':
            return `Away from the controls for ${m.dur?.toFixed(1) ?? '?'}s (no points)`;
        case 'doubleCommit':
            return `Double commit${w}${m.why?.includes('goal') ? ', they scored' : m.why?.includes('shot') ? ', they shot' : ''}${m.v != null ? ` · you’d have arrived ${m.v.toFixed(1)}s after them` : ''}`;
        case 'overcommit':
            return `Over-committed as last back${m.why?.endsWith('flip') ? ' (flipped in)' : m.why?.endsWith('low') ? ' (grounded challenge)' : ''}${m.why?.startsWith('goal') ? ', they scored' : ', they got a chance'}`;
        case 'caughtOut':
            if (m.why === 'away') return 'Caught upfield when they scored · away from the controls, not charged';
            return m.why === 'bumped' ? 'Caught upfield when they scored · bumped just before, not charged' : 'Caught upfield when they scored';
        case 'lastBack': {
            const reach = m.why?.startsWith('reach') ? Number(m.why.slice(5)) : null;
            const base =
                reach != null && Number.isFinite(reach)
                    ? `Beaten as last back · ${reach >= 0 ? `you could have got there ${reach.toFixed(1)}s before the ball` : `${(-reach).toFixed(1)}s out of your reach`}`
                    : m.v != null
                      ? `Beaten as last back (${Math.round(m.v * 100)}% to go in once struck)`
                      : 'Beaten as last back';
            return m.why === 'bumped' ? `${base} · bumped just before, not charged` : base;
        }
        case 'whiff':
            return `Whiffed${m.why?.startsWith('def') ? ' in your third' : ''}${m.why?.includes('shot') ? ', led to a shot' : ''}${m.why?.endsWith('bumped') ? ' · bumped just before, not charged' : ''}`;
        case 'demoed':
            return `Demoed${w}${m.why === 'goal' ? ', they scored while you respawned' : ''}`;
        case 'bigMiss': {
            const near = m.why?.endsWith('-post') ? ', off the woodwork' : m.why?.endsWith('-near') ? ', just wide' : '';
            return m.why?.startsWith('open') ? `Missed an open net${near}` : `Missed a big chance${m.v != null ? ` (${Math.round(m.v * 100)}%)` : ''}${near}`;
        }
    }
}

/**
 * Bands for reading and colouring a rating. Calibrated so an ordinary game is
 * 7.0 with about a point either way: "Solid" (6.5–7.4) is the middle of the
 * pack, roughly the middle 40% of games; 7.5+ is a genuinely good game, under
 * 6.0 a poor one.
 */
export const RATING_SCALE = [
    { min: 9, label: 'World class', color: '#5b8cff' },
    { min: 8, label: 'Excellent', color: '#22c3a6' },
    { min: 7.5, label: 'Good', color: '#34d399' },
    { min: 6.5, label: 'Solid', color: '#a3c94a' },
    { min: 6, label: 'Below par', color: '#ffb02e' },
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

const band = (label: (typeof RATING_SCALE)[number]['label']) => RATING_SCALE.find((b) => b.label === label)!.min;

/** The short explainer (tooltips); RATING_MORE is the full version behind "More". */
export const RATING_INFO = `Match rating out of 10, built play by play from the replay: every touch, goal, save and mistake moves it. About ${RATING_TARGET_MEAN.toFixed(1)} is an ordinary game.`;

export const RATING_MORE = `Match rating out of 10, like football apps, built play by play from the replay. Every touch is valued by how much it changed the chance of your team scoring next versus theirs (a threat model trained on thousands of ranked games), goals, assists and saves add their own credit, defending without the ball, setting up chances, kickoffs and how you handle pressure are credited, and mistakes off the ball are charged when they happen: giving the ball away, being out of the play while the ball is in your end, double commits, over-committing as last back, being caught upfield or beaten on goals against, whiffs, and getting demoed before a goal. It’s calibrated on the group’s games so an ordinary game is about ${RATING_TARGET_MEAN.toFixed(1)} ("Solid", ${band('Solid').toFixed(1)}–${(band('Good') - 0.1).toFixed(1)}); ${band('Good').toFixed(1)}+ is good, ${band('Excellent')}+ excellent, under ${band('Below par')} poor. One goal against can cost any one player only so much, and goals are credited for the chance and the finish rather than for luck. Overtime is scaled back to five minutes.`
