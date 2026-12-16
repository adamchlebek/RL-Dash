import Link from 'next/link';
import { Avatar } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';
import { WEEKDAYS, type Duo, type LeaderPlayer } from '@/lib/leaderQueries';

const pct = (w: number, g: number) => (g > 0 ? (w / g) * 100 : 0);

/** Green above 50%, red below; fades out when the sample is tiny. */
export function winTint(rate: number, games: number): string {
    const conf = Math.min(1, games / 6) * 0.75 + 0.25;
    const strength = Math.min(1, Math.abs(rate - 50) / 40) * 0.5 * conf;
    if (Math.abs(rate - 50) < 0.5) return 'rgba(255,255,255,0.04)';
    return rate > 50 ? `rgba(52,211,153,${strength.toFixed(3)})` : `rgba(255,79,94,${strength.toFixed(3)})`;
}

function Person({ p, size = 20 }: { p: LeaderPlayer; size?: number }): React.ReactElement {
    return (
        <Link href={`/players/${p.id}`} className="group flex min-w-0 items-center gap-2">
            <Avatar name={p.name} src={p.img} size={size} className="!rounded-full" />
            <span className="truncate font-medium text-fg-2 group-hover:text-fg">{p.name}</span>
        </Link>
    );
}

/* ───────────────────────── Duo chemistry ───────────────────────── */

