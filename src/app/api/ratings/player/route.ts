import { playerRatingInfo } from '@/lib/ratingBreakdown';

import { dataJson } from '@/lib/etag';

export const runtime = 'nodejs';

/** GET ?player=<playerId>[&size=2|3]: what makes up a player's average rating, per game. */
export async function GET(req: Request): Promise<Response> {
    const q = new URL(req.url).searchParams;
    const player = q.get('player');
    const size = Number(q.get('size')) || undefined;
    if (!player) return Response.json({ error: 'player is required' }, { status: 400 });
    return dataJson(req, async () => (await playerRatingInfo(player, size)) ?? Response.json({ error: 'No rated games' }, { status: 404 }));
}
