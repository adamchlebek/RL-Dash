'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Play } from 'lucide-react';
import type { UiTable } from '@/lib/analysis/ai/query';
import { Card, Face, MoreToggle } from './Card';
import { ReelButton } from './CompilationCard';

const TOP = 8;

/** camelCase field → "Camel case" header. */
const SHORT: Record<string, string> = { gameOfNight: 'Game', teamGoals: 'For', oppGoals: 'Vs', blueScore: 'Blue', orangeScore: 'Orange' };
const head = (c: string) => SHORT[c] ?? c.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, (m) => m.toUpperCase());

/** The general query's result: a compact table, each row linking to its game (and the 3D moment). */
export function TableCard({ d }: { d: UiTable }): React.ReactElement {
    const [all, setAll] = useState(false);
    const rows = all ? d.rows : d.rows.slice(0, TOP);
    const linked = d.rows.some((r) => r.watch);
    return (
        <Card kind="Query" title={d.title} meta={`${d.total} row${d.total === 1 ? '' : 's'}`}>
            {d.reel && (
                <div className="mb-2.5">
                    <ReelButton href={d.reel} count={d.reelCount} />
                </div>
            )}
            {d.rows.length === 0 ? (
                <p className="text-fg-3 text-[12.5px]">Nothing matched.</p>
            ) : (
                <div className="-mx-1 overflow-x-auto">
                    <table className="w-full border-collapse text-[11.5px]">
                        <thead>
                            <tr className="text-fg-4 text-left text-[10px] tracking-wide uppercase">
                                {d.columns.map((c) => (
                                    <th key={c} className="px-1 pb-1 font-medium whitespace-nowrap">
                                        {head(c)}
                                    </th>
                                ))}
                                {linked && <th className="w-5" />}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((r, i) => (
                                <tr key={i} className="border-line border-t">
                                    {r.cells.map((v, j) => (
                                        <td key={j} className="num text-fg-2 max-w-[9rem] truncate px-1 py-1 whitespace-nowrap first:text-fg">
                                            {j === 0 && r.who && d.columns[0] === 'player' ? (
                                                <Link href={`/players/${r.who.id}`} className="hover:text-signal inline-flex items-center gap-1">
                                                    <Face who={r.who} size={14} />
                                                    {v}
                                                </Link>
                                            ) : j === 0 && r.href ? (
                                                <Link href={r.href} className="hover:text-signal">
                                                    {v}
                                                </Link>
                                            ) : (
                                                v
                                            )}
                                        </td>
                                    ))}
                                    {linked && (
                                        <td className="px-1 py-1">
                                            {r.watch && (
                                                <Link href={r.watch} className="text-fg-4 hover:text-signal flex" aria-label="Watch in 3D">
                                                    <Play className="h-3 w-3 fill-current" />
                                                </Link>
                                            )}
                                        </td>
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {d.rows.length > TOP && <MoreToggle open={all} count={d.rows.length} onClick={() => setAll(!all)} />}
        </Card>
    );
}
