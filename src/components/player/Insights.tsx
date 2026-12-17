import Link from 'next/link';
import { Play } from 'lucide-react';
import { RankBadge } from './RankBadge';
import { rankTone } from './rankTone';
import type { VsGroup } from '@/lib/playerQueries';
import type { GoalProfile } from '@/lib/insights';
import { CLUTCH, GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { InfoTip } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { RatingPill } from '@/components/overview/RatingPill';
import { LocalTime } from '@/components/ui/local-time';
import { watchHref } from '@/components/viewer/links';
import { mph } from '@/lib/format';
import { cn } from '@/lib/utils';
import { GREEN } from './Parts';
import { chemColor } from '@/components/teams/ChemBar';

// ───────────────────────── vs-group tiles ─────────────────────────

/** Per-game figures next to the group average, with rank and a bar (tick = group average). */
export function VsGroupGrid({
    stats,
    info = {},
    cols = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
}: {
    stats: VsGroup[];
    info?: Record<string, string>;
    cols?: string;
}): React.ReactElement {
    return (
        <div
            className={cn(
                'border-line bg-line grid gap-px overflow-hidden rounded-[12px] border',
                // An odd tile out on two columns spans the row instead of leaving a gap.
                cols.startsWith('grid-cols-2') && '[&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1',
                cols
            )}
        >
            {stats.map((s) => {
                const has = s.value != null && s.avg != null;
                const better = !has || s.lowerBetter === null ? null : s.lowerBetter ? s.value! <= s.avg! : s.value! >= s.avg!;
                const color = better === null ? 'var(--signal)' : better ? GREEN : 'var(--loss)';
                const ratio = has && s.avg && s.value ? s.value! / s.avg! : null;
                const badge =
                    ratio == null || Math.abs(ratio - 1) < 0.05
                        ? null
                        : ratio >= 2
                          ? `${ratio.toFixed(1)}×`
                          : `${ratio > 1 ? '+' : '−'}${Math.abs((ratio - 1) * 100).toFixed(0)}%`;
                return (
                    <div key={s.key} className="bg-ink-1 flex min-w-0 flex-col gap-1.5 px-3.5 py-3">
                        <div className="text-fg-2 flex items-center gap-1 text-[12px]">
                            <span className="truncate">{s.label}</span>
                            {info[s.key] && <InfoTip text={info[s.key]} />}
                            {s.rank != null && s.of > 1 && (
                                <RankBadge
                                    label={s.label}
                                    board={s.board}
                                    info={info[s.key]}
                                    asc={s.lowerBetter === true}
                                    className={cn(
                                        'num ml-auto shrink-0 text-[11px] font-medium',
                                        rankTone(s.rank, s.of, s.lowerBetter === null)
                                    )}
                                >
                                    #{s.rank}/{s.of}
                                </RankBadge>
                            )}
                        </div>
                        <div className="flex items-baseline gap-2">
                            <span className="num text-[21px] leading-none font-semibold tracking-tight">{s.display}</span>
                            {badge && (
                                <span className="num text-[11.5px] font-medium" style={{ color }} title="Compared with the group average">
                                    {badge}
                                </span>
                            )}
                        </div>
                        <div className="bg-ink-3 relative mt-0.5 h-1.5 rounded-full">
                            {has && (
                                <>
                                    <div
                                        className="absolute inset-y-0 left-0 rounded-full"
                                        style={{
                                            width: `${s.max ? Math.min(100, (s.value! / s.max) * 100) : 0}%`,
                                            background: color,
                                            opacity: 0.85
                                        }}
                                    />
                                    <div
                                        className="bg-fg-2 absolute -top-0.5 h-2.5 w-0.5 rounded"
                                        style={{ left: `${s.max ? Math.min(100, (s.avg! / s.max) * 100) : 0}%` }}
                                        title="Group average"
                                    />
                                </>
                            )}
                        </div>
                        <div className="num text-fg-3 truncate text-[11.5px]">
                            {s.sub ? `${s.sub} · ` : ''}group {s.avgDisplay}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

// ───────────────────────── goal profile ─────────────────────────

export const BUILDUP_INFO =
    'How the attack that led to the goal started. Counter-attack: the ball was won back and taken up the field quickly. Sustained pressure: the team held the ball in the attacking half for a while first. Other: everything in between.';

/** One row per goal style they've scored: their share, with the group's share as a tick. */
export function StyleBreakdown({
    profile,
    groupShare
}: {
    profile: GoalProfile;
    groupShare: Record<GoalStyle, number>;
}): React.ReactElement {
    const rows = (Object.keys(GOAL_STYLES) as GoalStyle[])
        .map((k) => ({ k, n: profile.styles[k] }))
        .filter((r) => r.n > 0)
        .sort((a, b) => b.n - a.n);
    const top = Math.max(...rows.map((r) => r.n / profile.goals), ...rows.map((r) => groupShare[r.k]), 0.01);
    return (
        <div className="flex flex-col">
            {rows.map(({ k, n }) => {
                const share = n / profile.goals;
                const grp = groupShare[k];
                const hot = share >= grp * 1.2 && n >= 2;
                return (
                    <div
                        key={k}
                        className="border-line grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_2rem_2.75rem] items-center gap-3 border-t py-1.5 first:border-t-0"
                    >
                        <span className="text-fg-2 flex min-w-0 items-center gap-0.5 text-[13px]">
                            <span className="truncate">{GOAL_STYLES[k].label}</span>
                            <InfoTip text={GOAL_STYLES[k].info} />
                        </span>
                        <span className="bg-ink-3 relative h-1.5 rounded-full">
                            <span
                                className="absolute inset-y-0 left-0 rounded-full"
                                style={{ width: `${(share / top) * 100}%`, background: hot ? 'var(--orange)' : 'var(--signal)' }}
                            />
                            <span
                                className="bg-fg-2 absolute -top-0.5 h-2.5 w-0.5 rounded"
                                style={{ left: `${(grp / top) * 100}%` }}
                                title={`Group: ${(grp * 100).toFixed(0)}% of goals`}
                            />
                        </span>
                        <span className="num text-fg-2 text-right text-[13px] font-medium">{n}</span>
                        <span className="num text-fg-4 text-right text-[12px]">{(share * 100).toFixed(0)}%</span>
                    </div>
                );
            })}
        </div>
    );
}

const CLUTCH_SHORT: Record<string, string> = {
    gwg: 'Winner',
    equalizer: 'Equalizer',
    go_ahead: 'Go-ahead',
    late: 'Last min',
    ot: 'OT'
};

const CLUTCH_TONE: Record<string, string> = {
    gwg: 'bg-gold/12 text-gold',
    ot: 'bg-signal/15 text-[#a99dff]',
    equalizer: 'bg-[#22d3ee]/12 text-[#22d3ee]',
    go_ahead: 'bg-[#34d399]/12 text-[#34d399]',
    late: 'bg-[#f472b6]/12 text-[#f472b6]'
};

/** Every goal as a chip: style, speed, clutch badges. Click → the 3D viewer at that goal. */
export function GoalChips({
    goals,
    gpByGame,
    playedAt
}: {
    goals: GoalProfile['list'];
    gpByGame: Map<string, string>;
    playedAt: Map<string, string>;
}): React.ReactElement {
    return (
        <div className="flex flex-wrap gap-1.5">
            {goals.map((g, i) => {
                const clutch = g.tags.filter((t) => t.startsWith('clutch:')).map((t) => t.slice(7));
                const extras = g.tags
                    .filter((t) => t.startsWith('style:'))
                    .map((t) => t.slice(6))
                    .filter((t) => t !== g.style);
                const speed = g.speed != null ? Math.round(mph(g.speed)) : null;
                const label = GOAL_STYLES[g.style]?.label ?? g.style;
                const at = playedAt.get(g.gameId);
                return (
                    <Link
                        key={`${g.gameId}-${g.time}-${i}`}
                        href={watchHref(g.gameId, { t: g.time, player: gpByGame.get(g.gameId) })}
                        title={[
                            label,
                            ...extras.map((e) => (e === 'musty' ? 'Musty flick' : (GOAL_STYLES[e as GoalStyle]?.label ?? e))),
                            speed != null ? `${speed} mph` : null,
                            ...clutch.map((c) => CLUTCH[c as keyof typeof CLUTCH] ?? c),
                            g.tags.includes('assisted') ? 'Assisted' : 'Solo',
                            at ? new Date(at).toDateString() : null
                        ]
                            .filter(Boolean)
                            .join(' · ')}
                        className="group border-line bg-ink-2 hover:border-line-2 hover:bg-ink-3 inline-flex items-center gap-1.5 rounded-lg border py-1 pr-2 pl-1.5 text-[12px] transition-colors"
                    >
                        <Play className="text-fg-4 group-hover:text-fg h-3 w-3 shrink-0 fill-current" />
                        <span className="text-fg-2 group-hover:text-fg font-medium">{label}</span>
                        {extras.includes('musty') && <span className="text-fg-3">musty</span>}
                        {speed != null && <span className="num text-fg-4">{speed} mph</span>}
                        {clutch.map((c) => (
                            <span key={c} className={cn('rounded px-1 py-px text-[10.5px] font-semibold', CLUTCH_TONE[c] ?? 'bg-ink-4 text-fg-2')}>
                                {CLUTCH_SHORT[c] ?? c}
                            </span>
                        ))}
                    </Link>
                );
            })}
        </div>
    );
}

// ───────────────────────── duos & rivals ─────────────────────────

export interface PairRow {
    who: { playerId: string; name: string; img: string | null };
    games: number;
    wins: number;
    goalsFor: number;
    goalsAgainst: number;
    delta: number | null;
    /** Partners: chemistry 0–100 (chemistry.ts), null under the minimum games. */
    chem?: { score: number | null; early: boolean; strength: string | null; friction: string | null } | null;
    tag?: 'best' | 'worst' | 'nemesis' | 'favourite';
}

const TAG: Record<NonNullable<PairRow['tag']>, { label: string; cls: string }> = {
    best: { label: 'Best partner', cls: 'bg-[#34d399]/12 text-[#34d399]' },
    worst: { label: 'Worst partner', cls: 'bg-loss/12 text-loss' },
    nemesis: { label: 'Nemesis', cls: 'bg-loss/12 text-loss' },
    favourite: { label: 'Favourite opponent', cls: 'bg-[#34d399]/12 text-[#34d399]' }
};

/** A rating change on the /10 scale, e.g. +0.3. */
export function Delta({ v, digits = 1 }: { v: number | null; digits?: number }): React.ReactElement {
    if (v == null) return <span className="text-fg-4">–</span>;
    const z = Math.abs(v) < 0.5 * 10 ** -digits;
    return (
        <span className={cn('num font-medium', z ? 'text-fg-3' : v > 0 ? 'text-[#34d399]' : 'text-loss')}>
            {z ? '±' : v > 0 ? '+' : '−'}
            {Math.abs(v).toFixed(digits)}
        </span>
    );
}

/** Partners or opponents: record, win-% bar, goal difference per game and their rating change. */
export function PairList({ rows, against = false }: { rows: PairRow[]; against?: boolean }): React.ReactElement {
    if (!rows.length)
        return <p className="text-fg-4 text-[13px]">{against ? 'No opponents yet' : 'No teammates yet — only 1v1s so far'}</p>;
    return (
        <div className="flex flex-col">
            <div className="text-fg-4 grid grid-cols-[minmax(0,1fr)_3.25rem_3rem_3.25rem] items-center gap-3 pb-1.5 text-[11.5px] sm:grid-cols-[minmax(0,1fr)_5rem_3.25rem_3rem_3.25rem]">
                <span />
                <span className="hidden text-right sm:block">{rows.some((x) => x.chem !== undefined) ? 'Chemistry' : ''}</span>
                <span className="text-right">W–L</span>
                <span className="text-right">Win %</span>
                <span className="text-right">Rating</span>
            </div>
            {rows.map((m) => {
                const r = (m.wins / m.games) * 100;
                return (
                    <Link
                        key={m.who.playerId}
                        href={`/players/${m.who.playerId}`}
                        className="group border-line grid grid-cols-[minmax(0,1fr)_3.25rem_3rem_3.25rem] items-center gap-3 border-t py-2 sm:grid-cols-[minmax(0,1fr)_5rem_3.25rem_3rem_3.25rem]"
                    >
                        <span className="flex min-w-0 items-center gap-2">
                            <Avatar name={m.who.name} src={m.who.img} size={22} className="!rounded-full" />
                            <span className="text-fg-2 group-hover:text-fg truncate text-[13px] font-medium">{m.who.name}</span>
                            {m.tag && (
                                <span className={cn('hidden shrink-0 rounded px-1.5 py-px text-[10.5px] font-semibold sm:inline', TAG[m.tag].cls)}>
                                    {TAG[m.tag].label}
                                </span>
                            )}
                        </span>
                        {m.chem !== undefined ? (
                            <span className="hidden justify-end sm:flex" title="Chemistry together, 0–100 (50 = an ordinary pairing)">
                                {m.chem?.score != null ? (
                                    <span className="num inline-flex items-center gap-1 text-[12.5px] font-semibold" style={{ color: chemColor(m.chem.score) }}>
                                        {m.chem.score}
                                        <span className="text-fg-4 text-[10.5px] font-normal">{m.chem.early ? 'early' : 'chem'}</span>
                                    </span>
                                ) : (
                                    <span className="text-fg-4 text-[11.5px]">–</span>
                                )}
                            </span>
                        ) : (
                            <span className="bg-loss/30 hidden h-1.5 overflow-hidden rounded-full sm:block">
                                <span className="block h-full rounded-full bg-[#34d399]" style={{ width: `${r}%` }} />
                            </span>
                        )}
                        <span className="num text-fg-3 text-right text-[12px]">
                            {m.wins}–{m.games - m.wins}
                        </span>
                        <span className={cn('num text-right text-[13px] font-medium', r >= 50 ? 'text-[#34d399]' : 'text-loss')}>
                            {r.toFixed(0)}%
                        </span>
                        <span className="text-right text-[12.5px]">
                            <Delta v={m.delta} />
                        </span>
                    </Link>
                );
            })}
        </div>
    );
}

/** Big highlight for best / worst partner. */
export function PairSpot({
    title,
    row,
    good
}: {
    title: string;
    row: PairRow | undefined;
    good: boolean;
}): React.ReactElement {
    return (
        <div className="bg-ink-1 flex min-w-0 flex-col gap-2 px-4 py-3">
            <span className="text-fg-3 text-[12px]">{title}</span>
            {row ? (
                <Link href={`/players/${row.who.playerId}`} className="group flex min-w-0 items-center gap-3">
                    <Avatar name={row.who.name} src={row.who.img} size={34} className="!rounded-full" />
                    <div className="min-w-0">
                        <div className="group-hover:text-signal truncate font-medium">{row.who.name}</div>
                        <div className="num text-fg-3 text-[12px]">
                            {row.wins}–{row.games - row.wins} · rating <Delta v={row.delta} />
                        </div>
                        {row.chem && (good ? row.chem.strength : row.chem.friction) && (
                            <div className={cn('truncate text-[11.5px]', good ? 'text-[#34d399]' : 'text-loss')}>{good ? row.chem.strength : row.chem.friction}</div>
                        )}
                    </div>
                    {row.chem?.score != null ? (
                        <span className="ml-auto flex shrink-0 flex-col items-end">
                            <span className="num text-[22px] leading-none font-semibold tracking-tight" style={{ color: chemColor(row.chem.score) }}>
                                {row.chem.score}
                            </span>
                            <span className="text-fg-4 text-[10.5px]">{row.chem.early ? 'chemistry · early' : 'chemistry'}</span>
                        </span>
                    ) : (
                        <span className="num ml-auto text-[22px] font-semibold tracking-tight" style={{ color: good ? GREEN : 'var(--loss)' }}>
                            {((row.wins / row.games) * 100).toFixed(0)}%
                        </span>
                    )}
                </Link>
            ) : (
                <span className="text-fg-4 text-[13px]">Not enough games yet</span>
            )}
        </div>
    );
}

// ───────────────────────── nights ─────────────────────────

export interface NightRow {
    id: string;
    start: Date;
    games: number;
    wins: number;
    seriesWon: number;
    seriesLost: number;
    sweeps: number;
    swept: number;
    rating: number | null;
}

export function NightList({ rows }: { rows: NightRow[] }): React.ReactElement {
    if (!rows.length) return <p className="text-fg-4 text-[13px]">No nights yet</p>;
    return (
        <div className="flex flex-col">
            {rows.map((n) => (
                <Link
                    key={n.id}
                    href={`/sessions/${n.id}`}
                    className="group border-line flex items-center gap-3 border-t py-2 text-[13px] first:border-t-0"
                >
                    <span className="text-fg-2 group-hover:text-fg w-[5.5rem] shrink-0 sm:w-28">
                        <LocalTime date={n.start} format="date" />
                    </span>
                    <span className="num text-fg-3 hidden w-16 shrink-0 sm:inline">
                        {n.games} {n.games === 1 ? 'game' : 'games'}
                    </span>
                    <span className="num shrink-0">
                        <span className={n.wins * 2 >= n.games ? 'text-[#34d399]' : 'text-loss'}>
                            {n.wins}–{n.games - n.wins}
                        </span>
                    </span>
                    <span className="num text-fg-4 shrink-0 text-[12px]">
                        series {n.seriesWon}–{n.seriesLost}
                    </span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                        {n.sweeps > 0 && <span className="bg-gold/12 text-gold rounded px-1.5 py-px text-[10.5px] font-semibold">Sweep</span>}
                        {n.swept > 0 && <span className="bg-loss/12 text-loss rounded px-1.5 py-px text-[10.5px] font-semibold">Swept</span>}
                        {n.rating != null && <RatingPill value={n.rating} size="sm" />}
                    </span>
                </Link>
            ))}
        </div>
    );
}

// ───────────────────────── car & camera ─────────────────────────

const humanize = (k: string) =>
    k
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .trim()
        .replace(/^./, (c) => c.toUpperCase());

/** Flattens a JSON blob into displayable [key, value] pairs (one level of nesting, arrays joined). */
export function flattenJson(v: unknown, prefix = ''): [string, string][] {
    if (v == null) return [];
    if (typeof v !== 'object') return prefix ? [[prefix, String(v)]] : [];
    if (Array.isArray(v)) {
        const prim = v.filter((x) => x != null && typeof x !== 'object');
        return prefix && prim.length ? [[prefix, prim.join(', ')]] : [];
    }
    const out: [string, string][] = [];
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (x == null || x === '') continue;
        const key = prefix ? `${prefix} · ${humanize(k)}` : humanize(k);
        if (typeof x === 'object') {
            if (prefix) continue; // keep it to two levels
            out.push(...flattenJson(x, key));
        } else out.push([key, typeof x === 'number' && !Number.isInteger(x) ? x.toFixed(2) : String(x)]);
    }
    return out;
}

/** Key/value list for loadout or camera JSON. Renders nothing when there's nothing to show. */
export function KeyValues({ data }: { data: unknown }): React.ReactElement | null {
    const pairs = flattenJson(data);
    if (!pairs.length) return null;
    return (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
            {pairs.map(([k, v]) => (
                <div key={k} className="contents">
                    <dt className="text-fg-3">{k}</dt>
                    <dd className="num text-fg-2 truncate text-right">{v}</dd>
                </div>
            ))}
        </dl>
    );
}
