import type { Metadata } from 'next';
import { Users } from 'lucide-react';
import { getPlayersIndex } from '@/lib/playerQueries';
import { PlayersBrowser } from '@/components/player/PlayersBrowser';
import { IconChip } from '@/components/overview/Cards';
import { plural } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Players' };

export default async function PlayersPage(): Promise<React.ReactElement> {
    const players = await getPlayersIndex();

    return (
        <div className="flex flex-col gap-8 pt-4">
            <header className="flex items-center gap-3">
                <IconChip icon={<Users />} tone="violet" />
                <div>
                    <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Players</h1>
                    <p className="text-fg-3">
                        {plural(players.length, 'player')} · everyone who has appeared in a private match
                    </p>
                </div>
            </header>
            {players.length === 0 ? (
                <div className="panel px-6 py-20 text-center text-fg-3">No players yet. Drop some replays anywhere on the page.</div>
            ) : (
                <PlayersBrowser players={players} />
            )}
        </div>
    );
}
