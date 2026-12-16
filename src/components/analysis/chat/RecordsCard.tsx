'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Play } from 'lucide-react';
import type { UiRecord } from '@/lib/analysis/ai/tools';
import { Card, Face, MoreToggle, shortDate } from './Card';
import type { ToolUi } from './types';

function Watch({ href }: { href: string }): React.ReactElement {
    return (
        <Link
            href={href}
            className="bg-signal/12 text-signal hover:bg-signal/20 inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors"
            title="Watch in 3D"
            aria-label="Watch in 3D"
        >
            <Play className="h-3 w-3 fill-current" />
            3D
        </Link>
    );
}

function Holder({ r }: { r: UiRecord }): React.ReactElement {
    const w = r.who[0];
    if (!w) return <span className="text-fg-4 text-[11.5px]">–</span>;
    return (
        <Link href={`/players/${w.id}`} className="group flex min-w-0 items-center gap-1.5">
            <Face who={w} size={16} />
            <span className="text-fg-2 group-hover:text-signal truncate text-[11.5px]">
                {r.who.length > 1 ? `${w.name} +${r.who.length - 1}` : w.name}
            </span>
        </Link>
    );
}

function Tile({ r }: { r: UiRecord }): React.ReactElement {
    return (
        <div className="border-line bg-ink-1 flex min-w-0 flex-col gap-1.5 rounded-lg border p-2.5">
            <span className="text-fg-3 line-clamp-1 text-[11px]">{r.label}</span>
            <span className="num text-[19px] leading-none font-semibold tracking-tight">{r.display}</span>
            {r.sub && <span className="text-fg-4 truncate text-[10.5px]">{r.sub}</span>}
            <div className="mt-auto pt-0.5">
                <Holder r={r} />
            </div>
            {(r.game || r.watch) && (
                <div className="border-line -mx-2.5 -mb-2.5 flex items-center justify-between gap-1.5 border-t px-2.5 py-1.5">
                    {r.game ? (
                        <Link href={`/games/${r.game.id}`} className="text-fg-4 hover:text-fg-2 num truncate text-[10.5px] transition-colors">
                            {shortDate(r.game.date)} · {r.game.score}
                        </Link>
                    ) : (
                        <span />
                    )}
                    {r.watch && <Watch href={r.watch} />}
                </div>
            )}
        </div>
    );
}

function Line({ r }: { r: UiRecord }): React.ReactElement {
    return (
        <li className="border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-t py-1.5 first:border-t-0">
            <div className="min-w-0">
                <div className="text-fg-3 truncate text-[11.5px]">{r.label}</div>
                <Holder r={r} />
            </div>
            <div className="flex items-center gap-1.5">
                {r.game ? (
                    <Link href={`/games/${r.game.id}`} className="num hover:text-signal text-[13px] font-semibold">
                        {r.display}
                    </Link>
                ) : (
                    <span className="num text-[13px] font-semibold">{r.display}</span>
                )}
                {r.watch && <Watch href={r.watch} />}
            </div>
        </li>
    );
}

export function RecordsCard({ d }: { d: ToolUi<'records'> }): React.ReactElement {
    const [all, setAll] = useState(false);
    const shown = d.shown.slice(0, 6);
    const rest = d.all.filter((r) => !d.shown.some((s) => s.id === r.id));
    return (
        <Card kind="Records" title={d.focus ? d.focus : 'All-time'} meta={d.focus ? `${d.shown.length} record${d.shown.length === 1 ? '' : 's'}` : 'highlights'}>
            <div className="grid grid-cols-2 gap-2">
                {shown.map((r) => (
                    <Tile key={r.id} r={r} />
                ))}
            </div>
            {d.shown.length > shown.length && (
                <ul className="mt-2">
                    {d.shown.slice(6).map((r) => (
                        <Line key={r.id} r={r} />
                    ))}
                </ul>
            )}
            {all && (
                <ul className="mt-2">
                    {rest.map((r) => (
                        <Line key={r.id} r={r} />
                    ))}
                </ul>
            )}
            {rest.length > 0 && <MoreToggle open={all} count={rest.length} label="Every other record ·" onClick={() => setAll(!all)} />}
        </Card>
    );
}
