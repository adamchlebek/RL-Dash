import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
    Activity,
    BarChart3,
    Bomb,
    CarFront,
    Crosshair,
    Flame,
    Goal,
    Hand,
    Network,
    Rocket,
    Swords,
    Table2,
    Zap
} from 'lucide-react';
import { getGame, type GameDetail } from '@/lib/queries';
import { ScoreBug } from '@/components/game/ScoreBug';
import { GoalCard, HeatmapGrid, PadMap, ShotMap, type Names } from '@/components/game/FieldViews';
import { StatTable, type StatRow } from '@/components/game/StatTable';
import { rateGame, type RatingResult } from '@/lib/rating';
import { getRatingCalibration } from '@/lib/ratingCalibration';
import { MatchFlow, type FlowEvent, type FlowType } from '@/components/game/MatchFlow';
import { TouchMap, type TouchPoint } from '@/components/game/TouchMap';
import { Setups, readSetups } from '@/components/game/Setups';
import { Demos, Fifties, Kickoffs, PassNetwork } from '@/components/game/Duels';
import { makeClock } from '@/components/game/clock';
import { TeamBar, watchHref } from '@/components/game/ui';
import { SectionNav } from '@/components/ui/SectionNav';
import { SectionTitle } from '@/components/overview/Cards';
import type { MomentumPoint } from '@/components/charts/Momentum';
import { fmtClock, mph } from '@/lib/format';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const game = await getGame((await params).id);
    if (!game) return { title: 'Game not found' };
    const blue = game.players
        .filter((p) => p.team === 0)
        .map((p) => p.name)
        .join(' & ');
    const orange = game.players
        .filter((p) => p.team === 1)
        .map((p) => p.name)
        .join(' & ');
    return { title: `${blue} ${game.blueScore}–${game.orangeScore} ${orange}` };
}

type TeamStats = { possession?: number; xg?: number | null };

function comparison(game: GameDetail) {
    const sum = (team: number, key: keyof GameDetail['players'][number]) =>
        game.players.filter((p) => p.team === team).reduce((s, p) => s + (Number(p[key]) || 0), 0);
    const bs = game.blueStats as TeamStats;
    const os = game.orangeStats as TeamStats;
    const rows: { label: string; blue: number; orange: number; format?: (v: number) => string }[] =
        [
            {
                label: 'Possession',
                blue: bs.possession ?? 0,
                orange: os.possession ?? 0,
                format: (v) => fmtClock(v)
            },
            { label: 'Shots', blue: sum(0, 'shots'), orange: sum(1, 'shots') },
            { label: 'Saves', blue: sum(0, 'saves'), orange: sum(1, 'saves') },
            { label: 'Passes', blue: sum(0, 'passes'), orange: sum(1, 'passes') },
            { label: '50/50s won', blue: sum(0, 'fiftyWins'), orange: sum(1, 'fiftyWins') },
            { label: 'Touches', blue: sum(0, 'touches'), orange: sum(1, 'touches') },
            { label: 'Demos', blue: sum(0, 'demos'), orange: sum(1, 'demos') },
            { label: 'Boost stolen', blue: sum(0, 'boostStolen'), orange: sum(1, 'boostStolen') },
            {
                label: 'Time in attacking third',
                blue: sum(0, 'timeOffThird'),
                orange: sum(1, 'timeOffThird'),
                format: (v) => fmtClock(v)
            }
        ];
    if (bs.xg != null && os.xg != null)
        rows.splice(1, 0, {
            label: 'Expected goals (xG)',
            blue: bs.xg,
            orange: os.xg,
            format: (v) => v.toFixed(2)
        });
    return rows;
}

const STAT_COLUMNS = [
    'score',
    'goals',
    'assists',
    'saves',
    'shots',
    'xg',
    'touches',
    'demos',
    'demosTaken',
    'passes',
    'passesReceived',
    'centers',
    'oneTimers',
    'hardHits',
    'aerialTouches',
    'ballAdvance',
    'maxHitSpeed',
    'fiftyWins',
    'fiftyLosses',
    'kickoffWins',
    'kickoffLosses',
    'bumps',
    'bumpsTaken',
    'whiffs',
    'beatenToBall',
    'bpm',
    'avgBoost',
    'boostCollected',
    'boostStolen',
    'bigPads',
    'smallPads',
    'boostOverfill',
    'timeZeroBoost',
    'avgSpeed',
    'distance',
    'timeSupersonic',
    'timeGround',
    'timeLowAir',
    'timeHighAir',
    'powerslides',
    'flicks',
    'flipResets',
    'airDribbles',
    'wallAerials',
    'speedFlips',
    'wavedashes',
    'halfFlips',
    'timeDefThird',
    'timeNeutralThird',
    'timeOffThird',
    'timeBehindBall',
    'timeFirstMan',
    'timeSecondMan',
    'timeThirdMan',
    'avgDistToBall',
    'firstManStints',
    'longestFirstMan',
    'trackedTime',
    'rating',
    'concededLastBack',
    'caughtAhead',
    'concededLowBoost',
    'timeDemolished',
    'timeShadowDefense',
    'kickoffFakes',
    'kickoffCheats',
    'kickoffGoBoost',
    'kickoffBoostAfter',
    'speedFlipQuality',
    'speedFlipsClean',
    'carries',
    'carryTime',
    'longestCarry',
    'controlTime',
    'doubleTaps',
    'halfVolleys',
    'backboards',
    'mustyFlicks'
] as const;

