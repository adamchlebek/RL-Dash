import Link from 'next/link';
import { Box } from 'lucide-react';
import { Pitch, toScreen } from '@/components/field/Pitch';
import type { GameDetail, GameEventRow } from '@/lib/queries';
import type { MatchClock } from './clock';
import type { Names } from './FieldViews';
import { Empty, Face, Key, Pill, TeamBar, watchHref } from './ui';
import { fmtClock, mph } from '@/lib/format';
import { cn } from '@/lib/utils';

const teamColor = (t: number | null | undefined) => (t === 0 ? 'var(--blue)' : t === 1 ? 'var(--orange)' : 'var(--fg-3)');

function Who({ id, names, dim }: { id: string | null; names: Names; dim?: boolean }): React.ReactElement {
    const p = id ? names.get(id) : undefined;
    if (!p) return <span className="text-fg-4">–</span>;
    return (
        <span className="flex min-w-0 items-center gap-1.5">
            <Face name={p.name} src={p.img} size={18} />
            <span className={cn('truncate', dim ? 'text-fg-2' : cn('font-medium', p.team === 0 ? 'text-blue' : 'text-orange'))}>{p.name}</span>
        </span>
    );
}

/* ───────────────────────────── Kickoffs ───────────────────────────── */

const ADV: Record<string, { label: string; team: number | null; strong: boolean }> = {
    team_zero_possession: { label: 'Possession', team: 0, strong: true },
    team_one_possession: { label: 'Possession', team: 1, strong: true },
    team_zero_pressure: { label: 'Pressure', team: 0, strong: false },
    team_one_pressure: { label: 'Pressure', team: 1, strong: false },
    no_advantage: { label: 'Neutral', team: null, strong: false }
};

export function Kickoffs({ game, clock, names }: { game: GameDetail; clock: MatchClock; names: Names }): React.ReactElement {
    const kicks = game.events.filter((e) => e.type === 'kickoff');
    const goals = game.events.filter((e) => e.type === 'goal');
    if (!kicks.length) return <Empty>No kickoffs detected.</Empty>;

    const rows = kicks.map((k, i) => {
        const next = kicks[i + 1]?.time ?? Infinity;
        const duel = game.events.find((e) => e.type === 'fifty' && e.tags.includes('kickoff') && e.time >= k.time && e.time < next);
        const adv = ADV[k.tags[0] ?? ''] ?? { label: k.tags[0] ?? '–', team: k.team, strong: false };
        const start = duel?.time ?? k.time;
        const goal = goals.find((g) => g.time >= start && g.time < Math.min(next, start + 12));
        return { k, i, duel, adv, goal };
    });
    const won = [0, 1].map((t) => rows.filter((r) => r.adv.team === t).length);
    const neutral = rows.length - won[0] - won[1];

    return (
        <div>
            <div className="mb-3 grid grid-cols-3 gap-2">
                <Tally label="Blue won" value={won[0]} className="text-blue" />
                <Tally label="Neutral" value={neutral} className="text-fg-2" />
                <Tally label="Orange won" value={won[1]} className="text-orange" />
            </div>
            <div className="overflow-hidden rounded-xl border border-line">
                <div className="hidden grid-cols-[2rem_3.5rem_minmax(0,1fr)_minmax(0,1fr)_5rem_4.5rem] gap-3 border-b border-line bg-ink-2/50 px-3 py-2 text-[12px] text-fg-3 sm:grid">
                    <span>#</span>
                    <span>Clock</span>
                    <span>Went for it</span>
                    <span>Result</span>
                    <span className="text-right">Exit speed</span>
                    <span />
                </div>
                {rows.map(({ k, i, duel, adv, goal }) => (
                    <Link
                        key={k.id}
                        href={watchHref(game.id, { t: k.time, player: k.playerId })}
                        prefetch={false}
                        className="group grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t border-line px-3 py-2.5 text-[13px] first:border-t-0 transition-colors hover:bg-white/[0.025] sm:grid-cols-[2rem_3.5rem_minmax(0,1fr)_minmax(0,1fr)_5rem_4.5rem]"
                    >
                        <span className="num text-fg-4">{i + 1}</span>
                        <span className="num hidden text-fg-3 sm:block">{fmtClock(clock.at(k.time))}</span>
                        <span className="flex min-w-0 items-center gap-2">
                            {duel ? (
                                <>
                                    <Who id={duel.playerId} names={names} dim={duel.team !== 0} />
                                    <span className="shrink-0 text-fg-4">vs</span>
                                    <Who id={duel.targetId} names={names} dim={duel.team !== 1} />
                                </>
                            ) : (
                                <span className="text-fg-4">No contact</span>
                            )}
                        </span>
                        <span className="col-start-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 sm:col-auto sm:row-auto">
                            <Pill tone={adv.team === 0 ? 'blue' : adv.team === 1 ? 'orange' : 'neutral'}>
                                {adv.team === 0 ? 'Blue' : adv.team === 1 ? 'Orange' : ''} {adv.label.toLowerCase()}
                            </Pill>
                            {goal && <Pill tone="gold">Goal {fmtClock(clock.at(goal.time) - clock.at(duel?.time ?? k.time))} later</Pill>}
                        </span>
                        <span className="num text-right text-fg-2">{k.value ? `${mph(k.value).toFixed(0)} mph` : '–'}</span>
                        <span className="hidden items-center justify-end gap-1 text-[12px] text-fg-4 group-hover:text-[#a99dff] sm:flex">
                            <Box className="h-3.5 w-3.5" /> Watch
                        </span>
                    </Link>
                ))}
            </div>
        </div>
    );
}

