import Link from 'next/link';
import { Play } from 'lucide-react';
import type { GoalProfile, StyleVictim } from '@/lib/insights';
import { FINISH, GOAL_STYLES, VICTIM_STYLES, type FinishDim } from '@/lib/goalStyle';
import { mph } from '@/lib/format';
import { InfoTip } from '@/components/overview/Cards';
import { STYLE_COLOR, VICTIM_LABEL, traitLabel } from '@/components/overview/GoalStyles';
import { watchHref } from '@/components/viewer/links';
import { Mini, MiniGrid } from './Parts';

/** Group share of each finish value, per dimension (0–1). */
export type GroupFinish = { [D in FinishDim]: Record<string, number> };

export function groupFinishShare(profiles: GoalProfile[]): GroupFinish {
    const out = Object.fromEntries((Object.keys(FINISH) as FinishDim[]).map((d) => [d, {}])) as GroupFinish;
    for (const d of Object.keys(FINISH) as FinishDim[]) {
        const counts: Record<string, number> = {};
        for (const p of profiles)
            for (const [v, n] of Object.entries(p.finish[d] as Record<string, number>)) counts[v] = (counts[v] ?? 0) + n;
        const total = Object.values(counts).reduce((a, b) => a + b, 0);
        for (const [v, n] of Object.entries(counts)) out[d][v] = total ? n / total : 0;
    }
    return out;
}

