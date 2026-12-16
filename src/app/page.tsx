import { Children } from 'react';
import Link from 'next/link';
import {
    Activity,
    AlarmClock,
    ArrowDownToLine,
    ArrowLeftRight,
    Award,
    BatteryFull,
    BatteryLow,
    BatteryMedium,
    BatteryWarning,
    Bomb,
    BrickWall,
    CalendarDays,
    Car,
    Circle,
    CircleGauge,
    Clock,
    Cloud,
    CornerUpLeft,
    Crosshair,
    Crown,
    Dribbble,
    Droplets,
    FastForward,
    Flame,
    FlipVertical2,
    Footprints,
    Fuel,
    Gauge,
    Ghost,
    Goal,
    Hammer,
    Hand,
    HeartHandshake,
    Hourglass,
    Layers,
    Magnet,
    Medal,
    Merge,
    MoveUpRight,
    Orbit,
    Percent,
    Plane,
    Rabbit,
    Radar,
    Repeat,
    Repeat2,
    Rocket,
    RotateCcw,
    ScanEye,
    Send,
    Shield,
    ShieldAlert,
    ShieldCheck,
    Siren,
    Skull,
    Snowflake,
    Sparkles,
    Spline,
    Star,
    Swords,
    Target,
    ThumbsDown,
    Timer,
    TrendingUp,
    Trophy,
    Users,
    Volleyball,
    Wind,
    Zap
} from 'lucide-react';
import { emptyInsightSums, getInsightSums, getOverview, type Mode, type PlayerAgg, type TeamAgg } from '@/lib/aggregate';
import { getLeaderData, safeTimeZone } from '@/lib/leaderQueries';
import { getRecentGames } from '@/lib/queries';
import { getGoalProfiles, getSeriesCareers, getSessions } from '@/lib/insights';
import { RATING_INFO } from '@/lib/rating';
import { miles, mph } from '@/lib/format';
import { SeriesCareerTable } from '@/components/sessions/SeriesCareerTable';
import { GoalStyles } from '@/components/overview/GoalStyles';
import { LatestNight } from '@/components/overview/LatestNight';
import { DuoTable, HeadToHead, WeekdayHeatmap } from '@/components/leaders/Social';
import { TimeZoneSync } from '@/components/leaders/TimeZoneSync';
import { SectionNav } from '@/components/ui/SectionNav';
import {
    InfoTip,
    LeaderCard,
    RecordCard,
    SectionTitle,
    type LeaderRow,
    type Tone
} from '@/components/overview/Cards';
import { PlayerTable } from '@/components/overview/PlayerTable';
import { StackedBars } from '@/components/overview/Playstyle';
import { GameRow } from '@/components/game/GameRow';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { LocalTime } from '@/components/ui/local-time';

export const dynamic = 'force-dynamic';

const MODES: { id: Mode; label: string }[] = [
    { id: 'all', label: 'All modes' },
    { id: '2', label: '2v2' },
    { id: '3', label: '3v3' }
];

interface Ranked {
    id: string;
    name: string;
    img: string | null;
    games: number;
}

interface Board {
    rows: LeaderRow[];
    others: LeaderRow[];
    minGames: number;
    asc?: boolean;
}

/**
 * Every player ranked for a stat (the card shows the top three, the modal
 * all of them). Rate stats need a few games to qualify; players below that,
 * or with no data for the stat, are listed separately.
 */
function board<T extends Ranked>(
    players: T[],
    value: (p: T) => number,
    fmt: (v: number) => string,
    opts: { minGames?: number; sub?: (p: T) => string; asc?: boolean } = {}
): Board {
    const minGames = opts.minGames ?? 1;
    const rows: LeaderRow[] = [];
    const others: LeaderRow[] = [];
    for (const p of players) {
        const v = value(p);
        const ok = Number.isFinite(v);
        const row: LeaderRow = {
            who: { id: p.id, name: p.name, img: p.img },
            value: ok ? v : 0,
            display: ok ? fmt(v) : '–',
            sub: opts.sub?.(p),
            games: p.games
        };
        (ok && p.games >= minGames ? rows : others).push(row);
    }
    rows.sort((a, b) => (opts.asc ? a.value - b.value : b.value - a.value) || (b.games ?? 0) - (a.games ?? 0));
    others.sort((a, b) => (b.games ?? 0) - (a.games ?? 0));
    return { rows, others, minGames, asc: opts.asc };
}

const n = (v: number) => Math.round(v).toLocaleString();
const d0 = (v: number) => v.toFixed(0);
const d1 = (v: number) => v.toFixed(1);
const d2 = (v: number) => v.toFixed(2);
const pct = (v: number) => `${v.toFixed(0)}%`;
const pct1 = (v: number) => `${v.toFixed(1)}%`;
const secs = (v: number) => `${v.toFixed(1)}s`;
const games = (p: Ranked) => `${p.games} game${p.games === 1 ? '' : 's'}`;
/** A share of time as a percentage; NaN (unranked) when nothing was tracked. */
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : NaN);

function TeamCard({
    label,
    team,
    tone,
    icon,
    info
}: {
    label: string;
    team: TeamAgg | null;
    tone: Tone;
    icon: React.ReactNode;
    info?: string;
}): React.ReactElement {
    return (
        <RecordCard
            label={label}
            icon={icon}
            tone={tone}
            info={info}
            record={
                team
                    ? {
                          value: team.wins / team.games,
                          display: `${((team.wins / team.games) * 100).toFixed(0)}%`,
                          who: team.players,
                          sub: `${team.wins}–${team.games - team.wins}`
                      }
                    : null
            }
        />
    );
}

/** One category of leader cards: a quiet heading, a one-line description, then the grid. */
function LeaderGroup({
    id,
    title,
    sub,
    info,
    children
}: {
    id: string;
    title: string;
    sub: string;
    info?: string;
    children: React.ReactNode;
}): React.ReactElement {
    return (
        <div id={id} className="border-line scroll-mt-28 border-t pt-6 first:border-t-0 first:pt-0">
            <div className="mb-4 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h3 className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight">
                    {title}
                    {info && <InfoTip text={info} />}
                </h3>
                <p className="text-fg-3 order-last w-full text-[13px] sm:order-none sm:w-auto">{sub}</p>
                <span className="num text-fg-4 ml-auto text-[12px]">
                    {Children.count(children)} stats<span className="sm:hidden"> · swipe</span>
                </span>
            </div>
            {/* Phones: one swipeable row per category instead of a 60-card column. */}
            <div className="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-4 [&>*]:w-[84%] [&>*]:shrink-0 [&>*]:snap-start sm:[&>*]:w-auto">
                {children}
            </div>
        </div>
    );
}

