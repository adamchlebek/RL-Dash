import Link from 'next/link';
import { Flame, Gauge, Play, Wand2 } from 'lucide-react';
import type { NightGoal } from '@/lib/insights';
import { CLUTCH, GOAL_STYLES, type GoalStyle } from '@/lib/goalStyle';
import { mph } from '@/lib/format';
import { IconChip, InfoTip, type Tone } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export type ReelGoal = NightGoal & { game: number; href: string };

/** Styles that count as "style points"; the everyday ones are left out. */
const PLAIN: GoalStyle[] = ['ground', 'tap_in', 'empty_net', 'kickoff', 'aerial', 'one_timer', 'placed', 'low_drive', 'roller', 'rebound'];
const BIG_CLUTCH = ['gwg', 'ot', 'late'] as const;
const EXTRA_LABEL: Record<string, string> = { musty: 'Musty', kickoff: 'Off a kickoff', empty_net: 'Empty net' };

function Row({ g, accent }: { g: ReelGoal; accent?: React.ReactNode }): React.ReactElement {
    const clutch = g.clutch.filter((c) => c in CLUTCH && c !== 'go_ahead') as (keyof typeof CLUTCH)[];
    return (
        <Link href={g.href} className="group hover:bg-ink-2/60 flex items-center gap-3 rounded-lg px-2 py-2 transition-colors">
            <Avatar name={g.name} src={g.img} team={g.team} size={30} className="!rounded-full" />
            <span className="min-w-0 flex-1">
                <span className="group-hover:text-signal block truncate text-[13px] font-medium">{g.name}</span>
                <span className="text-fg-3 flex flex-wrap items-center gap-x-1.5 text-[12px]">
                    <span title={GOAL_STYLES[g.style].info}>{GOAL_STYLES[g.style].label}</span>
                    {g.extras.map((e) => (
                        <span key={e} className="text-fg-4">
                            · {EXTRA_LABEL[e] ?? GOAL_STYLES[e as GoalStyle]?.label ?? e}
                        </span>
                    ))}
                    {clutch.map((c) => (
                        <span key={c} className="text-orange">
                            · {CLUTCH[c]}
                        </span>
                    ))}
                    <span className="text-fg-4">· game {g.game}</span>
                </span>
            </span>
            {accent}
            <span className="bg-ink-3 text-fg-3 group-hover:bg-signal group-hover:text-ink-0 flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors">
                <Play className="h-3 w-3 translate-x-px fill-current" />
            </span>
        </Link>
    );
}

function Column({ title, info, icon, tone, children, empty }: { title: string; info: string; icon: React.ReactNode; tone: Tone; children: React.ReactNode[]; empty: string }): React.ReactElement {
    return (
        <div className="panel flex flex-col gap-2 p-3 sm:p-4">
            <div className="flex items-center gap-2.5 px-1 pb-1">
                <IconChip icon={icon} tone={tone} />
                <span className="text-fg-2 text-[13px] font-medium">{title}</span>
                <span className="num text-fg-4 text-[12px]">{children.length || ''}</span>
                <InfoTip text={info} className="ml-auto" />
            </div>
            {children.length ? <div className="flex flex-col">{children}</div> : <p className="text-fg-4 px-1 py-2 text-[13px]">{empty}</p>}
        </div>
    );
}

const speedOf = (g: ReelGoal) => (g.speed == null ? null : Math.round(mph(g.speed)));

function Speed({ g, strong }: { g: ReelGoal; strong?: boolean }): React.ReactElement | null {
    const v = speedOf(g);
    if (v == null) return null;
    return (
        <span className={cn('num shrink-0 text-right leading-tight', strong ? 'text-fg' : 'text-fg-3')}>
            <span className={cn('block font-semibold', strong ? 'text-[16px]' : 'text-[13px]')}>{v}</span>
            <span className="text-fg-4 block text-[10px]">mph</span>
        </span>
    );
}

/** The night's highlight goals, each a link into the 3D viewer. */
export function GoalReel({ goals }: { goals: ReelGoal[] }): React.ReactElement {
    const fastest = goals
        .filter((g) => g.speed != null)
        .sort((a, b) => b.speed! - a.speed!)
        .slice(0, 5);
    const clutch = goals.filter((g) => g.clutch.some((c) => (BIG_CLUTCH as readonly string[]).includes(c)));
    const style = goals.filter((g) => !PLAIN.includes(g.style) || g.extras.includes('musty'));

    return (
        <div className="grid gap-4 lg:grid-cols-3">
            <Column title="Fastest" icon={<Gauge />} tone="cyan" info="The five hardest-hit goals tonight, by ball speed as it crossed the line." empty="No goal speeds recorded.">
                {fastest.map((g, i) => (
                    <Row key={`${g.gameId}-${g.time}`} g={g} accent={<Speed g={g} strong={i === 0} />} />
                ))}
            </Column>
            <Column
                title="Clutch"
                icon={<Flame />}
                tone="orange"
                info="Every game winner (the goal that put the winners ahead for good), last-minute goal and overtime winner tonight."
                empty="No clutch goals tonight."
            >
                {clutch.map((g) => (
                    <Row key={`${g.gameId}-${g.time}`} g={g} accent={<Speed g={g} />} />
                ))}
            </Column>
            <Column
                title="Style points"
                icon={<Wand2 />}
                tone="violet"
                info="Every goal scored with something extra: flip resets, air dribbles, flicks (and mustys), double taps, shots off the wall and long-range strikes. Plain aerials and one-timers are left out."
                empty="All ground shots tonight."
            >
                {style.map((g) => (
                    <Row key={`${g.gameId}-${g.time}`} g={g} accent={<Speed g={g} />} />
                ))}
            </Column>
        </div>
    );
}