/** The order dimensions are shown in, and which ones get a wide row. */
const DIMS: FinishDim[] = ['height', 'side', 'power', 'range', 'strike', 'build', 'angle', 'def'];

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Dimension({ d, profile, group }: { d: FinishDim; profile: GoalProfile; group: GroupFinish }): React.ReactElement | null {
    const meta = FINISH[d];
    const counts = profile.finish[d] as Record<string, number>;
    const n = Object.values(counts).reduce((a, b) => a + b, 0);
    if (!n) return null;
    const values = Object.keys(meta.values) as string[];
    const rows = values.map((v) => ({ v, c: counts[v] ?? 0, g: group[d][v] ?? 0 })).filter((r) => r.c > 0 || r.g > 0.05);
    const top = Math.max(...rows.map((r) => Math.max(r.c / n, r.g)), 0.01);
    return (
        <div className="flex flex-col gap-1">
            <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                {meta.label}
                <InfoTip text={meta.info} />
                <span className="text-fg-4 num ml-auto">{n} tracked</span>
            </div>
            {rows.map(({ v, c, g }) => {
                const info = (meta.values as Record<string, { label: string; info: string }>)[v];
                const share = c / n;
                const hot = c >= 2 && share >= g * 1.3;
                return (
                    <div key={v} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2.5 text-[12.5px]">
                        <span className="text-fg-2 truncate" title={info.info}>
                            {info.label}
                        </span>
                        <span className="bg-ink-3 relative h-1.5 rounded-full">
                            <span
                                className="absolute inset-y-0 left-0 rounded-full"
                                style={{ width: `${(share / top) * 100}%`, background: hot ? 'var(--orange)' : 'var(--signal)' }}
                            />
                            <span
                                className="bg-fg-2 absolute -top-0.5 h-2.5 w-0.5 rounded"
                                style={{ left: `${(g / top) * 100}%` }}
                                title={`Group: ${(g * 100).toFixed(0)}%`}
                            />
                        </span>
                        <span className="num text-fg-3 text-right">
                            {c ? `${Math.round(share * 100)}%` : <span className="text-fg-4">–</span>}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

/**
 * The deeper "how they finish" breakdown: every finish dimension against the
 * group (tick), headline strike numbers and their standout habits.
 */
export function FinishBreakdown({ profile, group, gpByGame }: { profile: GoalProfile; group: GroupFinish; gpByGame: Map<string, string> }): React.ReactElement {
    const hardest = profile.list.reduce<GoalProfile['list'][number] | null>((b, g) => ((g.strikeSpeed ?? 0) > (b?.strikeSpeed ?? 0) ? g : b), null);
    const small = profile.goals < 8;
    return (
        <div className="flex flex-col gap-4">
            <MiniGrid cols="grid-cols-2 sm:grid-cols-4">
                <Mini
                    label="Avg strike"
                    value={profile.strike.avg != null ? mph(profile.strike.avg).toFixed(0) : '–'}
                    sub="mph off the touch"
                    info="Average ball speed straight off their scoring touch (not at the line, where it has slowed down)."
                />
                <Mini
                    label="Hardest strike"
                    value={profile.strike.max != null ? mph(profile.strike.max).toFixed(0) : '–'}
                    sub="mph"
                    info="Their fastest scoring strike, ball speed straight off the touch."
                />
                <Mini
                    label="First-time"
                    value={`${pct(profile.strike.firstTime, profile.strike.touchKnown)}%`}
                    sub={`${profile.strike.firstTime} of ${profile.strike.touchKnown}`}
                    info="Goals scored with their first touch of the ball, rather than after settling or carrying it."
                />
                <Mini
                    label="Flip shots"
                    value={`${pct(profile.strike.flip, profile.strike.touchKnown)}%`}
                    sub={`${profile.strike.flip} goals`}
                    info="Goals where they dodged (flipped) into the ball for the strike."
                />
            </MiniGrid>
            {profile.traits.length > 0 && (
                <p className="text-fg-2 text-[13.5px] leading-relaxed">
                    Stands out for{' '}
                    {profile.traits.map((t, i) => {
                        const l = traitLabel(t);
                        return (
                            <span key={`${t.dim}:${t.value}`}>
                                {i > 0 && (i === profile.traits.length - 1 ? ' and ' : ', ')}
                                <span className="text-orange font-medium" title={l.info}>
                                    {l.label.toLowerCase()}
                                </span>
                                <span className="num text-fg-3">
                                    {' '}
                                    ({Math.round(t.share * 100)}%, {t.vsGroup.toFixed(1)}×)
                                </span>
                            </span>
                        );
                    })}
                    .
                </p>
            )}
            {small && (
                <p className="text-fg-4 text-[12px]">
                    Only {profile.goals} goal{profile.goals === 1 ? '' : 's'} so far, so treat these splits as a rough read.
                </p>
            )}
            <div className="grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2">
                {DIMS.map((d) => (
                    <Dimension key={d} d={d} profile={profile} group={group} />
                ))}
            </div>
            {hardest?.strikeSpeed != null && (
                <Link
                    href={watchHref(hardest.gameId, { t: hardest.time, player: gpByGame.get(hardest.gameId) })}
                    className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors"
                >
                    <Play className="h-3 w-3 fill-current" />
                    Hardest strike · {mph(hardest.strikeSpeed).toFixed(0)} mph
                </Link>
            )}
        </div>
    );
}

/** Subs, bounce shots and poop shots: the ones they scored (and on whom) and the ones they conceded (and to whom). */
export function VictimBoard({
    profile,
    received,
    gpByGame
}: {
    profile: GoalProfile | undefined;
    received: StyleVictim | undefined;
    gpByGame: Map<string, string>;
}): React.ReactElement {
    const scoredGoals = (profile?.list ?? []).filter((g) => g.victims.length > 0);
    return (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
                <span className="text-fg-3 text-[12px]">Scored</span>
                {VICTIM_STYLES.map((v) => {
                    const s = profile?.victims[v];
                    return (
                        <div key={v} className="border-line flex items-center gap-2 border-t pt-1.5 text-[12.5px] first-of-type:border-t-0">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STYLE_COLOR[v] }} />
                            <span className="text-fg-2">{VICTIM_LABEL[v].did}</span>
                            <InfoTip text={GOAL_STYLES[v].info} />
                            <span className="num text-fg ml-auto font-semibold">{s?.n ?? 0}</span>
                            <span className="text-fg-4 min-w-0 truncate text-[12px]">
                                {s?.on.length ? `on ${s.on.map((o) => (o.n > 1 ? `${o.name} ×${o.n}` : o.name)).join(', ')}` : ''}
                            </span>
                        </div>
                    );
                })}
            </div>
            <div className="flex flex-col gap-2">
                <span className="text-fg-3 text-[12px]">On the receiving end</span>
                {VICTIM_STYLES.map((v) => {
                    const r = received?.by[v];
                    return (
                        <div key={v} className="border-line flex items-center gap-2 border-t pt-1.5 text-[12.5px] first-of-type:border-t-0">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STYLE_COLOR[v] }} />
                            <span className="text-fg-2">{VICTIM_LABEL[v].got}</span>
                            <span className="num text-fg ml-auto font-semibold">{r?.n ?? 0}</span>
                            <span className="text-fg-4 min-w-0 truncate text-[12px]">
                                {r?.scorers.length ? `by ${r.scorers.map((o) => (o.n > 1 ? `${o.name} ×${o.n}` : o.name)).join(', ')}` : ''}
                            </span>
                        </div>
                    );
                })}
            </div>
            {scoredGoals.length > 0 && (
                <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                    {scoredGoals.map((g) => (
                        <Link
                            key={`${g.gameId}-${g.time}`}
                            href={watchHref(g.gameId, { t: g.time, player: gpByGame.get(g.gameId) })}
                            className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium transition-colors"
                        >
                            <Play className="h-2.5 w-2.5 fill-current" />
                            {g.victims.map((v) => `${VICTIM_LABEL[v.style].did.replace(/s$/, '')} on ${v.name}`).join(' + ')}
                        </Link>
                    ))}
                </div>
            )}
        </div>
    );
}
