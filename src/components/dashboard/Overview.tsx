'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import {
    Activity,
    AlertTriangle,
    ArrowRight,
    Award,
    Clock,
    Flame,
    Goal,
    Loader2,
    Snowflake,
    Swords,
    Trophy,
    TrendingUp,
    UploadCloud,
    Users
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApi } from '@/lib/api';
import { fmtRelative } from '@/lib/format';
import { Card, CardHeader } from '@/components/ui/card';
import { Avatar, EmptyState, SectionTitle, Skeleton } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { MatchRow } from '@/components/game/MatchRow';
import { useUploads } from '@/components/upload/UploadProvider';
import type { GameHistoryResult } from '@/models/stats';
import { IndividualRecordCard, MatchupRecordCard } from './RecordCards';
import { TeamRecordsGrid, useRecords } from './Records';
import type { PlayerRow } from './types';
import { GroupPulse } from './Insights';

function Kpi({
    label,
    value,
    sub,
    icon: Icon,
    tone = 'neutral',
    href,
    loading
}: {
    label: string;
    value: React.ReactNode;
    sub?: React.ReactNode;
    icon: React.ComponentType<{ className?: string }>;
    tone?: 'neutral' | 'gold' | 'loss' | 'win' | 'accent';
    href?: string;
    loading?: boolean;
}) {
    const toneCls = {
        neutral: 'bg-surface-2 text-muted',
        gold: 'bg-gold-soft text-gold',
        loss: 'bg-loss-soft text-loss',
        win: 'bg-win-soft text-win',
        accent: 'bg-accent-soft text-accent'
    }[tone];
    const body = (
        <Card interactive={!!href} className="h-full p-4">
            <div className="flex items-center justify-between">
                <span className="text-muted text-xs font-medium">{label}</span>
                <span className={cn('flex h-6 w-6 items-center justify-center rounded-md', toneCls)}>
                    <Icon className="h-3.5 w-3.5" />
                </span>
            </div>
            {loading ? (
                <Skeleton className="mt-3 h-7 w-16" />
            ) : (
                <div className="text-foreground tabular mt-2 text-2xl font-semibold tracking-tight">{value}</div>
            )}
            {sub && <div className="text-subtle mt-0.5 truncate text-xs">{sub}</div>}
        </Card>
    );
    return href ? (
        <Link href={href} className="block">
            {body}
        </Link>
    ) : (
        body
    );
}

function StreakList({ players, loading }: { players?: PlayerRow[]; loading: boolean }) {
    const { hot, cold } = useMemo(() => {
        const list = (players ?? []).filter((p) => Math.abs(p.currentStreak || 0) >= 2);
        const hot = list
            .filter((p) => p.isWinningStreak)
            .sort((a, b) => Math.abs(b.currentStreak) - Math.abs(a.currentStreak))
            .slice(0, 4);
        const cold = list
            .filter((p) => !p.isWinningStreak)
            .sort((a, b) => Math.abs(b.currentStreak) - Math.abs(a.currentStreak))
            .slice(0, 4);
        return { hot, cold };
    }, [players]);

    const Row = ({ p, win }: { p: PlayerRow; win: boolean }) => (
        <Link
            href={`/players/${p.id}`}
            className="hover:bg-surface-2/60 flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors"
        >
            <Avatar name={p.name} playerId={p.id} size={24} />
            <span className="text-foreground flex-1 truncate text-sm font-medium">{p.name}</span>
            <span
                className={cn(
                    'tabular rounded-md px-1.5 py-0.5 text-xs font-bold',
                    win ? 'bg-win-soft text-win' : 'bg-loss-soft text-loss'
                )}
            >
                {win ? 'W' : 'L'}
                {Math.abs(p.currentStreak)}
            </span>
        </Link>
    );

    return (
        <Card className="h-full">
            <CardHeader icon={<Activity />} title="Form" description="Active streaks of 2+ games" />
            <div className="grid grid-cols-1 gap-4 p-4 pt-3 sm:grid-cols-2 lg:grid-cols-1">
                {[
                    { title: 'On fire', icon: Flame, list: hot, win: true },
                    { title: 'Ice cold', icon: Snowflake, list: cold, win: false }
                ].map((col) => (
                    <div key={col.title} className="min-w-0">
                        <div
                            className={cn(
                                'mb-1.5 flex items-center gap-1.5 px-2 text-[11px] font-semibold tracking-wider uppercase',
                                col.win ? 'text-win' : 'text-loss'
                            )}
                        >
                            <col.icon className="h-3.5 w-3.5" />
                            {col.title}
                        </div>
                        {loading && !players ? (
                            <div className="space-y-2 px-2">
                                <Skeleton className="h-6" />
                                <Skeleton className="h-6" />
                            </div>
                        ) : col.list.length === 0 ? (
                            <p className="text-subtle px-2 py-2 text-xs">Nobody right now</p>
                        ) : (
                            col.list.map((p) => <Row key={p.id} p={p} win={col.win} />)
                        )}
                    </div>
                ))}
            </div>
        </Card>
    );
}