function Tally({ label, value, className }: { label: string; value: number; className?: string }): React.ReactElement {
    return (
        <div className="rounded-xl bg-ink-2/60 px-3 py-2">
            <div className="text-[12px] text-fg-3">{label}</div>
            <div className={cn('num text-[22px] font-semibold tracking-tight', className)}>{value}</div>
        </div>
    );
}

/* ───────────────────────────── 50/50s ───────────────────────────── */

export function Fifties({ game, names }: { game: GameDetail; names: Names }): React.ReactElement {
    const fifties = game.events.filter((e) => e.type === 'fifty');
    if (!fifties.length) return <Empty>No 50/50s detected.</Empty>;
    const won = [0, 1].map((t) => fifties.filter((f) => f.team === t).length);
    const neutral = fifties.length - won[0] - won[1];
    const kickoff = fifties.filter((f) => f.tags.includes('kickoff')).length;
    const players = [...game.players].sort((a, b) => b.fiftyWins - a.fiftyWins);

    return (
        <div className="flex flex-col gap-4">
            <div>
                <TeamBar label={`${fifties.length} challenges · ${neutral} neutral`} blue={won[0]} orange={won[1]} />
                <p className="text-[12px] text-fg-4">
                    {kickoff} on kickoffs, {fifties.length - kickoff} in open play
                </p>
            </div>
            <Pitch className="w-full" tone="quiet">
                {fifties.map((f) => {
                    if (f.x == null || f.y == null) return null;
                    const s = toScreen(f.x, f.y);
                    return (
                        <Link prefetch={false} key={f.id} href={watchHref(game.id, { t: f.time })} className="cursor-pointer hover:opacity-70">
                            <title>{`${f.team === 0 ? 'Blue' : f.team === 1 ? 'Orange' : 'Nobody'} won · ${names.get(f.playerId ?? '')?.name ?? '?'} vs ${names.get(f.targetId ?? '')?.name ?? '?'} · click to watch`}</title>
                            <circle cx={s.sx} cy={s.sy} r={170} fill={teamColor(f.team)} opacity={f.team == null ? 0.5 : 0.9} stroke="var(--ink-0)" strokeWidth={30} />
                        </Link>
                    );
                })}
            </Pitch>
            <div className="flex flex-wrap gap-4">
                <Key color="var(--blue)">Blue won</Key>
                <Key color="var(--orange)">Orange won</Key>
                <Key color="var(--fg-3)">Neutral</Key>
            </div>
            <div className="flex flex-col gap-2 border-t border-line pt-3">
                {players.map((p) => {
                    const total = p.fiftyWins + p.fiftyLosses + p.fiftyNeutral;
                    return (
                        <Link
                            key={p.id}
                            href={watchHref(game.id, { player: p.id, moments: 'fifty' })}
                            prefetch={false}
                            className="group grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 text-[13px]"
                        >
                            <span className="flex min-w-0 items-center gap-1.5">
                                <Face name={p.name} src={p.player.imageUrl} size={18} />
                                <span className="truncate text-fg-2 group-hover:text-fg">{p.name}</span>
                            </span>
                            <span className="flex h-1.5 gap-[2px] overflow-hidden rounded-full bg-ink-3">
                                {total > 0 && (
                                    <>
                                        <span className="h-full bg-[#34d399]" style={{ width: `${(p.fiftyWins / total) * 100}%` }} />
                                        <span className="h-full bg-fg-4" style={{ width: `${(p.fiftyNeutral / total) * 100}%` }} />
                                        <span className="h-full bg-loss" style={{ width: `${(p.fiftyLosses / total) * 100}%` }} />
                                    </>
                                )}
                            </span>
                            <span className="num text-fg-3">
                                <span className="text-[#34d399]">{p.fiftyWins}</span>–{p.fiftyNeutral}–<span className="text-loss">{p.fiftyLosses}</span>
                            </span>
                        </Link>
                    );
                })}
                <p className="text-[12px] text-fg-4">Won – neutral – lost</p>
            </div>
        </div>
    );
}

