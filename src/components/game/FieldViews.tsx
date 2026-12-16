import Link from 'next/link';
import { BatteryLow, Box, Shield } from 'lucide-react';
import { CLUTCH, FINISH, GOAL_STYLES, VICTIM_STYLES, tagValue, type FinishDim, type GoalShot, type GoalStyle, type VictimStyle } from '@/lib/goalStyle';
import { BOOST_PADS, FIELD } from '@/lib/field';
import { HeatLayer, Pitch, toScreen } from '@/components/field/Pitch';
import type { GameDetail, GameEventRow } from '@/lib/queries';
import { fmtClock, mph } from '@/lib/format';
import { teamOf } from '@/components/ui/primitives';
import { Face, Key, Pill, TipPill, watchHref } from './ui';
import { cn } from '@/lib/utils';

export type Names = Map<
    string,
    { name: string; team: number; img?: string | null; playerId: string }
>;

interface GoalPlayer {
    id: string | null;
    team: number | null;
    boost: number;
    mostBack: boolean;
    x?: number;
    y?: number;
}

const BUILDUP: Record<string, { label: string; info: string }> = {
    counter_attack: { label: 'Counter attack', info: 'Won the ball back and went the other way quickly.' },
    sustained_pressure: { label: 'Sustained pressure', info: 'Came after a long spell camped in the attacking half.' },
    kickoff: { label: 'Off the kickoff', info: 'Came straight out of a kickoff.' },
    other: { label: 'Open play', info: 'Neither a quick counter nor a long spell of pressure.' }
};

type Clutch = keyof typeof CLUTCH;
const CLUTCH_INFO: Record<Clutch, string> = {
    gwg: 'Put the eventual winner ahead for good.',
    equalizer: 'Tied the game back up.',
    go_ahead: 'Broke a tie to take the lead.',
    late: 'Scored in the last minute of regulation with the game within one goal.',
    ot: 'Ended the game in overtime.'
};
/** Most meaningful first; an OT winner is also the game winner, a game winner often also go-ahead. */
const CLUTCH_ORDER: Clutch[] = ['ot', 'gwg', 'equalizer', 'go_ahead', 'late'];

/** Under this much boost a defender counts as caught empty. */
const LOW_BOOST = 10;

export interface GoalTags {
    buildup: string;
    /** Primary style, then extras (musty / kickoff / empty_net). */
    style: string | null;
    extras: string[];
    assisted: boolean;
    clutch: Clutch[];
}

export function readGoalTags(tags: string[]): GoalTags {
    const styles = tags
        .filter((t) => t.startsWith('style:'))
        .map((t) => t.slice(6))
        .filter((t) => t in GOAL_STYLES || t === 'musty');
    const clutch = new Set(tags.filter((t) => t.startsWith('clutch:')).map((t) => t.slice(7)));
    if (clutch.has('ot')) clutch.delete('gwg');
    if (clutch.has('gwg') || clutch.has('ot')) clutch.delete('go_ahead');
    return {
        buildup: tags[0] ?? 'other',
        style: styles[0] ?? null,
        extras: [...new Set(styles.slice(1))],
        assisted: tags.includes('assisted'),
        clutch: CLUTCH_ORDER.filter((c) => clutch.has(c))
    };
}

/** Finish chips shown on a goal card, in order. */
const CARD_DIMS: FinishDim[] = ['height', 'side', 'range', 'strike', 'build', 'def'];
const PATH: Record<string, { label: string; info: string }> = {
    bounced: { label: 'Bounced in', info: 'Hit the floor at least once between the strike and the line.' },
    post: { label: 'Off the post', info: 'Clipped a post on the way in.' },
    bar: { label: 'Off the bar', info: 'Came down off the crossbar and in.' },
    wall: { label: 'Off the wall', info: 'Came off a side wall on the way in.' },
    ceiling: { label: 'Off the ceiling', info: 'Came off the ceiling on the way in.' }
};
const VICTIM_VERB: Record<VictimStyle, string> = { submarine: 'Subbed', bounce: 'Bounced it over', poop: 'Poop-shotted' };

