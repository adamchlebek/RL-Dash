'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from './ui/dialog';
import { Skeleton } from './ui/misc';
import { ScoreHeader, PlayerScoreTable } from './game/Scoreboard';
import { useApi } from '@/lib/api';
import type { GameDetailsResult } from '@/lib/gameDetails';

interface GameDetailsModalProps {
    gameId: string;
    isOpen: boolean;
    onClose: () => void;
}

/** Quick look at a game without leaving the page. */
export const GameDetailsModal = ({ gameId, isOpen, onClose }: GameDetailsModalProps) => {
    const { data, error, isLoading } = useApi<GameDetailsResult>(
        isOpen && gameId ? `/api/game/${gameId}` : null
    );

    return (
        <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-3xl p-0">
                <DialogTitle className="sr-only">Game details</DialogTitle>
                {isLoading || !data ? (
                    error ? (
                        <div className="text-muted p-10 text-center text-sm">Couldn&apos;t load this game.</div>
                    ) : (
                        <div className="space-y-4 p-6">
                            <Skeleton className="h-40 w-full rounded-2xl" />
                            <Skeleton className="h-32 w-full" />
                            <Skeleton className="h-32 w-full" />
                        </div>
                    )
                ) : (
                    <div>
                        <ScoreHeader game={data} size="md" />
                        <div className="space-y-6 p-6">
                            <PlayerScoreTable game={data} team="blue" />
                            <PlayerScoreTable game={data} team="orange" />
                            <div className="flex justify-end">
                                <Link
                                    href={`/games/${gameId}`}
                                    onClick={onClose}
                                    className="bg-foreground text-background inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium hover:opacity-90"
                                >
                                    Full breakdown <ArrowRight className="h-4 w-4" />
                                </Link>
                            </div>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
};
