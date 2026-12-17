'use server';

import { playerPageData, ProfileRest } from '@/components/player/PlayerProfile';

/** A player page below the form section, rendered on the server and sent as RSC only, after hydration. */
export async function loadPlayerRest(id: string): Promise<React.ReactElement | null> {
    const d = await playerPageData(id);
    return d && 'p' in d ? <ProfileRest {...d} /> : null;
}
