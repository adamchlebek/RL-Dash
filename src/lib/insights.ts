import { prisma } from './prisma';

/*
 * Deeper stats computed from every completed game: per-player deep dives
 * (playstyle, splits, teammates/rivals, career highs, trend), stat leaders
 * across the group, and duo chemistry. One query loads everything; the data
 * set is a friend group's private matches, so in-memory aggregation is fine.
 */

const playerSelect = {
    mvp: true,
    score: true,
    goals: true,
    assists: true,
    saves: true,
    shots: true,
    demoInflicted: true,
    demoTaken: true,
    boostBPM: true,
    boostAvgAmount: true,
    boostAmountStolen: true,
    boostPercentZeroBoost: true,
    boostPercentFullBoost: true,
    movementAvgSpeed: true,
    movementPercentSupersonicSpeed: true,
    movementPercentGround: true,
    movementPercentLowAir: true,
    movementPercentHighAir: true,
    movementCountPowerslide: true,
    movementTotalDistance: true,
    positioningPercentDefensiveThird: true,
    positioningPercentNeutralThird: true,
    positioningPercentOffensiveThird: true,
    positioningPercentBehindBall: true,
    positioningPercentMostBack: true,
    positioningPercentMostForward: true,
    positioningPercentClosestToBall: true,
    positioningAvgDistanceToBall: true,
    goalsAgainstWhileLastDefender: true,
    globalPlayer: { select: { id: true, name: true, imageUrl: true } }
} as const;

type Row = {
    [K in Exclude<keyof typeof playerSelect, 'globalPlayer' | 'mvp'>]: number | null;
} & {
    mvp: boolean | null;
    globalPlayer: { id: string; name: string; imageUrl: string | null };
};

interface GameSide {
    goals: number;
    players: Row[];
}

interface Game {
    id: string;
    date: Date;
    map: string;
    teamSize: number;
    duration: number;
    overtime: boolean;
    blue: GameSide;
    orange: GameSide;
}

async function loadGames(): Promise<Game[]> {
    const replays = await prisma.replay.findMany({
        where: {
            status: 'completed',
            date: { not: null },
            AND: [{ blueTeam: { isNot: null } }, { orangeTeam: { isNot: null } }]
        },
        select: {
            id: true,
            date: true,
            mapName: true,
            teamSize: true,
            duration: true,
            overtime: true,
            blueTeam: { select: { goals: true, players: { select: playerSelect } } },
            orangeTeam: { select: { goals: true, players: { select: playerSelect } } }
        },
        orderBy: { date: 'asc' }
    });

    return replays
        .filter((r) => r.blueTeam && r.orangeTeam && r.date)
        .map((r) => ({
            id: r.id,
            date: r.date!,
            map: r.mapName || 'Unknown',
            teamSize: r.teamSize || r.blueTeam!.players.length,
            duration: r.duration || 0,
            overtime: !!r.overtime,
            blue: { goals: r.blueTeam!.goals || 0, players: r.blueTeam!.players as Row[] },
            orange: { goals: r.orangeTeam!.goals || 0, players: r.orangeTeam!.players as Row[] }
        }));
}

/* ------------------------------------------------------------------ */
/* Per-player accumulation                                             */
/* ------------------------------------------------------------------ */

/** Averaged metrics (per game, or mean of per-game percentages). */
export interface PlayerAverages {
    score: number;
    goals: number;
    assists: number;
    saves: number;
    shots: number;
    demos: number;
    demosTaken: number;
    shootingPct: number;
    mvpRate: number;
    boostBpm: number;
    boostAvgAmount: number;
    boostStolen: number;
    zeroBoostPct: number;
    fullBoostPct: number;
    avgSpeed: number;
    supersonicPct: number;
    groundPct: number;
    lowAirPct: number;
    highAirPct: number;
    powerslides: number;
    distanceKm: number;
    defThirdPct: number;
    neutralThirdPct: number;
    offThirdPct: number;
    behindBallPct: number;
    mostBackPct: number;
    mostForwardPct: number;
    closestToBallPct: number;
    avgDistToBall: number;
    lastDefenderGoals: number;
}

