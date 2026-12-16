import Link from 'next/link';
import { InfoTip } from '@/components/overview/Cards';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import type { LeaderPlayer } from '@/lib/leaderQueries';
import { rank, type Metric, type MetricGroup } from './metrics';

export const TONE_HEX: Record<MetricGroup['tone'], string> = {
    violet: '#a99dff',
    blue: '#3b8cff',
    orange: '#ff7a2e',
    green: '#34d399',
    red: '#ff4f5e',
    yellow: '#ffcf4a',
    pink: '#f472b6',
    cyan: '#22d3ee'
};

/** One stat: every qualifying player, ranked, with a bar relative to the leader. */
export function MetricCard({
    metric,
    players,
    perGame,
    color
}: {
    metric: Metric;
    players: LeaderPlayer[];
    perGame: boolean;
    color: string;
}): React.ReactElement {
    const ranked = rank(metric, players, perGame);
    // Counts nobody has recorded (no flip resets yet) are noise; rates of 0% still mean something unless everyone is 0.
    const nonZero = ranked.filter((r) => r.v !== 0);
    const rows = nonZero.length === 0 ? [] : metric.kind === 'count' && !metric.asc && !metric.signed ? nonZero : ranked;
    const max = Math.max(...rows.map((r) => Math.abs(r.v)), 0);
    const lo = Math.min(...rows.map((r) => r.v));
    const hi = Math.max(...rows.map((r) => r.v));
    const unit = metric.kind === 'rate' ? null : perGame ? 'per game' : 'total';

    return (
        <div className="panel flex flex-col gap-3 p-4">
            <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-medium text-fg">{metric.label}</h3>
                <span className="ml-auto flex items-center gap-2">
                    {unit && <span className="text-[12px] text-fg-4">{unit}</span>}
                    {metric.hint && <InfoTip text={metric.hint} />}
                </span>
            </div>
            {rows.length === 0 ? (
                <p className="text-[13px] text-fg-4">{ranked.length ? 'Nobody yet' : 'No data yet'}</p>
            ) : (
                <ol className="flex flex-col gap-1.5">
                    {rows.map((r, i) => {
                        const w = max > 0 ? (Math.abs(r.v) / max) * 100 : 0;
                        // Lower-is-better: the best (smallest) value gets the longest bar.
                        const width = metric.asc ? (hi === lo ? 100 : 15 + (85 * (hi - r.v)) / (hi - lo)) : w;
                        return (
                            <li key={r.p.id}>
                                <Link
                                    href={`/players/${r.p.id}`}
                                    className="group grid grid-cols-[1rem_minmax(0,8rem)_1fr_auto] items-center gap-2.5 text-[13px]"
                                    title={`${r.p.name} · ${r.p.games} game${r.p.games === 1 ? '' : 's'}`}
                                >
                                    <span className={cn('num text-right text-[12px]', i === 0 ? 'font-semibold text-gold' : 'text-fg-4')}>{i + 1}</span>
                                    <span className="flex min-w-0 items-center gap-2">
                                        <Avatar name={r.p.name} src={r.p.img} size={18} className="!rounded-full" />
                                        <span className={cn('truncate group-hover:text-fg', i === 0 ? 'font-medium text-fg' : 'text-fg-2')}>{r.p.name}</span>
                                    </span>
                                    {metric.signed ? (
                                        <span className="relative h-1.5 rounded-full bg-ink-3">
                                            <span className="absolute inset-y-[-2px] left-1/2 w-px bg-line-2" />
                                            <span
                                                className="absolute inset-y-0 rounded-full"
                                                style={{
                                                    width: `${w / 2}%`,
                                                    left: r.v >= 0 ? '50%' : `${50 - w / 2}%`,
                                                    background: r.v >= 0 ? '#34d399' : 'var(--loss)'
                                                }}
                                            />
                                        </span>
                                    ) : (
                                        <span className="h-1.5 overflow-hidden rounded-full bg-ink-3">
                                            <span
                                                className="block h-full rounded-full transition-[width] duration-500"
                                                style={{ width: `${width}%`, background: color, opacity: i === 0 ? 1 : 0.55 }}
                                            />
                                        </span>
                                    )}
                                    <span className={cn('num min-w-[3.5rem] text-right', i === 0 ? 'font-semibold text-fg' : 'text-fg-2')}>{r.display}</span>
                                </Link>
                            </li>
                        );
                    })}
                </ol>
            )}
        </div>
    );
}
