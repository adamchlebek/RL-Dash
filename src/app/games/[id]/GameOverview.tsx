'use client';

import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { useApi } from '@/lib/api';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { ScoreHeader, PlayerScoreTable } from '@/components/game/Scoreboard';
import { TeamComparison } from '@/components/game/TeamComparison';
import { PlayerAdvancedStats } from '@/components/game/PlayerAdvancedStats';
import type { GameDetailsResult } from '@/lib/gameDetails';

export default function GameOverview({ gameId }: { gameId: string }): React.ReactElement {
    const { data: game, error, isLoading } = useApi<GameDetailsResult>(`/api/game/${gameId}`);

    if (isLoading && !game) {
        return (
            <div className="space-y-6">
                <Skeleton className="h-52 w-full rounded-2xl" />
                <div className="grid gap-6 lg:grid-cols-2">
                    <Skeleton className="h-96 w-full rounded-2xl" />
                    <Skeleton className="h-96 w-full rounded-2xl" />
                </div>
            </div>
        );
    }

    if (error || !game) {
        return (
            <Card>
                <EmptyState
                    icon={<SearchX />}
                    title="Game not found"
                    description="It may have been deleted, or it hasn't finished processing yet."
                    action={
                        <Link href="/games" className="text-accent text-sm font-medium hover:underline">
                            Back to all games
                        </Link>
                    }
                />
            </Card>
        );
    }

    return (
        <div className="animate-slide-up space-y-6">
            <Card className="overflow-hidden">
                <ScoreHeader game={game} />
            </Card>

            <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                <Card>
                    <CardHeader title="Team comparison" description="Blue vs orange, side by side" />
                    <CardBody>
                        <TeamComparison game={game} />
                    </CardBody>
                </Card>
                <Card>
                    <CardHeader title="Scoreboard" description="Sorted by score" />
                    <CardBody className="space-y-6">
                        <PlayerScoreTable game={game} team="blue" />
                        <PlayerScoreTable game={game} team="orange" />
                    </CardBody>
                </Card>
            </div>

            <Card>
                <CardHeader title="Player breakdown" description="Leader in each column marked" />
                <CardBody>
                    <PlayerAdvancedStats game={game} />
                </CardBody>
            </Card>

            <p className="text-subtle text-center text-xs">{game.fileName}</p>
        </div>
    );
}