export function Overview(): React.ReactElement {
    const games = useApi<GameHistoryResult[]>('/api/stats/games');
    const players = useApi<PlayerRow[]>('/api/stats/players');
    const processing = useApi<{ processingCount: number }>('/api/replays/poll');
    const failed = useApi<{ failedCount: number }>('/api/replays/failed');
    const { team, game, ach } = useRecords();
    const { openPicker } = useUploads();

    const totals = useMemo(() => {
        const ps = players.data ?? [];
        return {
            goals: ps.reduce((s, p) => s + p.totalGoals, 0),
            demos: ps.reduce((s, p) => s + p.totalDemos, 0)
        };
    }, [players.data]);

    const latest = games.data?.[0];
    const gameCount = games.data?.length ?? 0;
    const noGames = !games.isLoading && games.data && gameCount === 0;

    if (noGames) {
        return (
            <Card>
                <EmptyState
                    icon={<UploadCloud />}
                    title="No games yet"
                    description="Drop .replay files anywhere on this page, or pick them from your Demos folder, and your stats will appear here."
                    action={
                        <Button variant="primary" onClick={openPicker}>
                            <UploadCloud /> Upload replays
                        </Button>
                    }
                />
            </Card>
        );
    }

    const processingCount = processing.data?.processingCount ?? 0;
    const failedCount = failed.data?.failedCount ?? 0;

    return (
        <div className="space-y-10">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <Kpi label="Games" icon={Trophy} value={gameCount.toLocaleString()} sub={latest ? `Last ${fmtRelative(latest.date)}` : undefined} href="/games" loading={games.isLoading && !games.data} />
                <Kpi label="Players" icon={Users} value={(players.data?.length ?? 0).toLocaleString()} href="/players" loading={players.isLoading && !players.data} />
                <Kpi label="Goals scored" icon={Goal} value={totals.goals.toLocaleString()} sub={gameCount ? `${(totals.goals / gameCount).toFixed(1)} per game` : undefined} loading={players.isLoading && !players.data} />
                <Kpi label="Demolitions" icon={TrendingUp} value={totals.demos.toLocaleString()} sub={gameCount ? `${(totals.demos / gameCount).toFixed(1)} per game` : undefined} loading={players.isLoading && !players.data} />
                <Kpi
                    label="Processing"
                    icon={processingCount ? Loader2 : Clock}
                    tone={processingCount ? 'gold' : 'neutral'}
                    value={processingCount}
                    sub={processingCount ? 'Waiting on Ballchasing' : 'Queue is clear'}
                    href="/replays?status=processing"
                    loading={processing.isLoading && !processing.data}
                />
                <Kpi
                    label="Failed"
                    icon={AlertTriangle}
                    tone={failedCount ? 'loss' : 'neutral'}
                    value={failedCount}
                    sub={failedCount ? 'Needs a reprocess' : 'All good'}
                    href="/replays?status=failed"
                    loading={failed.isLoading && !failed.data}
                />
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_22rem]">
                <Card className="overflow-hidden">
                    <CardHeader
                        icon={<Swords />}
                        title="Recent games"
                        action={
                            <Link href="/games" className="text-muted hover:text-foreground flex items-center gap-1 text-xs font-medium">
                                All games <ArrowRight className="h-3 w-3" />
                            </Link>
                        }
                    />
                    <div className="divide-border mt-3 divide-y">
                        {games.isLoading && !games.data
                            ? Array.from({ length: 5 }).map((_, i) => (
                                  <div key={i} className="px-5 py-3.5">
                                      <Skeleton className="h-6 w-full" />
                                  </div>
                              ))
                            : (games.data ?? []).slice(0, 5).map((g) => <MatchRow key={g.id} game={g} />)}
                    </div>
                </Card>
                <StreakList players={players.data} loading={players.isLoading} />
            </div>

            <GroupPulse />

            <section>
                <SectionTitle icon={<Users />} title="Teams" description="Best and worst win rates" />
                <TeamRecordsGrid team={team} />
            </section>

            <section>
                <SectionTitle
                    icon={<Award />}
                    title="Headline records"
                    action={
                        <Link href="/?tab=records" scroll={false} className="text-muted hover:text-foreground flex items-center gap-1 text-xs font-medium">
                            All records <ArrowRight className="h-3 w-3" />
                        </Link>
                    }
                />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <IndividualRecordCard label="Highest score" icon={TrendingUp} stat={ach?.highestPoints} unit="pts" />
                    <IndividualRecordCard label="Most goals in a game" icon={Goal} stat={game?.mostGoalsInGame} unit="goals" />
                    <IndividualRecordCard label="Longest win streak" icon={Flame} stat={ach?.longestWinStreak} unit="wins" tone="win" />
                    <MatchupRecordCard label="Biggest blowout" icon={Award} stat={game?.biggestWinDeficit} tone="gold" />
                </div>
            </section>
        </div>
    );
}
