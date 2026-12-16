import Link from 'next/link';
import { GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { STYLE_COLOR } from '@/components/overview/GoalStyles';
import { Card, Face } from './Card';
import type { ToolUi } from './types';

type Profile = ToolUi<'goalProfiles'>['profiles'][number];

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const label = (s: GoalStyle) => GOAL_STYLES[s]?.label ?? s;

/** One player: every goal type as its own bar. */
function Single({ p }: { p: Profile }): React.ReactElement {
    const decided = p.assisted + p.solo;
    return (
        <>
            <div className="flex items-center gap-2.5">
                <Face who={p} size={30} />
                <div className="min-w-0 flex-1">
                    <Link href={`/players/${p.id}`} className="hover:text-signal block truncate text-[14px] font-semibold">
                        {p.name}
                    </Link>
                    {p.main && (
                        <div className="text-fg-3 text-[11.5px]">
                            Mostly <span style={{ color: STYLE_COLOR[p.main] === '#52525b' ? undefined : STYLE_COLOR[p.main] }}>{label(p.main).toLowerCase()}</span>
                            {p.signature && p.signature !== p.main && <> · signature {label(p.signature).toLowerCase()}</>}
                        </div>
                    )}
                </div>
                <span className="text-fg-3 shrink-0 text-[11.5px]">
                    <span className="num text-fg text-[16px] font-semibold">{p.goals}</span> goals
                </span>
            </div>
            <ul className="mt-3 flex flex-col gap-1.5">
                {p.styles.map(([s, n]) => (
                    <li key={s} className="grid grid-cols-[6.5rem_1fr_2.25rem] items-center gap-2.5 text-[11.5px]">
                        <span className="text-fg-2 flex min-w-0 items-center gap-1.5">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: STYLE_COLOR[s] }} />
                            <span className="truncate">{label(s)}</span>
                        </span>
                        <span className="bg-ink-3 h-1.5 overflow-hidden rounded-full">
                            <span className="block h-full rounded-full" style={{ width: `${pct(n, p.goals)}%`, background: STYLE_COLOR[s] }} />
                        </span>
                        <span className="num text-fg-3 text-right">{n}</span>
                    </li>
                ))}
            </ul>
            <div className="border-line text-fg-3 mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t pt-2 text-[11.5px]">
                {decided > 0 && (
                    <span>
                        <span className="num text-fg-2 font-medium">{pct(p.assisted, decided)}%</span> assisted
                    </span>
                )}
                {p.gameWinners > 0 && (
                    <span>
                        <span className="num text-fg-2 font-medium">{p.gameWinners}</span> game-winner{p.gameWinners === 1 ? '' : 's'}
                    </span>
                )}
                {p.fastestMph && (
                    <span>
                        <span className="num text-fg-2 font-medium">{p.fastestMph} mph</span> fastest
                    </span>
                )}
            </div>
        </>
    );
}

/** Everyone: a 100% stacked bar per player, legend underneath. */
function Group({ list }: { list: Profile[] }): React.ReactElement {
    const totals = new Map<GoalStyle, number>();
    for (const p of list) for (const [s, n] of p.styles) totals.set(s, (totals.get(s) ?? 0) + n);
    const legend = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    return (
        <>
            <ul className="flex flex-col gap-2">
                {list.map((p) => (
                    <li key={p.id} className="grid grid-cols-[minmax(0,6.5rem)_1fr_1.75rem] items-center gap-2.5">
                        <Link href={`/players/${p.id}`} className="group flex min-w-0 items-center gap-1.5">
                            <Face who={p} size={18} />
                            <span className="text-fg-2 group-hover:text-signal truncate text-[12px]">{p.name}</span>
                        </Link>
                        <span className="flex h-2 gap-px overflow-hidden rounded-full" title={p.styles.map(([s, n]) => `${label(s)} ${n}`).join(' · ')}>
                            {p.styles.map(([s, n]) => (
                                <span key={s} style={{ flexGrow: n, background: STYLE_COLOR[s] }} />
                            ))}
                        </span>
                        <span className="num text-fg-3 text-right text-[11.5px]">{p.goals}</span>
                    </li>
                ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
                {legend.map(([s]) => (
                    <span key={s} className="text-fg-3 inline-flex items-center gap-1 text-[10.5px]">
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: STYLE_COLOR[s] }} />
                        {label(s)}
                    </span>
                ))}
            </div>
        </>
    );
}

export function GoalsCard({ d }: { d: ToolUi<'goalProfiles'> }): React.ReactElement | null {
    if (!d.profiles.length) return null;
    const one = d.single ? d.profiles[0] : null;
    return (
        <Card kind="Goals" title={one ? undefined : 'How everyone scores'} meta={one ? 'by type' : undefined} href={one ? `/players/${one.id}` : null} hrefLabel="Profile">
            {one ? <Single p={one} /> : <Group list={d.profiles} />}
        </Card>
    );
}
