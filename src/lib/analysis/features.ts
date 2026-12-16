/**
 * The per-game numbers the analysis works with. Counts are scaled to five
 * minutes (like the rating) so overtime doesn't inflate them; time stats are
 * shares of the time the player was tracked.
 */
import type { Prisma } from '@prisma/client';

export const LINE_SELECT = {
    id: true,
    gameId: true,
    playerId: true,
    team: true,
    won: true,
    rating: true,
    goals: true,
    assists: true,
    saves: true,
    shots: true,
    score: true,
    xg: true,
    passes: true,
    demos: true,
    demosTaken: true,
    bumps: true,
    touches: true,
    aerialTouches: true,
    fiftyWins: true,
    fiftyLosses: true,
    kickoffWins: true,
    kickoffLosses: true,
    boostStolen: true,
    bpm: true,
    avgBoost: true,
    avgSpeed: true,
    timeZeroBoost: true,
    trackedTime: true,
    timeSupersonic: true,
    timeLowAir: true,
    timeHighAir: true,
    timeDefThird: true,
    timeOffThird: true,
    timeBehindBall: true,
    timeFirstMan: true,
    timeSecondMan: true,
    timeThirdMan: true,
    timeHasPossession: true,
    whiffs: true,
    carryTime: true,
    concededLastBack: true,
    caughtAhead: true,
    concededLowBoost: true,
    winningGoals: true,
    clutchGoals: true
} satisfies Prisma.GamePlayerSelect;

export type RawLine = Prisma.GamePlayerGetPayload<{ select: typeof LINE_SELECT }>;

export interface Feature {
    key: string;
    label: string;
    /** Completes "When Ross … than usual". */
    more: string;
    /** How to show a value. */
    fmt: (v: number) => string;
    unit: string;
    get: (l: RawLine, duration: number) => number | null;
    /** Direct parts of the result (goals, rating…): left out of "what wins". */
    outcome?: boolean;
    /** Used for playstyle archetypes. */
    style?: boolean;
}

const per5 = (n: number, duration: number) => (n * 300) / Math.max(300, duration || 300);
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
const ratio = (a: number, b: number) => (a + b > 0 ? (a / (a + b)) * 100 : null);
const MPH = 0.0223694;

const f1 = (v: number) => v.toFixed(1);
const f2 = (v: number) => v.toFixed(2);
const pc = (v: number) => `${v.toFixed(0)}%`;

