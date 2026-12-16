import type { LeaderPlayer } from '@/lib/leaderQueries';

/**
 * A leaderboard metric. `count` metrics follow the per-game / total toggle;
 * `rate` metrics are already normalised and ignore it.
 */
export interface Metric {
    key: string;
    label: string;
    hint?: string;
    kind: 'count' | 'rate';
    /** Raw total (count) or the rate itself. */
    value: (p: LeaderPlayer) => number | null;
    /** Formats the displayed number. `per` is true when a count is shown per game. */
    fmt: (v: number, per: boolean) => string;
    /** Lower is better (sorted ascending). */
    asc?: boolean;
    /** Values can be negative (goals − xG): bars diverge from zero. */
    signed?: boolean;
}

export interface MetricGroup {
    id: string;
    title: string;
    sub: string;
    tone: 'violet' | 'blue' | 'orange' | 'green' | 'red' | 'yellow' | 'pink' | 'cyan';
    metrics: Metric[];
}

const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const ofTime = (k: keyof LeaderPlayer['s']) => (p: LeaderPlayer) => share(p.s[k], p.s.trackedTime);

const cnt = (v: number, per: boolean) => (per ? v.toFixed(2) : Math.round(v).toLocaleString());
const cnt1 = (v: number, per: boolean) => (per ? v.toFixed(1) : Math.round(v).toLocaleString());
const pct = (v: number) => `${v.toFixed(0)}%`;
const pct1 = (v: number) => `${v.toFixed(1)}%`;
const signed = (v: number, per: boolean) => {
    const s = per ? v.toFixed(2) : v.toFixed(1);
    return v > 0 ? `+${s}` : s;
};

const count = (key: keyof LeaderPlayer['s'], label: string, extra: Partial<Metric> = {}): Metric => ({
    key,
    label,
    kind: 'count',
    value: (p) => p.s[key],
    fmt: cnt,
    ...extra
});

