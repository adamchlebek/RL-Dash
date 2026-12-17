import Link from 'next/link';
import { withSharedWho } from '@/lib/intern';
import { Play } from 'lucide-react';
import { RankBadge } from './RankBadge';
import { rankTone } from './rankTone';
import type { CareerHigh, CompareStat, Mate, SplitRow } from '@/lib/playerQueries';
import { LocalTime } from '@/components/ui/local-time';
import { watchHref } from './watch';
import type { Who } from '@/lib/aggregate';
import { IconChip, InfoTip, type Tone } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export const GREEN = '#34d399';

/** A titled card: icon chip, heading, optional info tip and aside. */
export function Card({
    title,
    icon,
    tone,
    info,
    more,
    aside,
    children,
    className
}: {
    title: string;
    icon: React.ReactNode;
    tone: Tone;
    info?: string;
    /** Longer detail behind "More" in the info tip. */
    more?: React.ReactNode;
    aside?: React.ReactNode;
    children: React.ReactNode;
    className?: string;
}): React.ReactElement {
    return (
        <div className={cn('panel flex flex-col gap-3 p-4', className)}>
            <div className="flex items-center gap-2.5">
                <IconChip icon={icon} tone={tone} />
                <span className="text-[14px] font-medium text-fg">{title}</span>
                {info && <InfoTip text={info} more={more} />}
                {aside && <div className="ml-auto text-[12px] text-fg-3">{aside}</div>}
            </div>
            {children}
        </div>
    );
}

/** Small labelled number. */
export function Mini({ label, value, sub, info, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; info?: string; tone?: string }): React.ReactElement {
    return (
        <div className="flex min-w-0 flex-col gap-0.5 bg-ink-1 px-3 py-2.5">
            <span className="flex items-center gap-1 text-[12px] text-fg-3">
                <span className="truncate">{label}</span>
                {info && <InfoTip text={info} />}
            </span>
            <span className="num text-[20px] leading-tight font-semibold tracking-tight" style={tone ? { color: tone } : undefined}>
                {value}
            </span>
            {sub && <span className="num truncate text-[11.5px] text-fg-4">{sub}</span>}
        </div>
    );
}

export function MiniGrid({ children, cols = 'grid-cols-2 sm:grid-cols-3' }: { children: React.ReactNode; cols?: string }): React.ReactElement {
    return <div className={cn('grid gap-px overflow-hidden rounded-[10px] border border-line bg-line', cols)}>{children}</div>;
}