const BUILDUP: Record<string, string> = {
    counter_attack: 'counter attack',
    sustained_pressure: 'sustained pressure',
    kickoff: 'off the kickoff',
    other: 'open play'
};

const BIG_HIT = 3000;

export default async function GamePage({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<React.ReactElement> {
    const [game, cal] = await Promise.all([params.then((p) => getGame(p.id)), getRatingCalibration()]);
    if (!game) notFound();

    const names: Names = new Map(
        game.players.map((p) => [
            p.id,
            { name: p.name, team: p.team, img: p.player.imageUrl, playerId: p.playerId }
        ])
    );
    const index = new Map(game.players.map((p, i) => [p.id, i]));
    const players = game.players.map((p) => ({
        name: p.name,
        img: p.player.imageUrl,
        team: p.team
    }));
    const clock = makeClock(game.events);
    const withClock = (r: RatingResult, at: (t: number) => number): RatingResult =>
        r.moments ? { ...r, moments: r.moments.map((m) => ({ ...m, clock: Math.round(at(m.t)) })) } : r;
    const goals = game.events.filter((e) => e.type === 'goal');
    const running: [number, number] = [0, 0];
    const scoreAfter = goals.map((g): [number, number] => {
        running[g.team === 1 ? 1 : 0]++;
        return [running[0], running[1]];
    });

    // Momentum, re-timed to the match clock (dead time removed).
    const momentum = (game.momentum ?? { teams: [] }) as {
        teams: { is_team_0: boolean; points: [number, number | null, number | null][] }[];
    };
    const curve = (isBlue: boolean): MomentumPoint[] =>
        (momentum.teams.find((t) => t.is_team_0 === isBlue)?.points ?? [])
            .filter((p) => p[1] != null && clock.live(p[0]))
            .map((p) => [Math.round(clock.at(p[0]) * 10) / 10, p[1]!]);
    const blueCurve = curve(true);
    const orangeCurve = curve(false);
    const hasMomentum =
        blueCurve.length > 2 && [...blueCurve, ...orangeCurve].some((p) => p[1] > 0);

    // Timeline moments.
    const flow: FlowEvent[] = [];
    for (const e of game.events) {
        let type: FlowType | null = null;
        let detail: string | undefined;
        if (e.type === 'goal') {
            type = 'goal';
            detail = [e.value ? `${mph(e.value).toFixed(0)} mph` : null, BUILDUP[e.tags[0] ?? '']]
                .filter(Boolean)
                .join(' · ');
        } else if (
            e.type === 'shot' ||
            e.type === 'save' ||
            e.type === 'demo' ||
            e.type === 'flick' ||
            e.type === 'flip_reset' ||
            e.type === 'air_dribble'
        ) {
            type = e.type;
            if (e.type === 'flick' && e.tags.length) detail = `${e.tags.join(' ')} flick`;
        } else if (e.type === 'bump' && !e.tags.includes('team') && (e.value ?? 0) >= BIG_HIT) {
            type = 'big_hit';
            detail = 'Hard bump';
        }
        if (!type) continue;
        flow.push({
            id: e.id,
            t: Math.round(clock.at(e.time) * 10) / 10,
            type,
            team: e.team ?? 0,
            who: e.playerId ? (index.get(e.playerId) ?? null) : null,
            target: e.targetId ? (index.get(e.targetId) ?? null) : null,
            detail,
            href: watchHref(game.id, {
                t: Math.max(0, e.time - (type === 'goal' ? 5 : 2)),
                player: e.playerId
            })
        });
    }

    const touches: TouchPoint[] = game.events
        .filter((e) => e.type === 'touch' && e.playerId && (e.ballX ?? e.x) != null)
        .map((e) => {
            const hard = e.tags.includes('hard_hit');
            return {
                x: Math.round(e.ballX ?? e.x!),
                y: Math.round(e.ballY ?? e.y!),
                team: e.team ?? 0,
                who: index.get(e.playerId!) ?? 0,
                hard,
                mph: mph(e.value ?? 0),
                href: hard ? watchHref(game.id, { t: e.time, player: e.playerId }) : undefined
            };
        });

    const rows: StatRow[] = game.players.map((p) => ({
        id: p.id,
        playerId: p.playerId,
        name: p.name,
        team: p.team,
        img: p.player.imageUrl,
        s: Object.fromEntries(STAT_COLUMNS.map((k) => [k, (p[k] as number | null) ?? null])),
        breakdown: p.rating != null ? withClock(rateGame(p, game.duration, cal, game.teamSize), clock.at) : null
    }));

    const setups = readSetups(
        game.players.map((p) => ({
            id: p.id,
            playerId: p.playerId,
            name: p.name,
            team: p.team,
            img: p.player.imageUrl,
            loadout: p.loadout,
            camera: p.camera,
            ping: p.ping
        }))
    );

    return (
        <div className="flex flex-col gap-12 pt-2">
            <ScoreBug game={game} />

            <SectionNav
                items={[
                    { id: 'match-flow', label: 'Match flow' },
                    { id: 'team-comparison', label: 'Comparison' },
                    { id: 'kickoffs', label: 'Kickoffs' },
                    { id: 'goals', label: 'Goals' },
                    { id: 'shot-map', label: 'Shot map' },
                    { id: 'touch-map', label: 'Touch map' },
                    { id: 'passing-network', label: 'Passing' },
                    { id: 'boost-pads', label: 'Boost pads' },
                    { id: '50-50s', label: '50/50s' },
                    { id: 'demos', label: 'Demos' },
                    { id: 'player-stats', label: 'Stats' },
                    ...(setups.length ? [{ id: 'cars-camera', label: 'Cars & camera' }] : []),
                    { id: 'heatmaps', label: 'Heatmaps' }
                ]}
            />
            <section id="match-flow" className="scroll-mt-28">
                <SectionTitle
                    icon={<Activity />}
                    tone="violet"
                    title="Match flow"
                    sub={
                        hasMomentum
                            ? 'Pressure and key moments, on the match clock'
                            : 'Key moments, on the match clock'
                    }
                    info={
                        hasMomentum
                            ? 'The shaded river is each team’s chance of scoring in the next few seconds, from a model trained on ball and car positions (blue above the line, orange below). The markers underneath are key moments: hover one for details, click it to watch it in 3D. Time between a goal and the next kickoff is removed.'
                            : 'Key moments on the match clock: hover one for details, click it to watch it in 3D. Big hits are hard bumps on opponents. Time between a goal and the next kickoff is removed. (The pressure curve is only available for 2v2 games.)'
                    }
                />
                <div className="panel p-4 sm:p-5">
                    <MatchFlow
                        events={flow}
                        players={players}
                        total={Math.max(1, clock.total)}
                        blue={hasMomentum ? blueCurve : null}
                        orange={hasMomentum ? orangeCurve : null}
                        goals={goals.map((g) => ({
                            t: clock.at(g.time),
                            team: g.team ?? 0,
                            scorer: names.get(g.playerId ?? '')?.name ?? ''
                        }))}
                    />
                </div>
            </section>

            <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6">
                <section id="team-comparison" className="scroll-mt-28">
                    <SectionTitle
                        icon={<BarChart3 />}
                        tone="blue"
                        title="Team comparison"
                        info="Blue on the left, orange on the right; the bar shows each team's share. Possession is time the team last controlled the ball. Expected goals (xG) adds up how likely each shot was to score, so it shows who made the better chances regardless of the result."
                    />
                    <div className="panel px-4 py-2 sm:px-5">
                        {comparison(game).map((r) => (
                            <TeamBar key={r.label} {...r} />
                        ))}
                    </div>
                </section>
                <section id="kickoffs" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Zap />}
                        tone="yellow"
                        title="Kickoffs"
                        info="Who went for each kickoff and what came of it. Possession means that team came away with the ball; pressure means they pushed the ball into the other half without clearly owning it. Exit speed is how fast the ball left the kickoff. Click a row to watch it."
                    />
                    <div className="panel p-4 sm:p-5">
                        <Kickoffs game={game} clock={clock} names={names} />
                    </div>
                </section>
            </div>

            {goals.length > 0 && (
                <section id="goals" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Goal />}
                        tone="orange"
                        title="Goals"
                        sub="Everyone’s position and boost the moment it went in"
                        info="Each card freezes the field when the ball crossed the line. The dashed line runs from the scorer’s shot to where the ball went in; the dashed ring marks each team’s last player back; the bar under each car is their boost (red when a defender had under 10). Gold tags say what the goal meant (game winner, equalizer…), violet ones how it was scored, and the team-coloured one how the attack built up. Hover any tag for details. Last back is the defender closest to their own goal when it went in."
                    />
                    <div className="scrollbar-none -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
                        {goals.map((g, i) => (
                            <GoalCard
                                key={g.id}
                                goal={g}
                                index={i}
                                clock={clock.at(g.time)}
                                names={names}
                                gameId={game.id}
                                score={scoreAfter[i]}
                            />
                        ))}
                    </div>
                </section>
            )}

            <div className="grid grid-cols-1 gap-12 lg:grid-cols-2 lg:gap-6">
                <section id="shot-map" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Crosshair />}
                        tone="orange"
                        title="Shot map"
                        info="Where every shot, save and goal was taken from. Blue attacks to the right, orange to the left. Click a mark to watch it in 3D."
                    />
                    <div className="panel p-4 sm:p-5">
                        <ShotMap events={game.events} gameId={game.id} />
                    </div>
                </section>
                <section id="touch-map" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Hand />}
                        tone="cyan"
                        title="Touch map"
                        info="Every touch of the ball, placed where the ball was. Hard hits (big changes in ball speed) are drawn larger with a white ring; click one to watch it. Pick a player to see just their touches."
                    />
                    <div className="panel p-4 sm:p-5">
                        <TouchMap touches={touches} players={players} />
                    </div>
                </section>
                <section id="passing-network" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Network />}
                        tone="blue"
                        title="Passing network"
                        info="Each player sits at their average position for the game (from their heatmap); bigger circles were more involved in passing. Lines join teammates who passed to each other, thicker for more passes. A pass is a touch that a teammate touched next."
                    />
                    <div className="panel p-4 sm:p-5">
                        <PassNetwork game={game} names={names} />
                    </div>
                </section>
                <section id="boost-pads" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Rocket />}
                        tone="orange"
                        title="Boost pads"
                        info="Every boost pad on the field. Circle size is how often it was picked up; the pie split shows how much of that was blue vs orange. Taking pads in the opponent's half is stealing boost."
                    />
                    <div className="panel p-4 sm:p-5">
                        <PadMap game={game} />
                    </div>
                </section>
                <section id="50-50s" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Swords />}
                        tone="pink"
                        title="50/50s"
                        info="A 50/50 is when players from both teams hit the ball at almost the same time. The winner is the team that came away with it; neutral means nobody clearly did. Dots show where they happened; click one to watch."
                    />
                    <div className="panel p-4 sm:p-5">
                        <Fifties game={game} names={names} />
                    </div>
                </section>
                <section id="demos" className="scroll-mt-28">
                    <SectionTitle
                        icon={<Bomb />}
                        tone="red"
                        title="Demos"
                        info="Every demolition: who hit whom, when, and where the victim was blown up. Numbers on the field match the list. Click one to watch it."
                    />
                    <div className="panel p-4 sm:p-5">
                        <Demos game={game} clock={clock} names={names} />
                    </div>
                </section>
            </div>

            <section id="player-stats" className="scroll-mt-28">
                <SectionTitle
                    icon={<Table2 />}
                    tone="violet"
                    title="Player stats"
                    info="Every tracked stat by player, grouped into tabs. The best value in the game for each column is highlighted (blame stats mark the most in red), and the gold star marks the game’s top rating. Tap or hover a rating to see what added to it and took away from it. Hover a column header for its definition."
                />
                <StatTable rows={rows} gameId={game.id} duration={game.duration} />
            </section>

            {setups.length > 0 && (
                <section id="cars-camera" className="scroll-mt-28">
                    <SectionTitle
                        icon={<CarFront />}
                        tone="cyan"
                        title="Cars & camera"
                        sub="What everyone drove and how they see the game"
                        info="Read from the replay: each player’s car and hitbox, cosmetics, camera settings and their ping to the server. Older replays and some platforms don’t record all of it, so missing parts are left out."
                    />
                    <Setups setups={setups} />
                </section>
            )}

            <section id="heatmaps" className="scroll-mt-28">
                <SectionTitle
                    icon={<Flame />}
                    tone="orange"
                    title="Heatmaps"
                    sub="Where everyone spent live play"
                    info="Brighter areas are where a player (or the ball) spent more time during live play. Blue attacks to the right, orange to the left."
                />
                <HeatmapGrid game={game} />
            </section>
        </div>
    );
}