type AvgKey = keyof PlayerAverages;

// Maps each averaged metric to its source column (per-game means).
const AVG_SOURCES: Partial<Record<AvgKey, keyof Row>> = {
    score: 'score',
    goals: 'goals',
    assists: 'assists',
    saves: 'saves',
    shots: 'shots',
    demos: 'demoInflicted',
    demosTaken: 'demoTaken',
    boostBpm: 'boostBPM',
    boostAvgAmount: 'boostAvgAmount',
    boostStolen: 'boostAmountStolen',
    zeroBoostPct: 'boostPercentZeroBoost',
    fullBoostPct: 'boostPercentFullBoost',
    avgSpeed: 'movementAvgSpeed',
    supersonicPct: 'movementPercentSupersonicSpeed',
    groundPct: 'movementPercentGround',
    lowAirPct: 'movementPercentLowAir',
    highAirPct: 'movementPercentHighAir',
    powerslides: 'movementCountPowerslide',
    defThirdPct: 'positioningPercentDefensiveThird',
    neutralThirdPct: 'positioningPercentNeutralThird',
    offThirdPct: 'positioningPercentOffensiveThird',
    behindBallPct: 'positioningPercentBehindBall',
    mostBackPct: 'positioningPercentMostBack',
    mostForwardPct: 'positioningPercentMostForward',
    closestToBallPct: 'positioningPercentClosestToBall',
    avgDistToBall: 'positioningAvgDistanceToBall',
    lastDefenderGoals: 'goalsAgainstWhileLastDefender'
};

class Acc {
    games = 0;
    wins = 0;
    mvps = 0;
    goals = 0;
    shots = 0;
    distance = 0;
    distanceN = 0;
    private sums = new Map<keyof Row, { sum: number; n: number }>();

    add(row: Row, won: boolean): void {
        this.games++;
        if (won) this.wins++;
        if (row.mvp) this.mvps++;
        this.goals += row.goals || 0;
        this.shots += row.shots || 0;
        if (row.movementTotalDistance != null) {
            this.distance += row.movementTotalDistance;
            this.distanceN++;
        }
        for (const col of Object.values(AVG_SOURCES)) {
            const v = row[col as keyof Row];
            if (typeof v !== 'number' || Number.isNaN(v)) continue;
            const s = this.sums.get(col!) ?? { sum: 0, n: 0 };
            s.sum += v;
            s.n++;
            this.sums.set(col!, s);
        }
    }

    averages(): PlayerAverages {
        const out = {} as PlayerAverages;
        for (const [key, col] of Object.entries(AVG_SOURCES) as [AvgKey, keyof Row][]) {
            const s = this.sums.get(col);
            out[key] = s && s.n > 0 ? s.sum / s.n : 0;
        }
        out.shootingPct = this.shots > 0 ? (this.goals / this.shots) * 100 : 0;
        out.mvpRate = this.games > 0 ? (this.mvps / this.games) * 100 : 0;
        // Ballchasing distance is in unreal units; 1 uu ≈ 1 cm.
        out.distanceKm = this.distanceN > 0 ? this.distance / this.distanceN / 100_000 : 0;
        return out;
    }
}

interface Split {
    label: string;
    games: number;
    wins: number;
    winRate: number;
}

const toSplit = (label: string, g: number, w: number): Split => ({
    label,
    games: g,
    wins: w,
    winRate: g > 0 ? (w / g) * 100 : 0
});

function sideOf(game: Game, playerId: string): 'blue' | 'orange' | null {
    if (game.blue.players.some((p) => p.globalPlayer.id === playerId)) return 'blue';
    if (game.orange.players.some((p) => p.globalPlayer.id === playerId)) return 'orange';
    return null;
}

