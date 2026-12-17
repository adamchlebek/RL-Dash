import Link from 'next/link';
import {
    Activity,
    Award,
    Bomb,
    CalendarDays,
    Crosshair,
    Flame,
    Gauge,
    Goal,
    Hand,
    HeartHandshake,
    History,
    Map as MapIcon,
    Medal,
    Play,
    Plane,
    RotateCcw,
    Rocket,
    Shield,
    Sparkles,
    Swords,
    Target,
    TrendingUp,
    Users,
    Wind,
    Zap
} from 'lucide-react';
import { getPlayerProfile, type BoardRow, type PlayerProfile } from '@/lib/playerQueries';
import { getPowerFor } from '@/lib/powerQueries';
import {
    CARD_STATS_INFO,
    getCardAttrs,
    getPlayerCard,
    type PlayerCardData
} from '@/lib/playerCard';
import { CardAttributes, PlayerCard } from '@/components/player/PlayerCard';
import type { PowerCell } from '@/lib/power';
import {
    getGoalProfiles,
    getStyleVictims,
    getPairings,
    getSeriesCareers,
    getSessions,
    type GoalProfile,
    type StyleVictim,
    type Pairing,
    type SeriesCareer,
    type Session
} from '@/lib/insights';
import { GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { groupFinishShare, type GroupFinish } from '@/components/player/GoalFinish';
import {
    DefenseSection,
    DuosSection,
    GearSection,
    KickoffControlSection,
    RatingSection,
    ScoringSection,
    SeriesSection,
    hasGear
} from '@/app/players/[id]/InsightSections';
import { SectionNav } from '@/components/ui/SectionNav';
import { SectionTitle } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { LocalTime } from '@/components/ui/local-time';
import {
    Card,
    CompareGrid,
    GREEN,
    HighCard,
    Mini,
    MiniGrid,
    ShareBar,
    SplitTable,
    WhoCounts
} from '@/components/player/Parts';
import { AggHeatmap, PadFavourites, ShotMapAgg, TouchMap } from '@/components/player/FieldMaps';
import { ContribTrend, ScoreTrend } from '@/components/player/TrendChart';
import { Weekdays } from '@/components/player/Weekdays';
import { StreakChip } from '@/components/player/PlayersBrowser';
import { watchHref } from '@/components/player/watch';
import { plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { XG_INFO, XG_MORE } from '@/lib/statCatalog';

import { LazyRest } from '@/components/ui/LazyRest';
import { loadPlayerRest } from '@/app/actions/player';


const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(0)}%` : '–');
const per = (n: number, games: number, digits = 2) => (games ? (n / games).toFixed(digits) : '–');


export interface ProfileProps {
    p: PlayerProfile;
    goals: GoalProfile | undefined;
    groupShare: Record<GoalStyle, number>;
    groupFinish: GroupFinish;
    received: StyleVictim | undefined;
    pairings: { together: Pairing[]; against: Pairing[] };
    career: SeriesCareer | undefined;
    sessions: Session[];
    power: { cell: PowerCell | null; board: BoardRow[] };
    card: PlayerCardData;
}

/** Everything the player page renders (cached loaders), or the empty-state page / null for an unknown player. */
export async function playerPageData(id: string): Promise<ProfileProps | React.ReactElement | null> {
    const data = await getPlayerProfile(id);
    if (!data) return null;
    if (data.empty) {
        return (
            <div className="flex flex-col gap-6 pt-4">
                <div className="flex items-center gap-4">
                    <Avatar
                        name={data.player.name}
                        src={data.player.imageUrl}
                        size={64}
                        className="!rounded-full"
                    />
                    <h1 className="text-[32px] font-semibold tracking-tight">{data.player.name}</h1>
                </div>
                <div className="panel text-fg-3 px-6 py-16 text-center">
                    No games recorded for this player yet.
                </div>
            </div>
        );
    }
    const [goalProfiles, pairings, careers, sessions, styleVictims, power] = await Promise.all([
        getGoalProfiles(),
        getPairings(),
        getSeriesCareers(),
        getSessions(),
        getStyleVictims(),
        getPowerFor(data.player.id),
        getCardAttrs()
    ]);
    const goals = goalProfiles.find((g) => g.playerId === data.player.id);
    const card = await getPlayerCard(data, power.cell, goals);
    // The group's share of each goal type, for comparing against.
    const groupShare = Object.fromEntries(
        Object.keys(GOAL_STYLES).map((k) => [k, 0])
    ) as Record<GoalStyle, number>;
    const allGoals = goalProfiles.reduce((s, g) => s + g.goals, 0) || 1;
    for (const g of goalProfiles)
        for (const k of Object.keys(g.styles) as GoalStyle[]) groupShare[k] += g.styles[k] / allGoals;
    return {
        p: data,
        goals,
        card,
        groupShare,
        groupFinish: groupFinishShare(goalProfiles),
        received: styleVictims.find((v) => v.playerId === data.player.id),
        pairings,
        career: careers.find((c) => c.playerId === data.player.id),
        sessions,
        power
    };
}

export function Profile({
    p,
    power,
    card
}: ProfileProps): React.ReactElement {
    const h = p.hero;
    const G = h.games;
    const rate = (h.wins / G) * 100;

    const kpis = [
        { label: 'Games', value: G.toLocaleString() },
        { label: 'Record', value: `${h.wins}–${h.losses}` },
        {
            label: 'Win rate',
            value: `${rate.toFixed(0)}%`,
            color: rate >= 50 ? GREEN : 'var(--loss)'
        },
        { label: 'MVPs', value: h.mvps.toLocaleString() },
        { label: 'Goals', value: h.goals.toLocaleString() },
        { label: 'Assists', value: h.assists.toLocaleString() },
        { label: 'Saves', value: h.saves.toLocaleString() },
        { label: 'Best win streak', value: h.bestWin ? plural(h.bestWin, 'game') : '–' }
    ];

    return (
        <div className="flex flex-col gap-12 pt-4">
            {/* Hero: the player card, then the header */}
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
                <div className="self-center lg:self-start">
                    <PlayerCard card={card} />
                </div>
                <header className="flex min-w-0 flex-1 flex-col gap-5">
                    <div className="flex flex-wrap items-center gap-5">
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-3">
                                <h1 className="truncate text-[36px] leading-tight font-bold tracking-tight">
                                    {p.player.name}
                                </h1>
                                <StreakChip streak={h.streak} />
                            </div>
                            <p className="text-fg-3">
                                First seen <LocalTime date={h.firstPlayed} format="date" /> · last
                                played <LocalTime date={h.lastPlayed} format="relative" /> ·{' '}
                                {h.hours.toFixed(1)} hours played
                            </p>
                        </div>
                        <div className="flex flex-col items-start gap-1.5 sm:items-end">
                            <span className="text-fg-3 text-[12px]">
                                {p.form.length === 1 ? 'Last game' : `Last ${p.form.length} games`}
                            </span>
                            <div className="flex gap-1">
                                {[...p.form].reverse().map((f) => (
                                    <Link
                                        key={f.gameId}
                                        href={`/games/${f.gameId}`}
                                        title={`${f.won ? 'Win' : 'Loss'} ${f.score}`}
                                        className={cn(
                                            'flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-semibold transition-transform hover:-translate-y-0.5',
                                            f.won
                                                ? 'bg-[#34d399]/15 text-[#34d399]'
                                                : 'bg-loss/15 text-loss'
                                        )}
                                    >
                                        {f.won ? 'W' : 'L'}
                                    </Link>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border sm:grid-cols-4 xl:grid-cols-8">
                        {kpis.map((k) => (
                            <div key={k.label} className="bg-ink-1 px-4 py-3">
                                <div className="text-fg-3 text-[12px]">{k.label}</div>
                                <div
                                    className="num text-[22px] font-semibold tracking-tight"
                                    style={k.color ? { color: k.color } : undefined}
                                >
                                    {k.value}
                                </div>
                            </div>
                        ))}
                    </div>
                    <CardAttributes card={card} info={CARD_STATS_INFO} />
                </header>
            </div>

            {/* Career averages */}
            <SectionNav
                items={[
                    { id: 'career-averages', label: 'Averages' },
                    ...(p.rating.games.length ? [{ id: 'rating', label: 'Power & rating' }] : []),
                    { id: 'recent-form', label: 'Form' },
                    { id: 'goal-profile', label: 'Goals' },
                    { id: 'defense', label: 'Defense' },
                    { id: 'kickoffs-control', label: 'Kickoffs' },
                    { id: 'duos', label: 'Duos' },
                    { id: 'series', label: 'Series' },
                    { id: 'career-highs', label: 'Career highs' },
                    { id: 'splits', label: 'Splits' },
                    { id: 'on-the-field', label: 'On the field' },
                    { id: 'attack-duels', label: 'Attack' },
                    { id: 'positioning-boost', label: 'Positioning' },
                    { id: 'mechanics-demos', label: 'Mechanics' },
                    ...(hasGear(p) ? [{ id: 'car-camera', label: 'Car' }] : []),
                    { id: 'game-log', label: 'Game log' }
                ]}
            />
            <section id="career-averages" className="scroll-mt-28">
                <SectionTitle
                    icon={<Medal />}
                    tone="violet"
                    title="Career averages"
                    sub={`Per game, against the group of ${p.playerCount} players`}
                    info="Career figures. The bar is scaled to the group's best and the tick marks the group average; rank is among every player."
                />
                <CompareGrid stats={p.compare} />
            </section>

            <RatingSection p={p} power={power} />

            {/* Trend */}
            <section id="recent-form" className="scroll-mt-28">
                <SectionTitle
                    icon={<TrendingUp />}
                    tone="green"
                    title="Recent form"
                    sub={`Last ${plural(p.trend.length, 'game')}, oldest to newest`}
                />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <Card
                        title="Score per game"
                        icon={<Sparkles />}
                        tone="violet"
                        info="In-game points each match. Dots are green for wins and red for losses; the violet line is a 5-game rolling average."
                    >
                        <ScoreTrend points={p.trend} />
                    </Card>
                    <Card
                        title="Goals, assists & saves"
                        icon={<Goal />}
                        tone="orange"
                        aside={
                            <span className="flex gap-3">
                                <Dot c="var(--orange)">Goals</Dot>
                                <Dot c="var(--blue)">Assists</Dot>
                                <Dot c="#22d3ee">Saves</Dot>
                            </span>
                        }
                    >
                        <ContribTrend points={p.trend} />
                    </Card>
                </div>
            </section>

            <LazyRest
                load={loadPlayerRest.bind(null, p.player.id)}
                cacheKey={p.player.id}
                ids={PLAYER_REST_IDS}
                label={`the rest of ${p.player.name}’s page`}
            />
        </div>
    );
}

/** Sections rendered by ProfileRest (for #links into them). */
const PLAYER_REST_IDS = ['goal-profile', 'defense', 'kickoffs-control', 'duos', 'series', 'career-highs', 'splits', 'on-the-field', 'attack-duels', 'positioning-boost', 'mechanics-demos', 'car-camera', 'game-log'];

/** Everything below the form section, streamed in after the page (loadPlayerRest). */
export function ProfileRest({
    p,
    goals,
    groupShare,
    groupFinish,
    received,
    pairings,
    career,
    sessions
}: ProfileProps): React.ReactElement {
    const h = p.hero;
    const t = p.totals;
    const G = h.games;

    const touchTotal = t.touches || 0;
    const rot = p.teamLines;
    const fiftyTotal = t.fiftyWins + t.fiftyLosses + t.fiftyNeutral;
    const tracked = t.trackedTime || 0;
    return (
        <>
            <ScoringSection p={p} profile={goals} groupShare={groupShare} groupFinish={groupFinish} received={received} />
            <DefenseSection p={p} />
            <KickoffControlSection p={p} />
            <DuosSection p={p} pairings={pairings} />
            <SeriesSection p={p} career={career} sessions={sessions} />

            {/* Career highs */}
            <section id="career-highs" className="scroll-mt-28">
                <SectionTitle
                    icon={<Flame />}
                    tone="orange"
                    title="Career highs"
                    sub="Best single-game performances · watch them in 3D"
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <HighCard
                        label="Most points"
                        icon={<Sparkles />}
                        tone="violet"
                        high={p.highs.score}
                    />
                    <HighCard
                        label="Most goals"
                        icon={<Goal />}
                        tone="orange"
                        high={p.highs.goals}
                        moments="goal"
                    />
                    <HighCard
                        label="Most assists"
                        icon={<HeartHandshake />}
                        tone="blue"
                        high={p.highs.assists}
                    />
                    <HighCard
                        label="Most saves"
                        icon={<Shield />}
                        tone="cyan"
                        high={p.highs.saves}
                        moments="save"
                    />
                    <HighCard
                        label="Most shots"
                        icon={<Crosshair />}
                        tone="orange"
                        high={p.highs.shots}
                        moments="shot"
                    />
                    <HighCard
                        label="Most touches"
                        icon={<Hand />}
                        tone="cyan"
                        high={p.highs.touches}
                    />
                    <HighCard
                        label="Most passes"
                        icon={<Users />}
                        tone="blue"
                        high={p.highs.passes}
                        info="Passes are touches that a teammate was next to touch, moving the ball toward them."
                    />
                    <HighCard
                        label="Most demos"
                        icon={<Bomb />}
                        tone="red"
                        high={p.highs.demos}
                        moments="demo"
                    />
                    <HighCard
                        label="Most 50/50s won"
                        icon={<Swords />}
                        tone="pink"
                        high={p.highs.fifties}
                        info="A 50/50 is when they and an opponent hit the ball at almost the same moment. Won means the ball went their team's way."
                    />
                    <HighCard
                        label="Highest xG"
                        icon={<Target />}
                        tone="green"
                        high={p.highs.xg}
                        info="Expected goals: the summed chance of each of their shots going in, based on where and how it was taken."
                    />
                    <HighCard
                        label="Hardest hit"
                        icon={<Zap />}
                        tone="yellow"
                        high={p.highs.hardestHit}
                        info="Fastest ball speed straight off one of their touches."
                    />
                    <HighCard
                        label="Fastest average speed"
                        icon={<Gauge />}
                        tone="cyan"
                        high={p.highs.fastest}
                    />
                    <HighCard
                        label="Most boost stolen"
                        icon={<Rocket />}
                        tone="orange"
                        high={p.highs.stolen}
                        info="Boost picked up from pads on the opponent's half of the field."
                    />
                    <HighCard
                        label="Most aerial touches"
                        icon={<Plane />}
                        tone="violet"
                        high={p.highs.aerials}
                    />
                </div>
            </section>

            {/* Splits */}
            <section id="splits" className="scroll-mt-28">
                <SectionTitle
                    icon={<CalendarDays />}
                    tone="blue"
                    title="Splits"
                    sub="How results change with the setting"
                />
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    <Card title="By mode" icon={<Users />} tone="blue">
                        <SplitTable rows={p.splits.mode} empty="No 2v2 or 3v3 games yet" />
                    </Card>
                    <Card title="By team colour" icon={<Activity />} tone="orange">
                        <SplitTable rows={p.splits.color} />
                    </Card>
                    <Card
                        title="Game situation"
                        icon={<Swords />}
                        tone="pink"
                        info="Overtime vs regulation games, and games decided by one goal vs by three or more."
                    >
                        <SplitTable rows={p.splits.type} />
                    </Card>
                    <Card
                        title="By map"
                        icon={<MapIcon />}
                        tone="cyan"
                        className="md:col-span-2 xl:col-span-2"
                    >
                        <SplitTable rows={p.splits.map} />
                    </Card>
                    <Card
                        title="By weekday"
                        icon={<CalendarDays />}
                        tone="green"
                        info="Win rate on each day of the week, in your local timezone."
                    >
                        <Weekdays games={p.splits.days} />
                    </Card>
                </div>
            </section>

            {/* On the field */}
            <section id="on-the-field" className="scroll-mt-28">
                <SectionTitle
                    icon={<MapIcon />}
                    tone="cyan"
                    title="On the field"
                    sub="Every game flipped so they always attack to the right"
                    info="Games played on orange are mirrored so all their games line up: own goal on the left, opponent's goal on the right."
                />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card
                        title="Heatmap"
                        icon={<Flame />}
                        tone="violet"
                        info="Where they spent their time during live play, summed over every game. Brighter means more time there."
                    >
                        <AggHeatmap grid={p.field.heat} />
                    </Card>
                    <Card
                        title="Shot map"
                        icon={<Crosshair />}
                        tone="orange"
                        info="Where they were when they shot, scored or saved. Click a mark to watch that moment in the 3D viewer."
                    >
                        {p.field.shots.length ? (
                            <ShotMapAgg shots={p.field.shots} />
                        ) : (
                            <Empty>No shots recorded yet</Empty>
                        )}
                    </Card>
                    <Card
                        title="Touch map"
                        icon={<Hand />}
                        tone="cyan"
                        info={`Every ball touch from their last ${plural(p.field.touchGames, 'game')}. Hard hits are powerful strikes; controlled touches are soft dribbles, carries and traps.`}
                    >
                        {p.field.touches.length ? (
                            <TouchMap touches={p.field.touches} />
                        ) : (
                            <Empty>No touches recorded yet</Empty>
                        )}
                    </Card>
                </div>
            </section>

            {/* Shooting, passing, duels */}
            <section id="attack-duels" className="scroll-mt-28">
                <SectionTitle icon={<Target />} tone="green" title="Attack & duels" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card
                        title="Shooting & xG"
                        icon={<Target />}
                        tone="green"
                        info={XG_INFO}
                        more={XG_MORE}
                    >
                        <MiniGrid cols="grid-cols-2">
                            <Mini
                                label="Shooting %"
                                value={pct(t.goals, t.shots)}
                                sub={`${plural(t.goals, 'goal')} from ${plural(t.shots, 'shot')}`}
                                info="Goals divided by shots on target."
                            />
                            <Mini label="Shots / game" value={per(t.shots, G)} />
                            {p.xg.games > 0 ? (
                                <>
                                    <Mini
                                        label="Expected goals"
                                        value={p.xg.xg.toFixed(1)}
                                        sub={`${per(p.xg.xg, p.xg.games)} per game`}
                                    />
                                    <Mini
                                        label="Goals − xG"
                                        value={`${p.xg.goals - p.xg.xg >= 0 ? '+' : ''}${(p.xg.goals - p.xg.xg).toFixed(1)}`}
                                        tone={p.xg.goals >= p.xg.xg ? GREEN : 'var(--loss)'}
                                        sub={
                                            p.xg.goals >= p.xg.xg
                                                ? 'Finishing above expected'
                                                : 'Finishing below expected'
                                        }
                                        info="Positive means they score more than their chances suggest (clinical); negative means they miss chances they 'should' score."
                                    />
                                    <Mini
                                        label="xG per shot"
                                        value={p.xg.shots ? (p.xg.xg / p.xg.shots).toFixed(2) : '–'}
                                        info="Average quality of their shots. Higher means they shoot from better positions."
                                    />
                                    <Mini
                                        label="Hard hits"
                                        value={pct(t.hardHits, touchTotal)}
                                        sub="of touches"
                                        info="Share of touches that were powerful strikes."
                                    />
                                </>
                            ) : (
                                <div className="bg-ink-1 text-fg-4 col-span-2 px-3 py-2.5 text-[12px]">
                                    The xG model covers 1v1 and 2v2 games only.
                                </div>
                            )}
                        </MiniGrid>
                    </Card>
                    <Card
                        title="Passing"
                        icon={<Users />}
                        tone="blue"
                        info="A pass is a touch where the next player to touch the ball is a teammate, moving it toward them."
                    >
                        <MiniGrid>
                            <Mini
                                label="Passes"
                                value={t.passes}
                                sub={`${per(t.passes, G)} / game`}
                            />
                            <Mini
                                label="Received"
                                value={t.passesReceived}
                                sub={`${per(t.passesReceived, G)} / game`}
                            />
                            <Mini
                                label="Avg length"
                                value={
                                    t.passes
                                        ? `${Math.round(t.passDistance / t.passes / 100) / 10}k`
                                        : '–'
                                }
                                sub="unreal units"
                            />
                            <Mini
                                label="Centers"
                                value={t.centers}
                                info="Balls played from the side of the field into the middle in front of goal."
                            />
                            <Mini
                                label="One-timers"
                                value={t.oneTimers}
                                info="Shots struck first-time off a teammate's pass without settling the ball."
                            />
                            <Mini
                                label="Ball advance"
                                value={`${Math.round(t.ballAdvance / G / 100) / 10}k`}
                                sub="uu / game"
                                info="How far up the field their touches pushed the ball, per game."
                            />
                        </MiniGrid>
                        <div className="grid grid-cols-1 gap-3 pt-1">
                            <div className="flex flex-col gap-2">
                                <span className="text-fg-3 text-[12px]">Passes to</span>
                                <WhoCounts rows={p.passing.to} empty="No completed passes yet" />
                            </div>
                            <div className="flex flex-col gap-2">
                                <span className="text-fg-3 text-[12px]">Passes from</span>
                                <WhoCounts rows={p.passing.from} empty="No passes received yet" />
                            </div>
                        </div>
                    </Card>
                    <Card title="Duels" icon={<Swords />} tone="pink">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-fg-3 flex items-center gap-1 text-[12px]">
                                50/50s <span className="num text-fg-4">· {fiftyTotal}</span>
                            </span>
                            <ShareBar
                                parts={[
                                    { label: 'Won', value: t.fiftyWins, color: GREEN },
                                    { label: 'Neutral', value: t.fiftyNeutral, color: '#80808b' },
                                    { label: 'Lost', value: t.fiftyLosses, color: 'var(--loss)' }
                                ]}
                            />
                        </div>
                        <MiniGrid>
                            <Mini label="Bumps" value={t.bumps} sub={`${t.bumpsTaken} taken`} />
                            <Mini
                                label="Whiffs"
                                value={t.whiffs}
                                sub={`${per(t.whiffs, G)} / game`}
                                info="Attempts to hit the ball that missed it entirely."
                            />
                            <Mini
                                label="Beaten to ball"
                                value={t.beatenToBall}
                                info="Times an opponent got to a contested ball first."
                            />
                        </MiniGrid>
                    </Card>
                </div>
            </section>

            {/* Positioning & boost */}
            <section id="positioning-boost" className="scroll-mt-28">
                <SectionTitle icon={<Rocket />} tone="orange" title="Positioning & boost" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card
                        title="Rotation & position"
                        icon={<RotateCcw />}
                        tone="violet"
                        info="First man is the teammate closest to the ball (usually challenging), last man is furthest back covering goal. Only team games count."
                    >
                        {rot.first + rot.second + rot.third > 0 ? (
                            <ShareBar
                                parts={[
                                    {
                                        label: 'First man',
                                        value: rot.first,
                                        color: 'var(--orange)'
                                    },
                                    ...(rot.three
                                        ? [
                                              {
                                                  label: 'Second man',
                                                  value: rot.second,
                                                  color: '#a99dff'
                                              }
                                          ]
                                        : []),
                                    {
                                        label: rot.three ? 'Third man' : 'Second man',
                                        value: rot.three ? rot.third : rot.second + rot.third,
                                        color: 'var(--blue)'
                                    }
                                ]}
                            />
                        ) : (
                            <Empty>No team games yet</Empty>
                        )}
                        <div className="flex flex-col gap-1.5 pt-1">
                            <span className="text-fg-3 text-[12px]">Field thirds</span>
                            <ShareBar
                                parts={[
                                    {
                                        label: 'Defence',
                                        value: t.timeDefThird,
                                        color: 'var(--blue)'
                                    },
                                    {
                                        label: 'Midfield',
                                        value: t.timeNeutralThird,
                                        color: '#80808b'
                                    },
                                    {
                                        label: 'Attack',
                                        value: t.timeOffThird,
                                        color: 'var(--orange)'
                                    }
                                ]}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className="text-fg-3 text-[12px]">Relative to the ball</span>
                            <ShareBar
                                parts={[
                                    {
                                        label: 'Behind',
                                        value: t.timeBehindBall,
                                        color: 'var(--blue)'
                                    },
                                    {
                                        label: 'In front',
                                        value: t.timeInFrontBall,
                                        color: 'var(--orange)'
                                    }
                                ]}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className="text-fg-3 text-[12px]">Height</span>
                            <ShareBar
                                parts={[
                                    { label: 'Ground', value: t.timeGround, color: 'var(--blue)' },
                                    { label: 'Low air', value: t.timeLowAir, color: '#a99dff' },
                                    { label: 'High air', value: t.timeHighAir, color: '#f472b6' }
                                ]}
                            />
                        </div>
                    </Card>
                    <Card title="Boost habits" icon={<Rocket />} tone="orange">
                        <div className="flex flex-col gap-1.5">
                            <span className="text-fg-3 text-[12px]">Time at each boost level</span>
                            <ShareBar
                                parts={[
                                    { label: '0–25', value: t.timeBoost0to25, color: '#f87171' },
                                    { label: '25–50', value: t.timeBoost25to50, color: '#fbbf24' },
                                    { label: '50–75', value: t.timeBoost50to75, color: GREEN },
                                    { label: '75–100', value: t.timeBoost75to100, color: '#22d3ee' }
                                ]}
                            />
                        </div>
                        <MiniGrid>
                            <Mini label="Big pads" value={per(t.bigPads, G, 1)} sub="per game" />
                            <Mini
                                label="Small pads"
                                value={per(t.smallPads, G, 1)}
                                sub="per game"
                            />
                            <Mini
                                label="Pads stolen"
                                value={t.bigPadsStolen + t.smallPadsStolen}
                                sub={`${t.bigPadsStolen} big · ${t.smallPadsStolen} small`}
                                info="Pads they picked up on the opponent's half, denying the other team that boost."
                            />
                            <Mini
                                label="At zero boost"
                                value={pct(t.timeZeroBoost, tracked)}
                                sub="of live play"
                            />
                            <Mini
                                label="At full boost"
                                value={pct(t.timeFullBoost, tracked)}
                                sub="of live play"
                            />
                            <Mini
                                label="Wasted"
                                value={per(t.boostOverfill, G, 0)}
                                sub="overfill / game"
                                info="Boost lost by picking up a pad when nearly full: the amount above 100 that went to waste."
                            />
                        </MiniGrid>
                    </Card>
                    <Card
                        title="Favourite pads"
                        icon={<Zap />}
                        tone="yellow"
                        info="How often they picked up each boost pad across all their games (mirrored so they always attack right). Big pads show the pickup count."
                    >
                        <PadFavourites pads={p.field.pads} />
                    </Card>
                </div>
            </section>

            {/* Mechanics & demos */}
            <section id="mechanics-demos" className="scroll-mt-28">
                <SectionTitle icon={<Wind />} tone="pink" title="Mechanics & demos" />
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                    <Card title="Mechanics" icon={<Plane />} tone="pink" className="lg:col-span-2">
                        <MiniGrid cols="grid-cols-2 sm:grid-cols-4">
                            <Mini
                                label="Flicks"
                                value={t.flicks}
                                sub={`${per(t.flicks, G)} / game`}
                                info="Dribbling the ball on the car roof, then dodging to launch it."
                            />
                            <Mini
                                label="Flip resets"
                                value={t.flipResets}
                                sub={`${per(t.flipResets, G)} / game`}
                                info="Touching the ball with all four wheels in the air to regain a dodge."
                            />
                            <Mini
                                label="Air dribbles"
                                value={t.airDribbles}
                                sub={`${per(t.airDribbles, G)} / game`}
                                info="Carrying the ball through the air with several consecutive touches."
                            />
                            <Mini
                                label="Wall aerials"
                                value={t.wallAerials}
                                sub={`${per(t.wallAerials, G)} / game`}
                                info="Aerials started by jumping off a wall."
                            />
                            <Mini
                                label="Wavedashes"
                                value={t.wavedashes}
                                sub={`${per(t.wavedashes, G)} / game`}
                                info="Landing with a dodge to get an instant speed boost."
                            />
                            <Mini
                                label="Speed flips"
                                value={t.speedFlips}
                                sub={`${per(t.speedFlips, G)} / game`}
                                info="A cancelled diagonal flip, the fastest way to accelerate (often on kickoffs)."
                            />
                            <Mini
                                label="Half flips"
                                value={t.halfFlips}
                                sub={`${per(t.halfFlips, G)} / game`}
                                info="Backflip cancelled into a turn, to turn around quickly."
                            />
                            <Mini
                                label="Powerslides"
                                value={t.powerslides}
                                sub={`${per(t.powerslides, G, 0)} / game`}
                            />
                            <Mini
                                label="Aerial touches"
                                value={t.aerialTouches}
                                sub={pct(t.aerialTouches, touchTotal) + ' of touches'}
                            />
                            <Mini
                                label="Wall touches"
                                value={t.wallTouches}
                                sub={pct(t.wallTouches, touchTotal) + ' of touches'}
                            />
                            <Mini
                                label="First touches"
                                value={t.firstTouches}
                                info="Times they were first to the ball after it changed possession."
                            />
                            <Mini
                                label="Miles driven"
                                value={(t.distance / 160_934.4).toFixed(1)}
                                sub={`${(t.distance / 160_934.4 / G).toFixed(2)} / game`}
                            />
                        </MiniGrid>
                    </Card>
                    <Card
                        title="Demos"
                        icon={<Bomb />}
                        tone="red"
                        info="Demolitions: hitting an opponent at supersonic speed to blow their car up."
                    >
                        <MiniGrid cols="grid-cols-2">
                            <Mini label="Given" value={t.demos} sub={`${per(t.demos, G)} / game`} />
                            <Mini
                                label="Taken"
                                value={t.demosTaken}
                                sub={`${per(t.demosTaken, G)} / game`}
                            />
                        </MiniGrid>
                        <div className="flex flex-col gap-2">
                            <span className="text-fg-3 text-[12px]">Favourite victims</span>
                            <WhoCounts
                                rows={p.demos.victims}
                                empty="Hasn't demoed anyone yet"
                                unit="×"
                            />
                        </div>
                        <div className="flex flex-col gap-2">
                            <span className="text-fg-3 text-[12px]">Nemeses</span>
                            <WhoCounts
                                rows={p.demos.nemeses}
                                empty="Nobody has demoed them yet"
                                unit="×"
                            />
                        </div>
                    </Card>
                </div>
            </section>

            <GearSection p={p} />

            {/* Game log */}
            <section id="game-log" className="scroll-mt-28">
                <SectionTitle
                    icon={<History />}
                    tone="violet"
                    title="Game log"
                    sub={plural(p.log.length, 'game')}
                />
                <div className="panel overflow-x-auto">
                    <table className="w-full min-w-[980px] border-collapse text-[13px]">
                        <thead>
                            <tr className="text-fg-3 text-[12px]">
                                <th className="py-2.5 pr-2 pl-4 text-left font-medium">Date</th>
                                <th className="px-2 text-left font-medium">Result</th>
                                <th className="px-2 text-left font-medium">Mode</th>
                                <th className="px-2 text-left font-medium">With</th>
                                <th className="px-2 text-left font-medium">Against</th>
                                <th className="px-2 text-left font-medium">Map</th>
                                <th className="px-2 text-right font-medium">Score</th>
                                <th className="px-2 text-right font-medium">G</th>
                                <th className="px-2 text-right font-medium">A</th>
                                <th className="px-2 text-right font-medium">Sv</th>
                                <th className="px-2 text-right font-medium">Sh</th>
                                <th className="px-2 text-right font-medium">xG</th>
                                <th className="py-2.5 pr-4 pl-2 text-right font-medium" />
                            </tr>
                        </thead>
                        <tbody>
                            {p.log.map((g) => (
                                <tr
                                    key={g.gameId}
                                    className="group border-line border-t hover:bg-white/[0.02]"
                                >
                                    <td className="text-fg-3 py-2 pr-2 pl-4 whitespace-nowrap">
                                        <Link href={`/games/${g.gameId}`} className="hover:text-fg">
                                            <LocalTime date={g.playedAt} format="smart" />
                                        </Link>
                                    </td>
                                    <td className="px-2 whitespace-nowrap">
                                        <Link
                                            href={`/games/${g.gameId}`}
                                            className="inline-flex items-center gap-2"
                                        >
                                            <span
                                                className={cn(
                                                    'inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold',
                                                    g.won
                                                        ? 'bg-[#34d399]/15 text-[#34d399]'
                                                        : 'bg-loss/15 text-loss'
                                                )}
                                            >
                                                {g.won ? 'W' : 'L'}
                                            </span>
                                            <span className="num font-semibold">
                                                <span
                                                    className={
                                                        g.team === 0 ? 'text-blue' : 'text-orange'
                                                    }
                                                >
                                                    {g.forScore}
                                                </span>
                                                <span className="text-fg-4"> – </span>
                                                <span
                                                    className={
                                                        g.team === 0 ? 'text-orange' : 'text-blue'
                                                    }
                                                >
                                                    {g.againstScore}
                                                </span>
                                            </span>
                                            {g.overtime && (
                                                <span className="text-signal text-[11px]">OT</span>
                                            )}
                                            {g.mvp && (
                                                <Award
                                                    className="text-gold h-3.5 w-3.5"
                                                    aria-label="MVP"
                                                />
                                            )}
                                        </Link>
                                    </td>
                                    <td className="text-fg-3 px-2">
                                        {g.teamSize}v{g.teamSize}
                                    </td>
                                    <td className="text-fg-2 max-w-[10rem] truncate px-2">
                                        {g.mates.map((m) => m.name).join(', ') || (
                                            <span className="text-fg-4">–</span>
                                        )}
                                    </td>
                                    <td className="text-fg-2 max-w-[12rem] truncate px-2">
                                        {g.opponents.map((m) => m.name).join(', ')}
                                    </td>
                                    <td className="text-fg-3 max-w-[9rem] truncate px-2">
                                        {g.mapName ?? '–'}
                                    </td>
                                    <td className="num px-2 text-right font-medium">{g.score}</td>
                                    <td
                                        className={cn(
                                            'num px-2 text-right',
                                            g.goals ? 'text-fg' : 'text-fg-4'
                                        )}
                                    >
                                        {g.goals}
                                    </td>
                                    <td
                                        className={cn(
                                            'num px-2 text-right',
                                            g.assists ? 'text-fg' : 'text-fg-4'
                                        )}
                                    >
                                        {g.assists}
                                    </td>
                                    <td
                                        className={cn(
                                            'num px-2 text-right',
                                            g.saves ? 'text-fg' : 'text-fg-4'
                                        )}
                                    >
                                        {g.saves}
                                    </td>
                                    <td
                                        className={cn(
                                            'num px-2 text-right',
                                            g.shots ? 'text-fg' : 'text-fg-4'
                                        )}
                                    >
                                        {g.shots}
                                    </td>
                                    <td className="num text-fg-3 px-2 text-right">
                                        {g.xg != null ? g.xg.toFixed(2) : '–'}
                                    </td>
                                    <td className="py-2 pr-4 pl-2 text-right">
                                        <Link
                                            href={watchHref(g.gameId, {
                                                player: g.gp,
                                                ...(g.goals ? { moments: 'goal' } : {})
                                            })}
                                            title={
                                                g.goals ? 'Watch their goals in 3D' : 'Watch in 3D'
                                            }
                                            className="text-fg-4 hover:bg-ink-3 hover:text-fg inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] transition-colors"
                                        >
                                            <Play className="h-3 w-3" />
                                            Watch
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
        </>
    );
}

function Dot({ c, children }: { c: string; children: React.ReactNode }): React.ReactElement {
    return (
        <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm" style={{ background: c }} />
            {children}
        </span>
    );
}

function Empty({ children }: { children: React.ReactNode }): React.ReactElement {
    return <p className="text-fg-4 py-10 text-center text-[13px]">{children}</p>;
}