export const FEATURES: Feature[] = [
    { key: 'goals', label: 'Goals', more: 'scores more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.goals, d), outcome: true, style: true },
    { key: 'assists', label: 'Assists', more: 'assists more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.assists, d), outcome: true },
    { key: 'shots', label: 'Shots', more: 'takes more shots', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.shots, d), style: true },
    { key: 'xg', label: 'xG', more: 'creates more xG', fmt: f2, unit: 'per 5 min', get: (l, d) => (l.xg == null ? null : per5(l.xg, d)) },
    { key: 'saves', label: 'Saves', more: 'makes more saves', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.saves, d), style: true },
    { key: 'passes', label: 'Passes', more: 'passes more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.passes, d), style: true },
    { key: 'touches', label: 'Touches', more: 'touches the ball more', fmt: f1, unit: 'per 5 min', get: (l, d) => per5(l.touches, d) },
    { key: 'aerials', label: 'Aerial touches', more: 'plays more aerials', fmt: f1, unit: 'per 5 min', get: (l, d) => per5(l.aerialTouches, d) },
    { key: 'fifties', label: '50/50s won', more: 'wins more of their 50/50s', fmt: pc, unit: '% won', get: (l) => ratio(l.fiftyWins, l.fiftyLosses) },
    { key: 'kickoffs', label: 'Kickoffs won', more: 'wins more kickoffs', fmt: pc, unit: '% won', get: (l) => ratio(l.kickoffWins, l.kickoffLosses) },
    { key: 'demos', label: 'Demos', more: 'demos more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.demos, d), style: true },
    { key: 'demoed', label: 'Demoed', more: 'gets demoed more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.demosTaken, d) },
    { key: 'bumps', label: 'Bumps', more: 'bumps more', fmt: f1, unit: 'per 5 min', get: (l, d) => per5(l.bumps, d) },
    { key: 'stolen', label: 'Boost stolen', more: 'steals more boost', fmt: (v) => v.toFixed(0), unit: 'per 5 min', get: (l, d) => per5(l.boostStolen, d), style: true },
    { key: 'bpm', label: 'Boost per minute', more: 'burns more boost', fmt: (v) => v.toFixed(0), unit: 'BPM', get: (l) => l.bpm, style: true },
    { key: 'avgBoost', label: 'Average boost', more: 'sits on more boost', fmt: (v) => v.toFixed(0), unit: 'boost', get: (l) => l.avgBoost },
    { key: 'empty', label: 'Time on empty', more: 'spends more time on empty', fmt: pc, unit: '% of time', get: (l) => share(l.timeZeroBoost, l.trackedTime) },
    { key: 'speed', label: 'Average speed', more: 'drives faster', fmt: (v) => `${v.toFixed(0)} mph`, unit: 'mph', get: (l) => (l.trackedTime > 0 ? l.avgSpeed * MPH : null), style: true },
    { key: 'supersonic', label: 'Supersonic', more: 'spends more time supersonic', fmt: pc, unit: '% of time', get: (l) => share(l.timeSupersonic, l.trackedTime) },
    { key: 'air', label: 'Time in the air', more: 'spends more time in the air', fmt: pc, unit: '% of time', get: (l) => share(l.timeLowAir + l.timeHighAir, l.trackedTime), style: true },
    { key: 'defThird', label: 'Defensive third', more: 'spends more time in the defensive third', fmt: pc, unit: '% of time', get: (l) => share(l.timeDefThird, l.trackedTime), style: true },
    { key: 'offThird', label: 'Attacking third', more: 'spends more time in the attacking third', fmt: pc, unit: '% of time', get: (l) => share(l.timeOffThird, l.trackedTime) },
    { key: 'behind', label: 'Behind the ball', more: 'stays behind the ball more', fmt: pc, unit: '% of time', get: (l) => share(l.timeBehindBall, l.trackedTime) },
    {
        key: 'firstMan',
        label: 'Time first man',
        more: 'spends more time first man',
        fmt: pc,
        unit: '% of rotation',
        get: (l) => share(l.timeFirstMan, l.timeFirstMan + l.timeSecondMan + l.timeThirdMan),
        style: true
    },
    { key: 'possession', label: 'Possession', more: 'has the ball more', fmt: pc, unit: '% of time', get: (l) => share(l.timeHasPossession, l.trackedTime), style: true },
    { key: 'carry', label: 'Carry time', more: 'dribbles more', fmt: (v) => `${v.toFixed(1)}s`, unit: 's per 5 min', get: (l, d) => per5(l.carryTime, d) },
    { key: 'whiffs', label: 'Whiffs', more: 'whiffs more', fmt: f1, unit: 'per 5 min', get: (l, d) => per5(l.whiffs, d) },
    // Conceding stats: part of losing by definition, so kept out of "what wins".
    { key: 'lastBack', label: 'Beaten as last back', more: 'gets beaten as last back more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.concededLastBack, d), outcome: true },
    { key: 'caughtAhead', label: 'Caught upfield', more: 'gets caught upfield more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.caughtAhead, d), outcome: true },
    { key: 'lowBoostConceded', label: 'Conceded on empty', more: 'concedes on low boost more', fmt: f2, unit: 'per 5 min', get: (l, d) => per5(l.concededLowBoost, d), outcome: true }
];

export const FEATURE = Object.fromEntries(FEATURES.map((f) => [f.key, f])) as Record<string, Feature>;