/* ------------------------------------------------------------------ */
/* Days of the week                                                    */
/* ------------------------------------------------------------------ */

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** Validates an IANA timezone, falling back to UTC. */
export function safeTimeZone(tz: string | null | undefined): string {
    if (!tz) return 'UTC';
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return tz;
    } catch {
        return 'UTC';
    }
}

/**
 * Weekday a game was played on, in the viewer's timezone. Games are stored
 * in UTC, so an evening session in the Americas would otherwise land on
 * the next day.
 */
function weekdayFormatter(tz: string): (d: Date) => Weekday {
    const fmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: tz });
    return (d) => fmt.format(d) as Weekday;
}

/** Seven splits in Mon..Sun order, including days with no games. */
function weekdaySplits(m: Map<string, [number, number]>): Split[] {
    return WEEKDAYS.map((day) => {
        const [g, w] = m.get(day) ?? [0, 0];
        return toSplit(day, g, w);
    });
}

/* ------------------------------------------------------------------ */
/* Player insights                                                     */
/* ------------------------------------------------------------------ */

export interface PersonLink {
    id: string;
    name: string;
    imageUrl: string | null;
    games: number;
    wins: number;
    winRate: number;
}

export interface CareerHigh {
    label: string;
    value: number;
    gameId: string;
    date: string;
}

export interface TrendPoint {
    gameId: string;
    date: string;
    won: boolean;
    score: number;
    goals: number;
    /** Win rate over the trailing 10 games, 0..100 */
    rollingWinRate: number;
}

export interface PlayerInsights {
    player: { id: string; name: string; imageUrl: string | null };
    games: number;
    wins: number;
    averages: PlayerAverages;
    /** Group-wide averages for the same metrics, for comparison */
    groupAverages: PlayerAverages;
    /** Percentile rank among players with 3+ games, per metric (0..100, higher = more) */
    percentiles: Partial<Record<AvgKey, number>>;
    /** How many players the percentiles rank against (players with 3+ games); 0 if unranked */
    rankedOf: number;
    splits: {
        teamSize: Split[];
        color: Split[];
        maps: Split[];
        overtime: Split[];
        closeGames: Split[];
        /** Mon..Sun in the requested timezone; always 7 entries */
        weekdays: Split[];
    };
    teammates: PersonLink[];
    opponents: PersonLink[];
    careerHighs: CareerHigh[];
    trend: TrendPoint[];
    longestWinStreak: number;
    longestLossStreak: number;
}

const MIN_GAMES_FOR_RANK = 3;

function percentileRanks(target: string, accs: Map<string, Acc>): Partial<Record<AvgKey, number>> {
    const eligible = [...accs.entries()].filter(([, a]) => a.games >= MIN_GAMES_FOR_RANK);
    const mine = accs.get(target);
    if (!mine || eligible.length < 2 || mine.games < MIN_GAMES_FOR_RANK) return {};
    const avgs = eligible.map(([id, a]) => [id, a.averages()] as const);
    const myAvg = mine.averages();
    const out: Partial<Record<AvgKey, number>> = {};
    for (const key of Object.keys(myAvg) as AvgKey[]) {
        const below = avgs.filter(([id, a]) => id !== target && a[key] < myAvg[key]).length;
        out[key] = Math.round((below / (avgs.length - 1)) * 100);
    }
    return out;
}

