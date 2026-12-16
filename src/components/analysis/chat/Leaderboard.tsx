'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { UiBoard } from '@/lib/analysis/ai/tools';
import { cn } from '@/lib/utils';
import { Card, Face, MoreToggle } from './Card';

const TOP = 5;

function statHref(b: UiBoard, focusId: string | null): string | null {
    if (!b.slug) return null;
    return focusId ? `/stats/${b.slug}?player=${focusId}#p-${focusId}` : `/stats/${b.slug}`;
}

/** Bar length: share of the leader (or, lowest-first, how close to the best). */
function share(b: UiBoard, v: number): number {
    const vals = b.rows.map((r) => r.value);
    if (!vals.length) return 0;
    if (b.asc) {
        const best = Math.min(...vals);
        const worst = Math.max(...vals);
        if (worst === best) return 1;
        return 0.12 + 0.88 * ((worst - v) / (worst - best));
    }
    const top = Math.max(...vals.map(Math.abs)) || 1;
    return Math.max(0.02, Math.abs(v) / top);
}

function Row({ b, r, focus }: { b: UiBoard; r: UiBoard['rows'][number]; focus: boolean }): React.ReactElement {
    const lead = r.rank === 1;
    return (
        <li
            className={cn(
                'relative grid grid-cols-[1.75rem_minmax(0,1fr)_3.5rem_3.25rem] items-center gap-2 rounded-md py-[5px] pr-1.5 pl-1',
                focus && 'bg-signal/10 ring-signal/25 ring-1 ring-inset'
            )}
        >
            <span className={cn('num text-center font-mono text-[11px]', lead ? 'text-gold' : 'text-fg-4')}>{r.tied ? `T${r.rank}` : r.rank}</span>
            <Link href={`/players/${r.id}`} className="group flex min-w-0 items-center gap-2">
                <Face who={r} size={20} />
                <span className={cn('truncate text-[13px] group-hover:text-signal', lead || focus ? 'text-fg font-medium' : 'text-fg-2')}>{r.name}</span>
                <span className="text-fg-4 num hidden shrink-0 text-[10.5px] min-[380px]:inline">{r.games}g</span>
            </Link>
            <span className="bg-ink-3 h-1 overflow-hidden rounded-full">
                <span className={cn('block h-full rounded-full', lead ? 'bg-gold' : focus ? 'bg-signal' : 'bg-fg-4')} style={{ width: `${share(b, r.value) * 100}%` }} />
            </span>
            <span className="text-right leading-none">
                <span className={cn('num block text-[13px] font-semibold', lead ? 'text-fg' : 'text-fg-2')}>{r.display}</span>
                {r.total && <span className="num text-fg-4 block pt-0.5 text-[10px]">{r.total} total</span>}
            </span>
        </li>
    );
}

function Board({ b, focusId }: { b: UiBoard; focusId: string | null }): React.ReactElement {
    const [all, setAll] = useState(false);
    const top = all ? b.rows : b.rows.slice(0, TOP);
    const focusRow = !all && focusId ? b.rows.findIndex((r) => r.id === focusId) : -1;
    const extra = focusRow >= TOP ? b.rows[focusRow] : null;
    return (
        <>
            {b.rows.length === 0 ? (
                <p className="text-fg-3 py-2 text-[12.5px]">Nobody has enough games for this yet.</p>
            ) : (
                <ol className="-mx-1 flex flex-col">
                    {top.map((r) => (
                        <Row key={r.id} b={b} r={r} focus={r.id === focusId} />
                    ))}
                    {extra && (
                        <>
                            <li className="text-fg-4 py-0.5 pl-3 text-[11px] leading-none" aria-hidden>
                                ⋮
                            </li>
                            <Row b={b} r={extra} focus />
                        </>
                    )}
                </ol>
            )}
            {b.rows.length > TOP && <MoreToggle open={all} count={b.rows.length} onClick={() => setAll(!all)} />}
            {b.few.length > 0 && (
                <p className="text-fg-4 mt-1.5 text-[11px] leading-snug">
                    Under {b.minGames} games, not ranked: {b.few.map((f) => `${f.name} (${f.display})`).join(', ')}
                </p>
            )}
        </>
    );
}

/** One or more stat boards; several show as tabs. */
export function Leaderboard({ boards, focusId }: { boards: UiBoard[]; focusId: string | null }): React.ReactElement | null {
    const [tab, setTab] = useState(0);
    const b = boards[Math.min(tab, boards.length - 1)];
    if (!b) return null;
    return (
        <Card kind="Board" title={boards.length === 1 ? b.label : undefined} meta={b.unit + (b.asc ? ' · lowest first' : '')} href={statHref(b, focusId)} hrefLabel="Full board">
            {boards.length > 1 && (
                <div role="tablist" className="scrollbar-none -mx-3 mb-2 flex gap-1 overflow-x-auto px-3 [mask-image:linear-gradient(to_right,black_88%,transparent)]">
                    {boards.map((x, i) => (
                        <button
                            key={x.key}
                            role="tab"
                            aria-selected={i === tab}
                            onClick={() => setTab(i)}
                            className={cn(
                                'shrink-0 rounded-md border px-2 py-[3px] text-[11.5px] whitespace-nowrap transition-colors',
                                i === tab ? 'border-line-2 bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2 border-transparent'
                            )}
                        >
                            {x.label}
                        </button>
                    ))}
                </div>
            )}
            <Board key={b.key} b={b} focusId={focusId} />
        </Card>
    );
}
