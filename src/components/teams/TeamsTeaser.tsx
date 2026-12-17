import Link from 'next/link';
import { ArrowRight, Sparkles, Zap } from 'lucide-react';
import type { Lineup } from '@/lib/chemistry';
import { Avatar } from '@/components/ui/primitives';
import { IconChip } from '@/components/overview/tone';
import { ChemChip, ChemScore } from './ChemBar';

function Spot({ title, l, good }: { title: string; l: Lineup | null; good: boolean }): React.ReactElement {
    const chip = good ? l?.strength : l?.friction;
    return (
        <div className="bg-ink-1 flex min-w-0 flex-col gap-2.5 p-4">
            <div className="flex items-center gap-2.5">
                <IconChip icon={good ? <Sparkles /> : <Zap />} tone={good ? 'green' : 'red'} />
                <span className="text-fg-2 text-[13px] font-medium">{title}</span>
            </div>
            {l ? (
                <>
                    <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex shrink-0 -space-x-1.5">
                            {l.players.map((p) => (
                                <Avatar key={p.playerId} name={p.name} src={p.img} size={26} className="ring-ink-1 !rounded-full ring-2" />
                            ))}
                        </span>
                        <span className="min-w-0 truncate text-[14px] font-semibold">{l.players.map((p) => p.name).join(' + ')}</span>
                    </div>
                    <div className="flex items-center gap-3">
                        <ChemScore score={l.score} early={l.early} games={l.games} className="max-w-[14rem] flex-1" />
                        <span className="num text-fg-3 shrink-0 text-[12.5px]">
                            {l.wins}–{l.games - l.wins}
                            {l.mode !== 2 && ` · ${l.mode}v${l.mode}`}
                        </span>
                    </div>
                    {chip && <ChemChip text={chip.text} good={good} className="w-fit" />}
                </>
            ) : (
                <span className="text-fg-4 text-[13px]">Needs a pair with 5+ games together</span>
            )}
        </div>
    );
}

/** Overview: the best and worst chemistry duo, and a way into /teams. */
export function TeamsTeaser({ best, worst, pairs }: { best: Lineup | null; worst: Lineup | null; pairs: number }): React.ReactElement {
    return (
        <div className="border-line bg-line grid grid-cols-1 gap-px overflow-hidden rounded-[14px] border md:grid-cols-[1fr_1fr_auto]">
            <Spot title="Best chemistry" l={best} good />
            <Spot title="Worst chemistry" l={worst} good={false} />
            <Link href="/teams" className="bg-ink-1 hover:bg-ink-2 group flex items-center justify-between gap-3 p-4 transition-colors md:flex-col md:items-start md:justify-center">
                <span className="text-fg-3 text-[12.5px]">
                    {pairs} teammate pair{pairs === 1 ? '' : 's'}, trios, clips and a write-up
                </span>
                <span className="text-fg group-hover:text-signal inline-flex shrink-0 items-center gap-1.5 text-[14px] font-semibold whitespace-nowrap">
                    All teams <ArrowRight className="h-4 w-4" />
                </span>
            </Link>
        </div>
    );
}
