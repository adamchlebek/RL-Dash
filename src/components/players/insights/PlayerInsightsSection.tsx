'use client';

import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { useApi } from '@/lib/api';
import { viewerTimeZone, plural } from '@/lib/format';
import type { PlayerInsights } from '@/lib/insights';
import { Card } from '@/components/ui/card';
import { EmptyState, SectionTitle, Skeleton } from '@/components/ui/misc';
import { TrendChart } from './TrendChart';
import { PlaystyleProfile } from './PlaystyleProfile';
import { Splits } from './Splits';
import { PeopleTables } from './PeopleTables';
import { CareerHighs } from './CareerHighs';

function LoadingState(): React.ReactElement {
    return (
        <div className="space-y-8" aria-busy>
            <Skeleton className="h-72 w-full rounded-2xl" />
            <div className="grid gap-4 lg:grid-cols-2">
                <Skeleton className="h-80 rounded-2xl" />
                <Skeleton className="h-80 rounded-2xl" />
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-24 rounded-2xl" />
                ))}
            </div>
        </div>
    );
}

/** Everything below the hero on /players/[id], driven by /api/players/[id]/insights. */
export function PlayerInsightsSection({ playerId }: { playerId: string }): React.ReactElement {
    // Weekday splits are bucketed in the viewer's timezone; resolve it after mount
    // so the server render and the first client render agree.
    const [tz, setTz] = useState<string | null>(null);
    useEffect(() => setTz(viewerTimeZone()), []);
    const { data, error, isLoading } = useApi<PlayerInsights>(
        tz ? `/api/players/${playerId}/insights?tz=${encodeURIComponent(tz)}` : null
    );

    if ((isLoading || !tz) && !data) return <LoadingState />;

    if (error || !data) {
        return (
            <Card>
                <EmptyState
                    icon={<Activity />}
                    title="Couldn't load advanced stats"
                    description={error?.message ?? 'Try refreshing the page.'}
                />
            </Card>
        );
    }

    if (data.games === 0) {
        return (
            <Card>
                <EmptyState
                    icon={<Activity />}
                    title="No completed games yet"
                    description="Advanced stats show up once this player has a processed replay."
                />
            </Card>
        );
    }

    return (
        <div className="animate-fade-in space-y-10">
            <section>
                <SectionTitle
                    title="Performance trend"
                    description={`Score and rolling win rate over the last ${plural(data.trend.length, 'game')}`}
                />
                <TrendChart trend={data.trend} />
            </section>

            <section>
                <SectionTitle
                    title="Playstyle profile"
                    description="Per-game averages against the group. Ranks compare players with 3+ games."
                />
                <PlaystyleProfile insights={data} />
            </section>

            <section>
                <SectionTitle title="Splits" description="Where and how they win" />
                <Splits splits={data.splits} />
            </section>

            <section>
                <SectionTitle
                    title="Teammates & rivals"
                    description="Win rate with and against each player (3+ games)"
                />
                <PeopleTables teammates={data.teammates} opponents={data.opponents} />
            </section>

            <section>
                <SectionTitle
                    title="Career highs"
                    description="Best single-game numbers. Click to open the game."
                />
                <CareerHighs
                    highs={data.careerHighs}
                    longestWinStreak={data.longestWinStreak}
                    longestLossStreak={data.longestLossStreak}
                />
            </section>
        </div>
    );
}