export function DuoTable({ duos, players, minGames }: { duos: Duo[]; players: Map<string, LeaderPlayer>; minGames: number }): React.ReactElement {
    const rows = duos
        .filter((d) => d.games >= minGames && players.has(d.a) && players.has(d.b))
        .map((d) => {
            const a = players.get(d.a)!;
            const b = players.get(d.b)!;
            const together = pct(d.wins, d.games);
            const solo = (pct(a.wins, a.games) + pct(b.wins, b.games)) / 2;
            return { d, a, b, together, solo, lift: together - solo };
        })
        .sort((x, y) => y.lift - x.lift || y.d.games - x.d.games);

    if (rows.length === 0) {
        return <div className="panel px-6 py-10 text-center text-[13px] text-fg-4">No teammate pairs with at least {minGames} game{minGames === 1 ? '' : 's'} together yet.</div>;
    }

    const maxLift = Math.max(...rows.map((r) => Math.abs(r.lift)), 1);

    return (
        <div className="panel overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
                <thead>
                    <tr className="border-b border-line text-left text-[12px] text-fg-3">
                        <th className="px-4 py-2.5 font-normal">Duo</th>
                        <th className="px-3 py-2.5 text-right font-normal">Games</th>
                        <th className="px-3 py-2.5 text-right font-normal">W–L</th>
                        <th className="px-3 py-2.5 text-right font-normal">Together</th>
                        <th className="px-3 py-2.5 text-right font-normal" title="Each player's own win rate across all their games">
                            Individually
                        </th>
                        <th className="w-[30%] px-4 py-2.5 font-normal" title="Win rate together minus the average of their individual win rates">
                            Chemistry
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map(({ d, a, b, together, lift }) => (
                        <tr key={`${d.a}|${d.b}`} className="border-t border-line first:border-t-0 hover:bg-white/[0.02]">
                            <td className="px-4 py-2.5">
                                <div className="flex items-center gap-3">
                                    <Person p={a} />
                                    <span className="text-fg-4">+</span>
                                    <Person p={b} />
                                </div>
                            </td>
                            <td className="num px-3 py-2.5 text-right text-fg-2">{d.games}</td>
                            <td className="num px-3 py-2.5 text-right text-fg-2">
                                {d.wins}–{d.games - d.wins}
                            </td>
                            <td className="num px-3 py-2.5 text-right font-semibold">{together.toFixed(0)}%</td>
                            <td className="num px-3 py-2.5 text-right text-fg-3">
                                {pct(a.wins, a.games).toFixed(0)}% · {pct(b.wins, b.games).toFixed(0)}%
                            </td>
                            <td className="px-4 py-2.5">
                                <div className="flex items-center gap-3">
                                    <div className="relative h-1.5 flex-1 rounded-full bg-ink-3">
                                        <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line-2" />
                                        <span
                                            className="absolute inset-y-0 rounded-full"
                                            style={{
                                                width: `${(Math.abs(lift) / maxLift) * 50}%`,
                                                left: lift >= 0 ? '50%' : `${50 - (Math.abs(lift) / maxLift) * 50}%`,
                                                background: lift >= 0 ? '#34d399' : 'var(--loss)'
                                            }}
                                        />
                                    </div>
                                    <span className={cn('num w-12 text-right font-medium', lift > 0.5 ? 'text-[#34d399]' : lift < -0.5 ? 'text-loss' : 'text-fg-3')}>
                                        {lift > 0 ? '+' : ''}
                                        {lift.toFixed(0)}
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

/* ───────────────────────── Head to head ───────────────────────── */

export function HeadToHead({ h2h, players }: { h2h: Record<string, number>; players: LeaderPlayer[] }): React.ReactElement {
    const met = (a: string, b: string) => `${a}|${b}` in h2h;
    const P = players.filter((p) => players.some((q) => q.id !== p.id && met(p.id, q.id)));

    if (P.length < 2) {
        return <div className="panel px-6 py-10 text-center text-[13px] text-fg-4">Nobody has played against each other yet.</div>;
    }

    return (
        <div className="panel overflow-x-auto p-4">
            <table className="border-separate border-spacing-1 text-[13px]">
                <thead>
                    <tr>
                        <th className="pr-2 text-left text-[12px] font-normal text-fg-3">Row vs column</th>
                        {P.map((p) => (
                            <th key={p.id} className="w-[4.5rem] min-w-[4.5rem] pb-1 font-normal" title={p.name}>
                                <div className="flex flex-col items-center gap-1">
                                    <Avatar name={p.name} src={p.img} size={22} className="!rounded-full" />
                                    <span className="block max-w-[4.5rem] truncate text-[11px] text-fg-3">{p.name}</span>
                                </div>
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {P.map((row) => {
                        let tw = 0;
                        let tl = 0;
                        return (
                            <tr key={row.id}>
                                <th className="pr-3 text-left font-normal whitespace-nowrap">
                                    <Person p={row} />
                                </th>
                                {P.map((col) => {
                                    if (row.id === col.id) return <td key={col.id} className="h-10 rounded-md bg-ink-2/40" />;
                                    if (!met(row.id, col.id)) {
                                        return (
                                            <td key={col.id} className="h-10 rounded-md bg-ink-2 text-center text-fg-4">
                                                ·
                                            </td>
                                        );
                                    }
                                    const w = h2h[`${row.id}|${col.id}`] ?? 0;
                                    const l = h2h[`${col.id}|${row.id}`] ?? 0;
                                    tw += w;
                                    tl += l;
                                    return (
                                        <td
                                            key={col.id}
                                            className="h-10 rounded-md text-center"
                                            style={{ background: winTint(pct(w, w + l), w + l) }}
                                            title={`${row.name} vs ${col.name}: ${w} won, ${l} lost`}
                                        >
                                            <span className="num font-medium text-fg">
                                                {w}–{l}
                                            </span>
                                        </td>
                                    );
                                })}
                                <td className="num pl-3 text-right whitespace-nowrap text-fg-3">
                                    {tw}–{tl}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

/* ───────────────────────── Weekdays ───────────────────────── */

export function WeekdayHeatmap({
    weekdays,
    players,
    tz
}: {
    weekdays: Record<string, { games: number; wins: number }[]>;
    players: LeaderPlayer[];
    tz: string;
}): React.ReactElement {
    const rows = players.filter((p) => weekdays[p.id]);
    if (rows.length === 0) return <div className="panel px-6 py-10 text-center text-[13px] text-fg-4">No games yet.</div>;

    return (
        <div className="panel overflow-x-auto p-4">
            <table className="w-full min-w-[760px] border-separate border-spacing-1 text-[13px]">
                <thead>
                    <tr className="text-[12px] text-fg-3">
                        <th className="text-left font-normal">Player</th>
                        {WEEKDAYS.map((d) => (
                            <th key={d} className="w-[9%] font-normal">
                                {d}
                            </th>
                        ))}
                        <th className="pl-3 text-left font-normal">Best day</th>
                        <th className="text-left font-normal">Worst day</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((p) => {
                        const cells = weekdays[p.id];
                        const played = cells.map((c, i) => ({ i, ...c, rate: pct(c.wins, c.games) })).filter((c) => c.games > 0);
                        const byRate = [...played].sort((a, b) => b.rate - a.rate || b.games - a.games);
                        const best = byRate[0];
                        const worst = byRate.length > 1 ? byRate[byRate.length - 1] : null;
                        return (
                            <tr key={p.id}>
                                <th className="pr-3 text-left font-normal whitespace-nowrap">
                                    <Person p={p} />
                                </th>
                                {cells.map((c, i) => (
                                    <td
                                        key={i}
                                        className="h-11 rounded-md text-center"
                                        style={{ background: c.games ? winTint(pct(c.wins, c.games), c.games) : 'var(--ink-2)' }}
                                        title={c.games ? `${p.name} on ${WEEKDAYS[i]}: ${c.wins}–${c.games - c.wins}` : `${p.name} hasn't played on ${WEEKDAYS[i]}`}
                                    >
                                        {c.games ? (
                                            <div className="flex flex-col leading-tight">
                                                <span className="num font-medium text-fg">{pct(c.wins, c.games).toFixed(0)}%</span>
                                                <span className="num text-[11px] text-fg-3">
                                                    {c.wins}–{c.games - c.wins}
                                                </span>
                                            </div>
                                        ) : (
                                            <span className="text-fg-4">·</span>
                                        )}
                                    </td>
                                ))}
                                <td className="pl-3 whitespace-nowrap">
                                    {best ? (
                                        <span className="text-fg-2">
                                            {WEEKDAYS[best.i]} <span className="num text-[#34d399]">{best.rate.toFixed(0)}%</span>
                                        </span>
                                    ) : (
                                        <span className="text-fg-4">–</span>
                                    )}
                                </td>
                                <td className="whitespace-nowrap">
                                    {worst ? (
                                        <span className="text-fg-2">
                                            {WEEKDAYS[worst.i]} <span className="num text-loss">{worst.rate.toFixed(0)}%</span>
                                        </span>
                                    ) : (
                                        <span className="text-fg-4">–</span>
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="mt-2 px-1 text-[12px] text-fg-4">Days in {tz.replace(/_/g, ' ')}. Faint cells are small samples.</p>
        </div>
    );
}