export async function getPlayerInsights(
    playerId: string,
    timeZone = 'UTC'
): Promise<PlayerInsights | null> {
    const games = await loadGames();
    const weekdayOf = weekdayFormatter(safeTimeZone(timeZone));

    const all = new Map<string, Acc>();
    const group = new Acc();
    const mine = new Acc();
    let player: PlayerInsights['player'] | null = null;

    const sizeSplit = new Map<string, [number, number]>();
    const colorSplit = new Map<string, [number, number]>();
    const mapSplit = new Map<string, [number, number]>();
    const otSplit = new Map<string, [number, number]>();
    const closeSplit = new Map<string, [number, number]>();
    const daySplit = new Map<string, [number, number]>();
    const mates = new Map<string, PersonLink>();
    const opps = new Map<string, PersonLink>();
    const highs = new Map<string, CareerHigh>();
    const trend: TrendPoint[] = [];
    const results: boolean[] = [];

    const bump = (m: Map<string, [number, number]>, k: string, won: boolean) => {
        const v = m.get(k) ?? [0, 0];
        v[0]++;
        if (won) v[1]++;
        m.set(k, v);
    };
    const link = (m: Map<string, PersonLink>, p: Row, won: boolean) => {
        const l = m.get(p.globalPlayer.id) ?? {
            id: p.globalPlayer.id,
            name: p.globalPlayer.name,
            imageUrl: p.globalPlayer.imageUrl,
            games: 0,
            wins: 0,
            winRate: 0
        };
        l.games++;
        if (won) l.wins++;
        l.winRate = (l.wins / l.games) * 100;
        m.set(p.globalPlayer.id, l);
    };
    const high = (label: string, value: number | null, game: Game) => {
        if (value == null) return;
        const cur = highs.get(label);
        if (!cur || value > cur.value) {
            highs.set(label, { label, value, gameId: game.id, date: game.date.toISOString() });
        }
    };

    for (const game of games) {
        const blueWon = game.blue.goals > game.orange.goals;
        for (const [side, won] of [
            [game.blue, blueWon],
            [game.orange, !blueWon]
        ] as const) {
            for (const p of side.players) {
                const acc = all.get(p.globalPlayer.id) ?? new Acc();
                acc.add(p, won);
                all.set(p.globalPlayer.id, acc);
                group.add(p, won);
            }
        }

        const side = sideOf(game, playerId);
        if (!side) continue;
        const team = game[side];
        const other = side === 'blue' ? game.orange : game.blue;
        const won = team.goals > other.goals;
        const me = team.players.find((p) => p.globalPlayer.id === playerId)!;
        player = player ?? me.globalPlayer;

        mine.add(me, won);
        bump(sizeSplit, `${game.teamSize}v${game.teamSize}`, won);
        bump(colorSplit, side === 'blue' ? 'Blue' : 'Orange', won);
        bump(mapSplit, game.map, won);
        bump(otSplit, game.overtime ? 'Overtime' : 'Regulation', won);
        bump(daySplit, weekdayOf(game.date), won);
        bump(
            closeSplit,
            Math.abs(team.goals - other.goals) <= 1 ? 'One-goal games' : 'Decided by 2+',
            won
        );
        for (const t of team.players) if (t.globalPlayer.id !== playerId) link(mates, t, won);
        for (const o of other.players) link(opps, o, won);

        high('Score', me.score, game);
        high('Goals', me.goals, game);
        high('Assists', me.assists, game);
        high('Saves', me.saves, game);
        high('Shots', me.shots, game);
        high('Demos', me.demoInflicted, game);
        high('Boost stolen', me.boostAmountStolen, game);

        results.push(won);
        const last10 = results.slice(-10);
        trend.push({
            gameId: game.id,
            date: game.date.toISOString(),
            won,
            score: me.score || 0,
            goals: me.goals || 0,
            rollingWinRate: (last10.filter(Boolean).length / last10.length) * 100
        });
    }

    if (!player) {
        const gp = await prisma.globalPlayer.findUnique({
            where: { id: playerId },
            select: { id: true, name: true, imageUrl: true }
        });
        if (!gp) return null;
        player = gp;
    }

    let longestW = 0,
        longestL = 0,
        run = 0;
    for (let i = 0; i < results.length; i++) {
        run = i > 0 && results[i] === results[i - 1] ? run + 1 : 1;
        if (results[i]) longestW = Math.max(longestW, run);
        else longestL = Math.max(longestL, run);
    }

    const splits = (m: Map<string, [number, number]>) =>
        [...m.entries()].map(([k, [g, w]]) => toSplit(k, g, w)).sort((a, b) => b.games - a.games);

    return {
        player,
        games: mine.games,
        wins: mine.wins,
        averages: mine.averages(),
        groupAverages: group.averages(),
        percentiles: percentileRanks(playerId, all),
        rankedOf: [...all.values()].filter((x) => x.games >= MIN_GAMES_FOR_RANK).length,
        splits: {
            teamSize: splits(sizeSplit).sort((a, b) => a.label.localeCompare(b.label)),
            color: splits(colorSplit),
            maps: splits(mapSplit),
            overtime: splits(otSplit),
            closeGames: splits(closeSplit),
            weekdays: weekdaySplits(daySplit)
        },
        teammates: [...mates.values()].sort((a, b) => b.games - a.games),
        opponents: [...opps.values()].sort((a, b) => b.games - a.games),
        careerHighs: [...highs.values()],
        trend: trend.slice(-50),
        longestWinStreak: longestW,
        longestLossStreak: longestL
    };
}

