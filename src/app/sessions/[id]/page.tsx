import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import {
    ArrowLeft,
    ArrowRight,
    Award,
    Bomb,
    Clock,
    Crosshair,
    Flame,
    Footprints,
    Gauge,
    Goal,
    Ghost,
    Layers,
    Rocket,
    Skull,
    Sparkles,
    Star,
    Swords,
    Trophy,
    Users,
    Wand2,
    Zap
} from 'lucide-react';
import { getSession, getSessionDetail, getSessions, type LiteGame, type NightGoal, type NightLine, type Series, type Session, type SessionPlayer } from '@/lib/insights';
import { safeTimeZone } from '@/lib/leaderQueries';
import { RATING_INFO } from '@/lib/rating';
import { plural } from '@/lib/format';
import { cn } from '@/lib/utils';
import { TimeZoneSync } from '@/components/leaders/TimeZoneSync';
import { InfoTip, LeaderCard, SectionTitle, type LeaderRow, type Tone } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { SectionNav } from '@/components/ui/SectionNav';
import { watchHref } from '@/components/viewer/links';
import { Lineup, nightLabel, playerMap, SeriesRecords, SERIES_RECORD_INFO, SweepBadge, type Who } from '@/components/sessions/parts';
import { GoalReel } from '@/components/sessions/GoalReel';

export const dynamic = 'force-dynamic';

type Params = Promise<{ id: string }>;
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const s = await getSession((await params).id);
    return { title: s ? `Night of ${nightLabel(s.start, s.end, 'UTC').day}` : 'Session' };
}

/** Side A's and B's goals in one game of a series. */
function sideScore(g: LiteGame, sr: Series): [number, number] {
    const aTeam = g.players.find((p) => p.playerId === sr.sideA[0])?.team ?? 0;
    const score = [g.blueScore, g.orangeScore];
    return [score[aTeam], score[1 - aTeam]];
}

function SeriesBlock({ sr, players, detail, gameNo, tz }: { sr: Series; players: Map<string, Who>; detail: Awaited<ReturnType<typeof getSessionDetail>>; gameNo: Map<string, number>; tz: string }): React.ReactElement {
    const aWon = sr.winner === 'A';
    const bWon = sr.winner === 'B';
    const time = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d);
    return (
        <div className="panel overflow-hidden">
            <div className="border-line flex flex-col gap-3 border-b px-4 py-3.5 sm:px-5">
                <div className="flex items-center gap-2 text-[12px]">
                    <span className="text-fg-3 font-medium">Series {sr.index}</span>
                    <span className="text-fg-4">· {plural(sr.games.length, 'game')}</span>
                    {sr.sweep && <SweepBadge className="ml-auto" />}
                    {!sr.winner && <span className="text-fg-4 ml-auto">Split</span>}
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
                    <Lineup ids={sr.sideA} players={players} size={30} won={sr.winner ? aWon : undefined} names />
                    <span className="num text-[26px] leading-none font-semibold tracking-tight whitespace-nowrap">
                        <span className={aWon ? 'text-fg' : 'text-fg-3'}>{sr.winsA}</span>
                        <span className="text-fg-4"> – </span>
                        <span className={bWon ? 'text-fg' : 'text-fg-3'}>{sr.winsB}</span>
                    </span>
                    <Lineup ids={sr.sideB} players={players} size={30} won={sr.winner ? bWon : undefined} names align="right" />
                </div>
                <div className="text-fg-3 flex justify-between gap-3 text-[12px] sm:hidden">
                    <span className={cn('min-w-0 truncate', aWon && 'text-fg')}>{sr.sideA.map((id) => players.get(id)?.name).join(' & ')}</span>
                    <span className={cn('min-w-0 truncate text-right', bWon && 'text-fg')}>{sr.sideB.map((id) => players.get(id)?.name).join(' & ')}</span>
                </div>
            </div>
            <div className="flex flex-col">
                {sr.games.map((g) => {
                    const [a, b] = sideScore(g, sr);
                    const d = detail.games[g.id];
                    return (
                        <Link key={g.id} href={`/games/${g.id}`} className="group border-line hover:bg-ink-2/50 grid grid-cols-[3.5rem_minmax(0,1fr)_auto_minmax(0,1fr)_1rem] items-center gap-3 border-t px-4 py-2.5 transition-colors first:border-t-0 sm:px-5">
                            <span className="text-fg-3 text-[12px]">Game {gameNo.get(g.id)}</span>
                            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                {g.overtime && <Badge tone="violet">OT</Badge>}
                                {d?.comeback && (
                                    <Badge tone="yellow" title={`The winners came back from ${d.maxDeficit} goals down`}>
                                        Comeback<span className="hidden sm:inline">&nbsp;from {d.maxDeficit} down</span>
                                    </Badge>
                                )}
                            </span>
                            <span className="num text-[15px] font-semibold whitespace-nowrap">
                                <span className={a > b ? 'text-fg' : 'text-fg-4'}>{a}</span>
                                <span className="text-fg-4"> – </span>
                                <span className={b > a ? 'text-fg' : 'text-fg-4'}>{b}</span>
                            </span>
                            <span className="text-fg-4 truncate text-right text-[12px]">
                                <span className="hidden sm:inline">{d?.mapName ? `${d.mapName} · ` : ''}</span>
                                {time(g.playedAt)}
                            </span>
                            <ArrowRight className="text-fg-4 group-hover:text-fg-2 h-3.5 w-3.5 transition-colors" />
                        </Link>
                    );
                })}
            </div>
        </div>
    );
}

