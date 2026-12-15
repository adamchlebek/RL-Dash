'use client';

import { useEffect, useState } from 'react';
import type { FC } from 'react';
import { ChevronLeft, ChevronRight, Trophy } from 'lucide-react';
import { Card } from './ui/card';
import { Button } from './ui/button';
import { EmptyState, Skeleton } from './ui/misc';
import { MatchRow } from './game/MatchRow';
import type { GameHistoryResult } from '@/models/stats';

interface GameHistoryTableProps {
    games: GameHistoryResult[];
    isLoading?: boolean;
    itemsPerPage?: number;
    /** Player name: rows render from this player's side with a W/L marker. */
    perspective?: string;
    /** @deprecated ignored; use `perspective` (a player name). */
    highlightPlayerId?: string;
}

export function MatchRowSkeleton(): React.ReactElement {
    return (
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-4 px-5 py-4">
            <Skeleton className="h-4 w-28 sm:w-40" />
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div className="flex justify-end gap-1">
                    <Skeleton className="h-5 w-16" />
                    <Skeleton className="h-5 w-14" />
                </div>
                <Skeleton className="h-5 w-12" />
                <div className="flex gap-1">
                    <Skeleton className="h-5 w-14" />
                    <Skeleton className="h-5 w-16" />
                </div>
            </div>
            <Skeleton className="h-4 w-4" />
        </div>
    );
}

const GameHistoryTable: FC<GameHistoryTableProps> = ({
    games,
    isLoading = false,
    itemsPerPage = 10,
    perspective
}): React.ReactElement => {
    const [page, setPage] = useState(1);
    const totalPages = Math.max(1, Math.ceil(games.length / itemsPerPage));

    useEffect(() => {
        if (page > totalPages) setPage(totalPages);
    }, [page, totalPages]);

    const start = (page - 1) * itemsPerPage;
    const current = games.slice(start, start + itemsPerPage);

    return (
        <Card className="overflow-hidden">
            {isLoading ? (
                <div className="divide-border divide-y">
                    {Array.from({ length: 5 }).map((_, i) => (
                        <MatchRowSkeleton key={i} />
                    ))}
                </div>
            ) : games.length === 0 ? (
                <EmptyState
                    icon={<Trophy />}
                    title="No games yet"
                    description="Upload some replays and finished games will show up here."
                />
            ) : (
                <>
                    <div className="divide-border divide-y">
                        {current.map((g) => (
                            <MatchRow key={g.id} game={g} perspective={perspective} />
                        ))}
                    </div>
                    {totalPages > 1 && (
                        <div className="border-border flex items-center justify-between border-t px-5 py-3">
                            <span className="text-muted tabular text-xs">
                                {start + 1}–{Math.min(start + itemsPerPage, games.length)} of{' '}
                                {games.length}
                            </span>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    size="sm"
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    disabled={page === 1}
                                >
                                    <ChevronLeft /> Prev
                                </Button>
                                <span className="text-muted tabular px-2 text-xs">
                                    {page} / {totalPages}
                                </span>
                                <Button
                                    size="sm"
                                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                    disabled={page === totalPages}
                                >
                                    Next <ChevronRight />
                                </Button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </Card>
    );
};

export default GameHistoryTable;
