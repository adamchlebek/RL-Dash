import Link from 'next/link';
import { Play } from 'lucide-react';
import type { GoalProfile } from '@/lib/insights';
import { CLUTCH, GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { watchHref } from '@/components/viewer/links';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from './InfoTip';

/** One colour per goal type, ordered loosely from flashy to plain. */
export const STYLE_COLOR: Record<GoalStyle, string> = {
    flip_reset: '#f472b6',
    air_dribble: '#e879f9',
    double_tap: '#c084fc',
    flick: '#a99dff',
    aerial: '#60a5fa',
    wall: '#22d3ee',
    one_timer: '#34d399',
    long_range: '#ffcf4a',
    power: '#ff7a2e',
    kickoff: '#a3e635',
    tap_in: '#fb7185',
    empty_net: '#9ca3af',
    ground: '#52525b'
};

const ORDER = Object.keys(STYLE_COLOR) as GoalStyle[];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export const SIGNATURE_INFO =
    'The goal type this player scores far more often than the group does: at least 2 goals of it and at least 1.2× the group’s share. Ground shots don’t count as a signature.';

function Dot({ style }: { style: GoalStyle }): React.ReactElement {
    return <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STYLE_COLOR[style] }} />;
}

function ProfileCard({ p }: { p: GoalProfile }): React.ReactElement {
    const styles = ORDER.filter((s) => p.styles[s] > 0).sort((a, b) => p.styles[b] - p.styles[a]);
    const main = p.main;
    const sig = p.signature;
    const sigGoal = sig ? p.list.find((g) => g.style === sig.style) : undefined;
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

            {main && (
                <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-fg-3 text-[12px]">Mostly scores</div>
                        <div className="flex items-center gap-1.5">
                            <span className="truncate text-[20px] leading-tight font-semibold tracking-tight" style={{ color: STYLE_COLOR[main] === '#52525b' ? undefined : STYLE_COLOR[main] }}>
                                {GOAL_STYLES[main].label}
                            </span>
                            <InfoTip text={GOAL_STYLES[main].info} />
                        </div>
                    </div>
                    <span className="num text-fg-2 shrink-0 text-[20px] font-semibold tracking-tight">{pct(p.styles[main], p.goals)}%</span>
                </div>
            )}

            {/* Every goal type they've scored, most first. */}
            <ul className="flex flex-col gap-1.5">
                {styles.map((s) => (
                    <li key={s} className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-3 text-[12.5px]">
                        <span className="text-fg-2 inline-flex min-w-0 items-center gap-1.5">
                            <Dot style={s} />
                            <span className="truncate">{GOAL_STYLES[s].label}</span>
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

            <div className="border-line mt-auto flex flex-col gap-2 border-t pt-3 text-[12.5px]">
                <div className="flex min-h-6 items-center gap-2">
                    <span className="text-fg-3 shrink-0">Signature</span>
                    {sig ? (
                        <>
                            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                                <Dot style={sig.style} />
                                <span className="truncate">{GOAL_STYLES[sig.style].label}</span>
                            </span>
                            <span className="num text-fg-3 shrink-0">{sig.vsGroup.toFixed(1)}× the group</span>
                            <InfoTip text={`${GOAL_STYLES[sig.style].info} ${SIGNATURE_INFO}`} />
                            {sigGoal && (
                                <Link
                                    href={watchHref(sigGoal.gameId, { t: sigGoal.time })}
                                    className="bg-ink-3 text-fg-2 hover:bg-ink-4 hover:text-fg ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium transition-colors"
                                    aria-label={`Watch ${p.name}'s latest ${GOAL_STYLES[sig.style].label.toLowerCase()} goal`}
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

/** Every scorer: the goal type they mostly score, their signature vs the group, and the full mix. */
export function GoalStyles({ profiles }: { profiles: GoalProfile[] }): React.ReactElement {
    if (profiles.length === 0) return <div className="panel text-fg-3 px-6 py-10 text-center text-[13px]">No goals yet.</div>;
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {profiles.map((p) => (
                <ProfileCard key={p.playerId} p={p} />
            ))}
        </div>
    );
}
