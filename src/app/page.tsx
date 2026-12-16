import Link from 'next/link';
import {
    Award,
    Bomb,
    Car,
    Clock,
    Crosshair,
    Flame,
    Footprints,
    Gauge,
    Goal,
    Hand,
    HeartHandshake,
    Medal,
    Plane,
    RotateCcw,
    Rocket,
    Shield,
    Skull,
    Snowflake,
    Sparkles,
    Swords,
    Target,
    ThumbsDown,
    Timer,
    Trophy,
    Users,
    Wind,
    Zap
} from 'lucide-react';
import { getOverview, type Mode, type PlayerAgg, type TeamAgg } from '@/lib/aggregate';
import { getRecentGames } from '@/lib/queries';
import { SectionNav } from '@/components/ui/SectionNav';
import {
    LeaderCard,
    RecordCard,
    SectionTitle,
    type LeaderRow,
    type Tone
} from '@/components/overview/Cards';
import { PlayerTable } from '@/components/overview/PlayerTable';
import { ShowMore } from '@/components/overview/ShowMore';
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

const whoOf = (p: PlayerAgg) => ({ id: p.id, name: p.name, img: p.img });

/** Top three players for a stat; rate stats need a few games to qualify. */
function top(
    players: PlayerAgg[],
    value: (p: PlayerAgg) => number,
    fmt: (v: number) => string,
    opts: { minGames?: number; sub?: (p: PlayerAgg) => string; asc?: boolean } = {}
): LeaderRow[] {
    const minGames = opts.minGames ?? 1;
    return players
        .filter((p) => p.games >= minGames)
        .map((p) => ({ p, v: value(p) }))
        .filter((x) => Number.isFinite(x.v) && (opts.asc || x.v > 0))
        .sort((a, b) => (opts.asc ? a.v - b.v : b.v - a.v))
        .slice(0, 3)
        .map(({ p, v }) => ({ who: whoOf(p), value: v, display: fmt(v), sub: opts.sub?.(p) }));
}

const n = (v: number) => Math.round(v).toLocaleString();
const d0 = (v: number) => v.toFixed(0);
const d1 = (v: number) => v.toFixed(1);
const d2 = (v: number) => v.toFixed(2);
const pct = (v: number) => `${v.toFixed(0)}%`;
const games = (p: PlayerAgg) => `${p.games} game${p.games === 1 ? '' : 's'}`;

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

