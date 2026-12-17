import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPlayerProfile } from '@/lib/playerQueries';
import { playerPageData, Profile } from '@/components/player/PlayerProfile';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<Metadata> {
    const p = await getPlayerProfile((await params).id);
    return { title: p ? p.player.name : 'Player not found' };
}

export default async function PlayerPage({
    params
}: {
    params: Promise<{ id: string }>;
}): Promise<React.ReactElement> {
    const d = await playerPageData((await params).id);
    if (!d) notFound();
    if ('p' in d) return <Profile {...d} />;
    return d;
}
