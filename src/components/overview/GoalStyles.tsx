import Link from 'next/link';
import { Play } from 'lucide-react';
import type { FinishTrait, GoalProfile } from '@/lib/insights';
import { CLUTCH, FINISH, GOAL_STYLES, VICTIM_STYLES, type GoalStyle, type VictimStyle } from '@/lib/goalStyle';
import { mph } from '@/lib/format';
import { watchHref } from '@/components/viewer/links';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';

/** One colour per goal type, ordered loosely from flashy to plain. */
export const STYLE_COLOR: Record<GoalStyle, string> = {
    flip_reset: '#f472b6',
    air_dribble: '#e879f9',
    ceiling: '#d946ef',
    double_tap: '#c084fc',
    flick: '#a99dff',
    pinch: '#818cf8',
    aerial: '#60a5fa',
    wall: '#22d3ee',
    one_timer_air: '#2dd4bf',
    one_timer_volley: '#6ee7b7',
    one_timer: '#34d399',
    submarine: '#2dd4bf',
    bounce: '#fbbf24',
    poop: '#a16207',
    rebound: '#86efac',
    long_range: '#ffcf4a',
    kickoff: '#a3e635',
    tap_in: '#fb7185',
    empty_net: '#9ca3af',
    chip: '#f9a8d4',
    top_shelf: '#ff7a2e',
    rocket: '#ef4444',
    half_volley: '#fdba74',
    volley: '#93c5fd',
    dribble: '#c4b5fd',
    roller: '#78716c',
    low_drive: '#94a3b8',
    placed: '#71717a',
    ground: '#52525b'
};

/** Short names for the three "on the receiving end" styles. */
export const VICTIM_LABEL: Record<VictimStyle, { did: string; got: string }> = {
    submarine: { did: 'Subs', got: 'Subbed' },
    bounce: { did: 'Bounce shots', got: 'Bounced over' },
    poop: { did: 'Poop shots', got: 'Poop-shotted' }
};

const ORDER = Object.keys(STYLE_COLOR) as GoalStyle[];
/** Below this share of their goals, a player's top type isn't really "mostly". */
const MAIN_SHARE = 0.25;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const sum = (o: Partial<Record<string, number>>) => Object.values(o).reduce<number>((a, b) => a + (b ?? 0), 0);

export const SIGNATURE_INFO =
    'What sets this player apart from the group: the goal type or finishing habit (height, side, power, range, build-up…) they show far more often than everyone else. Needs at least 2 goals of it and 1.2× the group’s rate for a goal type, or 1.3× and a third of their goals for a finishing habit.';

export const FINISH_INFO =
    'How their goals go in. Low / high: which third of the goal height it crossed the line. Near / far post: the side of the net nearest the shooter vs across goal. Strike: average ball speed straight off the scoring touch. First-time: scored with their first touch rather than after settling it. From range: struck from more than 3,000 uu out.';

/** Label for a finish trait, e.g. "Top third" / "Far post". */
export function traitLabel(t: Pick<FinishTrait, 'dim' | 'value'>): { label: string; info: string } {
    const dim = FINISH[t.dim];
    const v = (dim.values as Record<string, { label: string; info: string }>)[t.value];
    if (!v) return { label: t.value, info: dim.info };
    const label =
        t.dim === 'height'
            ? `${v.label} finishes`
            : t.dim === 'power'
              ? `${v.label} strikes`
              : t.dim === 'angle' && !v.label.includes('angle')
                ? `${v.label} angle`
                : v.label;
    return { label, info: `${dim.label}: ${v.info}` };
}

