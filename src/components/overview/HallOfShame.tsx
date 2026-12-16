import Link from 'next/link';
import { Play, Skull, Swords, Target, Wind } from 'lucide-react';
import type { HallOfShame as Shame, ShameCount, ShameMoment } from '@/lib/roast';
import { Avatar } from '@/components/ui/primitives';
import { watchHref } from '@/components/viewer/links';
import { InfoTip } from './InfoTip';
import { IconChip, type Tone } from './tone';

const date = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** Each card lists the worst few moments; the per-player tally above covers everyone. */
const WORST = 5;

function Card({
    title,
    icon,
    tone,
    info,
    tally,
    unit,
    empty,
    more,
    children
}: {
    title: string;
    icon: React.ReactNode;
    tone: Tone;
    info: string;
    tally: ShameCount[];
    unit: string;
    empty: string;
    /** Link to every moment (a stat page), when there is one. */
    more?: { href: string; label: string };
    children: React.ReactNode;
}): React.ReactElement {
    const worst = tally[0];
    const top = Math.max(1, ...tally.map((t) => t.count));
    return (
        <div className="panel flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2.5">
                <IconChip icon={icon} tone={tone} />
                <span className="text-fg-2 text-[13px] font-medium">{title}</span>
                <span className="ml-auto">
                    <InfoTip text={info} />
                </span>
            </div>
            {worst ? (
                <>
                    <div className="flex items-center gap-3">
                        <Avatar name={worst.name} src={worst.img} size={34} className="!rounded-full" />
                        <div className="min-w-0">
                            <Link href={`/players/${worst.playerId}`} className="hover:text-signal block truncate font-medium">
                                {worst.name}
                            </Link>
                            <div className="text-fg-3 text-[12px]">
                                {tally.length > 1 && tally[1].count === worst.count ? 'Tied for the most' : 'The most'}
                            </div>
                        </div>
                        <span className="num ml-auto text-[24px] font-semibold tracking-tight">
                            {worst.count}
                            <span className="text-fg-3 ml-1 text-[12px] font-normal">{worst.count === 1 ? unit.replace(/s$/, '') : unit}</span>
                        </span>
                    </div>
                    {tally.length > 1 && (
                        <ul className="flex flex-col gap-1.5">
                            {tally.slice(1).map((t) => (
                                <li key={t.playerId} className="flex items-center gap-2 text-[12.5px]">
                                    <Avatar name={t.name} src={t.img} size={16} className="!rounded-full" />
                                    <span className="text-fg-2 w-24 truncate">{t.name}</span>
                                    <span className="bg-ink-3 h-1.5 flex-1 overflow-hidden rounded-full">
                                        <span className="bg-fg-3 block h-full rounded-full" style={{ width: `${(t.count / top) * 100}%` }} />
                                    </span>
                                    <span className="num text-fg-2 w-5 text-right">{t.count}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="border-line flex flex-col border-t pt-2">
                        <div className="text-fg-3 mb-1 text-[12px]">Worst ones</div>
                        {children}
                        {more && (
                            <Link href={more.href} className="text-fg-3 hover:text-fg mt-1 text-[12px]">
                                {more.label} →
                            </Link>
                        )}
                    </div>
                </>
            ) : (
                <p className="text-fg-3 text-[13px]">{empty}</p>
            )}
        </div>
    );
}

function MomentRow({ m }: { m: ShameMoment }): React.ReactElement {
    return (
        <Link
            href={watchHref(m.gameId, { t: m.time, player: m.gpId })}
            className="group hover:bg-ink-2 -mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] transition-colors"
        >
            <Play className="text-fg-3 group-hover:text-fg h-3 w-3 shrink-0 fill-current" />
            <Avatar name={m.who.name} src={m.who.img} size={18} className="!rounded-full" />
            <span className="text-fg-2 min-w-0 truncate">
                <span className="text-fg font-medium">{m.who.name}</span> <span className="text-fg-3">{m.detail}</span>
            </span>
            <span className="text-fg-3 num ml-auto shrink-0 text-[12px]">{date(m.playedAt)}</span>
        </Link>
    );
}

/** The moments everyone wants to forget: open-net misses, whiffs that cost a goal, own goals and demo revenge. */
export function HallOfShame({ data }: { data: Shame }): React.ReactElement {
    const { revenge } = data;
    const revengeTally: ShameCount[] = revenge.players
        .filter((p) => p.revenges > 0)
        .map((p) => ({ playerId: p.playerId, name: p.name, img: p.img, count: p.revenges }));
    return (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Card
                title="Open-net misses"
                icon={<Target />}
                tone="red"
                unit="missed"
                tally={data.tally.openNetMisses}
                empty="Nobody has fluffed a sitter yet."
                info="Shots that should have gone in and didn't: a very high chance of scoring as the ball left the car, or an empty net, with nobody touching it after and no goal a few seconds later. Sorted by how big the chance was."
            >
                {data.openNetMisses.slice(0, WORST).map((m, i) => (
                    <MomentRow key={i} m={m} />
                ))}
            </Card>
            <Card
                title="Whiffs that cost a goal"
                icon={<Wind />}
                tone="orange"
                unit="goals"
                tally={data.tally.costlyWhiffs}
                empty="No whiff has led straight to a goal yet."
                more={data.costlyWhiffs.length > WORST ? { href: '/stats/whiffs', label: `All ${data.costlyWhiffs.length} on the whiffs page` } : undefined}
                info="Going for the ball, missing it completely, and the other team scoring within a few seconds. The costliest whiffs first."
            >
                {data.costlyWhiffs.slice(0, WORST).map((m, i) => (
                    <MomentRow key={i} m={m} />
                ))}
            </Card>
            <Card
                title="Own goals"
                icon={<Skull />}
                tone="pink"
                unit="own goals"
                tally={data.tally.ownGoals}
                empty="No own goals yet."
                info="Goals where a defender's touch put it into their own net: the ball wasn't already going in, and no attacker touched it after. The game credits these to the other team, so this is who actually scored them."
            >
                {data.ownGoals.slice(0, WORST).map((m, i) => (
                    <MomentRow key={i} m={m} />
                ))}
            </Card>
            <Card
                title="Demo revenge"
                icon={<Swords />}
                tone="violet"
                unit="revenges"
                tally={revengeTally}
                empty="Nobody has got their demoer back yet."
                info={`Demolishing the player who just demoed you, within 20 seconds (respawning takes about 3). Two players blowing each other up at the same moment is a trade, not revenge.${revenge.trades ? ` ${revenge.trades} trade${revenge.trades === 1 ? '' : 's'} so far.` : ''}`}
            >
                {revenge.moments.slice(0, WORST).map((m, i) => (
                    <Link
                        key={i}
                        href={watchHref(m.gameId, { t: m.time, player: m.avenger.gpId })}
                        className="group hover:bg-ink-2 -mx-2 flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] transition-colors"
                    >
                        <Play className="text-fg-3 group-hover:text-fg h-3 w-3 shrink-0 fill-current" />
                        <span className="text-fg-2 min-w-0 truncate">
                            <span className="text-fg font-medium">{m.avenger.name}</span> got <span className="text-fg">{m.victim.name}</span> back
                        </span>
                        <span className="text-fg-3 num ml-auto shrink-0 text-[12px]">{m.after.toFixed(1)}s later</span>
                    </Link>
                ))}
            </Card>
        </div>
    );
}
