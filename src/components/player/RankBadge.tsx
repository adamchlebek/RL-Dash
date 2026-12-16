'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { Trophy } from 'lucide-react';
import type { BoardRow } from '@/lib/playerQueries';
import { LeaderSheet } from '@/components/overview/LeaderCard';
import { cn } from '@/lib/utils';

/**
 * A "#2/6" rank that opens the full leaderboard for that stat, using the same
 * modal / bottom sheet as the overview's leader cards.
 */
export function RankBadge({
    label,
    board,
    info,
    asc = false,
    me,
    className,
    children
}: {
    label: string;
    board: BoardRow[];
    info?: string;
    asc?: boolean;
    /** Whose page this is; their row is highlighted. */
    me?: string;
    className?: string;
    children: React.ReactNode;
}): React.ReactElement {
    const [open, setOpen] = useState(false);
    const path = usePathname();
    // On a player page, mark that player in the list.
    const highlight = me ?? path.match(/^\/players\/([^/]+)/)?.[1];
    if (board.length < 2) return <span className={className}>{children}</span>;
    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger
                className={cn(
                    'hover:bg-ink-3 hover:text-fg -mx-1 cursor-pointer rounded px-1 underline decoration-dotted underline-offset-2 transition-colors',
                    className
                )}
                aria-label={`${label}: see everyone's ranking`}
                title="See the full leaderboard"
            >
                {children}
            </Dialog.Trigger>
            {open && (
                <LeaderSheet
                    label={label}
                    icon={<Trophy />}
                    tone="violet"
                    rows={board}
                    others={[]}
                    info={info}
                    asc={asc}
                    highlight={highlight}
                />
            )}
        </Dialog.Root>
    );
}