/* ------------------------------------------------------------------ */
/* Stat leaders                                                        */
/* ------------------------------------------------------------------ */

export interface LeaderEntry {
    id: string;
    name: string;
    imageUrl: string | null;
    value: number;
    games: number;
}

export interface LeaderBoard {
    key: AvgKey;
    label: string;
    unit: '' | '%' | 'uu/s' | 'uu' | 'km';
    category: 'Offense' | 'Defense' | 'Boost' | 'Movement' | 'Positioning' | 'Aggression';
    /** true when a lower number is better (shown as such) */
    lowerIsBetter?: boolean;
    entries: LeaderEntry[];
}

const LEADER_DEFS: Omit<LeaderBoard, 'entries'>[] = [
    { key: 'score', label: 'Avg score', unit: '', category: 'Offense' },
    { key: 'goals', label: 'Goals / game', unit: '', category: 'Offense' },
    { key: 'shootingPct', label: 'Shooting %', unit: '%', category: 'Offense' },
    { key: 'assists', label: 'Assists / game', unit: '', category: 'Offense' },
    { key: 'mvpRate', label: 'MVP rate', unit: '%', category: 'Offense' },
    { key: 'saves', label: 'Saves / game', unit: '', category: 'Defense' },
    {
        key: 'lastDefenderGoals',
        label: 'Conceded as last man',
        unit: '',
        category: 'Defense',
        lowerIsBetter: true
    },
    { key: 'mostBackPct', label: 'Time as last man', unit: '%', category: 'Defense' },
    { key: 'boostBpm', label: 'Boost / minute', unit: '', category: 'Boost' },
    { key: 'boostStolen', label: 'Boost stolen / game', unit: '', category: 'Boost' },
    {
        key: 'zeroBoostPct',
        label: 'Time on 0 boost',
        unit: '%',
        category: 'Boost',
        lowerIsBetter: true
    },
    { key: 'avgSpeed', label: 'Avg speed', unit: 'uu/s', category: 'Movement' },
    { key: 'supersonicPct', label: 'Supersonic time', unit: '%', category: 'Movement' },
    { key: 'highAirPct', label: 'High air time', unit: '%', category: 'Movement' },
    { key: 'powerslides', label: 'Powerslides / game', unit: '', category: 'Movement' },
    { key: 'offThirdPct', label: 'Offensive third', unit: '%', category: 'Positioning' },
    { key: 'behindBallPct', label: 'Behind the ball', unit: '%', category: 'Positioning' },
    { key: 'closestToBallPct', label: 'Closest to ball', unit: '%', category: 'Positioning' },
    { key: 'demos', label: 'Demos / game', unit: '', category: 'Aggression' },
    {
        key: 'demosTaken',
        label: 'Demoed / game',
        unit: '',
        category: 'Aggression',
        lowerIsBetter: true
    }
];

