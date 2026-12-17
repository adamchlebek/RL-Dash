import Link from 'next/link';
import type { SeriesCareer } from '@/lib/insights';
import { Avatar } from '@/components/ui/primitives';
import { InfoTip } from '@/components/overview/Cards';
import { cn } from '@/lib/utils';

const winPct = (c: SeriesCareer) => (c.seriesWon + c.seriesLost ? (c.seriesWon / (c.seriesWon + c.seriesLost)) * 100 : null);

const HEAD: { label: string; info?: string }[] = [
    { label: 'Nights' },
    { label: 'Series', info: 'Series won – lost. Best of 3 (first to two wins) with the same lineups; the same lineups playing on start a new series. Single games and unfinished 1-1s count for neither side.' },
    { label: 'Win %', info: 'Series won divided by series decided (splits left out).' },
    { label: 'Sweeps', info: 'Series of 2+ games won without dropping one.' },
    { label: 'Swept', info: 'Series of 2+ games lost without winning one.' }
];

/** Compact career series record per player: the "who carries the night" table. */
export function SeriesCareerTable({ careers }: { careers: SeriesCareer[] }): React.ReactElement {
    if (careers.length === 0) return <div className="panel text-fg-3 px-6 py-10 text-center text-[13px]">No series played yet.</div>;
    return (
        <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-[13px]">
                    <thead>
                        <tr className="text-fg-3">
                            <th className="bg-ink-1 sticky left-0 z-10 py-2.5 pr-2 pl-4 text-left text-[12px] font-medium">Player</th>
                            {HEAD.map((h) => (
                                <th key={h.label} className="px-2 py-2.5 text-right text-[12px] font-medium whitespace-nowrap last:pr-4">
                                    <span className="inline-flex items-center justify-end gap-0.5">
                                        {h.label}
                                        {h.info && <InfoTip text={h.info} />}
                                    </span>
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {[...careers].sort((a, b) => (winPct(b) ?? -1) - (winPct(a) ?? -1) || b.seriesPlayed - a.seriesPlayed).map((c) => {
                            const pct = winPct(c);
                            return (
                                <tr key={c.playerId} className="group border-line border-t hover:bg-white/[0.02]">
                                    <td className="bg-ink-1 group-hover:bg-ink-2 sticky left-0 z-10 py-2 pr-2 pl-4">
                                        <Link href={`/players/${c.playerId}`} className="flex items-center gap-2.5">
                                            <Avatar name={c.name} src={c.img} size={24} className="!rounded-full" />
                                            <span className="group-hover:text-signal max-w-[9rem] truncate font-medium">{c.name}</span>
                                        </Link>
                                    </td>
                                    <td className="num text-fg-3 px-2 text-right">{c.sessions}</td>
                                    <td className="num px-2 text-right font-medium whitespace-nowrap">
                                        {c.seriesWon}
                                        <span className="text-fg-4">–</span>
                                        {c.seriesLost}
                                    </td>
                                    <td className="px-2 text-right">
                                        <span className="inline-flex items-center justify-end gap-2">
                                            <span className="bg-ink-3 hidden h-1 w-12 overflow-hidden rounded-full sm:block">
                                                <span className="block h-full rounded-full bg-[#34d399]" style={{ width: `${pct ?? 0}%` }} />
                                            </span>
                                            <span className="num w-9">{pct == null ? '–' : `${pct.toFixed(0)}%`}</span>
                                        </span>
                                    </td>
                                    <td className={cn('num px-2 text-right', c.sweeps ? 'text-fg' : 'text-fg-4')}>{c.sweeps}</td>
                                    <td className={cn('num py-2 pr-4 pl-2 text-right', c.swept ? 'text-fg' : 'text-fg-4')}>{c.swept}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