/** Horizontal 100% bar with legend. */
export function ShareBar({ parts, unit = '%' }: { parts: { label: string; value: number; color: string }[]; unit?: string }): React.ReactElement {
    const total = parts.reduce((s, p) => s + p.value, 0);
    return (
        <div className="flex flex-col gap-2">
            <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-ink-3">
                {total > 0 &&
                    parts.map((p) => (
                        <div key={p.label} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />
                    ))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
                {parts.map((p) => (
                    <span key={p.label} className="flex items-center gap-1.5 text-[12px] text-fg-3">
                        <span className="h-2 w-2 rounded-sm" style={{ background: p.color }} />
                        {p.label}
                        <span className="num text-fg-2">{total > 0 ? `${((p.value / total) * 100).toFixed(0)}${unit}` : '–'}</span>
                    </span>
                ))}
            </div>
        </div>
    );
}

/** Win-rate pill. */
export function Rate({ wins, games }: { wins: number; games: number }): React.ReactElement {
    const r = games ? (wins / games) * 100 : 0;
    return <span className={cn('num font-medium', r >= 50 ? 'text-[#34d399]' : 'text-loss')}>{games ? `${r.toFixed(0)}%` : '–'}</span>;
}

const COMPARE_INFO: Record<string, string> = {
    shooting: 'Goals divided by shots on target.',
    mvp: 'Share of games where they were the match MVP.',
    fifty: 'Share of decided 50/50 challenges (both players hit the ball at once) they won. Neutral ones are ignored.',
    kickoff: 'Share of kickoffs where their team came away with the ball.',
    speed: 'Average driving speed while the ball was in play.',
    boost: 'Average amount of boost held (0–100) during live play.',
    bpm: 'Boost collected per minute of live play.',
    supersonic: 'Share of live play spent at supersonic speed.',
    air: 'Share of live play spent off the ground.',
    offThird: "Share of live play spent in the opponent's third of the field.",
    stolen: "Boost collected per game from pads on the opponent's half."
};

/** Career average vs everyone, with rank. */
export function CompareGrid({ stats }: { stats: CompareStat[] }): React.ReactElement {
    return (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-3 lg:grid-cols-5">
            {stats.map((s) => {
                const better = s.value >= s.avg;
                return (
                    <div key={s.key} className="flex flex-col gap-1.5 bg-ink-1 px-4 py-3">
                        <div className="flex items-center gap-1 text-[12px] text-fg-2">
                            <span className="truncate">{s.label}</span>
                            {COMPARE_INFO[s.key] && <InfoTip text={COMPARE_INFO[s.key]} />}
                            <RankBadge
                                label={s.label}
                                board={withSharedWho(s.board)}
                                info={COMPARE_INFO[s.key]}
                                asc={s.lowerBetter}
                                className={cn('num ml-auto shrink-0 text-[11px] font-medium', rankTone(s.rank, s.of))}
                            >
                                #{s.rank} of {s.of}
                            </RankBadge>
                        </div>
                        <div className="num text-[22px] leading-none font-semibold tracking-tight">{s.display}</div>
                        <div className="relative mt-1 h-1.5 rounded-full bg-ink-3">
                            <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${s.max ? (s.value / s.max) * 100 : 0}%`, background: better ? GREEN : 'var(--loss)', opacity: 0.85 }} />
                            <div className="absolute -top-0.5 h-2.5 w-0.5 rounded bg-fg-2" style={{ left: `${s.max ? (s.avg / s.max) * 100 : 0}%` }} title="Group average" />
                        </div>
                        <div className="num text-[11.5px] text-fg-3">Group avg {s.avgDisplay}</div>
                    </div>
                );
            })}
        </div>
    );
}

/** Small split table: label · GP · W–L · Win % · goals/score per game. */
export function SplitTable({ rows, empty = 'No games' }: { rows: SplitRow[]; empty?: string }): React.ReactElement {
    if (!rows.length) return <p className="text-[13px] text-fg-4">{empty}</p>;
    return (
        <table className="w-full text-[13px]">
            <thead>
                <tr className="text-[11.5px] text-fg-4">
                    <th className="pb-1.5 text-left font-medium" />
                    <th className="pb-1.5 text-right font-medium">GP</th>
                    <th className="pb-1.5 text-right font-medium">W–L</th>
                    <th className="pb-1.5 text-right font-medium">Win %</th>
                    <th className="pb-1.5 text-right font-medium">Goals/g</th>
                    <th className="pb-1.5 text-right font-medium">Score/g</th>
                </tr>
            </thead>
            <tbody>
                {rows.map((r) => (
                    <tr key={r.key} className="border-t border-line">
                        <td className="max-w-[9rem] truncate py-1.5 pr-2 text-fg-2">{r.label}</td>
                        <td className="num py-1.5 text-right text-fg-3">{r.games}</td>
                        <td className="num py-1.5 text-right text-fg-3">
                            {r.wins}–{r.games - r.wins}
                        </td>
                        <td className="py-1.5 text-right">
                            <Rate wins={r.wins} games={r.games} />
                        </td>
                        <td className="num py-1.5 text-right text-fg-2">{(r.goals / r.games).toFixed(2)}</td>
                        <td className="num py-1.5 text-right text-fg-2">{(r.score / r.games).toFixed(0)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** Teammates / opponents list with win % bar. */
export function MateList({ rows, against = false }: { rows: Mate[]; against?: boolean }): React.ReactElement {
    if (!rows.length) return <p className="text-[13px] text-fg-4">{against ? 'No opponents yet' : 'No teammates yet — only 1v1s so far'}</p>;
    return (
        <div className="flex flex-col">
            {rows.map((m) => {
                const r = (m.wins / m.games) * 100;
                return (
                    <Link key={m.who.id} href={`/players/${m.who.id}`} className="group grid grid-cols-[minmax(0,1fr)_6rem_3.5rem_3rem] items-center gap-3 border-t border-line py-2 first:border-t-0">
                        <span className="flex min-w-0 items-center gap-2">
                            <Avatar name={m.who.name} src={m.who.img} size={22} className="!rounded-full" />
                            <span className="truncate text-[13px] font-medium text-fg-2 group-hover:text-fg">{m.who.name}</span>
                        </span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-loss/30">
                            <span className="block h-full rounded-full bg-[#34d399]" style={{ width: `${r}%` }} />
                        </span>
                        <span className="num text-right text-[12px] text-fg-3">
                            {m.wins}–{m.games - m.wins}
                        </span>
                        <span className="text-right text-[13px]">
                            <Rate wins={m.wins} games={m.games} />
                        </span>
                    </Link>
                );
            })}
        </div>
    );
}

/** "Who" leaderboard with counts (pass partners, demo victims, …). */
export function WhoCounts({ rows, empty, unit }: { rows: { who: Who; count: number }[]; empty: string; unit?: string }): React.ReactElement {
    if (!rows.length) return <p className="text-[13px] text-fg-4">{empty}</p>;
    const max = rows[0].count;
    return (
        <div className="flex flex-col gap-1.5">
            {rows.slice(0, 5).map((r) => (
                <Link key={r.who.id} href={`/players/${r.who.id}`} className="group flex items-center gap-2 text-[13px]">
                    <Avatar name={r.who.name} src={r.who.img} size={20} className="!rounded-full" />
                    <span className="w-28 truncate text-fg-2 group-hover:text-fg">{r.who.name}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-3">
                        <span className="block h-full rounded-full bg-signal/70" style={{ width: `${(r.count / max) * 100}%` }} />
                    </span>
                    <span className="num w-10 text-right font-medium">
                        {r.count}
                        {unit}
                    </span>
                </Link>
            ))}
        </div>
    );
}

/** Career high: the number, the game it came from, and a link into the 3D viewer. */
export function HighCard({
    label,
    icon,
    tone,
    high,
    info,
    moments
}: {
    label: string;
    icon: React.ReactNode;
    tone: Tone;
    high: CareerHigh | null;
    info?: string;
    /** viewer moment filter, e.g. 'goal' to jump between their goals */
    moments?: string;
}): React.ReactElement {
    const game = high?.game;
    const me = high?.who[0]?.id;
    const myTeam = game ? (game.blue.some((w) => w.id === me) ? 0 : 1) : 0;
    const won = game ? (myTeam === 0 ? game.blueScore > game.orangeScore : game.orangeScore > game.blueScore) : false;
    return (
        <div className="panel flex min-h-[132px] flex-col gap-3 p-4 transition-colors hover:border-line-2">
            <div className="flex items-center gap-2.5">
                <IconChip icon={icon} tone={tone} />
                <span className="text-[13px] font-medium text-fg-2">{label}</span>
                {info && <InfoTip text={info} className="ml-auto" />}
            </div>
            {high && game ? (
                <>
                    <div className="flex items-end justify-between gap-2">
                        <span className="num text-[28px] leading-none font-semibold tracking-tight">{high.display}</span>
                        <Link
                            href={watchHref(game.gameId, { player: high.gp, moments })}
                            className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11.5px] text-fg-3 transition-colors hover:border-line-2 hover:text-fg"
                        >
                            <Play className="h-3 w-3" />
                            Watch
                        </Link>
                    </div>
                    <Link href={`/games/${game.gameId}`} className="mt-auto flex items-center gap-2 border-t border-line pt-3 text-[12px] text-fg-3 hover:text-fg-2">
                        <span className={cn('font-semibold', won ? 'text-[#34d399]' : 'text-loss')}>{won ? 'W' : 'L'}</span>
                        <span className="num font-semibold">
                            <span className="text-blue">{game.blueScore}</span>
                            <span className="text-fg-4"> – </span>
                            <span className="text-orange">{game.orangeScore}</span>
                        </span>
                        <span className="truncate">vs {(myTeam === 0 ? game.orange : game.blue).map((w) => w.name).join(', ')}</span>
                        <span className="ml-auto shrink-0">
                            <LocalTime date={game.playedAt} format="date" />
                        </span>
                    </Link>
                </>
            ) : (
                <p className="text-[13px] text-fg-4">No data yet</p>
            )}
        </div>
    );
}