export async function getStatLeaders(minGames = 3): Promise<LeaderBoard[]> {
    const games = await loadGames();
    const accs = new Map<string, { acc: Acc; who: Row['globalPlayer'] }>();
    for (const game of games) {
        const blueWon = game.blue.goals > game.orange.goals;
        for (const [side, won] of [
            [game.blue, blueWon],
            [game.orange, !blueWon]
        ] as const) {
            for (const p of side.players) {
                const e = accs.get(p.globalPlayer.id) ?? { acc: new Acc(), who: p.globalPlayer };
                e.acc.add(p, won);
                accs.set(p.globalPlayer.id, e);
            }
        }
    }

    const eligible = [...accs.values()].filter((e) => e.acc.games >= minGames);
    const rows = eligible.map((e) => ({ who: e.who, games: e.acc.games, avg: e.acc.averages() }));

    return LEADER_DEFS.map((def) => ({
        ...def,
        entries: rows
            .map((r) => ({
                id: r.who.id,
                name: r.who.name,
                imageUrl: r.who.imageUrl,
                value: r.avg[def.key],
                games: r.games
            }))
            .sort((a, b) => (def.lowerIsBetter ? a.value - b.value : b.value - a.value))
            .slice(0, 5)
    }));
}

/* ------------------------------------------------------------------ */
/* Chemistry (duos) and group trends                                   */
/* ------------------------------------------------------------------ */

export interface Duo {
    players: { id: string; name: string; imageUrl: string | null }[];
    games: number;
    wins: number;
    winRate: number;
    goalDiff: number;
}

export interface Chemistry {
    duos: Duo[];
    /** Games per week for the activity chart (most recent 26 weeks) */
    activity: { week: string; games: number }[];
    totals: {
        games: number;
        goals: number;
        overtimeGames: number;
        avgGoalsPerGame: number;
        avgDurationSec: number;
        blueWinRate: number;
        maps: { map: string; games: number }[];
    };
}

function weekStart(d: Date): string {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); // Monday
    return x.toISOString().slice(0, 10);
}

export async function getChemistry(minGames = 3): Promise<Chemistry> {
    const games = await loadGames();
    const duos = new Map<string, Duo>();
    const weeks = new Map<string, number>();
    const maps = new Map<string, number>();
    let goals = 0,
        ot = 0,
        dur = 0,
        blueWins = 0;

    for (const game of games) {
        const blueWon = game.blue.goals > game.orange.goals;
        goals += game.blue.goals + game.orange.goals;
        if (game.overtime) ot++;
        dur += game.duration;
        if (blueWon) blueWins++;
        weeks.set(weekStart(game.date), (weeks.get(weekStart(game.date)) ?? 0) + 1);
        maps.set(game.map, (maps.get(game.map) ?? 0) + 1);

        for (const [side, other, won] of [
            [game.blue, game.orange, blueWon],
            [game.orange, game.blue, !blueWon]
        ] as const) {
            const ps = side.players;
            for (let i = 0; i < ps.length; i++) {
                for (let j = i + 1; j < ps.length; j++) {
                    const pair = [ps[i].globalPlayer, ps[j].globalPlayer].sort((a, b) =>
                        a.id.localeCompare(b.id)
                    );
                    const key = pair.map((p) => p.id).join(':');
                    const d = duos.get(key) ?? {
                        players: pair,
                        games: 0,
                        wins: 0,
                        winRate: 0,
                        goalDiff: 0
                    };
                    d.games++;
                    if (won) d.wins++;
                    d.goalDiff += side.goals - other.goals;
                    d.winRate = (d.wins / d.games) * 100;
                    duos.set(key, d);
                }
            }
        }
    }

    // Fill in empty weeks so the activity chart has a continuous axis.
    const activity: Chemistry['activity'] = [];
    if (games.length) {
        const last = new Date(weekStart(games[games.length - 1].date));
        for (let i = 25; i >= 0; i--) {
            const d = new Date(last);
            d.setUTCDate(d.getUTCDate() - i * 7);
            const key = d.toISOString().slice(0, 10);
            activity.push({ week: key, games: weeks.get(key) ?? 0 });
        }
    }

    const n = games.length;
    return {
        duos: [...duos.values()]
            .filter((d) => d.games >= minGames)
            .sort((a, b) => b.winRate - a.winRate || b.games - a.games),
        activity,
        totals: {
            games: n,
            goals,
            overtimeGames: ot,
            avgGoalsPerGame: n ? goals / n : 0,
            avgDurationSec: n ? dur / n : 0,
            blueWinRate: n ? (blueWins / n) * 100 : 0,
            maps: [...maps.entries()]
                .map(([map, g]) => ({ map, games: g }))
                .sort((a, b) => b.games - a.games)
        }
    };
}