/* ───────────────────────────── Demos ───────────────────────────── */

function zone(e: GameEventRow): string {
    if (e.y == null) return '';
    const y = e.team === 0 ? e.y : -e.y; // attacker's attacking direction is +y'
    if (y > 1707) return 'in the attacking third';
    if (y < -1707) return 'in their own third';
    return 'in midfield';
}

export function Demos({ game, clock, names }: { game: GameDetail; clock: MatchClock; names: Names }): React.ReactElement {
    const demos = game.events.filter((e) => e.type === 'demo');
    if (!demos.length) return <Empty>Nobody got blown up this game.</Empty>;
    return (
        <div className="flex flex-col gap-4">
            <Pitch className="w-full" tone="quiet">
                {demos.map((d, i) => {
                    if (d.x == null || d.y == null) return null;
                    const s = toScreen(d.x, d.y);
                    return (
                        <Link prefetch={false} key={d.id} href={watchHref(game.id, { t: d.time, player: d.playerId })} className="cursor-pointer hover:opacity-70">
                            <circle cx={s.sx} cy={s.sy} r={230} fill={teamColor(d.team)} stroke="var(--ink-0)" strokeWidth={36} />
                            <text x={s.sx} y={s.sy + 95} textAnchor="middle" fontSize={270} fontWeight={700} fill="#fff">
                                {i + 1}
                            </text>
                        </Link>
                    );
                })}
            </Pitch>
            <div className="flex flex-col">
                {demos.map((d, i) => (
                    <Link
                        key={d.id}
                        href={watchHref(game.id, { t: d.time, player: d.playerId })}
                        prefetch={false}
                        className="group flex items-center gap-2 border-t border-line py-2 text-[13px] first:border-t-0"
                    >
                        <span
                            className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                            style={{ background: teamColor(d.team) }}
                        >
                            {i + 1}
                        </span>
                        <span className="num w-9 shrink-0 text-fg-3">{fmtClock(clock.at(d.time))}</span>
                        <Who id={d.playerId} names={names} />
                        <span className="shrink-0 text-fg-4">demoed</span>
                        <Who id={d.targetId} names={names} dim />
                        <span className="ml-auto hidden shrink-0 text-[12px] text-fg-4 sm:block">{zone(d)}</span>
                        <Box className="h-3.5 w-3.5 shrink-0 text-fg-4 group-hover:text-[#a99dff]" />
                    </Link>
                ))}
            </div>
        </div>
    );
}

/* ───────────────────────────── Passing network ───────────────────────────── */

const NET_W = 640;
const NET_H = 230;

/** Node slots for one team inside its half of the diagram. */
function slots(n: number, team: number): { x: number; y: number }[] {
    const cx = team === 0 ? NET_W * 0.25 : NET_W * 0.75;
    if (n <= 1) return [{ x: cx, y: NET_H / 2 }];
    if (n === 2) return [{ x: cx - 85, y: NET_H / 2 - 10 }, { x: cx + 85, y: NET_H / 2 - 10 }];
    const r = 78;
    return Array.from({ length: n }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n + (team === 1 ? Math.PI : 0);
        return { x: cx + r * Math.cos(a) * 1.25, y: NET_H / 2 - 6 + r * Math.sin(a) };
    });
}

