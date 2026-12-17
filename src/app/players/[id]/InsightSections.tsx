import Link from 'next/link';
import { minGamesFor } from '@/lib/minGames';
import { GoalNet } from '@/components/player/GoalNet';
import { FinishBreakdown, VictimBoard, type GroupFinish } from '@/components/player/GoalFinish';
import { RankBadge } from '@/components/player/RankBadge';
import { rankTone } from '@/components/player/rankTone';
import {
    Activity,
    Camera,
    Car,
    CircleDot,
    Crown,
    Dribbble,
    Flame,
    Goal,
    HeartHandshake,
    Moon,
    Play,
    Shield,
    Swords,
    Timer,
    Trophy,
    Wifi,
    Crosshair
} from 'lucide-react';
import type { BoardRow, PlayerProfile } from '@/lib/playerQueries';
import type { GoalProfile, Pairing, SeriesCareer, Session, StyleVictim } from '@/lib/insights';
import { CHEM_MIN_GAMES } from '@/lib/chemistry';
import { CLUTCH, GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { RATING_EVENTS, RATING_MORE, RATING_SCALE, RATING_AVG_INFO, RATING_TYPICAL, RATING_UNCERTAINTY_INFO, ratingBand } from '@/lib/rating';
import { RatingRange } from '@/components/overview/RatingRange';
import { RatingPopover } from '@/components/game/RatingPopover';
import { PowerPill } from '@/components/overview/PowerPill';
import { POWER_APM_INFO, POWER_APM_MORE, POWER_INFO, POWER_MORE, powerTier, type PowerCell } from '@/lib/power';
import { PowerRange } from '@/components/overview/PowerRange';
import { InfoTip, SectionTitle } from '@/components/overview/Cards';
import { Card, GREEN, Mini, MiniGrid, ShareBar } from '@/components/player/Parts';
import { RatingTrend } from '@/components/player/TrendChart';
import {
    BUILDUP_INFO,
    GoalChips,
    KeyValues,
    NightList,
    PairList,
    PairSpot,
    StyleBreakdown,
    VsGroupGrid,
    flattenJson,
    type NightRow,
    type PairRow
} from '@/components/player/Insights';
import { LocalTime } from '@/components/ui/local-time';
import { watchHref } from '@/components/viewer/links';
import { mph, plural } from '@/lib/format';
import { cn } from '@/lib/utils';

const S = 'scroll-mt-28';

// ───────────────────────── rating ─────────────────────────

export function RatingSection({
    p,
    power
}: {
    p: PlayerProfile;
    /** Power across every mode (power.ts) and the full board for the rank badge. */
    power?: { cell: PowerCell | null; board: BoardRow[] };
}): React.ReactElement | null {
    const pc = power?.cell ?? null;
    const r = p.rating;
    if (!r.games.length) return null;
    const v = r.stat.value;
    const band = v != null ? ratingBand(v) : null;
    const bands = RATING_SCALE.map((b) => ({
        label: b.label,
        color: b.color,
        value: r.games.filter((g) => ratingBand(g.rating).label === b.label).length
    })).filter((b) => b.value > 0);
    return (
        <section id="rating" className={S}>
            <SectionTitle
                icon={<Activity />}
                tone="violet"
                title="Power & rating"
                sub={`${plural(r.games.length, 'rated game')} · Power is a 1–99 overall for this group · match rating out of 10, about ${RATING_TYPICAL.toFixed(1)} is an ordinary game here`}
                info={POWER_INFO}
                more={POWER_MORE}
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card title="Power & average rating" icon={<Activity />} tone="violet" info={RATING_AVG_INFO} more={RATING_MORE}>
                    {pc && (
                        <div className="border-line flex items-center gap-3 border-b pb-3">
                            {pc.power != null ? (
                                <PowerPill value={pc.power} size="lg" early={pc.early} />
                            ) : (
                                <span className="bg-ink-3 text-fg-3 num flex h-10 min-w-[3.25rem] items-center justify-center rounded-md text-[18px] font-bold">–</span>
                            )}
                            <div className="text-fg-3 min-w-0 text-[12.5px] leading-snug">
                                <div className="flex items-center gap-1.5">
                                    <span className="text-fg text-[13px] font-medium">Power</span>
                                    {pc.power != null && (
                                        <span className="font-medium" style={{ color: powerTier(pc.power).color }}>
                                            {pc.early ? 'Early · ' : ''}
                                            {powerTier(pc.power).label}
                                        </span>
                                    )}
                                    {pc.power != null && pc.band && <PowerRange power={pc.power} band={pc.band} name={p.player.name} />}
                                    <InfoTip text={POWER_INFO} more={POWER_MORE} />
                                </div>
                                {pc.power != null && pc.rank != null ? (
                                    <div>
                                        <RankBadge label="Power" board={power!.board} info={POWER_INFO}>
                                            <span className={cn('num font-medium', pc.rank === 1 || pc.rank === pc.of ? rankTone(pc.rank, pc.of) : 'text-fg-2')}>
                                                #{pc.rank}
                                            </span>{' '}
                                            of {pc.of} by Power
                                        </RankBadge>
                                        {pc.band && pc.band.rankLow !== pc.band.rankHigh && (
                                            <span className="text-fg-4">
                                                {' '}
                                                · probably #{pc.band.rankLow}–#{pc.band.rankHigh}
                                            </span>
                                        )}
                                    </div>
                                ) : (
                                    <div>Needs {plural(pc.needs, 'more game')}</div>
                                )}
                                <div className="flex items-center gap-1">
                                    Team impact{' '}
                                    <span className={cn('num', pc.apm >= 0.05 ? 'text-[#6ee7b7]' : pc.apm <= -0.05 ? 'text-[#ff9aa4]' : 'text-fg-2')}>
                                        {pc.apm >= 0 ? '+' : '−'}
                                        {Math.abs(pc.apm).toFixed(2)}
                                    </span>{' '}
                                    goals a game
                                    <InfoTip text={POWER_APM_INFO} more={POWER_APM_MORE} />
                                </div>
                            </div>
                        </div>
                    )}
                    <div className="flex items-end gap-3">
                        <div className="flex flex-col items-start gap-1">
                            {v != null && (
                                <RatingRange rating={{ ...r.avg, avg: v }} playerId={p.player.id} name={p.player.name} size="lg" showLink={false} />
                            )}
                            {band && (
                                <span className="text-[11.5px] font-medium" style={{ color: band.color }}>
                                    {band.label}
                                </span>
                            )}
                        </div>
                        <div className="text-fg-3 pb-1 text-[12.5px] leading-snug">
                            {v != null && r.games.length > 0 && (
                                <div className="flex items-center gap-1.5">
                                    <span className="num text-fg-2">
                                        likely {r.avg.low.toFixed(1)}–{r.avg.high.toFixed(1)} · {plural(r.avg.games, 'game')}
                                    </span>
                                    <InfoTip text={RATING_UNCERTAINTY_INFO} />
                                </div>
                            )}
                            {r.stat.rank != null && r.stat.of > 1 && (
                                <div>
                                    <RankBadge label="Average rating" board={r.stat.board} info={RATING_AVG_INFO}>
                                        <span className={cn('num font-medium', r.stat.rank === 1 || r.stat.rank === r.stat.of ? rankTone(r.stat.rank, r.stat.of) : 'text-fg-2')}>
                                            #{r.stat.rank}
                                        </span>{' '}
                                        of {r.stat.of} by average rating
                                    </RankBadge>
                                </div>
                            )}
                            <div className="num">Group average {r.stat.avgDisplay}</div>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-fg-3 text-[12px]">
                            <span className="num text-fg-2">{RATING_TYPICAL.toFixed(1)}+</span> in{' '}
                            <span className="num text-fg-2">
                                {r.above} of {r.games.length}
                            </span>{' '}
                            games
                        </span>
                        <ShareBar parts={bands} />
                    </div>
                    <div className="border-line mt-auto flex flex-col border-t pt-1">
                        {r.best && <RatedGameRow label="Best game" g={r.best} me={p.player.id} name={p.player.name} />}
                        {r.worst && <RatedGameRow label="Worst game" g={r.worst} me={p.player.id} name={p.player.name} />}
                    </div>
                </Card>
                <Card
                    title="Rating over time"
                    icon={<Activity />}
                    tone="violet"
                    className="lg:col-span-2"
                    info={`Their rating in every game, oldest to newest. The violet line is a rolling average; the dashed line is an ordinary game (${RATING_TYPICAL.toFixed(1)}). Click a dot to open that game.`}
                >
                    <RatingTrend points={r.games} />
                </Card>
                <RatingSwings r={r} />
            </div>
        </section>
    );
}

const RATING_EVENT = new Map<string, (typeof RATING_EVENTS)[number]>(RATING_EVENTS.map((e) => [e.key, e]));
const signedPts = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;

/** What adds to and takes away from their rating on average, per game, next to the group. */
function RatingSwings({ r }: { r: PlayerProfile['rating'] }): React.ReactElement {
    // Mixed categories (50/50s, boost, result) sit on whichever side they net out on for this player.
    const rows = (sign: 1 | -1) =>
        RATING_EVENTS.map((e) => ({ key: e.key as string, label: e.label, v: r.events[e.key] ?? 0, g: r.groupEvents[e.key] ?? 0, sign: e.sign }))
            .filter((x) => (x.sign !== 0 ? x.sign === sign : Math.sign(x.v || x.g) === sign))
            .filter((x) => Math.abs(x.v) > 0.005 || Math.abs(x.g) > 0.005)
            .sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const ups = rows(1);
    const downs = rows(-1);
    const span = Math.max(0.01, ...[...ups, ...downs].flatMap((x) => [Math.abs(x.v), Math.abs(x.g)]));
    const net = r.start + r.plus + r.minus;
    return (
        <Card
            title="What makes their rating"
            icon={<Activity />}
            tone="violet"
            className="lg:col-span-3"
            info={`What added to or took away from their rating per game, starting from ${r.start.toFixed(1)}. The tick on each bar is the group average.`}
            aside={
                <span className="num">
                    {r.start.toFixed(1)} <span className="text-[#6ee7b7]">{signedPts(r.plus)}</span>{' '}
                    <span className="text-[#ff9aa4]">{signedPts(r.minus)}</span> ≈ <span className="text-fg-2">{net.toFixed(1)}</span>
                </span>
            }
        >
            <div className="flex flex-wrap gap-1.5 text-[12px]">
                {ups.slice(0, 3).map((x) => (
                    <span key={x.key} className="rounded-md bg-[#34d399]/10 px-1.5 py-0.5 text-[#6ee7b7]">
                        {x.label} <span className="num font-semibold">{signedPts(x.v)}</span>
                    </span>
                ))}
                {downs.slice(0, 3).map((x) => (
                    <span key={x.key} className="bg-loss/10 rounded-md px-1.5 py-0.5 text-[#ff9aa4]">
                        {x.label} <span className="num font-semibold">{signedPts(x.v)}</span>
                    </span>
                ))}
            </div>
            <div className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
                <SwingList title="Adds per game" total={r.plus} rows={ups} span={span} tone="plus" />
                <SwingList title="Takes away per game" total={r.minus} rows={downs} span={span} tone="minus" />
            </div>
        </Card>
    );
}

function SwingList({
    title,
    total,
    rows,
    span,
    tone
}: {
    title: string;
    total: number;
    rows: { key: string; label: string; v: number; g: number }[];
    span: number;
    tone: 'plus' | 'minus';
}): React.ReactElement {
    const text = tone === 'plus' ? 'text-[#6ee7b7]' : 'text-[#ff9aa4]';
    return (
        <div>
            <div className="text-fg-3 mb-2 flex items-center text-[12px]">
                {title}
                <span className={cn('num ml-auto font-semibold', text)}>{signedPts(total)}</span>
            </div>
            <ul className="flex flex-col gap-2">
                {rows.map((x) => {
                    const diff = x.v - x.g;
                    const better = diff > 0;
                    return (
                        <li key={x.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_3.25rem] items-center gap-2.5 text-[12.5px]">
                            <span className="text-fg-2 flex min-w-0 items-center gap-1">
                                <span className="truncate">{x.label}</span>
                                <InfoTip text={RATING_EVENT.get(x.key)?.info ?? ''} more={RATING_EVENT.get(x.key)?.more} />
                            </span>
                            <div
                                className="bg-ink-3 relative h-2 overflow-hidden rounded-full"
                                title={`Group average ${signedPts(x.g)} · ${better ? 'better' : 'worse'} than the group by ${Math.abs(diff).toFixed(2)}`}
                            >
                                <div
                                    className={cn('h-full rounded-full', tone === 'plus' ? 'bg-[#34d399]' : 'bg-loss')}
                                    style={{ width: `${(Math.abs(x.v) / span) * 100}%` }}
                                />
                                <div className="bg-fg absolute top-0 h-full w-0.5 opacity-70" style={{ left: `calc(${(Math.abs(x.g) / span) * 100}% - 1px)` }} />
                            </div>
                            <span className={cn('num text-right font-medium', text)}>{signedPts(x.v)}</span>
                        </li>
                    );
                })}
                {!rows.length && <li className="text-fg-3 text-[12.5px]">Nothing yet.</li>}
            </ul>
        </div>
    );
}

function RatedGameRow({
    label,
    g,
    me,
    name
}: {
    label: string;
    name: string;
    g: NonNullable<PlayerProfile['rating']['best']>;
    me: string;
}): React.ReactElement {
    const blue = g.game.blue.some((w) => w.id === me);
    const opp = (blue ? g.game.orange : g.game.blue).map((w) => w.name).join(', ');
    return (
        <div className="border-line flex items-center gap-3 border-t py-2 text-[12.5px] first:border-t-0">
            <span className="text-fg-3 w-20 shrink-0">{label}</span>
            <RatingPopover value={g.rating} size="md" name={name} gameId={g.gameId} playerId={me} />
            <Link href={`/games/${g.gameId}`} className="group flex min-w-0 flex-1 items-center gap-2">
                <span className={cn('font-semibold', g.won ? 'text-[#34d399]' : 'text-loss')}>{g.won ? 'W' : 'L'}</span>
                <span className="text-fg-3 group-hover:text-fg-2 truncate">vs {opp}</span>
            </Link>
            <Link
                href={watchHref(g.gameId, { player: g.gp })}
                title="Watch in 3D"
                className="text-fg-4 hover:bg-ink-3 hover:text-fg inline-flex shrink-0 items-center rounded-md p-1 transition-colors"
            >
                <Play className="h-3 w-3" />
            </Link>
        </div>
    );
}

// ───────────────────────── goal profile & clutch ─────────────────────────

const CLUTCH_INFO: Record<keyof GoalProfile['clutch'], string> = {
    gwg: 'The goal that put the winning team ahead for good.',
    equalizer: 'Goals that tied the game.',
    go_ahead: 'Goals that broke a tie.',
    late: 'Goals in the last minute of regulation with the game within one goal.',
    ot: 'Overtime winners.'
};

const VICTIM_INFO = 'Goals that embarrass a defender, and who was on the wrong end: subs (under them), bounce shots (over them) and poop shots (soft ones they flew past).';

const styleName = (s: GoalStyle) => GOAL_STYLES[s].label.toLowerCase();
const pluralStyle = (s: GoalStyle) => {
    const l = styleName(s);
    if (s === 'empty_net') return 'empty-net goals';
    if (s === 'long_range') return 'long-range goals';
    if (s === 'wall') return 'goals off the wall';
    if (s === 'kickoff') return 'kickoff goals';
    if (s === 'ground') return 'ground shots';
    return `${l}s`;
};

export function ScoringSection({
    p,
    profile,
    groupShare,
    groupFinish,
    received
}: {
    p: PlayerProfile;
    profile: GoalProfile | undefined;
    groupShare: Record<GoalStyle, number>;
    groupFinish: GroupFinish;
    received: StyleVictim | undefined;
}): React.ReactElement {
    const gpByGame = new Map(p.log.map((l) => [l.gameId, l.gp]));
    const playedAt = new Map(p.log.map((l) => [l.gameId, l.playedAt]));
    const G = p.hero.games;
    const speeds = (profile?.list ?? []).map((g) => g.speed).filter((s): s is number => s != null);
    const avgSpeed = speeds.length ? mph(speeds.reduce((a, b) => a + b, 0) / speeds.length) : null;
    const hardest = profile?.list.reduce<GoalProfile['list'][number] | null>((b, g) => ((g.speed ?? 0) > (b?.speed ?? 0) ? g : b), null);
    const clutchGoals = profile ? profile.list.filter((g) => g.tags.some((t) => t.startsWith('clutch:'))).length : 0;

    const headline = profile?.main ? (
        <p className="text-fg-2 text-[14px] leading-relaxed">
            Mostly <span className="text-fg font-medium">{pluralStyle(profile.main)}</span>
            <span className="num text-fg-3"> ({((profile.styles[profile.main] / profile.goals) * 100).toFixed(0)}%)</span>
            {profile.signature && profile.signature.style !== profile.main && (
                <>
                    {' '}
                    · signature: <span className="text-orange font-medium">{pluralStyle(profile.signature.style)}</span>
                    <span className="num text-fg-3">, {profile.signature.vsGroup.toFixed(1)}× the group rate</span>
                </>
            )}
            {profile.signature && profile.signature.style === profile.main && (
                <span className="num text-fg-3"> · {profile.signature.vsGroup.toFixed(1)}× the group rate</span>
            )}
        </p>
    ) : null;

    return (
        <section id="goal-profile" className={S}>
            <SectionTitle
                icon={<Goal />}
                tone="orange"
                title="Goal profile"
                sub={profile ? `How their ${plural(profile.goals, 'goal')} went in` : 'How they score'}
                info="Every goal broken down: how it was scored, how they finished it, how the attack started and what it meant. Signature is what they do far more than the group."
            />
            {!profile ? (
                <div className="flex flex-col gap-4">
                    <div className="panel text-fg-4 px-6 py-10 text-center text-[13px]">No goals yet</div>
                    {received && (
                        <Card title="Subs, bounces & poops" icon={<Shield />} tone="pink" info={VICTIM_INFO}>
                            <VictimBoard profile={undefined} received={received} gpByGame={gpByGame} />
                        </Card>
                    )}
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                        <Card
                            title="Goal types"
                            icon={<Goal />}
                            tone="orange"
                            info="Their share of goals of each type. The tick is the group's share, so a bar past the tick (orange) is a type they score more than everyone else."
                        >
                            {headline}
                            <StyleBreakdown profile={profile} groupShare={groupShare} />
                        </Card>
                        <Card title="How they come" icon={<Flame />} tone="pink">
                            <div className="flex flex-col gap-1.5">
                                <span className="text-fg-3 flex items-center gap-1 text-[12px]">
                                    Buildup
                                    <InfoTip text={BUILDUP_INFO} />
                                </span>
                                <ShareBar
                                    parts={[
                                        { label: 'Counter', value: profile.buildup.counter_attack, color: 'var(--orange)' },
                                        { label: 'Pressure', value: profile.buildup.sustained_pressure, color: '#a99dff' },
                                        { label: 'Other', value: profile.buildup.other, color: '#80808b' }
                                    ]}
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <span className="text-fg-3 flex items-center gap-1 text-[12px]">
                                    Assisted vs solo
                                    <InfoTip text="Assisted goals came off a teammate's pass that counted as an assist; solo goals had no assist." />
                                </span>
                                <ShareBar
                                    parts={[
                                        { label: 'Assisted', value: profile.assisted, color: 'var(--blue)' },
                                        { label: 'Solo', value: profile.solo, color: 'var(--orange)' }
                                    ]}
                                />
                            </div>
                            <MiniGrid cols="grid-cols-2">
                                <Mini label="Goals / game" value={(profile.goals / G).toFixed(2)} sub={plural(profile.goals, 'goal')} />
                                <Mini
                                    label="Avg goal speed"
                                    value={avgSpeed != null ? `${avgSpeed.toFixed(0)}` : '–'}
                                    sub="mph at the line"
                                    info="Average ball speed as it crossed the goal line."
                                />
                            </MiniGrid>
                            {hardest?.speed != null && (
                                <Link
                                    href={watchHref(hardest.gameId, { t: hardest.time, player: gpByGame.get(hardest.gameId) })}
                                    className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors"
                                >
                                    <Play className="h-3 w-3 fill-current" />
                                    Hardest goal · {mph(hardest.speed).toFixed(0)} mph
                                </Link>
                            )}
                        </Card>
                        <ClutchCard p={p} profile={profile} clutchGoals={clutchGoals} />
                    </div>
                    <Card
                        title="How they finish"
                        icon={<Crosshair />}
                        tone="blue"
                        info="How their goals go in: where in the net, how hard, from where, and against what defence. The tick is the group's share; orange is clearly more than the group."
                    >
                        <FinishBreakdown profile={profile} group={groupFinish} gpByGame={gpByGame} />
                    </Card>
                    <Card title="Subs, bounces & poops" icon={<Shield />} tone="pink" info={VICTIM_INFO}>
                        <VictimBoard profile={profile} received={received} gpByGame={gpByGame} />
                    </Card>
                    <Card
                        title="Where their goals go"
                        icon={<Crosshair />}
                        tone="orange"
                        info="Every goal where it crossed the line, seen from behind the shooter. Shading shows which parts of the net they finish into most; click a dot to watch it."
                    >
                        <GoalNet goals={profile.list} gpByGame={gpByGame} />
                    </Card>
                    <Card
                        title="Every goal"
                        icon={<Play />}
                        tone="green"
                        aside="Click to watch"
                        info="Each goal with its type, the ball speed at the goal line and any clutch tags. The viewer starts a few seconds before the goal."
                    >
                        <GoalChips goals={profile.list} gpByGame={gpByGame} playedAt={playedAt} />
                    </Card>
                </div>
            )}
        </section>
    );
}


function ClutchCard({
    p,
    profile,
    clutchGoals
}: {
    p: PlayerProfile;
    profile: GoalProfile;
    clutchGoals: number;
}): React.ReactElement {
    const c = profile.clutch;
    const items: { k: keyof GoalProfile['clutch']; label: string }[] = [
        { k: 'gwg', label: 'Winners' },
        { k: 'equalizer', label: CLUTCH.equalizer + 's' },
        { k: 'go_ahead', label: CLUTCH.go_ahead },
        { k: 'late', label: CLUTCH.late },
        { k: 'ot', label: 'OT winners' }
    ];
    return (
        <Card
            title="Clutch"
            icon={<Crown />}
            tone="yellow"
            info="Goals that mattered most, and comeback wins: games their team won after being two or more goals down."
            aside={
                <span className="num">
                    {profile.goals ? ((clutchGoals / profile.goals) * 100).toFixed(0) : 0}% of goals
                </span>
            }
        >
            <MiniGrid cols="grid-cols-2 sm:grid-cols-3">
                {items.map((i) => (
                    <Mini key={i.k} label={i.label} value={c[i.k]} info={CLUTCH_INFO[i.k]} />
                ))}
                <Mini
                    label="Comebacks"
                    value={p.comebacks.length}
                    info="Wins where their team was two or more goals down at some point."
                    tone={p.comebacks.length ? GREEN : undefined}
                />
            </MiniGrid>
            {p.comebacks.length > 0 && (
                <div className="flex flex-col">
                    {p.comebacks.map((cb) => {
                        const blue = cb.game.blue.some((w) => w.id === p.player.id);
                        return (
                            <Link
                                key={cb.gameId}
                                href={`/games/${cb.gameId}`}
                                className="group border-line flex items-center gap-2 border-t py-1.5 text-[12.5px]"
                            >
                                <span className="font-semibold text-[#34d399]">W</span>
                                <span className="num text-fg-2 font-semibold">
                                    {blue ? cb.game.blueScore : cb.game.orangeScore}–{blue ? cb.game.orangeScore : cb.game.blueScore}
                                </span>
                                <span className="num shrink-0 text-[#34d399]">from {cb.deficit} down</span>
                                <span className="text-fg-3 group-hover:text-fg-2 truncate">
                                    vs {(blue ? cb.game.orange : cb.game.blue).map((w) => w.name).join(', ')}
                                </span>
                                <span className="text-fg-4 ml-auto shrink-0">
                                    <LocalTime date={cb.game.playedAt} format="date" />
                                </span>
                            </Link>
                        );
                    })}
                </div>
            )}
        </Card>
    );
}

// ───────────────────────── defense ─────────────────────────

const DEFENSE_INFO: Record<string, string> = {
    lastBack: 'Goals let in while they were the furthest player back on their team, so the last line of defense. Lower is better.',
    caughtAhead: 'Goals let in while they were caught up the field, ahead of the ball, and could not get back in time. Lower is better.',
    lowBoost: 'Goals let in while they were defending with under 10 boost. Lower is better.',
    demolished: 'Seconds per game spent blown up and waiting to respawn. Lower is better.',
    shadow:
        'Seconds per game shadow defending: backing off goal-side of an attacker instead of diving in. Not good or bad by itself; it shows how patiently they defend.'
};

export function DefenseSection({ p }: { p: PlayerProfile }): React.ReactElement {
    return (
        <section id="defense" className={S}>
            <SectionTitle
                icon={<Shield />}
                tone="cyan"
                title="Defense & blame"
                sub={`Per game, against the group · at least ${plural(p.rateMin, 'game')} to rank`}
                info="Who was out of position when goals went in, per game. The tick is the group average; green means better than average (usually fewer)."
            />
            <VsGroupGrid stats={p.defense} info={DEFENSE_INFO} />
        </section>
    );
}

// ───────────────────────── kickoffs & ball control ─────────────────────────

const KICKOFF_INFO: Record<string, string> = {
    kickoffWin: 'Share of decided kickoffs where their team came away with the ball.',
    boostAfter: 'Boost they held right after the kickoff was decided. Going for boost usually means more.'
};

const CONTROL_INFO: Record<string, string> = {
    carries: 'Times per game they carried the ball on the roof of their car (a dribble).',
    carryTime: 'Seconds per game spent carrying the ball on the car.',
    longestCarry: 'Their longest single carry of the ball on the car, in any game.',
    controlTime: 'Seconds per game they had the ball under control: dribbling, carrying or close soft touches.',
    doubleTaps: 'Shot off the backboard, then hit again in the air before it came down.',
    halfVolleys: 'Hitting the ball just after it bounced, before it rose again.',
    backboards: 'Reading the ball off the opponent backboard and getting the next touch.',
    musty: 'A backwards flip that hits the ball with the car nose up, sending it forward over the car.'
};

export function KickoffControlSection({ p }: { p: PlayerProfile }): React.ReactElement {
    const k = p.kickoffs;
    return (
        <section id="kickoffs-control" className={S}>
            <SectionTitle
                icon={<Timer />}
                tone="green"
                title="Kickoffs & ball control"
                sub="Per game where it makes sense, against the group"
            />
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
                <Card title="Kickoffs" icon={<CircleDot />} tone="green" className="xl:col-span-2" aside={<span className="num">{plural(k.total, 'kickoff')}</span>}>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-fg-3 flex items-center gap-1 text-[12px]">
                            Decided kickoffs <span className="num text-fg-4">· {k.wins}–{k.losses}</span>
                            <InfoTip text="Kickoffs where one team clearly came away with the ball. Neutral ones (a dead 50/50) are left out." />
                        </span>
                        <ShareBar
                            parts={[
                                { label: 'Won', value: k.wins, color: GREEN },
                                { label: 'Lost', value: k.losses, color: 'var(--loss)' }
                            ]}
                        />
                    </div>
                    <VsGroupGrid stats={k.stats} info={KICKOFF_INFO} cols="grid-cols-2" />
                </Card>
                <Card title="Ball control & mechanics" icon={<Dribbble />} tone="pink" className="xl:col-span-3">
                    <VsGroupGrid stats={p.control.stats} info={CONTROL_INFO} cols="grid-cols-2 sm:grid-cols-4" />
                    <div className="text-fg-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px]">
                        <span className="num">
                            Career: {plural(p.control.totals.carries, 'carry', 'carries')} ·{' '}
                            {(p.control.totals.controlTime / 60).toFixed(1)} min in control ·{' '}
                            {plural(p.control.totals.doubleTaps, 'double tap')} ·{' '}
                            {plural(p.control.totals.musty, 'musty flick')}
                        </span>
                        {p.control.longest && (
                            <Link
                                href={watchHref(p.control.longest.gameId, { player: p.control.longest.gp })}
                                className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors"
                            >
                                <Play className="h-3 w-3 fill-current" />
                                Game with the longest carry
                            </Link>
                        )}
                    </div>
                </Card>
            </div>
        </section>
    );
}

// ───────────────────────── duos & rivals ─────────────────────────

export function DuosSection({ p, pairings }: { p: PlayerProfile; pairings: { together: Pairing[]; against: Pairing[] } }): React.ReactElement {
    const id = p.player.id;
    const partners: PairRow[] = pairings.together
        .filter((x) => x.a.playerId === id || x.b.playerId === id)
        .map((x) => {
            const meA = x.a.playerId === id;
            return {
                who: meA ? x.b : x.a,
                games: x.games,
                wins: x.wins,
                goalsFor: x.goalsFor,
                goalsAgainst: x.goalsAgainst,
                delta: meA ? x.ratingDeltaA : x.ratingDeltaB,
                chem: x.chemistry
            };
        });
    const rivals: PairRow[] = pairings.against
        .filter((x) => x.a.playerId === id)
        .map((x) => ({ who: x.b, games: x.games, wins: x.wins, goalsFor: x.goalsFor, goalsAgainst: x.goalsAgainst, delta: x.ratingDeltaA }));

    const pick = (rows: PairRow[]) => {
        const min = minGamesFor(rows.map((r) => r.games));
        const ok = rows.filter((r) => r.games >= min);
        const wr = (r: PairRow) => r.wins / r.games;
        const sorted = [...ok].sort((a, b) => wr(b) - wr(a) || (b.delta ?? 0) - (a.delta ?? 0) || b.games - a.games);
        const best = sorted[0];
        const worst = sorted.length > 1 ? sorted.at(-1) : undefined;
        return { best, worst: worst && wr(worst) < wr(best!) ? worst : undefined, min };
    };
    // Partners: best / worst by chemistry once any partner is rated, by win rate before that.
    const rated = partners.filter((r) => r.chem?.score != null).sort((x, y) => y.chem!.score! - x.chem!.score!);
    const pp = rated.length ? { best: rated[0], worst: rated.length > 1 ? rated.at(-1) : undefined, min: 5 } : pick(partners);
    const rp = pick(rivals);
    if (pp.best) pp.best.tag = 'best';
    if (pp.worst) pp.worst.tag = 'worst';
    if (rp.best) rp.best.tag = 'favourite';
    if (rp.worst) rp.worst.tag = 'nemesis';
    const order = (rows: PairRow[]) => [...rows].sort((a, b) => b.games - a.games || b.wins / b.games - a.wins / a.games);

    return (
        <section id="duos" className={S}>
            <SectionTitle
                icon={<HeartHandshake />}
                tone="yellow"
                title="Duos & rivals"
                sub="Their record with and against everyone"
                info={`Rating: how their match rating changes with (or against) that player vs their usual (+0.3 = 0.3 higher). Best and worst partner go by chemistry from ${CHEM_MIN_GAMES} games together, win rate before.`}
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card title="Partners" icon={<HeartHandshake />} tone="green" aside={`${plural(partners.length, 'teammate')}`}>
                    {partners.length > 1 && (
                        <div className="border-line bg-line grid grid-cols-1 gap-px overflow-hidden rounded-[10px] border sm:grid-cols-2">
                            <PairSpot title="Best partner" row={pp.best} good />
                            <PairSpot title="Worst partner" row={pp.worst} good={false} />
                        </div>
                    )}
                    <PairList rows={order(partners)} />
                </Card>
                <Card title="Rivals" icon={<Swords />} tone="red" aside={`${plural(rivals.length, 'opponent')}`}>
                    {rivals.length > 1 && (
                        <div className="border-line bg-line grid grid-cols-1 gap-px overflow-hidden rounded-[10px] border sm:grid-cols-2">
                            <PairSpot title="Favourite opponent" row={rp.best} good />
                            <PairSpot title="Nemesis" row={rp.worst} good={false} />
                        </div>
                    )}
                    <PairList rows={order(rivals)} against />
                </Card>
            </div>
        </section>
    );
}

// ───────────────────────── series & nights ─────────────────────────

const NIGHTS_SHOWN = 6;

export function SeriesSection({
    p,
    career,
    sessions
}: {
    p: PlayerProfile;
    career: SeriesCareer | undefined;
    sessions: Session[];
}): React.ReactElement {
    const id = p.player.id;
    const nights: NightRow[] = sessions
        .map((s) => ({ s, me: s.players.find((x) => x.playerId === id) }))
        .filter((x) => x.me)
        .slice(0, NIGHTS_SHOWN)
        .map(({ s, me }) => ({
            id: s.id,
            start: s.start,
            games: me!.games,
            wins: me!.wins,
            seriesWon: me!.seriesWon,
            seriesLost: me!.seriesLost,
            sweeps: me!.sweeps,
            swept: me!.swept,
            rating: me!.rating
        }));
    const decided = career ? career.seriesWon + career.seriesLost : 0;
    return (
        <section id="series" className={S}>
            <SectionTitle
                icon={<Moon />}
                tone="blue"
                title="Series & nights"
                sub="A night is a run of games with under an hour between them"
                info="A series is back-to-back games with the same teams; you win it by winning more of its games. A sweep is winning every game of a 2+ game series."
            />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <Card title="Series record" icon={<Trophy />} tone="blue">
                    {career ? (
                        <MiniGrid cols="grid-cols-2">
                            <Mini
                                label="Series W–L"
                                value={`${career.seriesWon}–${career.seriesLost}`}
                                sub={`${plural(career.seriesPlayed, 'series', 'series')}`}
                            />
                            <Mini
                                label="Series win %"
                                value={decided ? `${((career.seriesWon / decided) * 100).toFixed(0)}%` : '–'}
                                tone={decided ? (career.seriesWon * 2 >= decided ? GREEN : 'var(--loss)') : undefined}
                                info="Share of finished best-of-3 series they won. Single games and unfinished series are left out."
                            />
                            <Mini label="Sweeps" value={career.sweeps} tone={career.sweeps ? 'var(--gold)' : undefined} />
                            <Mini label="Swept" value={career.swept} tone={career.swept ? 'var(--loss)' : undefined} />
                            <Mini label="Nights" value={career.sessions} />
                            <Mini
                                label="Games / night"
                                value={career.sessions ? (p.hero.games / career.sessions).toFixed(1) : '–'}
                            />
                        </MiniGrid>
                    ) : (
                        <p className="text-fg-4 text-[13px]">No series yet</p>
                    )}
                </Card>
                <Card
                    title="Recent nights"
                    icon={<Moon />}
                    tone="violet"
                    className="lg:col-span-2"
                    aside="Games · series · avg rating"
                >
                    <NightList rows={nights} />
                </Card>
            </div>
        </section>
    );
}

// ───────────────────────── car & camera ─────────────────────────

export function hasGear(p: PlayerProfile): boolean {
    const g = p.gear;
    return !!g && (flattenJson(g.loadout).length > 0 || flattenJson(g.camera).length > 0 || g.ping != null);
}

export function GearSection({ p }: { p: PlayerProfile }): React.ReactElement | null {
    const g = p.gear;
    if (!g || !hasGear(p)) return null;
    const loadout = flattenJson(g.loadout).length > 0;
    const camera = flattenJson(g.camera).length > 0;
    return (
        <section id="car-camera" className={S}>
            <SectionTitle
                icon={<Car />}
                tone="orange"
                title="Car & camera"
                sub={`From their latest game with this data`}
                info="Read from the replay file: the car and items they used, their camera settings and their connection."
            />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {loadout && (
                    <Card title="Car" icon={<Car />} tone="orange">
                        <KeyValues data={g.loadout} />
                    </Card>
                )}
                {camera && (
                    <Card title="Camera" icon={<Camera />} tone="cyan">
                        <KeyValues data={g.camera} />
                    </Card>
                )}
                {g.ping != null && (
                    <Card title="Connection" icon={<Wifi />} tone="green">
                        <MiniGrid cols="grid-cols-2">
                            <Mini label="Ping" value={`${Math.round(g.ping)} ms`} sub="latest game" />
                            <Mini label="Average ping" value={g.avgPing != null ? `${Math.round(g.avgPing)} ms` : '–'} sub="all games" />
                        </MiniGrid>
                    </Card>
                )}
            </div>
        </section>
    );
}
