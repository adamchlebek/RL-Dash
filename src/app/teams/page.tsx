'use client';

import type { GlobalPlayer } from '@prisma/client';
import TeamBuilder from '@/components/teams/TeamBuilder';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { useApi } from '@/lib/api';

export default function TeamsPage(): React.ReactElement {
    const { data: players, error } = useApi<GlobalPlayer[]>('/api/global-players');

    return (
        <div className="space-y-8">
            <PageHeader
                eyebrow="Head to head"
                title="Matchups"
                description="Build two lineups and see how they've fared against each other. Use wildcards to match any player."
            />
            {error ? (
                <p className="text-loss text-sm">Couldn&apos;t load players: {error.message}</p>
            ) : !players ? (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <Skeleton className="h-44 rounded-2xl" />
                        <Skeleton className="h-44 rounded-2xl" />
                    </div>
                    <Skeleton className="h-56 rounded-2xl" />
                </div>
            ) : (
                <TeamBuilder players={players} />
            )}
        </div>
    );
}