export function PassNetwork({ game, names }: { game: GameDetail; names: Names }): React.ReactElement {
    const passes = game.events.filter((e) => e.type === 'pass' && e.playerId && e.targetId);
    const nodes = [0, 1].flatMap((team) => {
        const ps = game.players.filter((p) => p.team === team);
        const pos = slots(ps.length, team);
        return ps.map((p, i) => ({ p, ...pos[i], involvement: p.passes + p.passesReceived }));
    });
    const byId = new Map(nodes.map((n) => [n.p.id, n]));

    const pairs = new Map<string, { a: string; b: string; ab: number; ba: number }>();
    for (const e of passes) {
        const [a, b] = [e.playerId!, e.targetId!].sort();
        const key = `${a}|${b}`;
        const pr = pairs.get(key) ?? { a, b, ab: 0, ba: 0 };
        if (e.playerId === a) pr.ab++;
        else pr.ba++;
        pairs.set(key, pr);
    }
    const edges = [...pairs.values()].sort((x, y) => y.ab + y.ba - (x.ab + x.ba));
    const maxEdge = Math.max(1, ...edges.map((e) => e.ab + e.ba));
    const maxInv = Math.max(1, ...nodes.map((n) => n.involvement));

    return (
        <div className="flex flex-col gap-4">
            <svg viewBox={`0 0 ${NET_W} ${NET_H}`} className="h-auto w-full" role="img" aria-label="Passing network">
                <rect x={0} y={0} width={NET_W / 2 - 4} height={NET_H} rx={12} fill="rgb(59 140 255 / 0.05)" />
                <rect x={NET_W / 2 + 4} y={0} width={NET_W / 2 - 4} height={NET_H} rx={12} fill="rgb(255 122 46 / 0.05)" />
                {edges.map((e) => {
                    const A = byId.get(e.a);
                    const B = byId.get(e.b);
                    if (!A || !B) return null;
                    const n = e.ab + e.ba;
                    const color = A.p.team === 0 ? 'var(--blue)' : 'var(--orange)';
                    const mx = (A.x + B.x) / 2;
                    const my = (A.y + B.y) / 2;
                    return (
                        <g key={`${e.a}${e.b}`}>
                            <line x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={color} strokeOpacity={0.55} strokeWidth={2 + (n / maxEdge) * 10} strokeLinecap="round" />
                            <rect x={mx - 15} y={my - 11} width={30} height={22} rx={11} fill="var(--ink-1)" stroke={color} strokeWidth={1.5} />
                            <text x={mx} y={my + 4.5} textAnchor="middle" fontSize={13} fontWeight={700} fill="var(--fg)">
                                {n}
                            </text>
                        </g>
                    );
                })}
                {nodes.map((n) => {
                    const r = 14 + (n.involvement / maxInv) * 12;
                    const color = n.p.team === 0 ? 'var(--blue)' : 'var(--orange)';
                    return (
                        <g key={n.p.id}>
                            <circle cx={n.x} cy={n.y} r={r} fill={color} stroke="var(--ink-1)" strokeWidth={3} />
                            <text x={n.x} y={n.y + 4.5} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">
                                {n.involvement}
                            </text>
                            <text x={n.x} y={n.y + r + 16} textAnchor="middle" fontSize={13} fontWeight={500} fill="var(--fg-2)">
                                {n.p.name.length > 16 ? `${n.p.name.slice(0, 15)}…` : n.p.name}
                            </text>
                        </g>
                    );
                })}
            </svg>
            {edges.length ? (
                <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    {edges.flatMap((e) =>
                        [
                            [e.a, e.b, e.ab],
                            [e.b, e.a, e.ba]
                        ].map(([from, to, n]) => (
                            <Link
                                key={`${from}>${to}`}
                                href={watchHref(game.id, { player: from as string, moments: 'pass' })}
                                prefetch={false}
                                className="group flex min-w-0 items-center gap-2 text-[13px]"
                            >
                                <Who id={from as string} names={names} />
                                <span className="shrink-0 text-fg-4">→</span>
                                <Who id={to as string} names={names} dim />
                                <span className="num ml-auto shrink-0 font-semibold">{n}</span>
                            </Link>
                        ))
                    )}
                </div>
            ) : (
                <p className="text-[13px] text-fg-4">No completed passes between teammates.</p>
            )}
        </div>
    );
}