export default async function Home({
    searchParams
}: {
    searchParams: Promise<{ mode?: string }>;
}): Promise<React.ReactElement> {
    const raw = (await searchParams).mode;
    const mode: Mode = MODES.some((m) => m.id === raw) ? (raw as Mode) : 'all';
    const [o, recent] = await Promise.all([getOverview(mode), getRecentGames(8)]);
    const P = o.players;
    const rateMin = Math.min(3, Math.max(1, ...P.map((p) => p.games)));
    const names = new Map(P.map((p) => [p.id, p]));
    /** Per-game / percentage leader rows; only players with enough games qualify. */
    const rate = (
        v: (p: PlayerAgg) => number,
        fmt: (x: number) => string,
        sub: (p: PlayerAgg) => string = games
    ) => top(P, v, fmt, { minGames: rateMin, sub });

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
        { label: 'Km driven', value: n(o.totals.distance / 100_000) }
    ];

    return (
        <div className="flex flex-col gap-12 pt-4">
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
                                href={m.id === 'all' ? '/' : `/?mode=${m.id}`}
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
                    { id: 'teams', label: 'Teams' },
                    { id: 'game-records', label: 'Game records' },
                    { id: 'single-game-records', label: 'Single game' },
                    { id: 'goal-records', label: 'Goals' },
                    { id: 'streaks-achievements', label: 'Streaks' },
                    { id: 'playstyle', label: 'Playstyle' },
                    { id: 'demo-rivalries', label: 'Rivalries' },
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
                            sub={`Per-game averages · at least ${rateMin} game${rateMin === 1 ? '' : 's'} to qualify`}
                            info="Every leader is ranked by a per-game rate (or a percentage), not a running total, so playing more games doesn't push you up the list. Players need a minimum number of games to qualify."
                        />
                        <ShowMore initial={8} label="career leaders">
                            <LeaderCard
                                label="Win rate"
                                icon={<Trophy />}
                                tone="green"
                                rows={rate((p) => (p.wins / p.games) * 100, pct)}
                                info="Wins divided by games played."
                            />
                            <LeaderCard
                                label="Points per game"
                                icon={<Sparkles />}
                                tone="violet"
                                rows={rate((p) => p.score / p.games, d0)}
                                info="Average in-game score: points for goals, assists, saves, shots, clears, centres, demos and more."
                            />
                            <LeaderCard
                                label="Goals per game"
                                icon={<Goal />}
                                tone="orange"
                                rows={rate((p) => p.goals / p.games, d2)}
                            />
                            <LeaderCard
                                label="Assists per game"
                                icon={<HeartHandshake />}
                                tone="blue"
                                rows={rate((p) => p.assists / p.games, d2)}
                            />
                            <LeaderCard
                                label="Saves per game"
                                icon={<Shield />}
                                tone="cyan"
                                rows={rate((p) => p.saves / p.games, d2)}
                            />
                            <LeaderCard
                                label="Shots per game"
                                icon={<Crosshair />}
                                tone="orange"
                                rows={rate((p) => p.shots / p.games, d2)}
                            />
                            <LeaderCard
                                label="Shooting %"
                                icon={<Target />}
                                tone="green"
                                rows={rate((p) => (p.shots ? (p.goals / p.shots) * 100 : 0), pct)}
                                info="Goals divided by shots on target, as counted by the game."
                            />
                            <LeaderCard
                                label="MVP rate"
                                icon={<Award />}
                                tone="yellow"
                                rows={rate((p) => (p.mvps / p.games) * 100, pct)}
                                info="Share of games where they were MVP (the highest scorer on the winning team)."
                            />
                            <LeaderCard
                                label="50/50s won per game"
                                icon={<Swords />}
                                tone="pink"
                                rows={rate(
                                    (p) => p.fiftyWins / p.games,
                                    d2,
                                    (p) =>
                                        `${p.fiftyWins + p.fiftyLosses ? ((p.fiftyWins / (p.fiftyWins + p.fiftyLosses)) * 100).toFixed(0) : 0}% of 50/50s won`
                                )}
                                info="A 50/50 is when players from both teams hit the ball at nearly the same moment; the winner is the side that comes away with it. Includes kickoffs."
                            />
                            <LeaderCard
                                label="Kickoff win %"
                                icon={<Zap />}
                                tone="yellow"
                                rows={rate(
                                    (p) =>
                                        p.kickoffWins + p.kickoffLosses
                                            ? (p.kickoffWins / (p.kickoffWins + p.kickoffLosses)) *
                                              100
                                            : 0,
                                    pct
                                )}
                                info="Of the kickoffs they contested, the share their team came out of with the ball or the advantage."
                            />
                            <LeaderCard
                                label="Passes per game"
                                icon={<Users />}
                                tone="blue"
                                rows={rate((p) => p.passes / p.games, d2)}
                                info="Completed passes: they touched the ball and a teammate was the next player to touch it."
                            />
                            <LeaderCard
                                label="Touches per game"
                                icon={<Hand />}
                                tone="cyan"
                                rows={rate((p) => p.touches / p.games, d1)}
                                info="Every contact with the ball detected in the replay."
                            />
                            <LeaderCard
                                label="Demos per game"
                                icon={<Bomb />}
                                tone="red"
                                rows={rate((p) => p.demos / p.games, d2)}
                            />
                            <LeaderCard
                                label="Flip resets per game"
                                icon={<RotateCcw />}
                                tone="violet"
                                rows={rate((p) => p.flipResets / p.games, d2)}
                                info="Times the car's four wheels touched the ball mid-air, refreshing the flip."
                            />
                            <LeaderCard
                                label="Air dribbles per game"
                                icon={<Plane />}
                                tone="cyan"
                                rows={rate((p) => p.airDribbles / p.games, d2)}
                                info="Sequences of repeated aerial touches carrying the ball through the air."
                            />
                            <LeaderCard
                                label="Flicks per game"
                                icon={<Wind />}
                                tone="pink"
                                rows={rate((p) => p.flicks / p.games, d2)}
                                info="A dodge out of a ground dribble that launches the ball, detected from the dodge and the ball's change in speed."
                            />
                            <LeaderCard
                                label="Wavedashes per game"
                                icon={<Footprints />}
                                tone="blue"
                                rows={rate((p) => p.wavedashes / p.games, d2)}
                                info="Landing with a dodge to gain speed: a dodge started within a few frames of the wheels touching down."
                            />
                            <LeaderCard
                                label="Bumps per game"
                                icon={<Car />}
                                tone="orange"
                                rows={rate((p) => p.bumps / p.games, d2)}
                                info="Car-to-car contact that shoves someone without demolishing them."
                            />
                            <LeaderCard
                                label="Boost stolen per game"
                                icon={<Rocket />}
                                tone="orange"
                                rows={rate((p) => p.stolen / p.games, d0)}
                                info="Boost collected from pads in the opponent's half (100 = a full tank)."
                            />
                            <LeaderCard
                                label="Clinical finisher"
                                icon={<Target />}
                                tone="green"
                                rows={rate(
                                    (p) => (p.xgGames ? (p.goals - p.xg) / p.games : NaN),
                                    (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
                                )}
                                info="Goals minus expected goals (xG), per game. xG estimates how likely each touch was to become a goal from its position, speed and pressure. Positive means finishing better than the chances suggested. xG is only computed for 2v2."
                            />
                            <LeaderCard
                                label="Fastest driver"
                                icon={<Gauge />}
                                tone="cyan"
                                rows={rate(
                                    (p) => (p.tracked ? (p.speedTime / p.tracked) * 0.036 : 0),
                                    (v) => `${v.toFixed(0)} km/h`
                                )}
                                info="Average car speed over live play (not counting kickoff countdowns or goal replays)."
                            />
                            <LeaderCard
                                label="Time in the air"
                                icon={<Plane />}
                                tone="violet"
                                rows={rate(
                                    (p) =>
                                        p.tracked
                                            ? ((p.t.lowAir + p.t.highAir) / p.tracked) * 100
                                            : 0,
                                    pct
                                )}
                                info="Share of live play spent off the ground (low air + high air)."
                            />
                            <LeaderCard
                                label="Km per game"
                                icon={<Car />}
                                tone="blue"
                                rows={rate(
                                    (p) => p.distance / 100_000 / p.games,
                                    (v) => `${v.toFixed(1)} km`
                                )}
                                info="Average distance driven per game."
                            />
                            <LeaderCard
                                label="Whiffs per game"
                                icon={<ThumbsDown />}
                                tone="red"
                                rows={rate((p) => p.whiffs / p.games, d2)}
                                info="Clear attempts to hit the ball that missed: driving or jumping at it, getting within reach, and not touching it."
                            />
                            <LeaderCard
                                label="Demoed per game"
                                icon={<Skull />}
                                tone="red"
                                rows={rate((p) => p.demosTaken / p.games, d2)}
                                info="Times this player was demolished by an opponent, per game."
                            />
                        </ShowMore>
                    </section>

                    {/* Teams */}
                    <section id="teams" className="scroll-mt-28">
                        <SectionTitle
                            icon={<Users />}
                            tone="yellow"
                            title="Teams"
                            sub={`Same exact lineup · at least ${o.teams.duo.minGames} games for 2s, ${o.teams.trio.minGames} for 3s`}
                        />
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            <TeamCard
                                label="Best 2s team"
                                info="Highest win rate for an exact 2-player lineup playing together on the same side."
                                team={o.teams.duo.best}
                                tone="green"
                                icon={<Trophy />}
                            />
                            <TeamCard
                                label="Worst 2s team"
                                info="Lowest win rate for an exact 2-player lineup playing together on the same side."
                                team={o.teams.duo.worst}
                                tone="red"
                                icon={<ThumbsDown />}
                            />
                            <TeamCard
                                label="Best 3s team"
                                info="Highest win rate for an exact 3-player lineup playing together on the same side."
                                team={o.teams.trio.best}
                                tone="green"
                                icon={<Trophy />}
                            />
                            <TeamCard
                                label="Worst 3s team"
                                info="Lowest win rate for an exact 3-player lineup playing together on the same side."
                                team={o.teams.trio.worst}
                                tone="red"
                                icon={<ThumbsDown />}
                            />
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

                    {/* Demo rivalries */}
                    {o.demoPairs.length > 0 && (
                        <section id="demo-rivalries" className="scroll-mt-28">
                            <SectionTitle
                                icon={<Bomb />}
                                tone="red"
                                title="Demo rivalries"
                                sub="Who keeps blowing up whom"
                                info="Every demolition in every game, grouped by attacker → victim."
                            />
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
                                                <Avatar
                                                    name={a.name}
                                                    src={a.img}
                                                    size={22}
                                                    className="!rounded-full"
                                                />
                                                <span className="truncate font-medium">
                                                    {a.name}
                                                </span>
                                                <Bomb className="text-loss h-3.5 w-3.5 shrink-0" />
                                                <Avatar
                                                    name={v.name}
                                                    src={v.img}
                                                    size={22}
                                                    className="!rounded-full"
                                                />
                                                <span className="text-fg-2 truncate">{v.name}</span>
                                                <span className="num ml-auto font-semibold">
                                                    {d.count}×
                                                </span>
                                            </div>
                                        );
                                    })}
                            </div>
                        </section>
                    )}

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
