import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Bomb, Crosshair, Goal, Handshake, Percent, Rocket, Shield, Star } from 'lucide-react';
import { getPlayerStats, getGameHistory } from '@/lib/stats';
import GameHistoryTable from '@/components/GameHistoryTable';
import { Card } from '@/components/ui/card';
import { Avatar, FormGuide, Ring, SectionTitle } from '@/components/ui/misc';
import { StreakBadge } from '@/components/players/PlayerGrid';
import { perGame, pct, plural } from '@/lib/format';
import { PlayerInsightsSection } from '@/components/players/insights/PlayerInsightsSection';
import { LocalTime } from '@/components/ui/local-time';

// Always fresh: new replays should show up immediately (insights below also revalidate via SWR).
export const dynamic = 'force-dynamic';

interface Props {
    params: Promise<{ id: string }>;
}

function Tile({
    icon,
    label,
    value,
    sub
}: {
    icon: React.ReactNode;
    label: string;
    value: string;
    sub?: string;
}): React.ReactElement {
    return (
        <Card className="p-4">
            <div className="text-muted flex items-center gap-2 text-xs font-medium [&>svg]:h-3.5 [&>svg]:w-3.5">
                {icon}
                {label}
            </div>
            <p className="text-foreground tabular mt-2 text-2xl font-semibold tracking-tight">{value}</p>
            {sub && <p className="text-subtle tabular mt-0.5 text-xs">{sub}</p>}
        </Card>
    );
}

export default async function PlayerPage({ params }: Props): Promise<React.ReactElement> {
    const { id } = await params;
    const players = await getPlayerStats();
    const player = players.find((p) => p.id === id);

    if (!player) notFound();

    const games = await getGameHistory(id);
    const gp = player.gamesPlayed;
    const winRate = pct(player.wins, gp);
    const form = games
        .slice(0, 10)
        .map((g) => (g.winningTeam.includes(player.name) ? 'W' : 'L') as 'W' | 'L');
    const shootingPct = pct(player.totalGoals, player.totalShots);

    return (
        <div className="space-y-8">
            <Link
                href="/players"
                className="text-muted hover:text-foreground inline-flex items-center gap-1.5 text-sm"
            >
                <ArrowLeft className="h-4 w-4" />
                Players
            </Link>

            <Card className="animate-fade-in overflow-hidden">
                <div className="absolute inset-0 bg-[radial-gradient(40rem_16rem_at_0%_0%,var(--accent-soft),transparent_70%)]" />
                <div className="relative flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
                    <div className="flex min-w-0 items-center gap-5">
                        <Avatar name={player.name} playerId={player.id} size={72} />
                        <div className="min-w-0">
                            <h1 className="text-foreground truncate text-3xl font-semibold tracking-tight sm:text-4xl">
                                {player.name}
                            </h1>
                            <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                <span className="tabular font-semibold">
                                    <span className="text-win">{player.wins}W</span>
                                    <span className="text-subtle"> · </span>
                                    <span className="text-loss">{player.losses}L</span>
                                </span>
                                <span>{plural(gp, 'game')}</span>
                                <StreakBadge
                                    streak={player.currentStreak}
                                    winning={player.isWinningStreak}
                                />
                            </div>
                            <p className="text-subtle mt-1 text-xs">
                                First seen <LocalTime date={player.firstSeen} format="date" /> · last played{' '}
                                <LocalTime date={player.latestGame} format="relative" />
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 sm:justify-end sm:gap-6">
                        {form.length > 0 && (
                            <div className="min-w-0">
                                <p className="text-muted mb-2 text-xs font-medium">Last {form.length}</p>
                                <FormGuide results={form} className="flex-wrap" />
                            </div>
                        )}
                        <Ring value={winRate} size={88} stroke={7} tone={winRate >= 50 ? 'win' : 'loss'}>
                            <div className="text-center">
                                <p className="tabular text-foreground text-lg font-semibold">
                                    {winRate.toFixed(0)}%
                                </p>
                                <p className="text-subtle text-[10px] tracking-wider uppercase">win</p>
                            </div>
                        </Ring>
                    </div>
                </div>
            </Card>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Tile icon={<Star />} label="Avg points" value={player.avgPointsPerGame.toFixed(0)} sub={`${player.totalScore.toLocaleString()} total`} />
                <Tile icon={<Goal />} label="Goals / game" value={perGame(player.totalGoals, gp)} sub={`${player.totalGoals} total`} />
                <Tile icon={<Handshake />} label="Assists / game" value={perGame(player.totalAssists, gp)} sub={`${player.totalAssists} total`} />
                <Tile icon={<Shield />} label="Saves / game" value={perGame(player.totalSaves, gp)} sub={`${player.totalSaves} total`} />
                <Tile icon={<Crosshair />} label="Shots / game" value={perGame(player.totalShots, gp)} sub={`${player.totalShots} total`} />
                <Tile icon={<Percent />} label="Shooting" value={`${shootingPct.toFixed(1)}%`} sub={`${player.totalGoals} of ${player.totalShots}`} />
                <Tile icon={<Bomb />} label="Demos / game" value={perGame(player.totalDemos, gp)} sub={`${player.totalDemos} total`} />
                <Tile icon={<Rocket />} label="Nukes" value={String(player.nukes)} />
            </div>

            <PlayerInsightsSection playerId={id} />

            <div>
                <SectionTitle title="Game history" description={plural(games.length, 'game')} />
                <GameHistoryTable games={games} perspective={player.name} />
            </div>
        </div>
    );
}
