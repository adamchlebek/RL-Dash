import Link from 'next/link';
import { Box } from 'lucide-react';
import { BOOST_PADS, FIELD } from '@/lib/field';
import { HeatLayer, Pitch, toScreen } from '@/components/field/Pitch';
import type { GameDetail, GameEventRow } from '@/lib/queries';
import { fmtClock, kph } from '@/lib/format';
import { teamOf } from '@/components/ui/primitives';
import { Face, Key, Pill, watchHref } from './ui';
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

const BUILDUP: Record<string, string> = {
    counter_attack: 'Counter attack',
    sustained_pressure: 'Sustained pressure',
    kickoff: 'Off the kickoff',
    other: 'Open play'
};

/** Snapshot of the field at the moment a goal went in. */
export function GoalCard({
    goal,
    index,
    clock,
    names,
    gameId
}: {
    goal: GameEventRow;
    index: number;
    clock: number;
    names: Names;
    gameId: string;
}): React.ReactElement {
    // Start a few seconds before the goal so the build-up plays.
    const href = watchHref(gameId, { t: goal.time, player: goal.playerId });
    const data = (goal.data ?? {}) as { airTime?: number; players?: GoalPlayer[] };
    const scorer = goal.playerId ? names.get(goal.playerId) : undefined;
    const assist = goal.targetId ? names.get(goal.targetId) : undefined;
    const team = goal.team ?? 0;
    const t = teamOf(team);
    const shot = goal.x != null && goal.y != null ? toScreen(goal.x, goal.y) : null;
    const ball = goal.ballX != null && goal.ballY != null ? toScreen(goal.ballX, goal.ballY) : null;
    const lastBack = (data.players ?? []).find((p) => p.mostBack && p.team !== team);

    return (
        <article className="panel flex w-[280px] shrink-0 snap-start flex-col overflow-hidden sm:w-[300px]">
            <div className="flex items-center gap-2 px-4 pt-3.5">
                <span className="text-[13px] font-semibold">Goal {index + 1}</span>
                <span className="num text-fg-3 text-[13px]">{fmtClock(clock)}</span>
                <Pill tone={team === 0 ? 'blue' : 'orange'} className="ml-auto">
                    {BUILDUP[goal.tags[0] ?? 'other'] ?? goal.tags[0]}
                </Pill>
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
                                    fill="rgb(255 255 255 / 0.15)"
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
                            {assist ? `Assisted by ${assist.name}` : 'Unassisted'}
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
                <div className="border-line grid grid-cols-3 gap-2 border-t pt-3">
                    <Mini
                        label="Speed"
                        value={goal.value != null ? kph(goal.value).toFixed(0) : '–'}
                        unit="km/h"
                    />
                    <Mini
                        label="Air time"
                        value={data.airTime != null ? data.airTime.toFixed(1) : '–'}
                        unit="s"
                    />
                    <Mini
                        label="Last back"
                        value={lastBack?.boost?.toFixed(0) ?? '–'}
                        unit="boost"
                    />
                </div>
            </div>
        </article>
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
                        <a
                            key={e.id}
                            href={watchHref(gameId, {
                                t: e.time,
                                player: e.playerId
                            })}
                            className="cursor-pointer hover:opacity-70"
                        >
                            <title>{`${e.type === 'goal' ? 'Goal' : e.type === 'save' ? 'Save' : 'Shot'} · click to watch in 3D`}</title>
                            <ShotMark e={e} />
                        </a>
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
