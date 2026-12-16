'use client';

import { useState } from 'react';
import type { NoteState } from '@/lib/analysis/ai/notes';
import { Avatar } from '@/components/ui/primitives';
import { AiNote } from './AiNote';
import { cn } from '@/lib/utils';

export interface ScoutOption {
    id: string;
    name: string;
    img: string | null;
    games: number;
    note: NoteState;
}

/** Pick a player, read Claude's scouting report on them. */
export function ScoutPicker({ options, enabled }: { options: ScoutOption[]; enabled: boolean }): React.ReactElement {
    const [sel, setSel] = useState(options[0]?.id ?? null);
    const current = options.find((o) => o.id === sel);
    if (!options.length) return <p className="text-fg-3 text-[13px]">No players yet.</p>;
    return (
        <div className="flex flex-col gap-4">
            <div role="tablist" aria-label="Player" className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
                {options.map((o) => (
                    <button
                        key={o.id}
                        role="tab"
                        aria-selected={o.id === sel}
                        onClick={() => setSel(o.id)}
                        className={cn(
                            'flex shrink-0 items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-[13px] font-medium transition-colors',
                            o.id === sel ? 'border-line-2 bg-ink-3 text-fg' : 'text-fg-3 hover:text-fg-2 border-transparent'
                        )}
                    >
                        <Avatar name={o.name} src={o.img} size={22} className="!rounded-full" />
                        {o.name}
                    </button>
                ))}
            </div>
            {current && <AiNote key={current.id} initial={current.note} enabled={enabled} />}
        </div>
    );
}
