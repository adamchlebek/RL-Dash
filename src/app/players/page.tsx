import type { Metadata } from 'next';
import { Users } from 'lucide-react';
import { getPlayerProfile, getPlayersIndex } from '@/lib/playerQueries';
import { getPowerFor } from '@/lib/powerQueries';
import { getGoalProfiles } from '@/lib/insights';
import { getPlayerCard, type PlayerCardData } from '@/lib/playerCard';
import { PlayersBrowser } from '@/components/player/PlayersBrowser';
import { IconChip } from '@/components/overview/Cards';
import { plural } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Players' };

export default async function PlayersPage(): Promise<React.ReactElement> {
    const [players, goalProfiles] = await Promise.all([getPlayersIndex(), getGoalProfiles()]);
    // Every player's collectible card (all loaders are cached until the data changes).
    const cards: Record<string, PlayerCardData> = {};
    await Promise.all(
        players.map(async (pl) => {
            const [profile, power] = await Promise.all([
                getPlayerProfile(pl.id),
                getPowerFor(pl.id)
            ]);
            if (!profile || profile.empty) return;
            cards[pl.id] = await getPlayerCard(
                profile,
                power.cell,
                goalProfiles.find((g) => g.playerId === pl.id)
            );
        })
    );

    return (
        <div className="flex flex-col gap-8 pt-4">
            <header className="flex items-center gap-3">
                <IconChip icon={<Users />} tone="violet" />
                <div>
                    <h1 className="text-[28px] leading-tight font-semibold tracking-tight">
                        Players
                    </h1>
                    <p className="text-fg-3">
                        {plural(players.length, 'player')} · everyone who has appeared in a private
                        match
                    </p>
                </div>
            </header>
            {players.length === 0 ? (
                <div className="panel text-fg-3 px-6 py-20 text-center">
                    No players yet. Drop some replays anywhere on the page.
                </div>
            ) : (
                <PlayersBrowser players={players} cards={cards} />
            )}
        </div>
    );
}