/** Headline finishing numbers for a profile, shared by the overview card and the player page. */
export function finishSummary(p: GoalProfile) {
    const h = p.finish.height;
    const s = p.finish.side;
    const r = p.finish.range;
    const hn = sum(h);
    const sn = sum(s);
    const rn = sum(r);
    return {
        heightN: hn,
        low: pct(h.low ?? 0, hn),
        high: pct(h.high ?? 0, hn),
        sideN: sn,
        near: pct(s.near ?? 0, sn),
        far: pct(s.far ?? 0, sn),
        strikeMph: p.strike.avg != null ? Math.round(mph(p.strike.avg)) : null,
        firstTime: pct(p.strike.firstTime, p.strike.touchKnown),
        touchN: p.strike.touchKnown,
        range: pct((r.far ?? 0) + (r.long ?? 0), rn),
        rangeN: rn
    };
}

/** The strongest standout: a goal type or a finishing habit, whichever is further above the group. */
export function bestSignature(p: GoalProfile):
    | { kind: 'style'; style: GoalStyle; label: string; info: string; vsGroup: number; tag: string }
    | { kind: 'trait'; label: string; info: string; vsGroup: number; tag: string }
    | null {
    const s = p.signature;
    const t = p.traits[0];
    if (s && (!t || s.vsGroup >= t.vsGroup))
        return { kind: 'style', style: s.style, label: GOAL_STYLES[s.style].label, info: GOAL_STYLES[s.style].info, vsGroup: s.vsGroup, tag: `style:${s.style}` };
    if (t) return { kind: 'trait', ...traitLabel(t), vsGroup: t.vsGroup, tag: `${t.dim}:${t.value}` };
    return null;
}

function Dot({ style }: { style: GoalStyle }): React.ReactElement {
    return <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STYLE_COLOR[style] }} />;
}

/** Low / mid / high as one thin stacked bar. */
function HeightBar({ p }: { p: GoalProfile }): React.ReactElement | null {
    const h = p.finish.height;
    const n = sum(h);
    if (!n) return null;
    const parts = [
        { k: 'high', c: '#ff7a2e' },
        { k: 'mid', c: '#a99dff' },
        { k: 'low', c: '#60a5fa' }
    ] as const;
    return (
        <span className="bg-ink-3 flex h-1.5 w-full overflow-hidden rounded-full" aria-hidden>
            {parts.map(({ k, c }) => (
                <span key={k} style={{ width: `${((h[k] ?? 0) / n) * 100}%`, background: c }} />
            ))}
        </span>
    );
}

function FinishLine({ p }: { p: GoalProfile }): React.ReactElement | null {
    const f = finishSummary(p);
    if (!f.heightN && f.strikeMph == null) return null;
    const small = p.goals < 5;
    return (
        <div className="flex flex-col gap-1.5">
            <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                How they finish
                <InfoTip text={FINISH_INFO} />
                {small && <span className="text-fg-4 ml-auto">small sample</span>}
            </div>
            <HeightBar p={p} />
            <div className="text-fg-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
                <span>
                    <span className="num text-[#60a5fa]">{f.low}%</span> low · <span className="num text-orange">{f.high}%</span> high
                </span>
                <span>
                    <span className="num text-fg-2">{f.near}%</span> near · <span className="num text-fg-2">{f.far}%</span> far post
                </span>
                {f.strikeMph != null && (
                    <span>
                        <span className="num text-fg-2">{f.strikeMph}</span> mph strike
                    </span>
                )}
                {f.touchN > 0 && (
                    <span>
                        <span className="num text-fg-2">{f.firstTime}%</span> first-time
                    </span>
                )}
                {f.rangeN > 0 && (
                    <span>
                        <span className="num text-fg-2">{f.range}%</span> from range
                    </span>
                )}
            </div>
        </div>
    );
}

