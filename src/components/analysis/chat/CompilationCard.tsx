'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Clapperboard, Play } from 'lucide-react';
import type { UiCompilation } from '@/lib/analysis/ai/search';
import { cn } from '@/lib/utils';
import { Card, Face, MoreToggle, shortDate } from './Card';

const TOP = 6;

/** The big "Watch all N in 3D" button that opens the cross-game reel. */
export function ReelButton({ href, count, label }: { href: string; count: number; label?: string }): React.ReactElement {
    return (
        <Link
            href={href}
            className="bg-signal text-ink-0 hover:bg-signal/90 flex h-9 w-full items-center justify-center gap-2 rounded-lg text-[13px] font-semibold transition-colors"
        >
            <Clapperboard className="h-4 w-4" />
            {label ?? `Watch all ${count} in 3D`}
        </Link>
    );
}

/** A clip compilation: every moment links into the 3D viewer, the lot plays as one reel. */
export function CompilationCard({ d }: { d: UiCompilation }): React.ReactElement {
    const [all, setAll] = useState(false);
    const shown = all ? d.clips : d.clips.slice(0, TOP);
    return (
        <Card kind="Clips" title={d.title} meta={d.total ? `${d.total} found` : undefined}>
            {d.total === 0 ? (
                <p className="text-fg-3 text-[12.5px]">Nothing matched.</p>
            ) : (
                <>
                    {d.reel && (
                        <div className="mb-2.5">
                            <ReelButton href={d.reel} count={d.reelCount} label={d.total > d.reelCount ? `Watch the top ${d.reelCount} in 3D` : undefined} />
                        </div>
                    )}
                    <ol className="divide-line flex flex-col divide-y">
                        {shown.map((c, i) => (
                            <li key={c.id}>
                                <Link href={c.href} className="group hover:bg-ink-2/60 -mx-1.5 flex items-center gap-2.5 rounded-md px-1.5 py-1.5 transition-colors">
                                    <span className="text-fg-4 num w-4 shrink-0 text-right font-mono text-[10.5px]">{i + 1}</span>
                                    {c.who ? <Face who={c.who} size={22} /> : <span className="bg-ink-3 h-[22px] w-[22px] shrink-0 rounded-full" />}
                                    <span className="min-w-0 flex-1">
                                        <span className="flex min-w-0 items-baseline gap-1.5">
                                            <span className="text-fg truncate text-[12.5px] font-medium">{c.who?.name ?? '—'}</span>
                                            <span className={cn('shrink-0 text-[11.5px]', c.tone === 'bad' ? 'text-loss' : c.tone === 'good' ? 'text-signal' : 'text-fg-3')}>{c.label}</span>
                                        </span>
                                        <span className="text-fg-3 num block truncate text-[11px]">
                                            {[c.detail, c.other ? `${c.otherRole ?? 'vs'} ${c.other.name}` : null].filter(Boolean).join(' · ')}
                                        </span>
                                    </span>
                                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                                        <span className="text-fg-4 num text-[10.5px]">{shortDate(c.date).replace(/^\w+, /, '')}</span>
                                        <span className={cn('num text-[10.5px]', c.score.startsWith('W') ? 'text-fg-3' : 'text-fg-4')}>{c.score}</span>
                                    </span>
                                    <span className="bg-signal/12 text-signal group-hover:bg-signal/25 flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors" aria-hidden>
                                        <Play className="h-3 w-3 fill-current" />
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ol>
                    {d.clips.length > TOP && <MoreToggle open={all} count={d.clips.length} label="Show all" onClick={() => setAll(!all)} />}
                    {d.by.length > 1 && (
                        <div className="border-line text-fg-3 mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t pt-2 text-[11px]">
                            {d.by.slice(0, 6).map((b) => (
                                <span key={b.id} className="inline-flex items-center gap-1">
                                    <Face who={b} size={14} />
                                    {b.name} <span className="num text-fg-2 font-medium">{b.n}</span>
                                </span>
                            ))}
                        </div>
                    )}
                    {d.note && <p className="text-fg-4 mt-1.5 text-[10.5px]">{d.note}</p>}
                </>
            )}
        </Card>
    );
}
