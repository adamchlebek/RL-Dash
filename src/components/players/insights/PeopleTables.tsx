'use client';

import Link from 'next/link';
import { HeartHandshake, Skull, Swords, Trophy, Users } from 'lucide-react';
import type { PersonLink } from '@/lib/insights';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar, EmptyState, Meter } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

const MIN_GAMES = 3;

function Callout({
    icon,
    label,
    person,
    tone
}: {
    icon: React.ReactNode;
    label: string;
    person: PersonLink;
    tone: 'win' | 'loss';
}): React.ReactElement {
    return (
        <Link
            href={`/players/${person.id}`}
            className={cn(
                'flex items-center gap-3 rounded-xl px-3 py-2.5 transition-opacity hover:opacity-80',
                tone === 'win' ? 'bg-win-soft' : 'bg-loss-soft'
            )}
        >
            <span className={cn('[&>svg]:h-4 [&>svg]:w-4', tone === 'win' ? 'text-win' : 'text-loss')}>{icon}</span>
            <div className="min-w-0 flex-1">
                <p className="text-muted text-[11px] font-medium tracking-wider uppercase">{label}</p>
                <p className="text-foreground truncate text-sm font-semibold">{person.name}</p>
            </div>
            <span className="tabular text-foreground text-sm font-semibold">
                {person.winRate.toFixed(0)}%
                <span className="text-subtle text-xs font-normal"> · {person.games}g</span>
            </span>
        </Link>
    );
}

function PeopleTable({ people, rateLabel }: { people: PersonLink[]; rateLabel: string }): React.ReactElement {
    return (
        <div className="overflow-x-auto">
            <table className="w-full text-sm">
                <thead>
                    <tr className="text-subtle text-[11px] tracking-wider uppercase">
                        <th className="py-2 text-left font-medium">Player</th>
                        <th className="px-2 py-2 text-right font-medium">Games</th>
                        <th className="px-2 py-2 text-right font-medium">W–L</th>
                        <th className="w-1/3 py-2 pl-3 text-left font-medium">{rateLabel}</th>
                    </tr>
                </thead>
                <tbody className="divide-border divide-y">
                    {people.map((p) => (
                        <tr key={p.id} className="tabular">
                            <td className="py-2.5 pr-2">
                                <Link
                                    href={`/players/${p.id}`}
                                    className="text-foreground hover:text-accent flex items-center gap-2 font-medium"
                                >
                                    <Avatar name={p.name} src={p.imageUrl} size={24} />
                                    <span className="truncate">{p.name}</span>
                                </Link>
                            </td>
                            <td className="text-muted px-2 py-2.5 text-right">{p.games}</td>
                            <td className="px-2 py-2.5 text-right">
                                <span className="text-win">{p.wins}</span>
                                <span className="text-subtle">–</span>
                                <span className="text-loss">{p.games - p.wins}</span>
                            </td>
                            <td className="py-2.5 pl-3">
                                <div className="flex items-center gap-2">
                                    <Meter value={p.winRate} tone={p.winRate >= 50 ? 'win' : 'loss'} />
                                    <span className="text-foreground w-10 shrink-0 text-right text-xs font-semibold">
                                        {p.winRate.toFixed(0)}%
                                    </span>
                                </div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

export function PeopleTables({
    teammates,
    opponents
}: {
    teammates: PersonLink[];
    opponents: PersonLink[];
}): React.ReactElement {
    const mates = teammates.filter((p) => p.games >= MIN_GAMES).sort((a, b) => b.winRate - a.winRate || b.games - a.games);
    const opps = opponents.filter((p) => p.games >= MIN_GAMES).sort((a, b) => b.winRate - a.winRate || b.games - a.games);
    const bestPartner = mates[0];
    const worstPartner = mates.length > 1 ? mates[mates.length - 1] : undefined;
    const victim = opps[0];
    const nemesis = opps.length > 1 ? opps[opps.length - 1] : undefined;

    return (
        <div className="grid gap-4 lg:grid-cols-2">
            <Card>
                <CardHeader title="Teammates" description="Win rate when on the same team" icon={<Users />} />
                <div className="space-y-4 p-5">
                    {mates.length === 0 ? (
                        <EmptyState className="py-8" title="Not enough games together yet" />
                    ) : (
                        <>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {bestPartner && (
                                    <Callout icon={<HeartHandshake />} label="Best partner" person={bestPartner} tone="win" />
                                )}
                                {worstPartner && (
                                    <Callout icon={<Users />} label="Toughest pairing" person={worstPartner} tone="loss" />
                                )}
                            </div>
                            <PeopleTable people={mates} rateLabel="Win rate together" />
                        </>
                    )}
                </div>
            </Card>
            <Card>
                <CardHeader title="Rivals" description="Your win rate when facing them" icon={<Swords />} />
                <div className="space-y-4 p-5">
                    {opps.length === 0 ? (
                        <EmptyState className="py-8" title="Not enough games against anyone yet" />
                    ) : (
                        <>
                            <div className="grid gap-2 sm:grid-cols-2">
                                {victim && <Callout icon={<Trophy />} label="Favourite victim" person={victim} tone="win" />}
                                {nemesis && <Callout icon={<Skull />} label="Nemesis" person={nemesis} tone="loss" />}
                            </div>
                            <PeopleTable people={opps} rateLabel="Your win rate" />
                        </>
                    )}
                </div>
            </Card>
        </div>
    );
}