/** Subs / bounce shots / poop shots they scored, and how often it happened to them. */
function VictimLine({ p }: { p: GoalProfile }): React.ReactElement | null {
    const did = VICTIM_STYLES.filter((v) => p.victims[v].n > 0);
    const got = VICTIM_STYLES.filter((v) => p.received[v] > 0);
    if (!did.length && !got.length) return null;
    return (
        <div className="text-fg-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
            {did.map((v) => (
                <span key={v} title={p.victims[v].on.map((o) => `${o.name} ×${o.n}`).join(', ')}>
                    <span className="num font-medium" style={{ color: STYLE_COLOR[v] === '#a16207' ? '#d6a35c' : STYLE_COLOR[v] }}>
                        {p.victims[v].n}
                    </span>{' '}
                    {(p.victims[v].n === 1 ? VICTIM_LABEL[v].did.replace(/s$/, '') : VICTIM_LABEL[v].did).toLowerCase()}
                    {p.victims[v].on[0] && <span className="text-fg-4"> on {p.victims[v].on.map((o) => o.name).join(', ')}</span>}
                </span>
            ))}
            {got.map((v) => (
                <span key={`got-${v}`} className="text-fg-4">
                    {VICTIM_LABEL[v].got} <span className="num text-fg-3">×{p.received[v]}</span>
                </span>
            ))}
            <InfoTip
                className="-my-0.5"
                text={`${GOAL_STYLES.submarine.info} ${GOAL_STYLES.bounce.info} ${GOAL_STYLES.poop.info} Coloured counts are ones they scored; grey ones happened to them as the defender.`}
            />
        </div>
    );
}

