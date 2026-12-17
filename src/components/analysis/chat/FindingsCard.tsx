'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { UiFacts } from '@/lib/analysis/ai/search';
import { EvidenceBadge } from '@/components/analysis/parts';
import { cn } from '@/lib/utils';
import { Card, Faces, MoreToggle } from './Card';
import type { ToolUi } from './types';

const TOP = 5;

const ANCHOR: Record<string, string> = {
    whatWins: 'what-wins',
    duos: 'duos',
    form: 'form',
    consistency: 'consistency',
    archetypes: 'archetypes',
    nights: 'nights',
    scoring: 'scoring',
    finishing: 'finishing'
};

type Item = ToolUi<'analysis'>['items'][number] & { href?: string };

export function FindingsCard({ d }: { d: ToolUi<'analysis'> | UiFacts }): React.ReactElement {
    const [all, setAll] = useState(false);
    const items = all ? d.items : d.items.slice(0, TOP);
    return (
        <Card kind={'href' in d ? 'Player' : 'Finding'} title={d.title} href={'href' in d ? d.href : `/analysis#${ANCHOR[d.section] ?? ''}`} hrefLabel={'href' in d ? 'Profile' : 'Section'}>
            {d.note && <p className="text-fg-3 -mt-0.5 mb-2 text-[11.5px]">{d.note}</p>}
            {d.items.length === 0 ? (
                <p className="text-fg-3 text-[12.5px]">Not enough games for this yet.</p>
            ) : (
                <ul className="divide-line flex flex-col divide-y">
                    {(items as Item[]).map((it, i) => (
                        <li key={i} className="flex items-start gap-2.5 py-2 first:pt-0.5 last:pb-0.5">
                            {it.who && it.who.length > 0 && (
                                <span className="pt-0.5">
                                    <Faces who={it.who} size={20} max={3} />
                                </span>
                            )}
                            <div className="min-w-0 flex-1">
                                <div className="text-fg text-[12.5px] leading-snug font-medium">
                                    {it.href ? (
                                        <Link href={it.href} className="hover:text-signal">
                                            {it.title}
                                        </Link>
                                    ) : (
                                        it.title
                                    )}
                                </div>
                                {it.detail && <div className="text-fg-3 num text-[11.5px] leading-snug">{it.detail}</div>}
                            </div>
                            {(it.value || it.evidence) && (
                                <div className="flex shrink-0 flex-col items-end gap-1">
                                    {it.value && (
                                        <span className={cn('num text-[13px] font-semibold', it.tone === 'up' ? 'text-[#34d399]' : it.tone === 'down' ? 'text-loss' : 'text-fg-2')}>{it.value}</span>
                                    )}
                                    {it.evidence && <EvidenceBadge e={it.evidence} className="!px-1 !text-[10px]" />}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {d.items.length > TOP && <MoreToggle open={all} count={d.items.length} onClick={() => setAll(!all)} />}
        </Card>
    );
}
