import Link from 'next/link';
import { Avatar } from '@/components/ui/primitives';
import { WEEKDAYS, type LeaderPlayer } from '@/lib/leaderQueries';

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

/* ───────────────────────── Head to head ───────────────────────── */

export function HeadToHead({ h2h, players }: { h2h: Record<string, number>; players: LeaderPlayer[] }): React.ReactElement {
    const met = (a: string, b: string) => `${a}|${b}` in h2h;
    const P = players.filter((p) => players.some((q) => q.id !== p.id && met(p.id, q.id)));

    if (P.length < 2) {
        return <div className="panel px-6 py-10 text-center text-[13px] text-fg-4">Nobody has played against each other yet.</div>;
    }

    const chip = (bg: string, label: string, mark?: string) => (
        <span className="inline-flex items-center gap-1.5">
            <span className="flex h-3.5 w-5 items-center justify-center rounded text-[10px] text-fg-3" style={{ background: bg }}>
                {mark}
            </span>
            {label}
        </span>
    );
    return (
        <div className="panel overflow-x-auto p-4">
            <div className="mb-3 flex flex-col gap-2">
                <p className="text-[13px] text-fg-2">
                    Read across a row: each box is <span className="text-fg font-medium">that row&apos;s player</span>, wins–losses, against the
                    player at the top of the column.
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-fg-3">
                    {chip(winTint(80, 6), 'Row player wins more')}
                    {chip(winTint(20, 6), 'Row player loses more')}
                    {chip('var(--ink-2)', 'Never played', '·')}
                    {chip('var(--ink-2)', 'Same player', '×')}
                </div>
            </div>
            <table className="border-separate border-spacing-1 text-[13px]">
                <thead>
                    <tr>
                        <th className="pr-2 text-left text-[12px] font-normal text-fg-3">
                            Player <span className="text-fg-4">↓</span> vs <span className="text-fg-4">→</span>
                        </th>
                        {P.map((p) => (
                            <th key={p.id} className="w-[4.5rem] min-w-[4.5rem] pb-1 font-normal" title={p.name}>
                                <div className="flex flex-col items-center gap-1">
                                    <Avatar name={p.name} src={p.img} size={22} className="!rounded-full" />
                                    <span className="block max-w-[4.5rem] truncate text-[11px] text-fg-3">{p.name}</span>
                                </div>
                            </th>
                        ))}
                        <th className="pl-3 text-right align-bottom text-[11px] font-normal text-fg-3">Overall</th>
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
                                    if (row.id === col.id)
                                        return (
                                            <td
                                                key={col.id}
                                                className="h-10 rounded-md bg-[repeating-linear-gradient(135deg,var(--ink-2)_0_6px,transparent_6px_12px)] text-center text-fg-4"
                                                title={`${row.name} can't play against themselves`}
                                                aria-label="Same player"
                                            >
                                                ×
                                            </td>
                                        );
                                    if (!met(row.id, col.id)) {
                                        return (
                                            <td
                                                key={col.id}
                                                className="h-10 rounded-md bg-ink-2 text-center text-fg-4"
                                                title={`${row.name} and ${col.name} haven't played against each other`}
                                            >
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
                                            title={`${row.name} beat ${col.name} ${w} time${w === 1 ? '' : 's'}; ${col.name} beat ${row.name} ${l} time${l === 1 ? '' : 's'}`}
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