export const GROUPS: MetricGroup[] = [
    {
        id: 'scoring',
        title: 'Scoring',
        sub: 'Goals, shots and the scoreboard',
        tone: 'orange',
        metrics: [
            { key: 'winRate', label: 'Win rate', kind: 'rate', value: (p) => share(p.wins, p.games), fmt: pct },
            { key: 'mvps', label: 'MVPs', kind: 'count', value: (p) => p.mvps, fmt: cnt },
            count('score', 'Points', { fmt: (v, per) => (per ? v.toFixed(0) : Math.round(v).toLocaleString()) }),
            count('goals', 'Goals'),
            count('assists', 'Assists'),
            count('shots', 'Shots'),
            { key: 'shooting', label: 'Shooting %', hint: 'Goals per shot', kind: 'rate', value: (p) => share(p.s.goals, p.s.shots), fmt: pct }
        ]
    },
    {
        id: 'finishing',
        title: 'Finishing',
        sub: 'Expected goals, only from games with an xG model',
        tone: 'green',
        metrics: [
            { key: 'xg', label: 'Expected goals', kind: 'count', value: (p) => (p.xgGames ? p.xg : null), fmt: (v, per) => (per ? v.toFixed(2) : v.toFixed(1)) },
            {
                key: 'gMinusXg',
                label: 'Goals − xG',
                hint: 'Positive means finishing better than the chances suggest',
                kind: 'count',
                value: (p) => (p.xgGames ? p.xgGoals - p.xg : null),
                fmt: signed,
                signed: true
            },
            { key: 'conversion', label: 'Goals per xG', hint: 'Goals ÷ expected goals', kind: 'rate', value: (p) => (p.xg > 0 ? p.xgGoals / p.xg : null), fmt: (v) => `${v.toFixed(2)}×` }
        ]
    },
    {
        id: 'defense',
        title: 'Defense',
        sub: 'Keeping the ball out',
        tone: 'cyan',
        metrics: [
            count('saves', 'Saves'),
            { key: 'defThird', label: 'Defensive third', hint: 'Share of time in your own third', kind: 'rate', value: ofTime('timeDefThird'), fmt: pct },
            { key: 'lastMan', label: 'Last back', hint: 'Share of time as third man', kind: 'rate', value: ofTime('timeThirdMan'), fmt: pct }
        ]
    },
    {
        id: 'playmaking',
        title: 'Playmaking',
        sub: 'Moving the ball to teammates',
        tone: 'blue',
        metrics: [
            count('passes', 'Passes'),
            count('passesReceived', 'Passes received'),
            count('centers', 'Centers'),
            count('oneTimers', 'One-timers'),
            count('touches', 'Touches', { fmt: cnt1 }),
            { key: 'possession', label: 'Possession', hint: 'Share of live play while their team had possession of the ball', kind: 'rate', value: ofTime('timeHasPossession'), fmt: pct1 }
        ]
    },
    {
        id: 'duels',
        title: 'Duels',
        sub: '50/50s, kickoffs and contact',
        tone: 'pink',
        metrics: [
            { key: 'fifty', label: '50/50 win %', kind: 'rate', value: (p) => share(p.s.fiftyWins, p.s.fiftyWins + p.s.fiftyLosses), fmt: pct },
            { key: 'kickoff', label: 'Kickoff win %', kind: 'rate', value: (p) => share(p.s.kickoffWins, p.s.kickoffWins + p.s.kickoffLosses), fmt: pct },
            count('fiftyWins', '50/50s won'),
            count('bumps', 'Bumps'),
            count('demos', 'Demos'),
            count('demosTaken', 'Times demoed', { asc: true, hint: 'Fewest first' }),
            count('whiffs', 'Whiffs', { asc: true, hint: 'Fewest first' })
        ]
    },
    {
        id: 'boost',
        title: 'Boost',
        sub: 'Collection and management',
        tone: 'yellow',
        metrics: [
            { key: 'bpm', label: 'Boost per minute', kind: 'rate', value: (p) => (p.s.trackedTime ? p.bpmT / p.s.trackedTime : null), fmt: (v) => v.toFixed(0) },
            { key: 'avgBoost', label: 'Average boost', kind: 'rate', value: (p) => (p.s.trackedTime ? p.boostT / p.s.trackedTime : null), fmt: (v) => v.toFixed(0) },
            count('boostStolen', 'Boost stolen', { fmt: (v, per) => (per ? v.toFixed(0) : Math.round(v).toLocaleString()) }),
            count('bigPads', 'Big pads'),
            count('boostOverfill', 'Overfill', { asc: true, hint: 'Boost thrown away by picking up pads past 100 — least first', fmt: (v, per) => (per ? v.toFixed(0) : Math.round(v).toLocaleString()) }),
            { key: 'zeroBoost', label: 'Time on zero boost', hint: 'Least first', kind: 'rate', value: ofTime('timeZeroBoost'), fmt: pct1, asc: true }
        ]
    },
    {
        id: 'movement',
        title: 'Movement',
        sub: 'Speed and time off the ground',
        tone: 'violet',
        metrics: [
            { key: 'speed', label: 'Average speed', kind: 'rate', value: (p) => (p.s.trackedTime ? (p.speedT / p.s.trackedTime) * 0.0223694 : null), fmt: (v) => `${v.toFixed(0)} mph` },
            { key: 'supersonic', label: 'Supersonic', hint: 'Share of time at max speed', kind: 'rate', value: ofTime('timeSupersonic'), fmt: pct1 },
            { key: 'air', label: 'In the air', kind: 'rate', value: (p) => share(p.s.timeLowAir + p.s.timeHighAir, p.s.trackedTime), fmt: pct1 },
            count('powerslides', 'Powerslides', { fmt: cnt1 }),
            { key: 'distance', label: 'Distance', kind: 'count', value: (p) => p.s.distance / 160_934.4, fmt: (v, per) => `${v.toFixed(per ? 2 : 1)} mi` }
        ]
    },
    {
        id: 'positioning',
        title: 'Positioning',
        sub: 'Where on the field and in the rotation',
        tone: 'blue',
        metrics: [
            { key: 'offThird', label: 'Attacking third', kind: 'rate', value: ofTime('timeOffThird'), fmt: pct },
            { key: 'midThird', label: 'Midfield', kind: 'rate', value: ofTime('timeNeutralThird'), fmt: pct },
            { key: 'behind', label: 'Behind the ball', kind: 'rate', value: ofTime('timeBehindBall'), fmt: pct },
            { key: 'first', label: 'First man', kind: 'rate', value: ofTime('timeFirstMan'), fmt: pct },
            { key: 'second', label: 'Second man', kind: 'rate', value: ofTime('timeSecondMan'), fmt: pct }
        ]
    },
    {
        id: 'mechanics',
        title: 'Mechanics',
        sub: 'The fancy stuff',
        tone: 'pink',
        metrics: [
            count('flicks', 'Flicks'),
            count('flipResets', 'Flip resets'),
            count('airDribbles', 'Air dribbles'),
            count('wavedashes', 'Wavedashes'),
            count('speedFlips', 'Speed flips'),
            count('aerialTouches', 'Aerial touches', { fmt: cnt1 }),
            count('hardHits', 'Hard hits', { fmt: cnt1 })
        ]
    }
];