/** The finish chips for a goal: placement, range, strike, build-up, defence and ball path. */
export function finishChips(tags: string[]): { key: string; label: string; info: string }[] {
    const out: { key: string; label: string; info: string }[] = [];
    for (const d of CARD_DIMS) {
        const v = tagValue(tags, d);
        const meta = v ? (FINISH[d].values as Record<string, { label: string; info: string }>)[v] : undefined;
        if (!v || !meta) continue;
        // The headline style already says these; don't repeat it.
        if (d === 'strike' && v === 'ground') continue;
        if (d === 'def' && v === 'recovering') continue;
        out.push({ key: `${d}:${v}`, label: d === 'height' ? `${meta.label} in the net` : meta.label, info: `${FINISH[d].label}: ${meta.info}` });
    }
    if (tags.includes('touch:first')) out.push({ key: 'touch:first', label: 'First-time', info: 'Scored with their first touch of the ball.' });
    if (tags.includes('tech:flip')) out.push({ key: 'tech:flip', label: 'Flip shot', info: 'Dodged into the ball for the strike.' });
    for (const t of tags) if (t.startsWith('path:') && PATH[t.slice(5)]) out.push({ key: t, ...PATH[t.slice(5)] });
    return out;
}

const MUSTY = { label: 'Musty', info: 'The flick was a musty: a backwards flip that whips the ball off the back of the car.' };
const styleInfo = (s: string): { label: string; info: string } => (s === 'musty' ? MUSTY : GOAL_STYLES[s as GoalStyle]);