export default async function Home({
    searchParams
}: {
    searchParams: Promise<{ mode?: string; tz?: string }>;
}): Promise<React.ReactElement> {
    const sp = await searchParams;
    const mode: Mode = MODES.some((m) => m.id === sp.mode) ? (sp.mode as Mode) : 'all';
    const tzParam = typeof sp.tz === 'string' ? sp.tz : null;
    const tz = safeTimeZone(tzParam ?? undefined);
    const [o, recent, profiles, careers, sessions, social, insight] = await Promise.all([
        getOverview(mode),
        getRecentGames(8),
        getGoalProfiles(),
        getSeriesCareers(),
        getSessions(),
        getLeaderData(mode, tz),
        getInsightSums(mode)
    ]);
    const latest = sessions[0];
    const P = o.players;
    /** The same players with every summed column (passes received, pads, time shares…). */
    const L = social.players.map((p) => ({ ...p, x: insight.get(p.id) ?? emptyInsightSums() }));
    const rateMin = Math.min(3, Math.max(1, ...P.map((p) => p.games)));
    const names = new Map(P.map((p) => [p.id, p]));
    const qualified = L.filter((p) => p.games >= rateMin);
    const byId = new Map(L.map((p) => [p.id, p]));
    /** Per-game / percentage leader rows; only players with enough games qualify. */
    const rate = (
        v: (p: PlayerAgg) => number,
        fmt: (x: number) => string,
        sub: (p: PlayerAgg) => string = games,
        asc = false
    ) => board(P, v, fmt, { minGames: rateMin, sub, asc });
    /** Same, over the full per-column sums. */
    type LP = (typeof L)[number];
    const lrate = (
        v: (p: LP) => number,
        fmt: (x: number) => string,
        sub: (p: LP) => string = games,
        asc = false
    ) => board(L, v, fmt, { minGames: rateMin, sub, asc });

    const modeHref = (m: Mode) => {
        const q = new URLSearchParams();
        if (m !== 'all') q.set('mode', m);
        if (tzParam) q.set('tz', tzParam);
        const s = q.toString();
        return s ? `/?${s}` : '/';
    };
    const search = new URLSearchParams(
        Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === 'string')
    ).toString();

    const kpis = [
        { label: 'Games', value: o.totals.games.toLocaleString() },
        { label: 'Players', value: o.totals.players.toLocaleString() },
        { label: 'Goals', value: o.totals.goals.toLocaleString() },
        {
            label: 'Goals / game',
            value: o.totals.games ? (o.totals.goals / o.totals.games).toFixed(1) : '–'
        },
        { label: 'Hours played', value: (o.totals.seconds / 3600).toFixed(1) },
        { label: 'Overtimes', value: o.totals.overtimes.toLocaleString() },
        { label: 'Demos', value: o.totals.demos.toLocaleString() },
        { label: 'Miles driven', value: n(miles(o.totals.distance)) }
    ];

    return (
        <div className="flex flex-col gap-12 pt-4">
            <TimeZoneSync current={tzParam} search={search} />
            {/* Header */}
            <header className="flex flex-col gap-5">
                <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                        <h1 className="from-blue to-orange bg-gradient-to-r via-[#a99dff] bg-clip-text text-[40px] leading-tight font-bold tracking-tight text-transparent">
                            Stats
                        </h1>
                        <p className="text-fg-3">
                            Every private match we&apos;ve played
                            {o.totals.lastPlayed && (
                                <>
                                    {' '}
                                    · last game{' '}
                                    <LocalTime date={o.totals.lastPlayed} format="date" />
                                </>
                            )}
                        </p>
                    </div>
                    <nav className="border-line bg-ink-1 flex rounded-xl border p-1">
                        {MODES.map((m) => (
                            <Link
                                key={m.id}
                                href={modeHref(m.id)}
                                className={cn(
                                    'rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors',
                                    mode === m.id ? 'bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2'
                                )}
                            >
                                {m.label}
                            </Link>
                        ))}
                    </nav>
                </div>
                <div className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border sm:grid-cols-4 lg:grid-cols-8">
                    {kpis.map((k) => (
                        <div key={k.label} className="bg-ink-1 px-4 py-3">
                            <div className="text-fg-3 text-[12px]">{k.label}</div>
                            <div className="num text-[22px] font-semibold tracking-tight">
                                {k.value}
                            </div>
                        </div>
                    ))}
                </div>
            </header>
            <SectionNav
                items={[
                    { id: 'leaderboard', label: 'Leaderboard' },
                    { id: 'leaders', label: 'Leaders' },
                    { id: 'playstyle', label: 'Playstyle' },
                    { id: 'teams', label: 'Teams' },
                    { id: 'goal-styles', label: 'Goal styles' },
                    { id: 'rivalries', label: 'Rivalries' },
                    { id: 'weekdays', label: 'Days' },
                    { id: 'series', label: 'Series' },
                    { id: 'game-records', label: 'Game records' },
                    { id: 'single-game-records', label: 'Single game' },
                    { id: 'goal-records', label: 'Goals' },
                    { id: 'streaks-achievements', label: 'Streaks' },
                    { id: 'recent-games', label: 'Recent' }
                ]}
            />

            {o.totals.games === 0 ? (
                <div className="panel text-fg-3 px-6 py-20 text-center">
                    No games in this mode yet. Drop some replays anywhere on the page.
                </div>
            ) : (
                <>
                    {/* Leaderboard */}
                    <section id="leaderboard" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Trophy />}
                            tone="yellow"
                            title="Leaderboard"
                            sub="Per-game averages, sortable by anything (totals one click away)"
                        />
                        <PlayerTable players={P} />
                    </section>

                    {/* Career leaders: per-game rates so playing more doesn't make you "better" */}
                    <section id="leaders" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Medal />}
                            tone="violet"
                            title="Career leaders"
                            sub={`Every stat ranked per game · at least ${rateMin} game${rateMin === 1 ? '' : 's'} to qualify · tap a card for everyone`}
                            info="Every leader is ranked by a per-game rate (or a percentage), not a running total, so playing more games doesn't push you up the list. Players need a minimum number of games to qualify. Time shares like field thirds, rotation and time in the air live under Playstyle."
                        />
                        <div className="flex flex-col gap-10">
                            <LeaderGroup id="leaders-overall" title="Overall" sub="The headline numbers">
                                <LeaderCard
                                    label="Rating"
                                    icon={<Star />}
                                    tone="violet"
                                    {...rate((p) => (p.ratingGames ? p.ratingSum / p.ratingGames : NaN), d2)}
                                    info={RATING_INFO}
                                />
                                <LeaderCard
                                    label="Win rate"
                                    icon={<Trophy />}
                                    tone="green"
                                    {...rate((p) => (p.wins / p.games) * 100, pct)}
                                    info="Wins divided by games played."
                                />
                                <LeaderCard
                                    label="Points per game"
                                    icon={<Sparkles />}
                                    tone="violet"
                                    {...rate((p) => p.score / p.games, d0)}
                                    info="Average in-game score: points for goals, assists, saves, shots, clears, centres, demos and more."
                                />
                                <LeaderCard
                                    label="MVP rate"
                                    icon={<Award />}
                                    tone="yellow"
                                    {...rate((p) => (p.mvps / p.games) * 100, pct, (p) => `${p.mvps} MVPs`)}
                                    info="Share of games where they were MVP (the highest scorer on the winning team)."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-scoring" title="Scoring & finishing" sub="Putting it in the net, and how good the chances were">
                                <LeaderCard
                                    label="Goals per game"
                                    icon={<Goal />}
                                    tone="orange"
                                    {...rate((p) => p.goals / p.games, d2)}
                                />
                                <LeaderCard
                                    label="Shots per game"
                                    icon={<Crosshair />}
                                    tone="orange"
                                    {...rate((p) => p.shots / p.games, d2)}
                                />
                                <LeaderCard
                                    label="Shooting %"
                                    icon={<Target />}
                                    tone="green"
                                    {...rate((p) => (p.shots ? (p.goals / p.shots) * 100 : 0), pct)}
                                    info="Goals divided by shots on target, as counted by the game."
                                />
                                <LeaderCard
                                    label="xG per game"
                                    icon={<Radar />}
                                    tone="green"
                                    {...lrate((p) => (p.xgGames ? p.xg / p.xgGames : NaN), d2, (p) => `${p.xgGames} xG games`)}
                                    info="Expected goals: how many goals their chances would produce on average, from position, ball speed and defender pressure. Per game, over the games the xG model ran (2v2 only)."
                                />
                                <LeaderCard
                                    label="Clinical finisher"
                                    icon={<Target />}
                                    tone="green"
                                    {...lrate(
                                        (p) => (p.xgGames ? (p.xgGoals - p.xg) / p.xgGames : NaN),
                                        (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`,
                                        (p) => `${p.xgGames} xG games`
                                    )}
                                    info="Goals minus expected goals (xG), per game. Positive means finishing better than the chances suggested. Only counts games where xG was computed (2v2)."
                                />
                                <LeaderCard
                                    label="Goals per xG"
                                    icon={<Percent />}
                                    tone="green"
                                    {...lrate((p) => (p.xg > 0 ? p.xgGoals / p.xg : NaN), (v) => `${v.toFixed(2)}×`, (p) => `${p.xgGoals} goals from ${p.xg.toFixed(1)} xG`)}
                                    info="Goals scored for every 1.0 of expected goals. Above 1× is clinical; below 1× is leaving chances out there."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-clutch" title="Clutch" sub="Goals that decided games" info="Game winners put the winning team ahead for good; clutch goals came in the last minute of regulation with the game within a goal, or in overtime.">
                                <LeaderCard
                                    label="Game winners per game"
                                    icon={<Crown />}
                                    tone="yellow"
                                    {...rate((p) => p.winningGoals / p.games, d2, (p) => `${p.winningGoals} total`)}
                                    info="Goals that put the eventual winner ahead for good: the goal after which the losing team never caught up."
                                />
                                <LeaderCard
                                    label="Clutch goals per game"
                                    icon={<Hourglass />}
                                    tone="orange"
                                    {...rate((p) => p.clutchGoals / p.games, d2, (p) => `${p.clutchGoals} total`)}
                                    info="Goals in the last minute of regulation with the game within a goal, or in overtime."
                                />
                                <LeaderCard
                                    label="Overtime winners per game"
                                    icon={<AlarmClock />}
                                    tone="red"
                                    {...rate((p) => p.otGoals / p.games, d2, (p) => `${p.otGoals} total`)}
                                    info="Overtime goals: each one ended the game."
                                />
                                <LeaderCard
                                    label="Equalizers per game"
                                    icon={<Repeat2 />}
                                    tone="blue"
                                    {...rate((p) => p.equalizers / p.games, d2, (p) => `${p.equalizers} total`)}
                                    info="Goals that tied the game back up."
                                />
                                <LeaderCard
                                    label="Kickoff goals per game"
                                    icon={<Zap />}
                                    tone="green"
                                    {...rate((p) => p.kickoffGoals / p.games, d2, (p) => `${p.kickoffGoals} total`)}
                                    info="Goals scored within a few seconds of a kickoff."
                                />
                                <LeaderCard
                                    label="Counter-attack goals per game"
                                    icon={<ArrowLeftRight />}
                                    tone="cyan"
                                    {...lrate((p) => p.x.s.counterGoals / p.games, d2, (p) => `${p.x.s.counterGoals} total`)}
                                    info="Goals scored on a quick break after winning the ball back."
                                />
                                <LeaderCard
                                    label="Pressure goals per game"
                                    icon={<Siren />}
                                    tone="pink"
                                    {...lrate((p) => p.x.s.pressureGoals / p.games, d2, (p) => `${p.x.s.pressureGoals} total`)}
                                    info="Goals scored after a long spell keeping the ball in the attacking half."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-playmaking" title="Playmaking & duels" sub="Setting up teammates and winning the ball back">
                                <LeaderCard
                                    label="Assists per game"
                                    icon={<HeartHandshake />}
                                    tone="blue"
                                    {...rate((p) => p.assists / p.games, d2)}
                                />
                                <LeaderCard
                                    label="Passes per game"
                                    icon={<Users />}
                                    tone="blue"
                                    {...rate((p) => p.passes / p.games, d2)}
                                    info="Completed passes: they touched the ball and a teammate was the next player to touch it."
                                />
                                <LeaderCard
                                    label="Passes received per game"
                                    icon={<ArrowDownToLine />}
                                    tone="blue"
                                    {...lrate((p) => p.s.passesReceived / p.games, d2)}
                                    info="Times a teammate passed the ball to this player."
                                />
                                <LeaderCard
                                    label="Centers per game"
                                    icon={<Merge />}
                                    tone="cyan"
                                    {...lrate((p) => p.s.centers / p.games, d2)}
                                    info="Touches that send the ball from the side into the middle of the attacking half, setting up a teammate."
                                />
                                <LeaderCard
                                    label="One-timers per game"
                                    icon={<Send />}
                                    tone="orange"
                                    {...lrate((p) => p.s.oneTimers / p.games, d2)}
                                    info="Shots hit first-time straight off a pass, without settling the ball."
                                />
                                <LeaderCard
                                    label="Touches per game"
                                    icon={<Hand />}
                                    tone="cyan"
                                    {...rate((p) => p.touches / p.games, d1)}
                                    info="Every contact with the ball detected in the replay."
                                />
                                <LeaderCard
                                    label="Possession"
                                    icon={<Orbit />}
                                    tone="violet"
                                    {...lrate((p) => share(p.s.timeHasPossession, p.s.trackedTime), pct1)}
                                    info="Share of live play while this player had the ball under their control."
                                />
                                <LeaderCard
                                    label="50/50s won per game"
                                    icon={<Swords />}
                                    tone="pink"
                                    {...rate(
                                        (p) => p.fiftyWins / p.games,
                                        d2,
                                        (p) =>
                                            `${p.fiftyWins + p.fiftyLosses ? ((p.fiftyWins / (p.fiftyWins + p.fiftyLosses)) * 100).toFixed(0) : 0}% of 50/50s won`
                                    )}
                                    info="A 50/50 is when players from both teams hit the ball at nearly the same moment; the winner is the side that comes away with it. Includes kickoffs."
                                />
                                <LeaderCard
                                    label="Bumps per game"
                                    icon={<Car />}
                                    tone="orange"
                                    {...rate((p) => p.bumps / p.games, d2)}
                                    info="Car-to-car contact that shoves someone without demolishing them."
                                />
                                <LeaderCard
                                    label="Demos per game"
                                    icon={<Bomb />}
                                    tone="red"
                                    {...rate((p) => p.demos / p.games, d2)}
                                />
                                <LeaderCard
                                    label="Demoed per game"
                                    icon={<Skull />}
                                    tone="red"
                                    {...rate((p) => p.demosTaken / p.games, d2)}
                                    info="Times this player was demolished by an opponent, per game."
                                />
                            </LeaderGroup>

                            <LeaderGroup
                                id="leaders-defense"
                                title="Defense & blame"
                                sub="Keeping it out, and who was on the hook when it went in"
                                info="Saves, goal-side time and shadow defending rank the best first. The blame stats (concedes, time demolished, whiffs) rank most first, so leading those isn't a good thing. All per game, so playing more doesn't count against you."
                            >
                                <LeaderCard
                                    label="Saves per game"
                                    icon={<Shield />}
                                    tone="cyan"
                                    {...rate((p) => p.saves / p.games, d2)}
                                />
                                <LeaderCard
                                    label="Behind the ball"
                                    icon={<ShieldCheck />}
                                    tone="cyan"
                                    {...lrate((p) => share(p.s.timeBehindBall, p.s.trackedTime), pct)}
                                    info="Share of live play spent goal-side: between the ball and their own goal. Usually the safer place to be."
                                />
                                <LeaderCard
                                    label="Shadow defense"
                                    icon={<ScanEye />}
                                    tone="blue"
                                    {...lrate((p) => share(p.x.s.timeShadowDefense, p.s.trackedTime), pct1)}
                                    info="Share of live play spent shadow defending: retreating goal-side while facing an attacker, staying between them and the goal instead of diving in."
                                />
                                <LeaderCard
                                    label="Conceded as last back"
                                    icon={<ShieldAlert />}
                                    tone="red"
                                    {...rate((p) => p.concededLastBack / p.games, d2, (p) => `${p.concededLastBack} goals total`)}
                                    info="Goals let in while this player was the last one back (closest to their own goal), per game. Not always their fault, but they were the last line."
                                />
                                <LeaderCard
                                    label="Caught ahead"
                                    icon={<MoveUpRight />}
                                    tone="red"
                                    {...rate((p) => p.caughtAhead / p.games, d2, (p) => `${p.caughtAhead} goals total`)}
                                    info="Goals let in while this player was caught upfield, ahead of the play, and couldn't get back in time. Per game."
                                />
                                <LeaderCard
                                    label="Low-boost concedes"
                                    icon={<BatteryLow />}
                                    tone="red"
                                    {...rate((p) => p.concededLowBoost / p.games, d2, (p) => `${p.concededLowBoost} goals total`)}
                                    info="Goals let in while this player was defending with under 10 boost. Per game."
                                />
                                <LeaderCard
                                    label="Seconds demolished"
                                    icon={<Ghost />}
                                    tone="red"
                                    {...rate((p) => p.timeDemolished / p.games, secs, (p) => `${p.demosTaken} demos taken`)}
                                    info="Seconds per game spent waiting to respawn after being demolished: time your team played a player down."
                                />
                                <LeaderCard
                                    label="Whiffs per game"
                                    icon={<ThumbsDown />}
                                    tone="red"
                                    {...rate((p) => p.whiffs / p.games, d2)}
                                    info="Clear attempts to hit the ball that missed: driving or jumping at it, getting within reach, and not touching it."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-kickoffs" title="Kickoffs & ball control" sub="Winning the restart, then keeping the ball close">
                                <LeaderCard
                                    label="Kickoff win %"
                                    icon={<Zap />}
                                    tone="yellow"
                                    {...rate(
                                        (p) =>
                                            p.kickoffWins + p.kickoffLosses
                                                ? (p.kickoffWins / (p.kickoffWins + p.kickoffLosses)) * 100
                                                : 0,
                                        pct
                                    )}
                                    info="Of the kickoffs they contested, the share their team came out of with the ball or the advantage."
                                />
                                <LeaderCard
                                    label="Speed-flip quality"
                                    icon={<CircleGauge />}
                                    tone="green"
                                    {...rate(
                                        (p) => (p.sfGames ? (p.sfQualitySum / p.sfGames) * 100 : NaN),
                                        pct,
                                        (p) => `${p.speedFlipsClean} clean flips`
                                    )}
                                    info="How clean their speed flips are, 0–100%, averaged over games where they did one. 100% is a perfectly cancelled flip with no speed lost. Players who never speed flip aren't ranked."
                                />
                                <LeaderCard
                                    label="Kickoff fakes per game"
                                    icon={<Activity />}
                                    tone="pink"
                                    {...rate((p) => p.kickoffFakes / p.games, d2, (p) => `${p.kickoffFakes} total`)}
                                    info="Kickoffs where they were the one meant to go and stayed put instead, baiting the opponent into hitting it first."
                                />
                                <LeaderCard
                                    label="Kickoff cheats per game"
                                    icon={<TrendingUp />}
                                    tone="orange"
                                    {...rate((p) => p.kickoffCheats / p.games, d2, (p) => `${p.kickoffCheats} total`)}
                                    info="Kickoffs where a teammate went for the ball and this player cheated up towards midfield to pounce on it, instead of hanging back or grabbing boost."
                                />
                                <LeaderCard
                                    label="Boost grabs per game"
                                    icon={<CornerUpLeft />}
                                    tone="yellow"
                                    {...lrate((p) => p.x.s.kickoffGoBoost / p.games, d2, (p) => `${p.x.s.kickoffGoBoost} total`)}
                                    info="Kickoffs where a teammate went for the ball and this player went to grab a corner boost instead."
                                />
                                <LeaderCard
                                    label="Boost after kickoff"
                                    icon={<BatteryFull />}
                                    tone="green"
                                    {...lrate((p) => (p.x.boostAfterGames ? p.x.boostAfterSum / p.x.boostAfterGames : NaN), d0)}
                                    info="Average boost left (0–100) right after a kickoff is decided."
                                />
                                <LeaderCard
                                    label="Carries per game"
                                    icon={<Dribbble />}
                                    tone="cyan"
                                    {...rate(
                                        (p) => p.carries / p.games,
                                        d2,
                                        (p) => (p.longestCarry ? `longest ${p.longestCarry.toFixed(1)}s` : games(p))
                                    )}
                                    info="Times they carried the ball on the roof of their car (a ground dribble). The longest single carry is shown underneath."
                                />
                                <LeaderCard
                                    label="Carry time per game"
                                    icon={<Timer />}
                                    tone="cyan"
                                    {...rate((p) => p.carryTime / p.games, secs)}
                                    info="Seconds per game spent carrying the ball on the roof."
                                />
                                <LeaderCard
                                    label="Time on the ball"
                                    icon={<Magnet />}
                                    tone="violet"
                                    {...rate((p) => p.controlTime / p.games, secs)}
                                    info="Seconds per game with the ball under close control: dribbling, carrying or keeping it near the car."
                                />
                                <LeaderCard
                                    label="Backboard hits per game"
                                    icon={<BrickWall />}
                                    tone="blue"
                                    {...rate((p) => p.backboards / p.games, d2, (p) => `${p.backboards} total`)}
                                    info="Times they sent the ball into the opponent's backboard so it rebounded back into play."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-boost" title="Boost & movement" sub="Fuel, speed and how often they take the ball">
                                <LeaderCard
                                    label="Boost per minute"
                                    icon={<Fuel />}
                                    tone="yellow"
                                    {...lrate((p) => (p.s.trackedTime ? p.bpmT / p.s.trackedTime : NaN), d0)}
                                    info="Boost collected per minute of live play."
                                />
                                <LeaderCard
                                    label="Average boost"
                                    icon={<BatteryMedium />}
                                    tone="green"
                                    {...lrate((p) => (p.s.trackedTime ? p.boostT / p.s.trackedTime : NaN), d0)}
                                    info="Average amount of boost held, 0 to 100."
                                />
                                <LeaderCard
                                    label="Boost stolen per game"
                                    icon={<Rocket />}
                                    tone="orange"
                                    {...rate((p) => p.stolen / p.games, d0)}
                                    info="Boost collected from pads in the opponent's half (100 = a full tank)."
                                />
                                <LeaderCard
                                    label="Big pads per game"
                                    icon={<Circle />}
                                    tone="orange"
                                    {...lrate((p) => p.s.bigPads / p.games, d1)}
                                    info="Full 100-boost pads collected."
                                />
                                <LeaderCard
                                    label="Boost wasted"
                                    icon={<Droplets />}
                                    tone="cyan"
                                    {...lrate((p) => p.s.boostOverfill / p.games, d0, games, true)}
                                    info="Boost thrown away per game by picking up pads while nearly full (a big pad at 80 wastes 80). Least first."
                                />
                                <LeaderCard
                                    label="Time on zero boost"
                                    icon={<BatteryWarning />}
                                    tone="red"
                                    {...lrate((p) => share(p.s.timeZeroBoost, p.s.trackedTime), pct1, games, true)}
                                    info="Share of live play with an empty tank. Least first."
                                />
                                <LeaderCard
                                    label="Average speed"
                                    icon={<Gauge />}
                                    tone="cyan"
                                    {...lrate((p) => (p.s.trackedTime ? mph(p.speedT / p.s.trackedTime) : NaN), (v) => `${v.toFixed(0)} mph`)}
                                    info="Average driving speed over live play."
                                />
                                <LeaderCard
                                    label="Supersonic"
                                    icon={<FastForward />}
                                    tone="violet"
                                    {...lrate((p) => share(p.s.timeSupersonic, p.s.trackedTime), pct1)}
                                    info="Share of live play at max (supersonic) speed."
                                />
                                <LeaderCard
                                    label="Powerslides per game"
                                    icon={<Spline />}
                                    tone="blue"
                                    {...lrate((p) => p.s.powerslides / p.games, d1)}
                                    info="Handbrake slides, used to turn sharply."
                                />
                                <LeaderCard
                                    label="Miles per game"
                                    icon={<Car />}
                                    tone="blue"
                                    {...rate(
                                        (p) => miles(p.distance) / p.games,
                                        (v) => `${v.toFixed(1)} mi`
                                    )}
                                    info="Average distance driven per game."
                                />
                                <LeaderCard
                                    label="First-man stints per game"
                                    icon={<Repeat />}
                                    tone="pink"
                                    {...lrate(
                                        (p) => p.x.s.firstManStints / p.games,
                                        d1,
                                        (p) => (p.x.longestFirstMan ? `longest ${p.x.longestFirstMan.toFixed(1)}s` : games(p))
                                    )}
                                    info="Separate spells as first man, the teammate closest to the ball. More stints means rotating in and out more often. Their longest single spell is shown underneath."
                                />
                            </LeaderGroup>

                            <LeaderGroup id="leaders-mechanics" title="Mechanics" sub="The fancy stuff">
                                <LeaderCard
                                    label="Flip resets per game"
                                    icon={<RotateCcw />}
                                    tone="violet"
                                    {...rate((p) => p.flipResets / p.games, d2)}
                                    info="Times the car's four wheels touched the ball mid-air, refreshing the flip."
                                />
                                <LeaderCard
                                    label="Air dribbles per game"
                                    icon={<Plane />}
                                    tone="cyan"
                                    {...rate((p) => p.airDribbles / p.games, d2)}
                                    info="Sequences of repeated aerial touches carrying the ball through the air."
                                />
                                <LeaderCard
                                    label="Double taps per game"
                                    icon={<Layers />}
                                    tone="violet"
                                    {...rate((p) => p.doubleTaps / p.games, d2, (p) => `${p.doubleTaps} total`)}
                                    info="Shot into the backboard, then followed up with a second touch in the air before it came down."
                                />
                                <LeaderCard
                                    label="Flicks per game"
                                    icon={<Wind />}
                                    tone="pink"
                                    {...rate((p) => p.flicks / p.games, d2)}
                                    info="A dodge out of a ground dribble that launches the ball, detected from the dodge and the ball's change in speed."
                                />
                                <LeaderCard
                                    label="Musty flicks per game"
                                    icon={<FlipVertical2 />}
                                    tone="pink"
                                    {...rate((p) => p.mustyFlicks / p.games, d2, (p) => `${p.mustyFlicks} total`)}
                                    info="A backflip flick: the ball rolled onto the nose and hit with a backflip."
                                />
                                <LeaderCard
                                    label="Half volleys per game"
                                    icon={<Volleyball />}
                                    tone="orange"
                                    {...rate((p) => p.halfVolleys / p.games, d2, (p) => `${p.halfVolleys} total`)}
                                    info="Hitting the ball just after it bounces, before it rises: a first-time strike off the bounce."
                                />
                                <LeaderCard
                                    label="Aerial touches per game"
                                    icon={<Cloud />}
                                    tone="blue"
                                    {...lrate((p) => p.s.aerialTouches / p.games, d1)}
                                    info="Touches made while airborne."
                                />
                                <LeaderCard
                                    label="Hard hits per game"
                                    icon={<Hammer />}
                                    tone="yellow"
                                    {...lrate((p) => p.s.hardHits / p.games, d1)}
                                    info="Powerful touches that send the ball off at high speed."
                                />
                                <LeaderCard
                                    label="Wavedashes per game"
                                    icon={<Footprints />}
                                    tone="blue"
                                    {...rate((p) => p.wavedashes / p.games, d2)}
                                    info="Landing with a dodge to gain speed: a dodge started within a few frames of the wheels touching down."
                                />
                                <LeaderCard
                                    label="Speed flips per game"
                                    icon={<Rabbit />}
                                    tone="green"
                                    {...lrate((p) => p.s.speedFlips / p.games, d2)}
                                    info="Cancelled diagonal flips for the fastest possible acceleration, mostly on kickoffs."
                                />
                            </LeaderGroup>
                        </div>
                    </section>

                    {/* Playstyle */}
                    <section id="playstyle" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Gauge />}
                            tone="cyan"
                            title="Playstyle"
                            sub="How everyone spends their time on the field"
                            info="Shares of live play. Aerial: on the ground, low air (below crossbar height), high air. Boost: time spent holding each amount. Field position: which third of the field the car is in, relative to its own goal. Rotation: first man is the teammate closest to the ball / most committed, third man the deepest."
                        />
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            <div>
                                <h3 className="text-fg-2 mb-2 text-[14px] font-medium">
                                    Aerial control
                                </h3>
                                <StackedBars
                                    players={P}
                                    segments={[
                                        {
                                            label: 'Ground',
                                            color: 'var(--blue)',
                                            value: (p) => p.t.ground
                                        },
                                        {
                                            label: 'Low air',
                                            color: '#a99dff',
                                            value: (p) => p.t.lowAir
                                        },
                                        {
                                            label: 'High air',
                                            color: '#f472b6',
                                            value: (p) => p.t.highAir
                                        }
                                    ]}
                                />
                            </div>
                            <div>
                                <h3 className="text-fg-2 mb-2 text-[14px] font-medium">
                                    Boost management
                                </h3>
                                <StackedBars
                                    players={P}
                                    segments={[
                                        { label: '0–25', color: '#f87171', value: (p) => p.t.b0 },
                                        { label: '25–50', color: '#fbbf24', value: (p) => p.t.b25 },
                                        { label: '50–75', color: '#34d399', value: (p) => p.t.b50 },
                                        { label: '75–100', color: '#22d3ee', value: (p) => p.t.b75 }
                                    ]}
                                />
                            </div>
                            <div>
                                <h3 className="text-fg-2 mb-2 text-[14px] font-medium">
                                    Field position
                                </h3>
                                <StackedBars
                                    players={P}
                                    segments={[
                                        {
                                            label: 'Defensive third',
                                            color: 'var(--blue)',
                                            value: (p) => p.t.def
                                        },
                                        {
                                            label: 'Midfield',
                                            color: '#80808b',
                                            value: (p) => p.t.mid
                                        },
                                        {
                                            label: 'Attacking third',
                                            color: 'var(--orange)',
                                            value: (p) => p.t.off
                                        }
                                    ]}
                                />
                            </div>
                            <div>
                                <h3 className="text-fg-2 mb-2 text-[14px] font-medium">Rotation</h3>
                                <StackedBars
                                    players={P}
                                    segments={[
                                        {
                                            label: 'First man',
                                            color: 'var(--orange)',
                                            value: (p) => p.t.first
                                        },
                                        {
                                            label: 'Second man',
                                            color: '#a99dff',
                                            value: (p) => p.t.second
                                        },
                                        {
                                            label: 'Third man',
                                            color: 'var(--blue)',
                                            value: (p) => p.t.third
                                        }
                                    ]}
                                />
                            </div>
                        </div>
                    </section>

                    {/* Teams: exact lineups up top, every teammate pair underneath */}
                    <section id="teams" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Users />}
                            tone="green"
                            title="Teams & chemistry"
                            sub="Who wins together"
                            info="The cards rank exact lineups (at least a few games together on the same side). The table below covers every teammate pair: win rate together compared with the average of each player's own overall win rate. Chemistry is the difference: positive means they win more together than they do on their own."
                        />
                        <div className="flex flex-col gap-4">
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                                <TeamCard
                                    label="Best 2s team"
                                    info={`Highest win rate for an exact 2-player lineup on the same side, with at least ${o.teams.duo.minGames} games.`}
                                    team={o.teams.duo.best}
                                    tone="green"
                                    icon={<Trophy />}
                                />
                                <TeamCard
                                    label="Worst 2s team"
                                    info={`Lowest win rate for an exact 2-player lineup on the same side, with at least ${o.teams.duo.minGames} games.`}
                                    team={o.teams.duo.worst}
                                    tone="red"
                                    icon={<ThumbsDown />}
                                />
                                <TeamCard
                                    label="Best 3s team"
                                    info={`Highest win rate for an exact 3-player lineup on the same side, with at least ${o.teams.trio.minGames} games.`}
                                    team={o.teams.trio.best}
                                    tone="green"
                                    icon={<Trophy />}
                                />
                                <TeamCard
                                    label="Worst 3s team"
                                    info={`Lowest win rate for an exact 3-player lineup on the same side, with at least ${o.teams.trio.minGames} games.`}
                                    team={o.teams.trio.worst}
                                    tone="red"
                                    icon={<ThumbsDown />}
                                />
                            </div>
                            <div>
                                <h3 className="text-fg-2 mb-2 flex items-center gap-1.5 text-[14px] font-medium">
                                    Duo chemistry
                                    <span className="text-fg-4 font-normal">
                                        · every pair with {rateMin}+ games together, best chemistry first
                                    </span>
                                </h3>
                                <DuoTable duos={social.duos} players={byId} minGames={rateMin} />
                            </div>
                        </div>
                    </section>

                    {/* Rivalries: results against each other, then who demos whom */}
                    <section id="goal-styles" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Goal />}
                            tone="orange"
                            title="Goal styles"
                            sub="How everyone scores · every mode"
                            info="Every goal is classified by how it went in: flip reset, air dribble, flick, double tap, one-timer, off the wall, aerial, long range, empty net, kickoff, power shot, tap-in, or a plain ground shot. Mostly scores is each player's most common type. Signature is the type they score far more often than the group does. Tap the ⓘ next to a type for what it means."
                        />
                        <GoalStyles profiles={profiles} />
                    </section>

                    <section id="rivalries" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Crosshair />}
                            tone="red"
                            title="Rivalries"
                            sub="Who owns whom"
                            info="Head to head counts only games where the two were on opposite teams. Read across a row: 3–1 means the row player won 3 and lost 1 of those games. Green leans wins, red leans losses; faint colours are small samples. Demo rivalries group every demolition by attacker → victim."
                        />
                        <div className="flex flex-col gap-4">
                            <HeadToHead h2h={social.h2h} players={qualified} />
                            {o.demoPairs.length > 0 && (
                                <div>
                                    <h3 className="text-fg-2 mb-2 flex items-center gap-1.5 text-[14px] font-medium">
                                        Demo rivalries
                                        <span className="text-fg-4 font-normal">· who keeps blowing up whom</span>
                                    </h3>
                                    <div className="panel bg-line grid grid-cols-1 gap-px overflow-hidden sm:grid-cols-2 lg:grid-cols-3">
                                        {[...o.demoPairs]
                                            .sort((a, b) => b.count - a.count)
                                            .slice(0, 9)
                                            .map((d) => {
                                                const a = names.get(d.attacker);
                                                const v = names.get(d.victim);
                                                if (!a || !v) return null;
                                                return (
                                                    <div
                                                        key={`${d.attacker}>${d.victim}`}
                                                        className="bg-ink-1 flex items-center gap-2 px-4 py-3 text-[13px]"
                                                    >
                                                        <Avatar name={a.name} src={a.img} size={22} className="!rounded-full" />
                                                        <span className="truncate font-medium">{a.name}</span>
                                                        <Bomb className="text-loss h-3.5 w-3.5 shrink-0" />
                                                        <Avatar name={v.name} src={v.img} size={22} className="!rounded-full" />
                                                        <span className="text-fg-2 truncate">{v.name}</span>
                                                        <span className="num ml-auto font-semibold">{d.count}×</span>
                                                    </div>
                                                );
                                            })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </section>

                    <section id="weekdays" className="scroll-mt-28">
                        <SectionTitle
                            icon={<CalendarDays />}
                            tone="blue"
                            title="Days of the week"
                            sub="Win rate by weekday"
                            info="Win rate and record for each day of the week, in your local time zone. Faint cells have only a few games behind them."
                        />
                        <WeekdayHeatmap weekdays={social.weekdays} players={qualified} tz={tz} />
                    </section>

                    <section id="series" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Swords />}
                            tone="pink"
                            title="Series"
                            sub="Back-to-back games with the same lineups · every mode"
                            info="A night is a run of games with under an hour between them. Inside a night, a series is consecutive games with the same two lineups. Series records count series won and lost, not games."
                            aside={
                                <Link href="/sessions" className="text-fg-3 hover:text-fg text-[13px]">
                                    All nights →
                                </Link>
                            }
                        />
                        <div className="flex flex-col gap-4">
                            {latest && <LatestNight s={latest} />}
                            <SeriesCareerTable careers={careers} />
                        </div>
                    </section>

                    {/* Game records */}
                    <section id="game-records" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Clock />}
                            tone="blue"
                            title="Game records"
                            sub="The most extreme matches"
                        />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <RecordCard
                                label="Biggest win"
                                info="Largest goal difference in a single game."
                                icon={<Trophy />}
                                tone="yellow"
                                record={o.gameRecords.biggestWin}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Biggest comeback"
                                info="The largest deficit a team came back from to win the game."
                                icon={<TrendingUp />}
                                tone="green"
                                record={o.gameRecords.biggestComeback}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most back-and-forth"
                                info="Most equalizers in one game: the times a team tied it back up."
                                icon={<Repeat2 />}
                                tone="blue"
                                record={o.gameRecords.mostEqualizers}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Highest-rated game"
                                info={`Highest average rating across everyone in the game. ${RATING_INFO}`}
                                icon={<Star />}
                                tone="violet"
                                record={o.gameRecords.bestPlayed}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Lowest-rated game"
                                info={`Lowest average rating across everyone in the game. ${RATING_INFO}`}
                                icon={<ThumbsDown />}
                                tone="red"
                                record={o.gameRecords.worstPlayed}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Longest game"
                                icon={<Timer />}
                                tone="blue"
                                record={o.gameRecords.longest}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Highest scoring"
                                icon={<Goal />}
                                tone="orange"
                                record={o.gameRecords.highestScoring}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most total shots"
                                icon={<Crosshair />}
                                tone="orange"
                                record={o.gameRecords.mostShots}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most total saves"
                                icon={<Shield />}
                                tone="cyan"
                                record={o.gameRecords.mostSaves}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most total demos"
                                icon={<Bomb />}
                                tone="red"
                                record={o.gameRecords.mostDemos}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most total touches"
                                info="All ball touches by every player combined in one game."
                                icon={<Hand />}
                                tone="cyan"
                                record={o.gameRecords.mostTouches}
                                showAllPlayers
                            />
                            <RecordCard
                                label="Most total passes"
                                info="All completed passes by both teams in one game."
                                icon={<Users />}
                                tone="blue"
                                record={o.gameRecords.mostPasses}
                                showAllPlayers
                            />
                        </div>
                    </section>

                    {/* Single-game individual records */}
                    <section id="single-game-records" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Flame />}
                            tone="orange"
                            title="Single-game records"
                            sub="Best and worst individual performances in one match · opposites side by side"
                        />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <RecordCard
                                label="Highest rating"
                                icon={<Star />}
                                tone="violet"
                                record={o.lineRecords.rating}
                                info={`The best single-game rating. ${RATING_INFO}`}
                            />
                            <RecordCard
                                label="Lowest rating"
                                icon={<ThumbsDown />}
                                tone="red"
                                record={o.lineRecords.lowRating}
                                info={`The roughest single-game rating. ${RATING_INFO}`}
                            />
                            <RecordCard
                                label="Most points in a game"
                                icon={<Sparkles />}
                                tone="violet"
                                record={o.lineRecords.score}
                            />
                            <RecordCard
                                label="Lowest points in a game"
                                icon={<ThumbsDown />}
                                tone="red"
                                record={o.lineRecords.lowScore}
                            />
                            <RecordCard
                                label="Most touches in a game"
                                info="Every ball contact in one game."
                                icon={<Hand />}
                                tone="cyan"
                                record={o.lineRecords.touches}
                            />
                            <RecordCard
                                label="Fewest touches in a game"
                                icon={<Hand />}
                                tone="red"
                                record={o.lineRecords.lowTouches}
                                info="The game where a player touched the ball the fewest times."
                            />
                            <RecordCard
                                label="Highest xG in a game"
                                info="Most expected goals created by one player in a single game: the summed scoring chance of all their touches."
                                icon={<Target />}
                                tone="green"
                                record={o.lineRecords.xg}
                            />
                            <RecordCard
                                label="Lowest xG in a game"
                                icon={<Target />}
                                tone="red"
                                record={o.lineRecords.lowXg}
                                info="The game where a player created the least scoring threat: their summed chance of scoring from every touch. Only computed for 2v2."
                            />
                            <RecordCard
                                label="Fastest average speed"
                                info="Highest average speed in one game, over live play only."
                                icon={<Gauge />}
                                tone="cyan"
                                record={o.lineRecords.fastest}
                            />
                            <RecordCard
                                label="Slowest average speed"
                                icon={<Gauge />}
                                tone="red"
                                record={o.lineRecords.slowest}
                                info="The lowest average car speed in one game, over live play only."
                            />
                            <RecordCard
                                label="Most boost used in a game"
                                icon={<Rocket />}
                                tone="orange"
                                record={o.lineRecords.boostUsed}
                                info="Total boost burned in one game (100 = a full tank)."
                            />
                            <RecordCard
                                label="Least boost used in a game"
                                icon={<Rocket />}
                                tone="cyan"
                                record={o.lineRecords.lowBoostUsed}
                                info="The fewest boost burned in one game (100 = a full tank)."
                            />
                            <RecordCard
                                label="Most goals in a game"
                                icon={<Goal />}
                                tone="orange"
                                record={o.lineRecords.goals}
                            />
                            <RecordCard
                                label="Most assists in a game"
                                icon={<HeartHandshake />}
                                tone="blue"
                                record={o.lineRecords.assists}
                            />
                            <RecordCard
                                label="Most saves in a game"
                                icon={<Shield />}
                                tone="cyan"
                                record={o.lineRecords.saves}
                            />
                            <RecordCard
                                label="Most shots in a game"
                                icon={<Crosshair />}
                                tone="orange"
                                record={o.lineRecords.shots}
                            />
                            <RecordCard
                                label="Most demos in a game"
                                icon={<Bomb />}
                                tone="red"
                                record={o.lineRecords.demos}
                            />
                            <RecordCard
                                label="Most passes in a game"
                                info="Completed passes to a teammate in one game."
                                icon={<Users />}
                                tone="blue"
                                record={o.lineRecords.passes}
                            />
                            <RecordCard
                                label="Most 50/50s won in a game"
                                info="50/50 challenges won in a single game, including kickoffs."
                                icon={<Swords />}
                                tone="pink"
                                record={o.lineRecords.fifties}
                            />
                            <RecordCard
                                label="Hardest hit"
                                info="Biggest change in ball speed from a single touch."
                                icon={<Zap />}
                                tone="yellow"
                                record={o.lineRecords.hardestHit}
                            />
                            <RecordCard
                                label="Most boost stolen in a game"
                                info="Boost collected from pads in the opponent's half in one game."
                                icon={<Rocket />}
                                tone="orange"
                                record={o.lineRecords.stolen}
                            />
                        </div>
                    </section>

                    <section id="goal-records" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Goal />}
                            tone="orange"
                            title="Goal records"
                            sub="The fastest, softest and quickest goals"
                        />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <RecordCard
                                label="Fastest goal"
                                icon={<Zap />}
                                tone="yellow"
                                record={o.goalRecords.fastestShot}
                                info="Highest ball speed as it crossed the goal line."
                            />
                            <RecordCard
                                label="Slowest goal"
                                icon={<Snowflake />}
                                tone="cyan"
                                record={o.goalRecords.slowestShot}
                                info="Lowest ball speed as it crossed the goal line: the dribble-ins and trickles."
                            />
                            <RecordCard
                                label="Quickest goal after kickoff"
                                icon={<Timer />}
                                tone="green"
                                record={o.goalRecords.quickest}
                                info="Shortest time from the first touch of a kickoff to the ball going in."
                            />
                            <RecordCard
                                label="Longest wait for a goal"
                                icon={<Clock />}
                                tone="violet"
                                record={o.goalRecords.longest}
                                info="Longest stretch of play from a kickoff's first touch to the next goal."
                            />
                        </div>
                    </section>

                    {/* Achievements */}
                    <section id="streaks-achievements" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Award />}
                            tone="green"
                            title="Streaks & achievements"
                        />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <RecordCard
                                label="Longest win streak"
                                icon={<Flame />}
                                tone="green"
                                record={o.achievements.winStreak}
                            />
                            <RecordCard
                                label="Longest loss streak"
                                icon={<Snowflake />}
                                tone="red"
                                record={o.achievements.lossStreak}
                            />
                            <RecordCard
                                label="Most MVPs"
                                info="Rocket League's MVP: the highest scorer on the winning team."
                                icon={<Award />}
                                tone="yellow"
                                record={o.achievements.mostMvps}
                            />
                            <RecordCard
                                label="Most demoed"
                                info="Times this player was demolished by an opponent."
                                icon={<Skull />}
                                tone="red"
                                record={o.achievements.mostDemoed}
                            />
                        </div>
                    </section>

                    {/* Recent games */}
                    <section id="recent-games" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Clock />}
                            tone="violet"
                            title="Recent games"
                            aside={
                                <Link href="/games" className="text-fg-3 hover:text-fg text-[13px]">
                                    All games →
                                </Link>
                            }
                        />
                        <div className="panel overflow-hidden">
                            {recent.map((g) => (
                                <GameRow key={g.id} game={g} />
                            ))}
                        </div>
                    </section>
                </>
            )}
        </div>
    );
}
