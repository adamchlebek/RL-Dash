import { getPlayerStats } from '@/lib/stats';
import { PageHeader } from '@/components/ui/misc';
import { PlayerGrid } from '@/components/players/PlayerGrid';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function PlayersPage(): Promise<React.ReactElement> {
    const players = await getPlayerStats();

    return (
        <div className="space-y-8">
            <PageHeader
                eyebrow="Roster"
                title="Players"
                description={`${players.length} player${players.length === 1 ? '' : 's'} tracked across every uploaded private match.`}
            />
            <PlayerGrid
                players={players.map((p) => ({
                    id: p.id,
                    name: p.name,
                    wins: p.wins,
                    losses: p.losses,
                    gamesPlayed: p.gamesPlayed,
                    currentStreak: p.currentStreak,
                    isWinningStreak: p.isWinningStreak,
                    latestGame: new Date(p.latestGame).toISOString(),
                    avgPointsPerGame: p.avgPointsPerGame
                }))}
            />
        </div>
    );
}
