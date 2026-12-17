import Link from 'next/link';
import type { Series, Session, SessionPlayer } from '@/lib/insights';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export type Who = Pick<SessionPlayer, 'playerId' | 'name' | 'img'>;

export function playerMap(s: Session): Map<string, SessionPlayer> {
    return new Map(s.players.map((p) => [p.playerId, p]));
}

/** "Tue, Dec 15" and "7:37 – 8:11 PM" in the viewer's timezone. */
export function nightLabel(start: Date, end: Date, tz: string): { day: string; long: string; range: string } {
    const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(start);
    const sameYear = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric' }).format(start) === new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric' }).format(new Date());
    const long = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(start);
    const t = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d);
    const a = t(start);
    const b = t(end);
    const sameHalf = a.slice(-2) === b.slice(-2);
    return { day, long, range: a === b ? a : `${sameHalf ? a.slice(0, -3) : a} – ${b}` };
}

/** Overlapping avatars for one side of a series. */
export function Lineup({ ids, players, size = 22, won, names = false, align = 'left' }: { ids: string[]; players: Map<string, Who>; size?: number; won?: boolean; names?: boolean; align?: 'left' | 'right' }): React.ReactElement {
    const who = ids.map((id) => players.get(id)).filter((p): p is Who => !!p);
    return (
        <div title={who.map((p) => p.name).join(' & ')} className={cn('flex min-w-0 items-center gap-2', align === 'right' && 'flex-row-reverse', won === false && 'opacity-55')}>
            <div className={cn('flex shrink-0', align === 'right' ? 'flex-row-reverse -space-x-1.5 space-x-reverse' : '-space-x-1.5')}>
                {who.map((p) => (
                    <Avatar key={p.playerId} name={p.name} src={p.img} size={size} className="!rounded-full ring-2 ring-ink-1" />
                ))}
            </div>
            {names && (
                <span className={cn('hidden truncate text-[13px] font-medium sm:block', won ? 'text-fg' : 'text-fg-2', align === 'right' && 'text-right')}>
                    {who.map((p) => p.name).join(' & ')}
                </span>
            )}
        </div>
    );
}

export function SweepBadge({ className }: { className?: string }): React.ReactElement {
    return <span className={cn('bg-gold/12 text-gold inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold', className)}>Sweep</span>;
}

/** One series (best of 3) in one line: lineup vs lineup, the series score, sweep / unfinished / single-game tag. */
export function SeriesLine({ series, players, names = true }: { series: Series; players: Map<string, Who>; names?: boolean }): React.ReactElement {
    const aWon = series.winner === 'A';
    const bWon = series.winner === 'B';
    return (
        <div className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto_minmax(0,1fr)_3.25rem] items-center gap-2 sm:gap-3">
            <span className="num text-fg-4 text-[12px]">{series.index || '·'}</span>
            <Lineup ids={series.sideA} players={players} won={series.winner ? aWon : undefined} names={names} />
            <span className="num bg-ink-2 rounded-md px-2 py-0.5 text-center text-[14px] font-semibold whitespace-nowrap">
                <span className={aWon ? 'text-fg' : 'text-fg-3'}>{series.winsA}</span>
                <span className="text-fg-4"> – </span>
                <span className={bWon ? 'text-fg' : 'text-fg-3'}>{series.winsB}</span>
            </span>
            <Lineup ids={series.sideB} players={players} won={series.winner ? bWon : undefined} names={names} align="right" />
            <span className="flex justify-end">
                {series.sweep ? <SweepBadge /> : series.kind === 'series' ? null : <span className="text-fg-4 text-right text-[11px] leading-tight">{series.kind === 'single' ? 'Single game' : 'Unfinished'}</span>}
            </span>
        </div>
    );
}

/** Net series record → tone. */
export const netTone = (p: Pick<SessionPlayer, 'seriesWon' | 'seriesLost'>) => (p.seriesWon > p.seriesLost ? 'up' : p.seriesWon < p.seriesLost ? 'down' : 'even');

/** Every player's series record for the night, best net record first. */
export function SeriesRecords({ players, size = 'md' }: { players: SessionPlayer[]; size?: 'md' | 'lg' }): React.ReactElement {
    if (size === 'md')
        return (
            <div className="flex flex-col">
                {players.map((p) => {
                    const t = netTone(p);
                    return (
                        <Link key={p.playerId} href={`/players/${p.playerId}`} className="group hover:bg-ink-2/60 -mx-2 flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors">
                            <span className={cn('h-5 w-[3px] shrink-0 rounded-full', t === 'up' && 'bg-[#34d399]', t === 'down' && 'bg-loss', t === 'even' && 'bg-ink-4')} />
                            <Avatar name={p.name} src={p.img} size={22} className="!rounded-full" />
                            <span className="group-hover:text-signal min-w-0 truncate text-[13px] font-medium">{p.name}</span>
                            <span className="text-fg-4 hidden shrink-0 text-[12px] sm:inline">
                                {p.wins}–{p.games - p.wins} games
                            </span>
                            <span className={cn('num ml-auto shrink-0 text-[14px] font-semibold', t === 'up' && 'text-[#34d399]', t === 'down' && 'text-loss', t === 'even' && 'text-fg-2')}>
                                {p.seriesWon}–{p.seriesLost}
                            </span>
                        </Link>
                    );
                })}
            </div>
        );
    return (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))]">
            {players.map((p) => {
                const t = netTone(p);
                return (
                    <Link
                        key={p.playerId}
                        href={`/players/${p.playerId}`}
                        className={cn(
                            'group flex min-w-0 items-center gap-3 rounded-xl border p-3.5 transition-colors',
                            t === 'up' && 'border-[#34d399]/20 bg-[#34d399]/[0.05] hover:border-[#34d399]/40',
                            t === 'down' && 'border-loss/20 bg-loss/[0.05] hover:border-loss/40',
                            t === 'even' && 'border-line bg-ink-1 hover:border-line-2'
                        )}
                    >
                        <Avatar name={p.name} src={p.img} size={40} className="!rounded-full" />
                        <span className="min-w-0">
                            <span className="group-hover:text-signal block truncate text-[15px] font-medium">{p.name}</span>
                            <span className="text-fg-3 block text-[12px]">
                                {p.wins}–{p.games - p.wins} in games
                                {p.sweeps > 0 && ` · ${p.sweeps} sweep${p.sweeps === 1 ? '' : 's'}`}
                                {p.swept > 0 && ` · swept ${p.swept}×`}
                            </span>
                        </span>
                        <span className={cn('num ml-auto shrink-0 text-[24px] font-semibold tracking-tight', t === 'up' && 'text-[#34d399]', t === 'down' && 'text-loss', t === 'even' && 'text-fg-2')}>
                            {p.seriesWon}–{p.seriesLost}
                        </span>
                    </Link>
                );
            })}
        </div>
    );
}

export const SERIES_RECORD_INFO =
    "Each player's series won – lost that night. Best of 3 (first to two wins) with the same lineups; the same lineups playing on start a new series. Single games and unfinished 1-1s count for neither side.";
