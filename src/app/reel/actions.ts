'use server';

import { loadWatch, type ViewerData } from '@/lib/watch';

/** One game's viewer props (roster, moments, touches), fetched as the reel reaches it. */
export async function loadReelGame(id: string): Promise<ViewerData | null> {
    if (typeof id !== 'string' || !/^[0-9a-f-]{8,64}$/i.test(id)) return null;
    return (await loadWatch(id, {}))?.viewer ?? null;
}