/** Plain-language explanations for anything that isn't self-explanatory. */
const HINTS: Record<string, string> = {
    winRate: 'Share of games won.',
    mvps: "Games where this player had the top score on the winning team.",
    score: 'In-game points from goals, saves, shots, touches and so on.',
    shooting: 'Goals divided by shots on target.',
    xg: 'Expected goals: how many goals the shots taken would produce on average, based on where they were taken from, ball speed and defender positions. Only counted in games where the xG model ran.',
    gMinusXg: 'Goals scored minus expected goals. Positive means finishing better than the quality of the chances suggests; negative means missing chances you usually score.',
    conversion: 'Goals scored for every 1.0 of expected goals. Above 1× is clinical finishing.',
    saves: 'Shots on target stopped from going in.',
    defThird: 'Share of time spent in your own defensive third of the field.',
    lastMan: 'Share of time as the third man: the teammate furthest back, covering goal. Rotation roles are only meaningful in 2s and 3s.',
    passes: 'Touches that go straight to a teammate, who touches it next without an opponent in between.',
    passesReceived: 'Times a teammate passed the ball to this player.',
    centers: 'Touches that send the ball from the side into the middle of the attacking half, setting up a teammate.',
    oneTimers: 'Shots hit first-time straight off a pass, without settling the ball.',
    touches: 'Every contact with the ball.',
    possession: 'Share of time this player had the ball under their control.',
    fifty: 'A 50/50 is when a player and an opponent hit the ball at almost the same moment. Won means the ball went your way.',
    kickoff: 'Share of contested kickoffs this player won, meaning their side came away with the ball.',
    fiftyWins: 'Number of 50/50 challenges won.',
    bumps: 'Hitting an opponent with your car without demolishing them.',
    demos: 'Opponents demolished by hitting them at supersonic speed.',
    demosTaken: 'Times this player was demolished. Fewest first.',
    whiffs: 'Attempts to hit the ball that missed it entirely while it was right there. Fewest first.',
    bpm: 'Boost collected per minute of play.',
    avgBoost: 'Average amount of boost held, 0 to 100.',
    boostStolen: 'Boost collected from pads on the opponent’s half of the field.',
    bigPads: 'Full 100-boost pads collected.',
    boostOverfill: 'Boost wasted by picking up a pad while already nearly full (e.g. taking a big pad at 80 wastes 80). Least first.',
    zeroBoost: 'Share of time with an empty tank. Least first.',
    speed: 'Average driving speed while on the field.',
    supersonic: 'Share of time at max (supersonic) speed.',
    air: 'Share of time off the ground: jumping, aerials and flying.',
    powerslides: 'Handbrake slides, used to turn sharply.',
    distance: 'Distance driven.',
    offThird: 'Share of time in the opponent’s third of the field.',
    midThird: 'Share of time in the middle third of the field.',
    behind: 'Share of time between the ball and your own goal. Being goal-side is usually the safer position.',
    first: 'Share of time as first man: the teammate closest to the ball and the one challenging it.',
    second: 'Share of time as second man: the support player between the attacker and the last back.',
    flicks: 'Dribbling the ball on the roof then dodging to launch it.',
    flipResets: 'Touching the ball with all four wheels in the air to regain a flip.',
    airDribbles: 'Carrying the ball through the air with repeated touches.',
    wavedashes: 'Landing with a dodge to get a quick speed boost on the ground.',
    speedFlips: 'Cancelled diagonal flips used for the fastest possible acceleration, mainly on kickoffs.',
    aerialTouches: 'Touches made while airborne.',
    hardHits: 'Powerful touches that send the ball off at high speed.'
};

for (const g of GROUPS) for (const m of g.metrics) m.hint = HINTS[m.key] ?? m.hint;

export interface RankedRow {
    p: LeaderPlayer;
    v: number;
    display: string;
}

/** Ranked list of every qualifying player for a metric. */
export function rank(m: Metric, players: LeaderPlayer[], perGame: boolean): RankedRow[] {
    const per = perGame && m.kind === 'count';
    return players
        .map((p) => {
            const raw = m.value(p);
            if (raw == null || !Number.isFinite(raw)) return null;
            const games = m.key === 'xg' || m.key === 'gMinusXg' ? p.xgGames : p.games;
            const v = per ? (games ? raw / games : 0) : raw;
            return { p, v, display: m.fmt(v, per) };
        })
        .filter((r): r is RankedRow => r !== null)
        .sort((a, b) => (m.asc ? a.v - b.v : b.v - a.v) || b.p.games - a.p.games);
}