function ProfileCard({ p }: { p: GoalProfile }): React.ReactElement {
    const styles = ORDER.filter((s) => p.styles[s] > 0).sort((a, b) => p.styles[b] - p.styles[a]);
    const main = p.main;
    const sig = bestSignature(p);
    const sigGoal = sig ? p.list.find((g) => g.tags.includes(sig.tag)) : undefined;
    const clutch = (Object.keys(CLUTCH) as (keyof typeof CLUTCH)[]).filter((k) => p.clutch[k] > 0);
    const decided = p.assisted + p.solo;

    return (
        <div className="panel hover:border-line-2 flex flex-col gap-4 p-4 transition-colors">
            <Link href={`/players/${p.playerId}`} className="group flex items-center gap-3">
                <Avatar name={p.name} src={p.img} size={32} className="!rounded-full" />
                <span className="group-hover:text-signal min-w-0 truncate font-medium">{p.name}</span>
                <span className="text-fg-3 ml-auto shrink-0 text-[12px]">
                    <span className="num text-fg-2 font-semibold">{p.goals}</span> goal{p.goals === 1 ? '' : 's'}
                </span>
            </Link>

            {main &&
                (p.styles[main] / p.goals >= MAIN_SHARE ? (
                    <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                            <div className="text-fg-3 text-[12px]">Mostly scores</div>
                            <div className="flex items-center gap-1.5">
                                <span
                                    className="truncate text-[20px] leading-tight font-semibold tracking-tight"
                                    style={{ color: ['#52525b', '#71717a'].includes(STYLE_COLOR[main]) ? undefined : STYLE_COLOR[main] }}
                                >
                                    {GOAL_STYLES[main].label}
                                </span>
                                <InfoTip text={GOAL_STYLES[main].info} />
                            </div>
                        </div>
                        <span className="num text-fg-2 shrink-0 text-[20px] font-semibold tracking-tight">{pct(p.styles[main], p.goals)}%</span>
                    </div>
                ) : (
                    <div className="min-w-0">
                        <div className="text-fg-3 flex items-center gap-1 text-[12px]">
                            Spreads it around
                            <InfoTip text={`No single goal type makes up a quarter of their goals, so here are their top three.`} />
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[15px] leading-snug font-semibold tracking-tight">
                            {styles.slice(0, 3).map((st, i) => (
                                <span key={st} className="inline-flex items-baseline gap-1">
                                    {i > 0 && <span className="text-fg-4 font-normal">·</span>}
                                    <span style={{ color: ['#52525b', '#71717a'].includes(STYLE_COLOR[st]) ? undefined : STYLE_COLOR[st] }}>
                                        {GOAL_STYLES[st].label}
                                    </span>
                                    <span className="num text-fg-3 text-[13px] font-normal">{pct(p.styles[st], p.goals)}%</span>
                                </span>
                            ))}
                        </div>
                    </div>
                ))}

            {/* Every goal type they've scored, most first. */}
            <ul className="flex flex-col gap-1.5">
                {styles.map((s) => (
                    <li key={s} className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-3 text-[12.5px]">
                        <span className="text-fg-2 inline-flex min-w-0 items-center gap-1.5">
                            <Dot style={s} />
                            <InfoTip text={GOAL_STYLES[s].info} className="min-w-0">
                                <span className="block truncate">{GOAL_STYLES[s].label}</span>
                            </InfoTip>
                        </span>
                        <span className="bg-ink-3 h-1.5 overflow-hidden rounded-full">
                            <span
                                className="block h-full rounded-full"
                                style={{ width: `${pct(p.styles[s], p.goals)}%`, background: STYLE_COLOR[s] }}
                            />
                        </span>
                        <span className="num text-fg-3 w-14 text-right">
                            <span className="text-fg-2 font-medium">{p.styles[s]}</span> · {pct(p.styles[s], p.goals)}%
                        </span>
                    </li>
                ))}
            </ul>

            <FinishLine p={p} />
            <VictimLine p={p} />

            <div className="border-line mt-auto flex flex-col gap-2 border-t pt-3 text-[12.5px]">
                <div className="flex min-h-6 items-center gap-2">
                    <span className="text-fg-3 shrink-0">Signature</span>
                    {sig ? (
                        <>
                            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                                {sig.kind === 'style' ? <Dot style={sig.style} /> : <span className="bg-orange h-2 w-2 shrink-0 rounded-full" />}
                                <span className="truncate">{sig.label}</span>
                            </span>
                            <span className="num text-fg-3 shrink-0">{sig.vsGroup.toFixed(1)}× the group</span>
                            <InfoTip text={`${sig.info} ${SIGNATURE_INFO}`} />
                            {sigGoal && (
                                <Link
                                    href={watchHref(sigGoal.gameId, { t: sigGoal.time })}
                                    className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium transition-colors"
                                    aria-label={`Watch ${p.name}'s latest ${sig.label.toLowerCase()} goal`}
                                >
                                    <Play className="h-2.5 w-2.5 fill-current" />
                                    Watch
                                </Link>
                            )}
                        </>
                    ) : (
                        <span className="text-fg-4">Nothing stands out yet</span>
                    )}
                </div>
                <div className="text-fg-3 flex flex-wrap gap-x-3 gap-y-1">
                    {decided > 0 && (
                        <span>
                            <span className="num text-fg-2">{pct(p.assisted, decided)}%</span> assisted
                        </span>
                    )}
                    <span>
                        <span className="num text-fg-2">{p.buildup.counter_attack}</span> on the counter
                    </span>
                    <span>
                        <span className="num text-fg-2">{p.buildup.sustained_pressure}</span> from pressure
                    </span>
                    {clutch.map((k) => (
                        <span key={k}>
                            <span className="num text-fg-2">{p.clutch[k]}</span> {CLUTCH[k].toLowerCase()}
                            {p.clutch[k] === 1 || k === 'late' ? '' : 's'}
                        </span>
                    ))}
                    <InfoTip text={BUILDUP_INFO} className="-my-0.5" />
                </div>
            </div>
        </div>
    );
}

const BUILDUP_INFO =
    'Assisted: a teammate got the assist. On the counter: scored on a quick break after winning the ball back. From pressure: scored after a long spell camped in the attacking half. Game winners put the winning team ahead for good; equalizers tied it; go-aheads broke a tie; last minute means the final minute of regulation with the game within a goal.';

/** Every scorer: the goal type they mostly score, how they finish, their signature vs the group, and the full mix. */
export function GoalStyles({ profiles }: { profiles: GoalProfile[] }): React.ReactElement {
    if (profiles.length === 0) return <div className="panel text-fg-4 px-6 py-10 text-center text-[13px]">No goals yet.</div>;
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {profiles.map((p) => (
                <ProfileCard key={p.playerId} p={p} />
            ))}
        </div>
    );
}