/** Snapshot of the field at the moment a goal went in. */
export function GoalCard({
    goal,
    index,
    clock,
    names,
    gameId,
    score
}: {
    goal: GameEventRow;
    index: number;
    clock: number;
    names: Names;
    gameId: string;
    /** Blue–orange score right after this goal. */
    score: [number, number];
}): React.ReactElement {
    // Start a few seconds before the goal so the build-up plays.
    const href = watchHref(gameId, { t: goal.time, player: goal.playerId });
    const data = (goal.data ?? {}) as {
        airTime?: number;
        players?: GoalPlayer[];
        defendingMostBack?: string | null;
        shot?: GoalShot | null;
        victim?: Partial<Record<VictimStyle, string | null>>;
    };
    const finish = finishChips(goal.tags);
    const victims = VICTIM_STYLES.map((v) => ({ v, who: data.victim?.[v] ? names.get(data.victim[v]!) : undefined })).filter((x) => x.who);
    const tags = readGoalTags(goal.tags);
    const buildup = BUILDUP[tags.buildup] ?? { label: tags.buildup, info: '' };
    const scorer = goal.playerId ? names.get(goal.playerId) : undefined;
    const assist = goal.targetId ? names.get(goal.targetId) : undefined;
    const team = goal.team ?? 0;
    const t = teamOf(team);
    const shot = goal.x != null && goal.y != null ? toScreen(goal.x, goal.y) : null;
    const ball = goal.ballX != null && goal.ballY != null ? toScreen(goal.ballX, goal.ballY) : null;
    const defenders = (data.players ?? []).filter((p) => p.team != null && p.team !== team);
    const lastBack =
        (data.defendingMostBack ? defenders.find((p) => p.id === data.defendingMostBack) : undefined) ??
        defenders.find((p) => p.mostBack);
    const lastBackName = lastBack?.id ? names.get(lastBack.id) : undefined;
    const alsoEmpty = defenders.filter((p) => p !== lastBack && p.boost < LOW_BOOST && p.id && names.has(p.id));

    return (
        <article className="panel flex w-[280px] shrink-0 snap-start flex-col overflow-hidden sm:w-[300px]">
            <div className="flex items-center gap-2 px-4 pt-3.5">
                <span className="text-[13px] font-semibold">Goal {index + 1}</span>
                <span className="num text-fg-3 text-[13px]">{fmtClock(clock)}</span>
                <span className="num ml-auto text-[13px] font-semibold" aria-label={`Score ${score[0]} to ${score[1]}`}>
                    <span className={team === 0 ? 'text-blue' : 'text-fg-3'}>{score[0]}</span>
                    <span className="text-fg-4">–</span>
                    <span className={team === 1 ? 'text-orange' : 'text-fg-3'}>{score[1]}</span>
                </span>
            </div>
            <div className="relative flex min-h-[62px] flex-wrap content-start gap-1.5 px-4 pt-2.5">
                {tags.clutch.map((c) => (
                    <TipPill key={c} tone="gold" tip={CLUTCH_INFO[c]}>
                        {CLUTCH[c]}
                    </TipPill>
                ))}
                {tags.style && (
                    <TipPill tone="violet" tip={styleInfo(tags.style).info}>
                        {styleInfo(tags.style).label}
                    </TipPill>
                )}
                {tags.extras.map((x) => (
                    <TipPill key={x} tone="violet" className="bg-transparent ring-1 ring-[#8b7cff]/30 ring-inset" tip={styleInfo(x).info}>
                        {styleInfo(x).label}
                    </TipPill>
                ))}
                <TipPill tone={team === 0 ? 'blue' : 'orange'} tip={buildup.info}>
                    {buildup.label}
                </TipPill>
                {finish.map((f) => (
                    <TipPill key={f.key} tone="neutral" tip={f.info}>
                        {f.label}
                    </TipPill>
                ))}
            </div>
            <Link
                href={href}
                prefetch={false}
                className="group/goal relative mx-3 mt-2 block rounded-lg"
                aria-label={`Watch goal ${index + 1} in 3D`}
            >
                <span className="bg-ink-0/80 absolute top-1 right-1 z-10 flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[#a99dff] opacity-0 transition-opacity group-hover/goal:opacity-100 group-focus-visible/goal:opacity-100">
                    <Box className="h-3 w-3" /> Watch in 3D
                </span>
                <Pitch
                    className="w-full transition-opacity group-hover/goal:opacity-80"
                    tone="quiet"
                >
                    {shot && ball && (
                        <line
                            x1={shot.sx}
                            y1={shot.sy}
                            x2={ball.sx}
                            y2={ball.sy}
                            stroke={t.color}
                            strokeWidth={50}
                            strokeDasharray="120 90"
                            opacity={0.8}
                        />
                    )}
                    {(data.players ?? []).map((p, i) => {
                        if (p.x == null || p.y == null) return null;
                        const s = toScreen(p.x, p.y);
                        const color = teamOf(p.team ?? 0).color;
                        const isScorer = p.id === goal.playerId;
                        return (
                            <g key={i}>
                                {p.mostBack && (
                                    <circle
                                        cx={s.sx}
                                        cy={s.sy}
                                        r={330}
                                        fill="none"
                                        stroke={color}
                                        strokeWidth={30}
                                        strokeDasharray="60 60"
                                        opacity={0.7}
                                    />
                                )}
                                <circle
                                    cx={s.sx}
                                    cy={s.sy}
                                    r={isScorer ? 210 : 170}
                                    fill={color}
                                    stroke={isScorer ? '#fff' : 'var(--ink-0)'}
                                    strokeWidth={isScorer ? 50 : 40}
                                />
                                <rect
                                    x={s.sx - 220}
                                    y={s.sy + 260}
                                    width={440}
                                    height={60}
                                    rx={30}
                                    fill={p.team !== team && p.boost < LOW_BOOST ? 'rgb(255 92 92 / 0.45)' : 'rgb(255 255 255 / 0.15)'}
                                />
                                <rect
                                    x={s.sx - 220}
                                    y={s.sy + 260}
                                    width={Math.max(0, 4.4 * p.boost)}
                                    height={60}
                                    rx={30}
                                    fill={color}
                                />
                            </g>
                        );
                    })}
                    {ball && (
                        <circle
                            cx={ball.sx}
                            cy={ball.sy}
                            r={130}
                            fill="#fff"
                            stroke="var(--ink-0)"
                            strokeWidth={30}
                        />
                    )}
                </Pitch>
            </Link>
            <div className="flex flex-col gap-3 px-4 pt-2 pb-4">
                <div className="flex items-center gap-2.5">
                    <Face name={scorer?.name ?? '?'} src={scorer?.img} size={28} />
                    <div className="min-w-0 leading-tight">
                        <div className="truncate font-medium">{scorer?.name ?? 'Unknown'}</div>
                        <div className="text-fg-3 truncate text-[12px]">
                            {assist ? `Assisted by ${assist.name}` : tags.assisted ? 'Assisted' : 'Solo goal'}
                        </div>
                    </div>
                    <Link
                        href={href}
                        prefetch={false}
                        className="ml-auto flex shrink-0 items-center gap-1 rounded-lg bg-[#8b7cff]/14 px-2.5 py-1.5 text-[12px] font-medium text-[#a99dff] transition-colors hover:bg-[#8b7cff]/24"
                    >
                        <Box className="h-3.5 w-3.5" /> Replay
                    </Link>
                </div>
                {victims.map(({ v, who }) => (
                    <div key={v} className="-mt-1 flex min-w-0 items-center gap-1.5 text-[12px]" title={GOAL_STYLES[v].info}>
                        <span className="text-[#a99dff]">{VICTIM_VERB[v]}</span>
                        <Face name={who!.name} src={who!.img} size={16} />
                        <span className="text-fg-2 truncate font-medium">{who!.name}</span>
                    </div>
                ))}
                <div className="border-line grid grid-cols-3 gap-2 border-t pt-3">
                    {data.shot && <Mini label="Strike" value={mph(data.shot.speedOut).toFixed(0)} unit="mph" />}
                    <Mini
                        label={data.shot ? 'At the line' : 'Speed'}
                        value={goal.value != null ? mph(goal.value).toFixed(0) : '–'}
                        unit="mph"
                    />
                    <Mini
                        label="Air time"
                        value={data.airTime != null ? data.airTime.toFixed(1) : '–'}
                        unit="s"
                    />
                </div>
                {lastBack && (
                    <div className="text-fg-3 -mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px]" title="The defender closest to their own goal when it went in">
                        <Shield className="text-fg-4 h-3.5 w-3.5 shrink-0" />
                        <span className="shrink-0">Last back</span>
                        {lastBackName && <Face name={lastBackName.name} src={lastBackName.img} size={16} />}
                        <span className="text-fg-2 truncate font-medium">{lastBackName?.name ?? 'Unknown'}</span>
                        <BoostTag boost={lastBack.boost} />
                    </div>
                )}
                {alsoEmpty.length > 0 && (
                    <div className="text-fg-4 -mt-2 truncate pl-5 text-[12px]">
                        Also under {LOW_BOOST}:{' '}
                        {alsoEmpty.map((p, i) => (
                            <span key={p.id}>
                                {i > 0 && ', '}
                                <span className="text-fg-3">{names.get(p.id!)?.name}</span>{' '}
                                <span className="num text-loss/80">{Math.round(p.boost)}</span>
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </article>
    );
}

function BoostTag({ boost }: { boost: number }): React.ReactElement {
    const low = boost < LOW_BOOST;
    return (
        <span
            className={cn('num ml-auto flex shrink-0 items-center gap-1', low ? 'text-loss/90' : 'text-fg-3')}
            title={low ? `Under ${LOW_BOOST} boost when it went in` : undefined}
        >
            {low && <BatteryLow className="h-3.5 w-3.5" />}
            {Math.round(boost)}
            <span className="text-fg-4">boost</span>
        </span>
    );
}

function Mini({
    label,
    value,
    unit
}: {
    label: string;
    value: string;
    unit: string;
}): React.ReactElement {
    return (
        <div className="flex flex-col">
            <span className="text-fg-3 text-[11.5px]">{label}</span>
            <span className="num text-[15px] font-semibold">
                {value}
                <span className="text-fg-3 ml-1 text-[11px] font-normal">{unit}</span>
            </span>
        </div>
    );
}

/** Shots, saves and goals where they were taken. Goals draw their path into the net. */
export function ShotMap({
    events,
    gameId
}: {
    events: GameEventRow[];
    gameId: string;
}): React.ReactElement {
    const shots = events.filter((e) => e.type === 'shot' || e.type === 'goal' || e.type === 'save');
    return (
        <div>
            <Pitch className="w-full">
                {shots.map((e) => {
                    if (e.x == null || e.y == null) return null;
                    return (
                        <Link
                            prefetch={false}
                            key={e.id}
                            href={watchHref(gameId, {
                                t: e.time,
                                player: e.playerId
                            })}
                            className="cursor-pointer hover:opacity-70"
                        >
                            <title>{`${e.type === 'goal' ? 'Goal' : e.type === 'save' ? 'Save' : 'Shot'} · click to watch in 3D`}</title>
                            <ShotMark e={e} />
                        </Link>
                    );
                })}
            </Pitch>
            <div className="mt-3 flex flex-wrap gap-4">
                <Key color="var(--fg-2)" shape="diamond">
                    Goal
                </Key>
                <Key color="var(--fg-2)" shape="ring">
                    Shot
                </Key>
                <Key color="var(--fg-2)" shape="cross">
                    Save
                </Key>
                <span className="text-fg-4 text-[12px]">Click any mark to watch it</span>
            </div>
        </div>
    );
}

function ShotMark({ e }: { e: GameEventRow }): React.ReactElement {
    const s = toScreen(e.x!, e.y!);
    const color = teamOf(e.team ?? 0).color;
    if (e.type === 'goal') {
        const target =
            e.ballX != null && e.ballY != null
                ? toScreen(e.ballX, e.ballY)
                : { sx: e.team === 0 ? FIELD.halfLength : -FIELD.halfLength, sy: 0 };
        return (
            <g>
                <line
                    x1={s.sx}
                    y1={s.sy}
                    x2={target.sx}
                    y2={target.sy}
                    stroke={color}
                    strokeWidth={36}
                    opacity={0.55}
                />
                <rect
                    x={s.sx - 170}
                    y={s.sy - 170}
                    width={340}
                    height={340}
                    fill={color}
                    transform={`rotate(45 ${s.sx} ${s.sy})`}
                    stroke="var(--ink-0)"
                    strokeWidth={40}
                />
            </g>
        );
    }
    if (e.type === 'save')
        return (
            <g stroke={color} strokeWidth={60} opacity={0.9}>
                <line x1={s.sx - 150} y1={s.sy - 150} x2={s.sx + 150} y2={s.sy + 150} />
                <line x1={s.sx - 150} y1={s.sy + 150} x2={s.sx + 150} y2={s.sy - 150} />
            </g>
        );
    return (
        <circle
            cx={s.sx}
            cy={s.sy}
            r={150}
            fill="rgb(0 0 0 / 0.01)"
            stroke={color}
            strokeWidth={50}
        />
    );
}

/** Which boost pads each team lived on. */
export function PadMap({ game }: { game: GameDetail }): React.ReactElement {
    const totals = BOOST_PADS.map(() => [0, 0]);
    for (const p of game.players) {
        for (const [pad, count] of Object.entries((p.boostPads ?? {}) as Record<string, number>)) {
            if (totals[+pad]) totals[+pad][p.team === 1 ? 1 : 0] += count;
        }
    }
    const max = Math.max(1, ...totals.map(([b, o]) => b + o));
    return (
        <div>
            <Pitch className="w-full">
                {BOOST_PADS.map((pad, i) => {
                    const [b, o] = totals[i];
                    const total = b + o;
                    const s = toScreen(pad.x, pad.y);
                    const r =
                        (pad.big ? 260 : 150) + Math.sqrt(total / max) * (pad.big ? 260 : 220);
                    const blueShare = total ? b / total : 0.5;
                    const a = blueShare * Math.PI * 2;
                    const large = blueShare > 0.5 ? 1 : 0;
                    const ex = s.sx + r * Math.sin(a);
                    const ey = s.sy - r * Math.cos(a);
                    return (
                        <g key={i} opacity={total ? 1 : 0.35}>
                            <title>{`${pad.big ? 'Big' : 'Small'} pad: ${b} blue, ${o} orange pickups`}</title>
                            <circle
                                cx={s.sx}
                                cy={s.sy}
                                r={r}
                                fill={total ? 'var(--orange)' : 'rgb(255 255 255 / 0.12)'}
                            />
                            {total > 0 && blueShare > 0 && blueShare < 1 && (
                                <path
                                    d={`M${s.sx},${s.sy} L${s.sx},${s.sy - r} A${r},${r} 0 ${large} 1 ${ex},${ey} Z`}
                                    fill="var(--blue)"
                                />
                            )}
                            {total > 0 && blueShare === 1 && (
                                <circle cx={s.sx} cy={s.sy} r={r} fill="var(--blue)" />
                            )}
                            <circle
                                cx={s.sx}
                                cy={s.sy}
                                r={r}
                                fill="none"
                                stroke="var(--ink-0)"
                                strokeWidth={40}
                            />
                            {pad.big && total > 0 && (
                                <text
                                    x={s.sx}
                                    y={s.sy + 90}
                                    textAnchor="middle"
                                    fontSize={260}
                                    fontWeight={700}
                                    fill="var(--ink-0)"
                                >
                                    {total}
                                </text>
                            )}
                        </g>
                    );
                })}
            </Pitch>
            <div className="mt-3 flex flex-wrap gap-4">
                <Key color="var(--blue)">Blue pickups</Key>
                <Key color="var(--orange)">Orange pickups</Key>
                <span className="text-fg-4 text-[12px]">Bigger circle = more pickups</span>
            </div>
        </div>
    );
}

export function HeatmapGrid({ game }: { game: GameDetail }): React.ReactElement {
    const ball = (game.ballHeatmap ?? []) as number[];
    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {game.players.map((p) => {
                const grid = (p.heatmap ?? []) as number[];
                const t = teamOf(p.team);
                return (
                    <div key={p.id} className="panel p-4">
                        <div className="mb-3 flex items-center gap-2">
                            <Face name={p.name} src={p.player.imageUrl} size={22} />
                            <span className="truncate text-[13.5px] font-medium">{p.name}</span>
                            <Pill tone={p.team === 0 ? 'blue' : 'orange'} className="ml-auto">
                                {t.name}
                            </Pill>
                        </div>
                        <Pitch
                            className="w-full"
                            tone="quiet"
                            overlay={<HeatLayer grid={grid} color={t.color} />}
                        />
                    </div>
                );
            })}
            {ball.length > 0 && (
                <div className="panel p-4">
                    <div className="mb-3 flex items-center gap-2">
                        <span className="bg-fg h-[22px] w-[22px] rounded-full" />
                        <span className="text-[13.5px] font-medium">Ball</span>
                    </div>
                    <Pitch
                        className={cn('w-full')}
                        tone="quiet"
                        overlay={<HeatLayer grid={ball} color="var(--signal)" />}
                    />
                </div>
            )}
        </div>
    );
}
