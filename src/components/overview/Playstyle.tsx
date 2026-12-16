import Link from 'next/link';
import type { PlayerAgg } from '@/lib/aggregate';
import { Avatar } from '@/components/ui/primitives';

export interface Segment {
    label: string;
    color: string;
    value: (p: PlayerAgg) => number;
}

/** One stacked 100% bar per player, e.g. ground / low air / high air. */
export function StackedBars({
    players,
    segments
}: {
    players: PlayerAgg[];
    segments: Segment[];
}): React.ReactElement {
    const rows = players
        .map((p) => {
            const vals = segments.map((s) => s.value(p));
            const total = vals.reduce((a, b) => a + b, 0);
            return { p, pcts: vals.map((v) => (total > 0 ? (v / total) * 100 : 0)), total };
        })
        .filter((r) => r.total > 0)
        .sort((a, b) => b.pcts[0] - a.pcts[0]);

    return (
        <div className="panel flex flex-col gap-3.5 p-4">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
                {segments.map((s) => (
                    <span key={s.label} className="text-fg-3 flex items-center gap-1.5 text-[12px]">
                        <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                        {s.label}
                    </span>
                ))}
            </div>
            {rows.map(({ p, pcts }) => (
                <div key={p.id} className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2">
                        <Link
                            href={`/players/${p.id}`}
                            className="hover:text-signal flex min-w-0 items-center gap-2"
                        >
                            <Avatar name={p.name} src={p.img} size={18} className="!rounded-full" />
                            <span className="truncate text-[13px] font-medium">{p.name}</span>
                        </Link>
                        <span className="num text-fg-3 ml-auto text-[12px]">
                            {pcts.map((v) => `${v.toFixed(0)}%`).join(' · ')}
                        </span>
                    </div>
                    <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                        {pcts.map((v, i) => (
                            <div
                                key={i}
                                className="h-full first:rounded-l-full last:rounded-r-full"
                                style={{ width: `${v}%`, background: segments[i].color }}
                            />
                        ))}
                    </div>
                </div>
            ))}
            {rows.length === 0 && <p className="text-fg-4 text-[13px]">No data yet</p>}
        </div>
    );
}
