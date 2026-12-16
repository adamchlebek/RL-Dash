import { Flame, Snowflake, TrendingUp } from 'lucide-react';
import type { Analysis } from '@/lib/analysis';
import { rate } from '@/lib/analysis/wins';
import { RatingPill } from '@/components/overview/RatingPill';
import { InfoTip } from '@/components/overview/InfoTip';
import { Avatar } from '@/components/ui/primitives';
import {
    Diverging,
    EvidenceBadge,
    Empty,
    fmtPct,
    PctBar,
    RatingStrip,
    signed,
    Sparkline,
    Who
} from './parts';
import { cn } from '@/lib/utils';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ───────────────────────── what wins ─────────────────────────

/** "spends more time in the air" → "spend more time in the air" (to follow "they"). */
function forThey(phrase: string): string {
    return phrase.replace(/^(\S+)/, (verb) =>
        verb === 'has'
            ? 'have'
            : /(ches|shes|sses|xes)$/.test(verb)
              ? verb.slice(0, -2)
              : verb.endsWith('ies')
                ? `${verb.slice(0, -3)}y`
                : verb.endsWith('s')
                  ? verb.slice(0, -1)
                  : verb
    );
}

export function WhatWins({ a }: { a: Analysis }): React.ReactElement {
    const { group, players, minGames, waiting } = a.wins;
    if (!group.length)
        return <Empty>Needs a few more games before wins and losses can be compared.</Empty>;
    const maxR = Math.max(0.3, ...group.map((s) => Math.abs(s.r)));
    return (
        <div className="flex flex-col gap-4">
            <div className="panel p-4">
                <div className="mb-3 flex flex-col gap-1">
                    <h3 className="text-[14px] font-semibold">Everyone</h3>
                    <p className="text-fg-3 text-[12.5px] leading-snug">
                        For each stat, every player&apos;s games are split in two: games where they
                        did it <span className="text-fg-2">more than their own usual</span>, and the
                        rest. The numbers are how often their team won in each. Green bar right =
                        doing more of it goes with winning; red bar left = goes with losing.
                    </p>
                </div>
                <ol className="grid md:grid-cols-2 md:gap-x-8">
                    {group.map((s) => {
                        const up = rate(s.above);
                        const down = rate(s.below);
                        return (
                            <li
                                key={s.featureKey}
                                className="border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-t py-2 first:border-t-0 md:[&:nth-child(2)]:border-t-0"
                            >
                                <span className="truncate text-[13px] font-medium">{s.label}</span>
                                <span
                                    className="num text-fg-3 text-right text-[12px]"
                                    title={`More than usual: won ${s.above.wins} of ${s.above.games}. Otherwise: won ${s.below.wins} of ${s.below.games}.`}
                                >
                                    more{' '}
                                    <span
                                        className={cn(
                                            'text-[13px] font-semibold',
                                            up > down ? 'text-[#34d399]' : 'text-loss'
                                        )}
                                    >
                                        {fmtPct(up)}
                                    </span>
                                    <span className="text-fg-4"> · </span>
                                    otherwise{' '}
                                    <span className="text-fg-2 text-[13px]">{fmtPct(down)}</span>
                                </span>
                                <Diverging value={s.r} max={maxR} className="self-center" />
                                <EvidenceBadge e={s.evidence} className="justify-self-end" />
                            </li>
                        );
                    })}
                </ol>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
                {players.length === 0 && waiting.length === 0 && (
                    <Empty>
                        Players need {minGames}+ games, with at least two wins and two losses, for
                        their own splits.
                    </Empty>
                )}
                {players.map((p) => (
                    <div key={p.playerId} className="panel p-4">
                        <div className="mb-2 flex items-center gap-2">
                            <Who id={p.playerId} name={p.name} img={p.img} />
                            <span className="text-fg-4 text-[12px]">{plural(p.games, 'game')}</span>
                        </div>
                        <ul className="flex flex-col">
                            {p.splits.map((s) => {
                                const up = rate(s.above);
                                const down = rate(s.below);
                                const better = up > down;
                                const gap = Math.round(Math.abs(up - down));
                                return (
                                    <li
                                        key={s.featureKey}
                                        className="border-line flex flex-col gap-2 border-t py-3 first:border-t-0"
                                    >
                                        <div className="flex items-start gap-3">
                                            <p className="text-fg-2 min-w-0 flex-1 text-[13px] leading-snug">
                                                {p.name} wins{' '}
                                                <span
                                                    className={cn(
                                                        'font-semibold',
                                                        better ? 'text-[#34d399]' : 'text-loss'
                                                    )}
                                                >
                                                    {gap} percentage points {better ? 'more' : 'less'}
                                                </span>{' '}
                                                often when they{' '}
                                                <span className="text-fg">{forThey(s.more)}</span>{' '}
                                                than usual
                                            </p>
                                            <EvidenceBadge e={s.evidence} />
                                        </div>
                                        <div className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-[12px]">
                                            <span className="text-fg-3">More than usual</span>
                                            <div className="bg-ink-3 h-2 overflow-hidden rounded-full">
                                                <div
                                                    className={cn(
                                                        'h-full rounded-full',
                                                        better ? 'bg-[#34d399]' : 'bg-loss'
                                                    )}
                                                    style={{ width: `${up}%` }}
                                                />
                                            </div>
                                            <span className="num text-fg-2 whitespace-nowrap">
                                                <span className="text-fg font-semibold">
                                                    {fmtPct(up)}
                                                </span>{' '}
                                                won · {s.above.wins} of {s.above.games}
                                            </span>
                                            <span className="text-fg-3">Other games</span>
                                            <div className="bg-ink-3 h-2 overflow-hidden rounded-full">
                                                <div
                                                    className="bg-fg-3 h-full rounded-full"
                                                    style={{ width: `${down}%` }}
                                                />
                                            </div>
                                            <span className="num text-fg-2 whitespace-nowrap">
                                                <span className="text-fg font-semibold">
                                                    {fmtPct(down)}
                                                </span>{' '}
                                                won · {s.below.wins} of {s.below.games}
                                            </span>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                ))}
                {waiting.map((p) => (
                    <div key={p.playerId} className="panel border-dashed p-4">
                        <div className="mb-2 flex items-center gap-2">
                            <Who id={p.playerId} name={p.name} img={p.img} />
                            <span className="text-fg-3 text-[12px]">
                                {plural(p.games, 'game')} · {p.wins}–{p.losses}
                            </span>
                        </div>
                        <p className="text-fg-2 text-[13px] leading-relaxed">
                            Not enough data yet. Comparing {p.name}&apos;s wins and losses needs{' '}
                            {minGames}+ games with at least two of each, so this fills in after{' '}
                            <span className="text-fg font-medium">{p.needs}</span>.
                        </p>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ───────────────────────── duos ─────────────────────────

export function Duos({ a }: { a: Analysis }): React.ReactElement {
    const { strengths, duos } = a.duos;
    if (!strengths.length) return <Empty>No games yet.</Empty>;
    const maxChem = Math.max(10, ...duos.map((d) => Math.abs(d.chemistry)));
    return (
        <div className="flex flex-col gap-4">
            <div className="panel p-4">
                <div className="mb-3 flex items-center gap-1.5">
                    <h3 className="text-[14px] font-semibold">Skill-adjusted win %</h3>
                    <InfoTip text="What the model expects each player to win with an average teammate against average opponents. It credits you for beating strong teams and doesn't punish you for weak teammates, unlike raw win %. Shrunk towards 50% until there are enough games." />
                </div>
                <ol className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
                    {strengths.map((s) => (
                        <li
                            key={s.playerId}
                            className="border-line flex flex-col gap-1.5 border-t py-2.5"
                        >
                            <div className="flex items-center gap-2">
                                <Who id={s.playerId} name={s.name} img={s.img} size={20} />
                                <span className="num ml-auto text-[14px] font-semibold">
                                    {fmtPct(s.impact)}
                                </span>
                            </div>
                            <PctBar
                                pct={s.impact}
                                tone={s.impact >= 50 ? 'bg-[#34d399]' : 'bg-loss'}
                            />
                            <span className="text-fg-4 text-[12px]">
                                Raw {fmtPct(s.winRate)} over {plural(s.games, 'game')} · 95% range{' '}
                                {fmtPct(s.lo)}–{fmtPct(s.hi)}
                            </span>
                        </li>
                    ))}
                </ol>
            </div>
            <div className="panel overflow-hidden">
                <div className="text-fg-4 hidden grid-cols-[minmax(0,1.6fr)_4rem_5.5rem_minmax(0,1fr)_6.5rem] gap-3 px-4 pt-3 pb-2 text-[12px] sm:grid">
                    <span>Duo</span>
                    <span className="text-right">Record</span>
                    <span className="text-right">Actual vs exp.</span>
                    <span className="text-center">Chemistry</span>
                    <span />
                </div>
                <ol>
                    {duos.map((d) => (
                        <li
                            key={`${d.a.playerId}${d.b.playerId}`}
                            className="border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-t px-4 py-2.5 sm:grid-cols-[minmax(0,1.6fr)_4rem_5.5rem_minmax(0,1fr)_6.5rem]"
                        >
                            <div className="flex min-w-0 items-center gap-1.5">
                                <span className="flex -space-x-1.5">
                                    <Avatar
                                        name={d.a.name}
                                        src={d.a.img}
                                        size={22}
                                        className="ring-ink-1 !rounded-full ring-2"
                                    />
                                    <Avatar
                                        name={d.b.name}
                                        src={d.b.img}
                                        size={22}
                                        className="ring-ink-1 !rounded-full ring-2"
                                    />
                                </span>
                                <span className="truncate text-[13px] font-medium">
                                    {d.a.name} <span className="text-fg-4">+</span> {d.b.name}
                                </span>
                            </div>
                            <span className="num text-fg-2 text-right text-[13px]">
                                {d.wins}–{d.games - d.wins}
                            </span>
                            <span className="num text-right text-[13px] sm:order-none">
                                {fmtPct((d.wins / d.games) * 100)}
                                <span className="text-fg-4">
                                    {' '}
                                    / {fmtPct((d.expected / d.games) * 100)}
                                </span>
                            </span>
                            <div className="flex items-center gap-2">
                                <Diverging value={d.chemistry} max={maxChem} />
                                <span
                                    className={cn(
                                        'num w-12 shrink-0 text-right text-[12px] font-semibold',
                                        d.chemistry >= 0 ? 'text-[#34d399]' : 'text-loss'
                                    )}
                                >
                                    {signed(d.chemistry, 0)}
                                </span>
                            </div>
                            <EvidenceBadge
                                e={d.evidence}
                                className="col-span-2 justify-self-start sm:col-span-1 sm:justify-self-end"
                            />
                        </li>
                    ))}
                </ol>
                {duos.length === 0 && (
                    <p className="text-fg-3 px-4 py-6 text-[13px]">No teammates yet.</p>
                )}
            </div>
        </div>
    );
}

// ───────────────────────── form ─────────────────────────

const STATUS = {
    hot: { label: 'Heating up', icon: Flame, cls: 'bg-orange/12 text-orange' },
    cold: { label: 'Cooling off', icon: Snowflake, cls: 'bg-blue/12 text-blue' },
    steady: { label: 'Steady', icon: TrendingUp, cls: 'bg-ink-3 text-fg-3' },
    new: { label: 'Too new', icon: TrendingUp, cls: 'bg-ink-3 text-fg-4' }
} as const;

export function Form({ a }: { a: Analysis }): React.ReactElement {
    const rows = a.form.rows;
    if (!rows.length) return <Empty>No games yet.</Empty>;
    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => {
                const s = STATUS[r.status];
                return (
                    <div key={r.playerId} className="panel flex flex-col gap-3 p-4">
                        <div className="flex items-center gap-2">
                            <Who id={r.playerId} name={r.name} img={r.img} />
                            <span
                                className={cn(
                                    'ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                                    s.cls
                                )}
                            >
                                <s.icon className="h-3 w-3" />
                                {s.label}
                            </span>
                        </div>
                        <Sparkline
                            values={r.ratings}
                            highlight={r.window}
                            width={280}
                            height={40}
                        />
                        <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
                            <div>
                                <div className="text-fg-4 text-[11px]">Last {r.recent.games}</div>
                                <RatingPill
                                    value={
                                        Number.isFinite(r.recent.rating) ? r.recent.rating : null
                                    }
                                    size="sm"
                                />
                                <span className="num text-fg-3 ml-1.5 text-[12px]">
                                    {r.recent.wins}–{r.recent.games - r.recent.wins}
                                </span>
                            </div>
                            {r.before && (
                                <div>
                                    <div className="text-fg-4 text-[11px]">
                                        Before that ({r.before.games})
                                    </div>
                                    <RatingPill value={r.before.rating} size="sm" />
                                    <span className="num text-fg-3 ml-1.5 text-[12px]">
                                        {r.before.wins}–{r.before.games - r.before.wins}
                                    </span>
                                </div>
                            )}
                            {r.before && (
                                <span
                                    className={cn(
                                        'num ml-auto text-[13px] font-semibold',
                                        r.delta > 0
                                            ? 'text-[#34d399]'
                                            : r.delta < 0
                                              ? 'text-loss'
                                              : 'text-fg-3'
                                    )}
                                >
                                    {signed(r.delta)}
                                </span>
                            )}
                        </div>
                        <div className="text-fg-4 flex items-center gap-2 text-[12px]">
                            <span>
                                {r.streak > 0
                                    ? `${plural(r.streak, 'win')} in a row`
                                    : `${plural(-r.streak, 'loss').replace('losss', 'losses')} in a row`}
                            </span>
                            {r.before && <EvidenceBadge e={r.evidence} className="ml-auto" />}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

// ───────────────────────── consistency ─────────────────────────

export function Consistency({ a }: { a: Analysis }): React.ReactElement {
    const rows = a.form.consistency;
    if (!rows.length)
        return <Empty>Players need three rated games before their spread means anything.</Empty>;
    return (
        <div className="panel overflow-hidden">
            <div className="text-fg-4 hidden grid-cols-[minmax(0,10rem)_minmax(0,1fr)_9rem] gap-4 px-4 pt-3 pb-1 text-[12px] sm:grid">
                <span>Player</span>
                <span className="flex justify-between">
                    {[3, 4, 5, 6, 7, 8, 9, 10].map((t) => (
                        <span key={t} className="num w-3 text-center">
                            {t}
                        </span>
                    ))}
                </span>
                <span className="text-right">Spread (SD)</span>
            </div>
            <ol>
                {rows.map((r, i) => (
                    <li
                        key={r.playerId}
                        className="border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t px-4 py-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_9rem]"
                    >
                        <div className="flex min-w-0 items-center gap-2">
                            <Who id={r.playerId} name={r.name} img={r.img} size={20} />
                        </div>
                        <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
                            <RatingStrip
                                ratings={r.ratings}
                                mean={r.mean}
                                floor={r.floor}
                                ceiling={r.ceiling}
                            />
                        </div>
                        <div className="row-start-1 text-right sm:row-start-auto">
                            <div className="num text-[14px] font-semibold">
                                ±{r.sd.toFixed(2)}
                                <span className="text-fg-4 ml-1 text-[11px] font-normal">
                                    {r.lo.toFixed(1)}–{r.hi.toFixed(1)}
                                </span>
                            </div>
                            <div className="text-fg-4 text-[11px]">
                                {i === 0 && rows.length > 1
                                    ? 'Steadiest · '
                                    : i === rows.length - 1 && rows.length > 1
                                      ? 'Boom or bust · '
                                      : ''}
                                {plural(r.games, 'game')}
                            </div>
                        </div>
                    </li>
                ))}
            </ol>
            <p className="border-line text-fg-4 border-t px-4 py-2.5 text-[12px]">
                Dots are single games, the bar is the average, the shaded band holds the middle 80%
                of games. Group spread is ±{a.form.groupSd.toFixed(2)}.
            </p>
        </div>
    );
}

// ───────────────────────── archetypes ─────────────────────────

export function Archetypes({ a }: { a: Analysis }): React.ReactElement {
    const x = a.archetypes;
    if (!x.players.length) return <Empty>No players with enough games yet.</Empty>;
    const byId = new Map(x.archetypes.map((c) => [c.id, c]));
    const who = new Map(a.players.map((p) => [p.id, p]));
    return (
        <div className="flex flex-col gap-6">
            {x.clustered ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {x.archetypes.map((c) => (
                        <div key={c.id} className="panel flex flex-col gap-3 p-4">
                            <div>
                                <h3 className="text-[16px] font-semibold tracking-tight">
                                    {c.name}
                                </h3>
                                <p className="text-fg-3 text-[13px]">{c.blurb}</p>
                            </div>
                            <ul className="flex flex-col gap-1.5">
                                {c.traits.map((t) => (
                                    <li
                                        key={t.key}
                                        className="grid grid-cols-[7.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-[12px]"
                                    >
                                        <span className="text-fg-3 truncate">{t.label}</span>
                                        <Diverging value={t.z} max={2} />
                                        <span className="num text-fg-2 text-right">
                                            {t.display}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                            <div className="border-line mt-auto flex flex-wrap gap-x-3 gap-y-1.5 border-t pt-3">
                                {c.members.map((id) => {
                                    const p = who.get(id)!;
                                    return (
                                        <Who
                                            key={id}
                                            id={id}
                                            name={p.name}
                                            img={p.img}
                                            size={20}
                                            className="text-[13px]"
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <Empty>
                    No archetypes yet: that needs at least four players with {x.minGames}+ games who
                    fall into groups of two or more. Until then, here is what stands out about each
                    player.
                </Empty>
            )}
            <div className="panel overflow-hidden">
                <h3 className="px-4 pt-3 pb-1 text-[14px] font-semibold">
                    What stands out about each player
                </h3>
                <ol>
                    {x.players.map((p) => {
                        const c = p.archetype != null ? byId.get(p.archetype) : null;
                        const next = p.nextNearest != null ? byId.get(p.nextNearest) : null;
                        return (
                            <li
                                key={p.playerId}
                                className="border-line flex flex-col gap-2 border-t px-4 py-3 md:flex-row md:items-center md:gap-4"
                            >
                                <div className="flex min-w-0 flex-col md:w-60 md:shrink-0">
                                    <Who id={p.playerId} name={p.name} img={p.img} size={20} />
                                    {c && (
                                        <span
                                            className="text-fg-3 truncate pl-7 text-[12px]"
                                            title={
                                                next && p.fit != null
                                                    ? `${Math.round((1 - p.fit) * 100)}% ${c.name}, closest alternative ${next.name}`
                                                    : undefined
                                            }
                                        >
                                            {c.name}
                                            {p.fit != null && p.fit > 0.42 && next
                                                ? ` · leans ${next.name.toLowerCase()}`
                                                : ''}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {p.traits.map((t) => (
                                        <span
                                            key={t.key}
                                            className={cn(
                                                'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px]',
                                                t.z >= 0
                                                    ? 'bg-[#34d399]/10 text-[#7ee2b8]'
                                                    : 'bg-loss/10 text-[#ff8c96]'
                                            )}
                                        >
                                            {t.z >= 0 ? 'More' : 'Less'} {t.label.toLowerCase()}
                                            <span className="num text-fg-3">{t.display}</span>
                                        </span>
                                    ))}
                                </div>
                            </li>
                        );
                    })}
                </ol>
            </div>
            {x.shifts.length > 0 && (
                <div className="panel overflow-hidden">
                    <div className="flex items-center gap-1.5 px-4 pt-3 pb-1">
                        <h3 className="text-[14px] font-semibold">Whose style is changing</h3>
                        <InfoTip text="Each player's first half of games vs their second half. The shift is the average size of the change across the style stats, in group standard deviations; each change has its own significance test." />
                    </div>
                    <ol>
                        {x.shifts.map((s) => (
                            <li
                                key={s.playerId}
                                className="border-line flex flex-col gap-2 border-t px-4 py-3 md:flex-row md:items-start md:gap-4"
                            >
                                <div className="flex items-center gap-2 md:w-60 md:shrink-0">
                                    <Who id={s.playerId} name={s.name} img={s.img} size={20} />
                                    <span className="num text-fg-4 ml-auto text-[12px] md:ml-0">
                                        shift {s.shift.toFixed(2)}
                                    </span>
                                </div>
                                <ul className="flex min-w-0 flex-1 flex-col gap-1">
                                    {s.moves.map((m) => (
                                        <li
                                            key={m.key}
                                            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]"
                                        >
                                            <span className="text-fg-2">{m.label}</span>
                                            <span className="num text-fg-3">
                                                {m.from} →{' '}
                                                <span
                                                    className={
                                                        m.z > 0 ? 'text-[#34d399]' : 'text-loss'
                                                    }
                                                >
                                                    {m.to}
                                                </span>
                                            </span>
                                            <EvidenceBadge e={m.evidence} className="ml-auto" />
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ol>
                </div>
            )}
        </div>
    );
}

// ───────────────────────── nights ─────────────────────────

export function Nights({ a }: { a: Analysis }): React.ReactElement {
    const n = a.nights;
    if (!n.buckets.length) return <Empty>No nights yet.</Empty>;
    const max = Math.max(0.3, ...n.buckets.map((b) => Math.abs(b.vsUsual)));
    return (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
            <div className="panel p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[14px] font-semibold">
                        Rating vs usual, by game of the night
                    </h3>
                    <span className="text-fg-4 text-[12px]">
                        {plural(n.nights, 'night')} · {n.avgLength.toFixed(1)} games on average
                    </span>
                </div>
                <div className="flex h-44 items-stretch gap-2">
                    {n.buckets.map((b) => {
                        const h = (Math.abs(b.vsUsual) / max) * 50;
                        return (
                            <div
                                key={b.index}
                                className="flex min-w-0 flex-1 flex-col items-center gap-1"
                            >
                                <div className="relative w-full flex-1">
                                    <div className="bg-line-2 absolute inset-x-0 top-1/2 h-px" />
                                    <div
                                        className={cn(
                                            'absolute inset-x-[18%] rounded-sm',
                                            b.vsUsual >= 0 ? 'bg-[#34d399]/80' : 'bg-loss/80'
                                        )}
                                        style={
                                            b.vsUsual >= 0
                                                ? { bottom: '50%', height: `${h}%` }
                                                : { top: '50%', height: `${h}%` }
                                        }
                                    />
                                    <span
                                        className={cn(
                                            'num absolute inset-x-0 text-center text-[11px]',
                                            b.vsUsual >= 0 ? 'text-fg-2' : 'text-fg-2'
                                        )}
                                        style={
                                            b.vsUsual >= 0
                                                ? { bottom: `calc(50% + ${h}% + 2px)` }
                                                : { top: `calc(50% + ${h}% + 2px)` }
                                        }
                                    >
                                        {signed(b.vsUsual, 2)}
                                    </span>
                                </div>
                                <span className="text-fg-3 text-[11px] whitespace-nowrap">
                                    {b.label.replace('Game ', '#')}
                                </span>
                                <span className="num text-fg-4 text-[10.5px]">{b.games}g</span>
                            </div>
                        );
                    })}
                </div>
                <p className="text-fg-3 mt-3 flex flex-wrap items-center gap-2 text-[13px]">
                    <span>
                        Overall trend:{' '}
                        <span className="num text-fg">{signed(n.trend.slope, 2)}</span> rating per
                        extra game in a night
                    </span>
                    <EvidenceBadge e={n.trend.evidence} />
                </p>
            </div>
            <div className="panel p-4">
                <h3 className="mb-2 text-[14px] font-semibold">Warm-up or fade, per player</h3>
                {n.players.length === 0 ? (
                    <p className="text-fg-3 text-[13px]">
                        Players need six games spread over at least three game numbers.
                    </p>
                ) : (
                    <ol className="flex flex-col">
                        {n.players.map((p) => (
                            <li
                                key={p.playerId}
                                className="border-line flex flex-wrap items-center gap-x-3 gap-y-1 border-t py-2.5 first:border-t-0"
                            >
                                <Who
                                    id={p.playerId}
                                    name={p.name}
                                    img={p.img}
                                    size={20}
                                    className="mr-auto"
                                />
                                <span className="num text-fg-3 text-[12px]">
                                    early {signed(p.early, 2)} · late {signed(p.late, 2)}
                                </span>
                                <span
                                    className={cn(
                                        'num w-14 text-right text-[13px] font-semibold',
                                        p.slope >= 0 ? 'text-[#34d399]' : 'text-loss'
                                    )}
                                >
                                    {signed(p.slope, 2)}
                                </span>
                                <EvidenceBadge e={p.evidence} />
                            </li>
                        ))}
                    </ol>
                )}
                {n.waiting.length > 0 && (
                    <ul className="border-line mt-2 flex flex-col gap-1.5 border-t pt-3">
                        {n.waiting.map((p) => (
                            <li key={p.playerId} className="text-fg-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
                                <Who id={p.playerId} name={p.name} img={p.img} size={18} />
                                <span>
                                    Not enough data yet ({p.games} game{p.games === 1 ? '' : 's'}). Needs {p.needs}.
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

// ───────────────────────── scoring dynamics ─────────────────────────

function RateTile({
    label,
    info,
    r,
    sub
}: {
    label: string;
    info: string;
    r: { k: number; n: number; pct: number; lo: number; hi: number };
    sub: string;
}): React.ReactElement {
    return (
        <div className="panel flex flex-col gap-2 p-4">
            <div className="flex items-center gap-1.5">
                <span className="text-fg-2 text-[13px] font-medium">{label}</span>
                <InfoTip text={info} className="ml-auto" />
            </div>
            <div className="flex items-baseline gap-2">
                <span className="num text-[28px] leading-none font-semibold tracking-tight">
                    {r.n ? fmtPct(r.pct) : '–'}
                </span>
                <span className="num text-fg-3 text-[12px]">
                    {r.k}/{r.n}
                </span>
            </div>
            <PctBar pct={r.pct} lo={r.lo} hi={r.hi} />
            <span className="text-fg-4 text-[12px]">
                {r.n ? `${sub} · likely ${fmtPct(r.lo)}–${fmtPct(r.hi)}` : 'No data yet'}
            </span>
        </div>
    );
}

export function Scoring({ a }: { a: Analysis }): React.ReactElement {
    const s = a.scoring;
    if (!s.games) return <Empty>No games yet.</Empty>;
    const maxMinute = Math.max(0.1, ...s.byMinute.map((m) => m.perGame));
    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <RateTile
                    label="First goal wins"
                    r={s.firstGoal}
                    sub="games won by whoever scored first"
                    info="Share of games won by the team that scored first. The range is a 95% Wilson interval: where the true rate probably sits given how few games there are."
                />
                <RateTile
                    label="Comebacks"
                    r={s.comeback}
                    sub={`${s.bigComeback.k} from 2+ down`}
                    info="Share of games where the winner was behind at some point."
                />
                <RateTile
                    label="Same team scores next"
                    r={s.nextGoal}
                    sub="after a goal, of the next goals"
                    info="After a goal, how often the same team scores the next one. 50% means goals don't bring more goals; well above means momentum is real here."
                />
                <RateTile
                    label="Blue side wins"
                    r={s.blueWins}
                    sub={`${plural(s.oneGoal.k, 'one-goal game')}, ${plural(s.overtime.k, 'overtime')}`}
                    info="Blue and orange should win equally often; a big gap would be a fluke or a pattern in who plays where."
                />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
                <div className="panel p-4">
                    <div className="mb-3 flex items-center gap-1.5">
                        <h3 className="text-[14px] font-semibold">How often a lead holds</h3>
                        <InfoTip text="At each minute of play, the games where one team was ahead, and how many of those that team went on to win." />
                    </div>
                    <ol className="flex flex-col gap-3">
                        {s.leads.map((l) => (
                            <li
                                key={l.minute}
                                className="grid grid-cols-[5.5rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-[13px]"
                            >
                                <span className="text-fg-3">After {l.minute}:00</span>
                                <PctBar
                                    pct={l.rate.pct}
                                    lo={l.rate.lo}
                                    hi={l.rate.hi}
                                    tone="bg-[#34d399]"
                                />
                                <span className="num text-right">
                                    {l.rate.n ? fmtPct(l.rate.pct) : '–'}{' '}
                                    <span className="text-fg-4">({l.rate.n})</span>
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>
                <div className="panel p-4">
                    <div className="mb-3 flex items-baseline justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                            <h3 className="text-[14px] font-semibold">When goals go in</h3>
                            <InfoTip text="Goals per game in each minute of play (kickoff countdowns and replays removed). Overtime is per overtime game." />
                        </div>
                        <span className="num text-fg-4 text-[12px]">
                            {s.goalsPerGame.toFixed(1)} per game
                        </span>
                    </div>
                    <div className="flex h-36 items-end gap-2">
                        {s.byMinute.map((m) => (
                            <div
                                key={m.label}
                                className="flex min-w-0 flex-1 flex-col items-center gap-1"
                            >
                                <span className="num text-fg-2 text-[11px]">
                                    {m.perGame.toFixed(2)}
                                </span>
                                <div
                                    className={cn(
                                        'w-[70%] rounded-t-sm',
                                        m.label === 'Overtime' ? 'bg-gold/70' : 'bg-signal/75'
                                    )}
                                    style={{ height: `${(m.perGame / maxMinute) * 100}px` }}
                                />
                                <span className="text-fg-3 text-[11px] whitespace-nowrap">
                                    {m.label === 'Overtime' ? 'OT' : m.label.replace(' min', '')}
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

// ───────────────────────── finishing ─────────────────────────

export function Finishing({ a }: { a: Analysis }): React.ReactElement {
    const rows = a.scoring.finishing;
    if (!rows.length) return <Empty>No expected-goals data yet.</Empty>;
    const max = Math.max(0.3, ...rows.map((r) => Math.abs(r.diff)));
    return (
        <div className="panel overflow-hidden">
            <ol>
                {rows.map((r) => (
                    <li
                        key={r.playerId}
                        className="border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t px-4 py-2.5 first:border-t-0 sm:grid-cols-[minmax(0,12rem)_7rem_minmax(0,1fr)_4rem_6.5rem]"
                    >
                        <Who id={r.playerId} name={r.name} img={r.img} size={20} />
                        <span className="num text-fg-2 text-right text-[13px] sm:text-left">
                            {r.goals} <span className="text-fg-4">vs {r.xg.toFixed(1)} xG</span>
                        </span>
                        <Diverging value={r.diff} max={max} className="col-span-2 sm:col-span-1" />
                        <span
                            className={cn(
                                'num text-[13px] font-semibold sm:text-right',
                                r.diff >= 0 ? 'text-[#34d399]' : 'text-loss'
                            )}
                        >
                            {signed(r.diff, 2)}
                        </span>
                        <EvidenceBadge e={r.evidence} className="justify-self-end" />
                    </li>
                ))}
            </ol>
            <p className="border-line text-fg-4 border-t px-4 py-2.5 text-[12px]">
                Goals minus expected goals, per game. Positive: scoring more than the chances
                deserve.
            </p>
        </div>
    );
}