/* ------------------------------------------------------------------ */
/* Weekday breakdown across players                                    */
/* ------------------------------------------------------------------ */

export interface PlayerWeekdays {
    id: string;
    name: string;
    imageUrl: string | null;
    games: number;
    wins: number;
    /** Mon..Sun; always 7 entries */
    days: Split[];
    /** Best/worst day among days with at least `minGames` games; null if none qualify */
    best: Split | null;
    worst: Split | null;
}

export interface WeekdayBreakdown {
    timeZone: string;
    minGames: number;
    /** Games played per day, group-wide (each game counted once; win fields unused) */
    overall: Split[];
    players: PlayerWeekdays[];
}

export async function getWeekdayBreakdown(
    timeZone = 'UTC',
    minGames = 3
): Promise<WeekdayBreakdown> {
    const tz = safeTimeZone(timeZone);
    const weekdayOf = weekdayFormatter(tz);
    const games = await loadGames();

    const overall = new Map<string, [number, number]>();
    const per = new Map<
        string,
        {
            who: Row['globalPlayer'];
            days: Map<string, [number, number]>;
            games: number;
            wins: number;
        }
    >();

    for (const game of games) {
        const day = weekdayOf(game.date);
        const o = overall.get(day) ?? [0, 0];
        o[0]++;
        overall.set(day, o);

        const blueWon = game.blue.goals > game.orange.goals;
        for (const [side, won] of [
            [game.blue, blueWon],
            [game.orange, !blueWon]
        ] as const) {
            for (const p of side.players) {
                const e = per.get(p.globalPlayer.id) ?? {
                    who: p.globalPlayer,
                    days: new Map(),
                    games: 0,
                    wins: 0
                };
                e.games++;
                if (won) e.wins++;
                const d = e.days.get(day) ?? [0, 0];
                d[0]++;
                if (won) d[1]++;
                e.days.set(day, d);
                per.set(p.globalPlayer.id, e);
            }
        }
    }

    const players: PlayerWeekdays[] = [...per.values()]
        .map((e) => {
            const days = weekdaySplits(e.days);
            const eligible = days.filter((d) => d.games >= minGames);
            // Ties broken by sample size: more games = more convincing.
            const best = eligible.length
                ? eligible.reduce((a, b) =>
                      b.winRate > a.winRate || (b.winRate === a.winRate && b.games > a.games)
                          ? b
                          : a
                  )
                : null;
            const worst =
                eligible.length > 1
                    ? eligible.reduce((a, b) =>
                          b.winRate < a.winRate || (b.winRate === a.winRate && b.games > a.games)
                              ? b
                              : a
                      )
                    : null;
            return {
                id: e.who.id,
                name: e.who.name,
                imageUrl: e.who.imageUrl,
                games: e.games,
                wins: e.wins,
                days,
                best,
                worst: worst && best && worst.label === best.label ? null : worst
            };
        })
        .sort((a, b) => b.games - a.games);

    return { timeZone: tz, minGames, overall: weekdaySplits(overall), players };
}
