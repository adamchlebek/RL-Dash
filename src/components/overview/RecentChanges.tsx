import Link from 'next/link';
import { ArrowDown, ArrowUp, Flag, Minus, Trophy } from 'lucide-react';
import type { RecentChanges as Changes } from '@/lib/recentChanges';
import type { StatRecord } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';
import { LocalTime } from '@/components/ui/local-time';
import { InfoTip } from './InfoTip';
import { cn } from '@/lib/utils';

const SAT_OUT_INFO =
    "Power rates everyone against each other, so a night you sat out can still move you: if the people you played with or against look better or worse after it, your old results are re-read.";

function Delta({ v, unit = '' }: { v: number; unit?: string }): React.ReactElement {
    if (v === 0) return <Minus className="text-fg-4 h-3.5 w-3.5" />;
    const up = v > 0;
    return (
        <span className={cn('num inline-flex items-center gap-0.5 text-[12.5px] font-semibold', up ? 'text-signal' : 'text-loss')}>
            {up ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
            {Math.abs(v)}
            {unit}
        </span>
    );
}

/** "What changed since the last replays": Power and rank moves, records set and milestones from the latest night. */
export function RecentChanges({ c, records }: { c: Changes; records: { label: string; record: StatRecord }[] }): React.ReactElement {
    const moves = c.moves.filter((m) => m.after);
    return (
        <section id="what-changed" className="panel scroll-mt-28 overflow-hidden">
            <div className="border-line flex flex-wrap items-baseline gap-x-2 border-b px-4 py-3">
                <h2 className="text-[15px] font-semibold tracking-tight">What changed</h2>
                <span className="text-fg-3 text-[12.5px]">
                    after <LocalTime date={c.to} format="date" placeholder="the last night" /> · {c.games} new game{c.games === 1 ? '' : 's'}
                </span>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr]">
                <div className="flex flex-col px-4 py-3">
                    <div className="text-fg-3 mb-1.5 flex items-center gap-1 text-[12px]">
                        Power ranking
                        <InfoTip text={SAT_OUT_INFO} />
                    </div>
                    {moves.map((m) => {
                        const rankMove = m.before && m.after ? m.before.rank - m.after.rank : 0;
                        const powerMove = m.before && m.after ? m.after.power - m.before.power : 0;
                        const rd = m.ratingBefore != null && m.ratingAfter != null && m.played ? Math.round((m.ratingAfter - m.ratingBefore) * 100) / 100 : null;
                        return (
                            <Link
                                key={m.who.id}
                                href={`/players/${m.who.id}`}
                                className="hover:bg-ink-2 -mx-2 grid grid-cols-[1.5rem_1fr_auto_auto] items-center gap-2 rounded-lg px-2 py-1.5 transition-colors"
                            >
                                <span className="num text-fg-3 text-[12.5px]">#{m.after!.rank}</span>
                                <span className="flex min-w-0 items-center gap-2">
                                    <Avatar name={m.who.name} src={m.who.img} size={20} className="!rounded-full" />
                                    <span className="truncate text-[13.5px] font-medium">{m.who.name}</span>
                                    <span className="text-fg-4 shrink-0 text-[11.5px]">
                                        {m.played ? `played ${m.played}` : 'sat out'}
                                        {rd != null && rd !== 0 && (
                                            <>
                                                {' · avg rating '}
                                                <span className={rd > 0 ? 'text-signal' : 'text-loss'}>
                                                    {rd > 0 ? '+' : '−'}
                                                    {Math.abs(rd).toFixed(2)}
                                                </span>
                                            </>
                                        )}
                                    </span>
                                </span>
                                <span className="num text-fg-2 text-[12.5px]">
                                    {m.before ? (
                                        <>
                                            {m.before.power} → <span className="text-fg font-semibold">{m.after!.power}</span>
                                        </>
                                    ) : (
                                        <span className="text-gold font-medium">new · {m.after!.power}</span>
                                    )}
                                </span>
                                <span className="flex w-14 items-center justify-end gap-1.5">
                                    {m.before ? (
                                        <>
                                            <Delta v={powerMove} />
                                            {rankMove !== 0 && <span className="text-fg-4 text-[11px]">{rankMove > 0 ? `▲${rankMove}` : `▼${-rankMove}`}</span>}
                                        </>
                                    ) : null}
                                </span>
                            </Link>
                        );
                    })}
                </div>
                <div className="border-line flex flex-col gap-4 border-t px-4 py-3 lg:border-t-0 lg:border-l">
                    <div>
                        <div className="text-fg-3 mb-1.5 flex items-center gap-1.5 text-[12px]">
                            <Trophy className="text-gold h-3.5 w-3.5" /> New records
                        </div>
                        {records.length ? (
                            <ul className="flex flex-col gap-1">
                                {records.map(({ label, record }) => (
                                    <li key={label} className="flex items-center gap-2 text-[13px]">
                                        <Avatar name={record.who[0]?.name ?? '?'} src={record.who[0]?.img ?? null} size={18} className="!rounded-full" />
                                        <span className="min-w-0 truncate">
                                            <span className="font-medium">{record.who.map((w) => w.name).join(' & ')}</span>
                                            <span className="text-fg-3"> · {label}</span>
                                        </span>
                                        {record.watch || record.game ? (
                                            <Link
                                                href={record.watch ?? `/games/${record.game!.gameId}`}
                                                className="num text-fg hover:text-fg-2 ml-auto shrink-0 font-semibold"
                                            >
                                                {record.display}
                                            </Link>
                                        ) : (
                                            <span className="num ml-auto shrink-0 font-semibold">{record.display}</span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-fg-4 text-[12.5px]">No records broken.</p>
                        )}
                    </div>
                    {(c.milestones.length > 0 || c.debuts.length > 0) && (
                        <div>
                            <div className="text-fg-3 mb-1.5 flex items-center gap-1.5 text-[12px]">
                                <Flag className="text-signal h-3.5 w-3.5" /> Milestones
                            </div>
                            <ul className="flex flex-col gap-1">
                                {c.debuts.map((w) => (
                                    <li key={`d-${w.id}`} className="text-[13px]">
                                        <span className="font-medium">{w.name}</span>
                                        <span className="text-fg-3"> got a Power ranking for the first time</span>
                                    </li>
                                ))}
                                {c.milestones.map((m) => (
                                    <li key={`${m.who.id}-${m.stat}`} className="text-[13px]">
                                        <span className="font-medium">{m.who.name}</span>
                                        <span className="text-fg-3">
                                            {' '}
                                            hit <span className="num text-fg font-semibold">{m.value}</span> career {m.stat}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