function Badge({ children, tone, title }: { children: React.ReactNode; tone: 'violet' | 'yellow'; title?: string }): React.ReactElement {
    return (
        <span title={title} className={cn('inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap', tone === 'violet' ? 'bg-signal/12 text-[#a99dff]' : 'bg-gold/12 text-gold')}>
            {children}
        </span>
    );
}

function PlayerNightTable({ players }: { players: SessionPlayer[] }): React.ReactElement {
    const pg = (v: number, n: number) => (n ? (v / n).toFixed(2) : '–');
    const cols: { label: string; info?: string }[] = [
        { label: 'Games' },
        { label: 'Series', info: 'Series won – lost tonight. Split series count for neither side.' },
        { label: 'Sweeps', info: 'Series of 2+ games won without dropping one.' },
        { label: 'Swept', info: 'Series of 2+ games lost without winning one.' },
        { label: 'Goals' },
        { label: 'Assists' },
        { label: 'Saves' },
        { label: 'MVPs' },
        { label: 'Rating', info: RATING_INFO }
    ];
    return (
        <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-[13px]">
                    <thead>
                        <tr className="text-fg-3">
                            <th className="bg-ink-1 sticky left-0 z-10 py-2.5 pr-2 pl-4 text-left text-[12px] font-medium">Player</th>
                            {cols.map((c) => (
                                <th key={c.label} className="px-2 py-2.5 text-right text-[12px] font-medium whitespace-nowrap last:pr-4">
                                    <span className="inline-flex items-center justify-end gap-0.5">
                                        {c.label}
                                        {c.info && <InfoTip text={c.info} />}
                                    </span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {players.map((p) => (
                            <tr key={p.playerId} className="group border-line border-t hover:bg-white/[0.02]">
                                <td className="bg-ink-1 group-hover:bg-ink-2 sticky left-0 z-10 py-2 pr-2 pl-4">
                                    <Link href={`/players/${p.playerId}`} className="flex items-center gap-2.5">
                                        <Avatar name={p.name} src={p.img} size={26} className="!rounded-full" />
                                        <span className="group-hover:text-signal max-w-[9rem] truncate font-medium">{p.name}</span>
                                    </Link>
                                </td>
                                <td className="num px-2 text-right whitespace-nowrap">
                                    {p.wins}
                                    <span className="text-fg-4">–</span>
                                    {p.games - p.wins}
                                </td>
                                <td className="num px-2 text-right font-semibold whitespace-nowrap">
                                    {p.seriesWon}
                                    <span className="text-fg-4">–</span>
                                    {p.seriesLost}
                                </td>
                                <td className={cn('num px-2 text-right', p.sweeps ? 'text-fg' : 'text-fg-4')}>{p.sweeps}</td>
                                <td className={cn('num px-2 text-right', p.swept ? 'text-fg' : 'text-fg-4')}>{p.swept}</td>
                                {[p.goals, p.assists, p.saves, p.mvps].map((v, i) => (
                                    <td key={i} className="num px-2 py-1.5 text-right leading-tight">
                                        <span className="block">{v}</span>
                                        <span className="text-fg-4 block text-[11px]">{pg(v, p.games)}/g</span>
                                    </td>
                                ))}
                                <td className="py-2 pr-4 pl-2 text-right">
                                    <RatingPill r={p.rating} />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function RatingPill({ r }: { r: number | null }): React.ReactElement {
    if (r == null) return <span className="text-fg-4">–</span>;
    return (
        <span
            className={cn(
                'num inline-flex min-w-11 justify-center rounded-md px-1.5 py-0.5 text-[12px] font-semibold',
                r >= 1.15 ? 'bg-[#34d399]/12 text-[#34d399]' : r < 0.85 ? 'bg-loss/12 text-loss' : 'bg-ink-3 text-fg-2'
            )}
        >
            {r.toFixed(2)}
        </span>
    );
}

interface AwardDef {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    info: string;
    rows: LeaderRow[];
}

/** Night awards from the per-game lines of this night. */
function buildAwards(s: Session, lines: NightLine[], goals: NightGoal[]): AwardDef[] {
    const maxGames = Math.max(1, ...s.players.map((p) => p.games));
    const minGames = Math.min(3, maxGames);
    const byPlayer = new Map<string, NightLine[]>();
    for (const l of lines) byPlayer.set(l.playerId, [...(byPlayer.get(l.playerId) ?? []), l]);
    const who = (p: SessionPlayer) => ({ id: p.playerId, name: p.name, img: p.img });
    const sum = (id: string, f: (l: NightLine) => number) => (byPlayer.get(id) ?? []).reduce((a, l) => a + f(l), 0);
    const max = (id: string, f: (l: NightLine) => number) => Math.max(0, ...(byPlayer.get(id) ?? []).map(f));
    const gamesOf = (p: SessionPlayer) => `${p.games} game${p.games === 1 ? '' : 's'}`;

    /** Per-game rate; only players with enough games tonight. */
    const rate = (f: (l: NightLine) => number, fmt: (v: number) => string, sub?: (p: SessionPlayer, total: number) => string): LeaderRow[] =>
        s.players
            .filter((p) => p.games >= minGames)
            .map((p) => {
                const total = sum(p.playerId, f);
                return { p, total, v: total / p.games };
            })
            .filter((x) => x.v > 0)
            .sort((a, b) => b.v - a.v)
            .slice(0, 3)
            .map(({ p, v, total }) => ({ who: who(p), value: v, display: fmt(v), sub: sub ? sub(p, total) : `${Number.isInteger(total) ? total : total.toFixed(0)} in ${gamesOf(p)}` }));
    /** Best single game tonight. */
    const record = (f: (l: NightLine) => number, fmt: (v: number) => string): LeaderRow[] =>
        s.players
            .map((p) => ({ p, v: max(p.playerId, f) }))
            .filter((x) => x.v > 0)
            .sort((a, b) => b.v - a.v)
            .slice(0, 3)
            .map(({ p, v }) => ({ who: who(p), value: v, display: fmt(v), sub: 'best single game' }));

    const clutchByPlayer = new Map<string, number>();
    for (const g of goals) if (g.clutch.some((c) => c === 'gwg' || c === 'ot' || c === 'late' || c === 'equalizer')) clutchByPlayer.set(g.playerId, (clutchByPlayer.get(g.playerId) ?? 0) + 1);

    const d2 = (v: number) => v.toFixed(2);
    const sec = (v: number) => `${v.toFixed(1)}s`;

    const awards: AwardDef[] = [
        {
            label: 'Best average rating',
            icon: <Trophy />,
            tone: 'yellow',
            info: `Average performance rating over tonight's games (at least ${minGames}). ${RATING_INFO}`,
            rows: s.players
                .filter((p) => p.games >= minGames && p.rating != null)
                .sort((a, b) => b.rating! - a.rating!)
                .slice(0, 3)
                .map((p) => ({ who: who(p), value: p.rating!, display: p.rating!.toFixed(2), sub: gamesOf(p) }))
        },
        {
            label: 'Ice in the veins',
            icon: <Flame />,
            tone: 'orange',
            info: 'Clutch goals per game: game winners, equalizers, last-minute goals and overtime winners.',
            rows: s.players
                .filter((p) => p.games >= minGames && (clutchByPlayer.get(p.playerId) ?? 0) > 0)
                .map((p) => ({ p, n: clutchByPlayer.get(p.playerId)!, v: clutchByPlayer.get(p.playerId)! / p.games }))
                .sort((a, b) => b.v - a.v)
                .slice(0, 3)
                .map(({ p, n, v }) => ({ who: who(p), value: v, display: d2(v), sub: `${n} in ${gamesOf(p)}` }))
        },
        { label: 'Demolition crew', icon: <Bomb />, tone: 'red', info: 'Demolitions per game tonight.', rows: rate((l) => l.demos, d2) },
        { label: 'Piñata', icon: <Skull />, tone: 'pink', info: 'Times demolished per game tonight. Somebody had a target on their back.', rows: rate((l) => l.demosTaken, d2) },
        {
            label: 'Last line, first to fall',
            icon: <Goal />,
            tone: 'red',
            info: 'Goals conceded per game while this player was the last one back for their team.',
            rows: rate((l) => l.concededLastBack, d2)
        },
        {
            label: 'Caught upfield',
            icon: <Footprints />,
            tone: 'orange',
            info: 'Goals conceded per game while this player was caught ahead of the play (in front of the ball, out of the defence).',
            rows: rate((l) => l.caughtAhead, d2)
        },
        {
            label: 'Running on fumes',
            icon: <Gauge />,
            tone: 'cyan',
            info: 'Goals conceded per game while this player was defending with under 10 boost.',
            rows: rate((l) => l.concededLowBoost, d2)
        },
        {
            label: 'Shadow defender',
            icon: <Ghost />,
            tone: 'blue',
            info: 'Seconds per game spent shadow defending: retreating goal-side between the ball and their net while the opponent attacks.',
            rows: rate((l) => l.timeShadowDefense, sec, (p, t) => `${(t / 60).toFixed(1)} min in ${gamesOf(p)}`)
        },
        { label: 'Kickoff merchant', icon: <Zap />, tone: 'yellow', info: 'Goals scored within a few seconds of a kickoff, per game.', rows: rate((l) => l.kickoffGoals, d2) },
        { label: 'Counter puncher', icon: <Rocket />, tone: 'green', info: 'Goals scored on the counter-attack per game: a quick break after winning the ball back.', rows: rate((l) => l.counterGoals, d2) },
        {
            label: 'Showtime',
            icon: <Wand2 />,
            tone: 'violet',
            info: 'Flip resets, double taps and musty flicks per game. Pure style.',
            rows: rate((l) => l.flipResets + l.doubleTaps + l.mustyFlicks, d2)
        },
        { label: 'Ball on a string', icon: <Layers />, tone: 'cyan', info: 'Longest single dribble or carry tonight, in seconds of the ball sitting on the car.', rows: record((l) => l.longestCarry, sec) },
        {
            label: 'Won’t rotate back',
            icon: <Clock />,
            tone: 'pink',
            info: 'Longest unbroken stint as first man (the player nearest the ball) in a single game tonight.',
            rows: record((l) => l.longestFirstMan, sec)
        },
        { label: 'Trigger happy', icon: <Crosshair />, tone: 'orange', info: 'Shots per game tonight.', rows: rate((l) => l.shots, d2) }
    ];
    return awards.filter((a) => a.rows.length > 0);
}

export default async function SessionPage({ params, searchParams }: { params: Params; searchParams: Promise<SP> }): Promise<React.ReactElement> {
    const [{ id }, sp] = await Promise.all([params, searchParams]);
    const tzParam = one(sp.tz) ?? null;
    const tz = safeTimeZone(tzParam ?? undefined);
    const s = await getSession(id);
    if (!s) notFound();
    const all = await getSessions();
    const idx = all.findIndex((x) => x.id === s.id);
    const newer = idx > 0 ? all[idx - 1] : null;
    const older = idx >= 0 && idx < all.length - 1 ? all[idx + 1] : null;
    const detail = await getSessionDetail(s);

    const search = tzParam ? `tz=${encodeURIComponent(tzParam)}` : '';
    const q = search ? `?${search}` : '';
    const label = nightLabel(s.start, s.end, tz);
    const players = playerMap(s);
    const star = s.star ? players.get(s.star.playerId) : undefined;
    const gameNo = new Map(s.games.map((g, i) => [g.id, i + 1]));
    const awards = buildAwards(s, detail.lines, detail.goals);
    const sizes = [...new Set(s.games.map((g) => g.teamSize))].sort().map((n) => `${n}v${n}`);
    const goals = s.games.reduce((a, g) => a + g.blueScore + g.orangeScore, 0);
    const ots = s.games.filter((g) => g.overtime).length;

    return (
        <div className="flex flex-col gap-10 pt-2">
            <TimeZoneSync current={tzParam} search={search} />

            <header className="flex flex-col gap-6">
                <div className="flex items-center gap-3 text-[13px]">
                    <Link href={`/sessions${q}`} className="text-fg-3 hover:text-fg flex items-center gap-1.5 transition-colors">
                        <ArrowLeft className="h-3.5 w-3.5" />
                        All sessions
                    </Link>
                    <span className="ml-auto flex items-center gap-1">
                        {older && (
                            <Link href={`/sessions/${older.id}${q}`} className="text-fg-3 hover:bg-ink-2 hover:text-fg rounded-lg px-2 py-1 transition-colors">
                                ← Previous night
                            </Link>
                        )}
                        {newer && (
                            <Link href={`/sessions/${newer.id}${q}`} className="text-fg-3 hover:bg-ink-2 hover:text-fg rounded-lg px-2 py-1 transition-colors">
                                Next night →
                            </Link>
                        )}
                    </span>
                </div>

                <div>
                    <h1 className="text-[32px] leading-tight font-bold tracking-tight sm:text-[40px]">{label.long}</h1>
                    <p className="text-fg-3">
                        <span className="num">{label.range}</span> · {plural(s.games.length, 'game')} · {plural(s.series.length, 'series', 'series')} · {sizes.join(', ')} · {plural(goals, 'goal')}
                        {ots > 0 && ` · ${plural(ots, 'overtime')}`}
                    </p>
                </div>

                <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
                    <div className="flex flex-col gap-2">
                        <div className="text-fg-3 flex items-center gap-1 text-[13px] font-medium">
                            Series records tonight
                            <InfoTip text={SERIES_RECORD_INFO} />
                        </div>
                        <SeriesRecords players={s.players} size="lg" />
                    </div>
                    {s.star && star && (
                        <div className="flex flex-col gap-2">
                            <div className="text-fg-3 flex items-center gap-1 text-[13px] font-medium">
                                Night star
                                <InfoTip text={`The best single-game rating of the night. ${RATING_INFO}`} />
                            </div>
                            <Link
                                href={`/games/${s.star.gameId}`}
                                className="group border-gold/25 bg-gold/[0.05] hover:border-gold/40 flex items-center gap-3 rounded-xl border p-3.5 transition-colors"
                            >
                                <Avatar name={star.name} src={star.img} size={40} className="!rounded-full" />
                                <span className="min-w-0">
                                    <span className="group-hover:text-signal block truncate text-[15px] font-medium">{star.name}</span>
                                    <span className="text-gold flex items-center gap-1 text-[12px]">
                                        <Star className="h-3 w-3 fill-current" />
                                        Game {gameNo.get(s.star.gameId)}
                                    </span>
                                </span>
                                <span className="num ml-auto text-[24px] font-semibold tracking-tight">{s.star.rating.toFixed(2)}</span>
                            </Link>
                        </div>
                    )}
                </div>
            </header>

            <SectionNav
                items={[
                    { id: 'series', label: 'Series' },
                    { id: 'players', label: 'Players' },
                    { id: 'goals', label: 'Best goals' },
                    { id: 'awards', label: 'Awards' }
                ]}
            />

            <section id="series" className="scroll-mt-28">
                <SectionTitle icon={<Swords />} tone="violet" title="Series" sub="In the order they were played" info="A series is a run of back-to-back games with the same two lineups. A sweep is winning every game of a 2+ game series. A comeback is a game the winners won after being 2+ goals down." />
                <div className="grid items-start gap-4 lg:grid-cols-2">
                    {s.series.map((sr) => (
                        <SeriesBlock key={sr.index} sr={sr} players={players} detail={detail} gameNo={gameNo} tz={tz} />
                    ))}
                </div>
            </section>

            <section id="players" className="scroll-mt-28">
                <SectionTitle icon={<Users />} tone="blue" title="Players" sub="Tonight's lines, best net series record first · small numbers are per game" />
                <PlayerNightTable players={s.players} />
            </section>

            <section id="goals" className="scroll-mt-28">
                <SectionTitle icon={<Sparkles />} tone="orange" title="Best goals" sub="The fastest, the clutch and the stylish · each one opens in 3D" />
                <GoalReel goals={detail.goals.map((g) => ({ ...g, game: gameNo.get(g.gameId) ?? 0, href: watchHref(g.gameId, { t: g.time, player: g.gpId }) }))} />
            </section>

            <section id="awards" className="scroll-mt-28">
                <SectionTitle icon={<Award />} tone="yellow" title="Night awards" sub={`Per game, for players with ${s.players.some((p) => p.games < Math.min(3, Math.max(...s.players.map((x) => x.games)))) ? `at least ${Math.min(3, Math.max(...s.players.map((x) => x.games)))} games tonight` : 'everyone tonight'}`} />
                {awards.length === 0 ? (
                    <div className="panel text-fg-3 px-6 py-10 text-center text-[13px]">Not enough data for awards tonight.</div>
                ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {awards.map((a) => (
                            <LeaderCard key={a.label} label={a.label} icon={a.icon} tone={a.tone} rows={a.rows} info={a.info} />
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
}
